import { getMoveById, getMoveCooldown, getMoveRangeSpec, MoveDefinition } from '../movesData';
import { buildOpponentMoves } from '../movesStore';
import { getTypePalette } from '../typeEffectiveness';
import {
  computeActionDamageResult,
  hasLineOfSight,
} from './physics';
import { ArenaState } from './types';

export interface AiCallbacks {
  spawnProjectile: (opts: {
    owner: 'OPPONENT';
    x: number;
    y: number;
    angle: number;
    speed: number;
    radius: number;
    damage: number;
    typeMultiplier: number;
    color: string;
    glowColor: string;
    knockback: number;
    life: number;
  }) => void;
  announceMove: (moveName: string) => void;
}

function getOpponentMovePool(state: ArenaState): MoveDefinition[] {
  const slots = buildOpponentMoves(state.opponent.pokemon);
  const defs = slots
    .map((s) => getMoveById(s.moveId))
    .filter((m): m is MoveDefinition => Boolean(m));
  if (defs.length > 0) return defs;
  const fallback = getMoveById('tackle');
  return fallback ? [fallback] : [];
}

function chooseNextEnemyMove(pool: MoveDefinition[], dist: number): MoveDefinition | null {
  if (pool.length === 0) return null;
  const damaging = pool.filter((m) => m.power > 0);
  const candidates = damaging.length > 0 && Math.random() < 0.85 ? damaging : pool;

  // Pondera levemente conforme a distância atual, mas respeita o learnset real da espécie
  const weighted = candidates.map((m) => {
    let w = m.power > 0 ? 1.0 : 0.35;
    if (m.category === 'physical' && dist < 190) w *= 1.35;
    if (m.category === 'special' && dist >= 190) w *= 1.35;
    return { move: m, w };
  });
  const total = weighted.reduce((acc, item) => acc + item.w, 0);
  let r = Math.random() * total;
  for (const item of weighted) {
    r -= item.w;
    if (r <= 0) return item.move;
  }
  return weighted[0].move;
}

/**
 * Atualiza a IA do Pokémon inimigo em tempo real respeitando a categoria dos golpes:
 * - Golpe físico (category: 'physical'): aproxima-se até entrar no alcance curto (corpo a corpo) antes de atacar.
 * - Golpe especial (category: 'special'): mantém distância tática e dispara projéteis à distância.
 * - Golpe de status (category: 'status'): aplica em si ou projeta onda média na direção do alvo.
 */
