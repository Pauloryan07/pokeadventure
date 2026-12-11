import {
  computeActionDamageResult,
  computeAttackSpeedFactor,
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

/**
 * Atualiza a IA do Pokémon inimigo em tempo real:
 * - Persegue ou mantém distância tática
 * - Contorna obstáculos (steering)
 * - Dispara ataques básicos quando tem linha de visão
 * - Executa golpes fortes com telegraph (aviso visual no chão antes do impacto)
 */
export function updateEnemyAi(state: ArenaState, dt: number, cb: AiCallbacks): void {
  const enemy = state.opponent;
  const player = state.player;
  if (enemy.hp <= 0 || player.hp <= 0 || state.status !== 'ONGOING') return;

  state.enemyAi.basicCd = Math.max(0, state.enemyAi.basicCd - dt);
  state.enemyAi.heavyCd = Math.max(0, state.enemyAi.heavyCd - dt);
  state.enemyAi.strafeTimer -= dt;
  if (state.enemyAi.strafeTimer <= 0) {
    state.enemyAi.strafeDir = Math.random() < 0.5 ? -1 : 1;
    state.enemyAi.strafeTimer = 1.4 + Math.random() * 1.4;
  }

  const dx = player.x - enemy.x;
  const dy = player.y - enemy.y;
  const dist = Math.hypot(dx, dy) || 1;
  const angleToPlayer = Math.atan2(dy, dx);
  enemy.facingAngle = angleToPlayer;
  enemy.flipX = dx < 0;
  if (Math.abs(dx) >= Math.abs(dy)) {
    enemy.facingDir = dx >= 0 ? 'right' : 'left';
  } else {
    enemy.facingDir = dy >= 0 ? 'down' : 'up';
  }

  // Vetor desejado: aproxima se longe, orbita na média distância, recua um pouco se colado
  let moveX = 0;
  let moveY = 0;
  const preferredDist = 240;

  if (dist > preferredDist + 50) {
    moveX = dx / dist;
    moveY = dy / dist;
  } else if (dist < 135) {
    moveX = -dx / dist;
    moveY = -dy / dist;
  } else {
    moveX = (-dy / dist) * state.enemyAi.strafeDir;
    moveY = (dx / dist) * state.enemyAi.strafeDir;
  }

  // Repulsão suave de obstáculos para contornar pedras e árvores (evita sqrt fora do raio)
  const obstacles = state.obstacles;
  for (let i = 0; i < obstacles.length; i++) {
    const obs = obstacles[i];
    const odx = enemy.x - obs.x;
    const ody = enemy.y - obs.y;
    const avoidRange = obs.radius + enemy.radius + 46;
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
  const aiSpeed = enemy.moveSpeed * 0.82 * slowFactor;
  const targetVx = (moveX / mLen) * aiSpeed;
  const targetVy = (moveY / mLen) * aiSpeed;
  const smooth = 1 - Math.exp(-10 * dt);
  enemy.vx += (targetVx - enemy.vx) * smooth;
  enemy.vy += (targetVy - enemy.vy) * smooth;

  const canSeePlayer = hasLineOfSight(enemy.x, enemy.y, player.x, player.y, state.obstacles);
  const atkSpeed = computeAttackSpeedFactor(enemy.pokemon.speed);

  // Ataque básico físico direcional quando há linha de visão (usa o tipo primário do inimigo)
  if (state.enemyAi.basicCd <= 0 && canSeePlayer && dist < 560) {
    const basicHit = computeActionDamageResult({
      attacker: enemy,
      defender: player,
      power: 26,
      category: 'PHYSICAL',
      attackType: enemy.pokemon.species.type_primary,
    });
    cb.spawnProjectile({
      owner: 'OPPONENT',
      x: enemy.x + Math.cos(angleToPlayer) * (enemy.radius + 8),
      y: enemy.y + Math.sin(angleToPlayer) * (enemy.radius + 8),
      angle: angleToPlayer,
      speed: 440,
      radius: 7,
      damage: basicHit.damage,
      typeMultiplier: basicHit.typeMultiplier,
      color: '#fb7185',
      glowColor: '#f43f5e',
      knockback: 140,
      life: 1.5,
    });
    cb.announceMove('DISPARO SELVAGEM');
    state.enemyAi.basicCd = (1.45 + Math.random() * 0.65) / atkSpeed;
  }

  // Ataque forte com Telegraph (Cone = Físico, Círculo = Especial)
  if (state.enemyAi.heavyCd <= 0 && dist < 440) {
    const useCone = dist < 240;
    const heavyType =
      !useCone && enemy.pokemon.species.type_secondary
        ? enemy.pokemon.species.type_secondary
        : enemy.pokemon.species.type_primary;
    const heavyHit = computeActionDamageResult({
      attacker: enemy,
      defender: player,
      power: 44,
      category: useCone ? 'PHYSICAL' : 'SPECIAL',
      attackType: heavyType,
    });
    const moveName = useCone ? 'INVESTIDA BRUTAL' : 'IMPACTO SISMICO';

    state.telegraphs.push({
      id: state.nextEntityId++,
      owner: 'OPPONENT',
      kind: useCone ? 'CONE' : 'CIRCLE',
      x: useCone ? enemy.x : player.x,
      y: useCone ? enemy.y : player.y,
      angle: angleToPlayer,
      radius: useCone ? 175 : 86,
      spread: Math.PI * 0.52,
      elapsed: 0,
      duration: 0.75,
      moveName,
      damage: heavyHit.damage,
      typeMultiplier: heavyHit.typeMultiplier,
      knockback: 260,
      color: '#ef4444',
    });

    cb.announceMove(moveName);
    state.enemyAi.heavyCd = (4.2 + Math.random() * 1.4) / atkSpeed;
  }
}