export function updateEnemyAi(state: ArenaState, dt: number, cb: AiCallbacks): void {
  const enemy = state.opponent;
  const player = state.player;
  if (enemy.hp <= 0 || player.hp <= 0 || state.status !== 'ONGOING') return;

  state.enemyAi.basicCd = Math.max(0, state.enemyAi.basicCd - dt);
  state.enemyAi.heavyCd = Math.max(0, state.enemyAi.heavyCd - dt);
  for (const moveId of Object.keys(state.enemyAi.moveCooldowns)) {
    const remaining = state.enemyAi.moveCooldowns[moveId] - dt;
    if (remaining <= 0) {
      delete state.enemyAi.moveCooldowns[moveId];
    } else {
      state.enemyAi.moveCooldowns[moveId] = remaining;
    }
  }
  state.enemyAi.strafeTimer -= dt;
  if (state.enemyAi.strafeTimer <= 0) {
    state.enemyAi.strafeDir = Math.random() < 0.5 ? -1 : 1;
    state.enemyAi.strafeTimer = 1.3 + Math.random() * 1.3;
  }

  const dx = player.x - enemy.x;
  const dy = player.y - enemy.y;
  const dist = Math.hypot(dx, dy) || 1;
  const angleToPlayer = Math.atan2(dy, dx);
  enemy.facingAngle = angleToPlayer;
  enemy.flipX = dx < 0;

  const pool = getOpponentMovePool(state);
  const isReady = (m: MoveDefinition) => (state.enemyAi.moveCooldowns[m.id] ?? 0) <= 0.01;
  const readyPool = pool.filter(isReady);

  let chosenMove =
    (state.enemyAi.activeMoveId
      ? readyPool.find((m) => m.id === state.enemyAi.activeMoveId)
      : undefined) ?? null;

  if (!chosenMove && readyPool.length > 0) {
    chosenMove = chooseNextEnemyMove(readyPool, dist);
    state.enemyAi.activeMoveId = chosenMove?.id ?? null;
  }

  // Se todos os golpes do inimigo estiverem em recarga, usa o que recarrega mais rápido apenas para posicionamento
  const movementMove =
    chosenMove ??
    pool.reduce<MoveDefinition | null>((best, m) => {
      if (!best) return m;
      return (state.enemyAi.moveCooldowns[m.id] ?? 0) < (state.enemyAi.moveCooldowns[best.id] ?? 0)
        ? m
        : best;
    }, null);

  const rangeSpec = movementMove ? getMoveRangeSpec(movementMove) : null;

  // Movimento orientado pelo alcance do próximo golpe escolhido:
  // - Físico (MELEE): avança até o alcance curto antes de golpear
  // - Especial (RANGED): mantém distância confortável (240–340px)
  // - Onda de Status (WAVE): aproxima até ~170px
  let moveX = 0;
  let moveY = 0;

  if (rangeSpec?.kind === 'MELEE') {
    const targetDist = Math.max(46, rangeSpec.range - 14);
    if (dist > targetDist) {
      moveX = dx / dist;
      moveY = dy / dist;
    } else {
      moveX = (-dy / dist) * state.enemyAi.strafeDir * 0.65;
      moveY = (dx / dist) * state.enemyAi.strafeDir * 0.65;
    }
  } else if (rangeSpec?.kind === 'WAVE') {
    const targetDist = Math.max(90, rangeSpec.range - 35);
    if (dist > targetDist) {
      moveX = dx / dist;
      moveY = dy / dist;
    } else {
      moveX = (-dy / dist) * state.enemyAi.strafeDir;
      moveY = (dx / dist) * state.enemyAi.strafeDir;
    }
  } else {
    const preferredDist = 290;
    if (dist > preferredDist + 55) {
      moveX = dx / dist;
      moveY = dy / dist;
    } else if (dist < 175) {
      moveX = -dx / dist;
      moveY = -dy / dist;
    } else {
      moveX = (-dy / dist) * state.enemyAi.strafeDir;
      moveY = (dx / dist) * state.enemyAi.strafeDir;
    }
  }

  // Repulsão suave de obstáculos para contornar pedras e árvores
  const obstacles = state.obstacles;
  for (let i = 0; i < obstacles.length; i++) {
    const obs = obstacles[i];
    const odx = enemy.x - obs.x;
    const ody = enemy.y - obs.y;
    const avoidRange = obs.radius + enemy.radius + 44;
    const oDistSq = odx * odx + ody * ody;
    if (oDistSq < avoidRange * avoidRange) {
      const oDist = Math.sqrt(oDistSq) || 1;
      const weight = ((avoidRange - oDist) / avoidRange) * 2.1;
      moveX += (odx / oDist) * weight;
      moveY += (ody / oDist) * weight;
    }
  }

  const mLen = Math.hypot(moveX, moveY) || 1;
  const slowFactor = enemy.slowTimer > 0 ? 0.55 : 1;
  const aiSpeed = enemy.moveSpeed * (rangeSpec?.kind === 'MELEE' ? 0.92 : 0.84) * slowFactor;
  enemy.vx = (moveX / mLen) * aiSpeed;
  enemy.vy = (moveY / mLen) * aiSpeed;

  if (!chosenMove || !rangeSpec || state.enemyAi.basicCd > 0 || !isReady(chosenMove)) return;

  const canSeePlayer = hasLineOfSight(enemy.x, enemy.y, player.x, player.y, state.obstacles);
  const palette = getTypePalette(chosenMove.type);
  const moveCooldown = getMoveCooldown(chosenMove);

  // 1. Ataque Físico (MELEE): exige proximidade curta antes de disparar o cone frontal
  if (rangeSpec.kind === 'MELEE') {
    const engageRange = rangeSpec.range + player.radius + (rangeSpec.lungeImpulse > 0 ? 28 : 4);
    if (dist > engageRange) return;

    if (rangeSpec.lungeImpulse > 0) {
      enemy.knockVx += Math.cos(angleToPlayer) * (rangeSpec.lungeImpulse * 0.65);
      enemy.knockVy += Math.sin(angleToPlayer) * (rangeSpec.lungeImpulse * 0.65);
    }

    const hit = computeActionDamageResult({
      attacker: enemy,
      defender: player,
      power: chosenMove.power,
      category: 'PHYSICAL',
      attackType: chosenMove.type,
    });

    state.telegraphs.push({
      id: state.nextEntityId++,
      owner: 'OPPONENT',
      kind: 'CONE',
      x: enemy.x,
      y: enemy.y,
      angle: angleToPlayer,
      radius: rangeSpec.range,
      spread: rangeSpec.spread,
      elapsed: 0,
      duration: 0.38,
      moveName: chosenMove.name,
      damage: hit.damage,
      typeMultiplier: hit.typeMultiplier,
      knockback: chosenMove.power >= 70 ? 240 : 150,
      color: palette.accent,
    });

    cb.announceMove(`${enemy.pokemon.nickname.toUpperCase()}: ${chosenMove.name.toUpperCase()}`);
    state.enemyAi.moveCooldowns[chosenMove.id] = moveCooldown;
    state.enemyAi.basicCd = 0.75;
    state.enemyAi.activeMoveId = null;
    return;
  }

  // 2. Ataque Especial (RANGED): pode atacar de longe na direção do alvo com linha de visão
  if (rangeSpec.kind === 'RANGED') {
    if (!canSeePlayer || dist > rangeSpec.range) return;

    const hit = computeActionDamageResult({
      attacker: enemy,
      defender: player,
      power: chosenMove.power,
      category: 'SPECIAL',
      attackType: chosenMove.type,
    });
    const speed = chosenMove.power >= 80 ? 440 : 510;
    const life = Math.max(0.55, rangeSpec.range / speed);

    cb.spawnProjectile({
      owner: 'OPPONENT',
      x: enemy.x + Math.cos(angleToPlayer) * (enemy.radius + 10),
      y: enemy.y + Math.sin(angleToPlayer) * (enemy.radius + 10),
      angle: angleToPlayer,
      speed,
      radius: chosenMove.power >= 80 ? 11 : 8,
      damage: hit.damage,
      typeMultiplier: hit.typeMultiplier,
      color: palette.accent,
      glowColor: palette.accent,
      knockback: chosenMove.power >= 80 ? 220 : 140,
      life,
    });

    cb.announceMove(`${enemy.pokemon.nickname.toUpperCase()}: ${chosenMove.name.toUpperCase()}`);
    state.enemyAi.moveCooldowns[chosenMove.id] = moveCooldown;
    state.enemyAi.basicCd = 0.75;
    state.enemyAi.activeMoveId = null;
    return;
  }

  // 3. Ataque de Status (SELF ou WAVE)
  if (rangeSpec.kind === 'SELF') {
    if (chosenMove.effect?.kind === 'HEAL') {
      const healAmt = Math.max(1, Math.round(enemy.maxHp * (chosenMove.effect.healPct ?? 0.35)));
      enemy.hp = Math.min(enemy.maxHp, enemy.hp + healAmt);
      enemy.trailHp = Math.max(enemy.trailHp, enemy.hp);
      state.opponentTeamHp.set(enemy.pokemon.id, Math.round(enemy.hp));
    }
    state.areaEffects.push({
      id: state.nextEntityId++,
      owner: 'OPPONENT',
      kind: 'RING',
      x: enemy.x,
      y: enemy.y,
      angle: 0,
      radius: 64,
      spread: Math.PI * 2,
      color: palette.accent,
      life: 0.35,
      maxLife: 0.35,
    });
    cb.announceMove(`${enemy.pokemon.nickname.toUpperCase()}: ${chosenMove.name.toUpperCase()}`);
    state.enemyAi.moveCooldowns[chosenMove.id] = moveCooldown;
    state.enemyAi.basicCd = 0.75;
    state.enemyAi.activeMoveId = null;
    return;
  }

  // WAVE direcional média
  if (dist <= rangeSpec.range) {
    state.telegraphs.push({
      id: state.nextEntityId++,
      owner: 'OPPONENT',
      kind: 'CONE',
      x: enemy.x,
      y: enemy.y,
      angle: angleToPlayer,
      radius: rangeSpec.range,
      spread: rangeSpec.spread,
      elapsed: 0,
      duration: 0.45,
      moveName: chosenMove.name,
      damage: Math.max(2, Math.round(player.maxHp * 0.06)),
      typeMultiplier: 1,
      knockback: 110,
      color: palette.accent,
    });
    cb.announceMove(`${enemy.pokemon.nickname.toUpperCase()}: ${chosenMove.name.toUpperCase()}`);
    state.enemyAi.moveCooldowns[chosenMove.id] = moveCooldown;
    state.enemyAi.basicCd = 0.75;
    state.enemyAi.activeMoveId = null;
  }
}
