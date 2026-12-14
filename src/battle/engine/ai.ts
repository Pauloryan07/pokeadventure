import { getMoveById, getMoveCooldown, getMoveRangeSpec, MoveDefinition } from '../movesData';
import { buildOpponentMoves } from '../movesStore';
import { getTypeMultiplier, getTypePalette } from '../typeEffectiveness';
import { PlayerPokemon } from '../types';
import {
  computeActionDamageResult,
  hasLineOfSight,
} from './physics';
import {
  ArenaState,
  EnemyAiConfig,
  EnemyAiRuntimeState,
  FacingDir,
  Fighter,
} from './types';

/**
 * Parâmetros configuráveis da IA dos Pokémons inimigos e do Treinador rival.
 * Ajuste aqui velocidade/duração/cooldown do dash, tempos de ataque e critérios de troca.
 */
export const DEFAULT_ENEMY_AI_CONFIG: EnemyAiConfig = {
  // 1. Sistema de Cooldown de Ataque (segundos)
  attackCooldownMin: 1.8,
  attackCooldownMax: 2.7,
  initialAttackDelay: 0.9,

  // Wind-up claro e janela de recuperação do estado ATTACKING
  meleeWindupDuration: 0.40,
  rangedWindupDuration: 0.38,
  statusWindupDuration: 0.42,
  attackRecoveryDuration: 0.22,
  postAttackIdleDuration: 0.45,

  // 2. Mecânica de Dash (cooldown funciona apenas internamente, sem barra visual)
  dashSpeed: 430,
  dashDuration: 0.22,
  dashCooldown: 4.2,
  dashMinRange: 145,
  dashMaxRange: 340,
  dashAfterimageInterval: 0.036,

  // 3. Sistema de Troca de Pokémons do Treinador Inimigo
  switchCooldown: 8.0,
  switchLowHpThreshold: 0.28,
  switchEvalInterval: 0.55,

  // 4. Esquiva reativa justa (tempo de reação realista + cooldown + margem de erro)
  evadeReactionMin: 0.18,
  evadeReactionMax: 0.28,
  evadeCooldown: 2.8,
  evadeErrorAngle: 0.42,
  evadeDashChance: 0.72,
};

export function createEnemyAiState(
  overrides?: Partial<EnemyAiConfig>
): EnemyAiRuntimeState {
  const config: EnemyAiConfig = {
    ...DEFAULT_ENEMY_AI_CONFIG,
    ...overrides,
  };

  return {
    state: 'CHASE',
    stateTimer: 0,
    stateDuration: 0,
    attackCooldown: config.initialAttackDelay,
    dashCooldown: 0,
    dashAfterimageAccum: 0,
    switchCooldown: 0,
    switchEvalTimer: 0.85,
    attackWindupTimer: 0,
    attackWindupDuration: 0,
    telegraphShape: 'NONE',
    telegraphRadius: 0,
    telegraphSpread: 0,
    telegraphColor: '#fb7185',
    lockedAngle: Math.PI,
    lockedTargetX: 0,
    lockedTargetY: 0,
    pendingMoveId: null,
    attackExecuted: false,
    dashTowardPlayer: true,
    strafeDir: Math.random() < 0.5 ? -1 : 1,
    strafeTimer: 1.3 + Math.random() * 1.1,
    weavePhase: Math.random() * Math.PI * 2,
    evadeCooldown: 0.6,
    evadeReactionTimer: 0,
    evadeThreatAngle: 0,
    evadeTriggerDir: 1,
    evadeThreatKind: 'NONE',
    evadeSidestepTimer: 0,
    evadeSidestepAngle: 0,
    activeMoveId: null,
    moveCooldowns: {},
    config,
  };
}

export type TrainerSwitchReason = 'TYPE_DISADVANTAGE' | 'LOW_HP';

export interface AiCallbacks {
  spawnProjectile: (opts: {
    owner: 'OPPONENT';
    move: MoveDefinition;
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
    slowDuration: number;
    life: number;
    heavy: boolean;
  }) => void;
  executeConeAttack: (opts: {
    move: MoveDefinition;
    x: number;
    y: number;
    angle: number;
    radius: number;
    spread: number;
    damage: number;
    typeMultiplier: number;
    knockback: number;
    slowDuration: number;
    heavy: boolean;
    color: string;
  }) => void;
  onSelfMove: (opts: {
    move: MoveDefinition;
    x: number;
    y: number;
    color: string;
    healedAmount: number;
    label: string;
  }) => void;
  onDashStart: (opts: {
    x: number;
    y: number;
    angle: number;
    color: string;
  }) => void;
  onAttackWindup?: (move: MoveDefinition, angle: number) => void;
  onAttackStart: (angle: number, recoil: number) => void;
  requestSwitch: (targetPokemonId: number, reason: TrainerSwitchReason) => void;
  announceMove: (moveName: string) => void;
}

interface MatchupEvaluation {
  pokemon: PlayerPokemon;
  hp: number;
  maxHp: number;
  hpPct: number;
  /** Melhor multiplicador ofensivo STAB deste Pokémon contra o Pokémon ativo do jogador. */
  offenseMult: number;
  /** Pior multiplicador defensivo recebido pelos tipos STAB do Pokémon ativo do jogador. */
  damageTakenMult: number;
  /** Pontuação líquida de tipo: log2(offenseMult) - log2(damageTakenMult). Quanto maior, melhor. */
  typeScore: number;
}

function randomRange(min: number, max: number): number {
  if (max <= min) return min;
  return min + Math.random() * (max - min);
}

function angleToFacingDir(angle: number): FacingDir {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  if (Math.abs(cos) >= Math.abs(sin)) {
    return cos >= 0 ? 'right' : 'left';
  }
  return sin >= 0 ? 'down' : 'up';
}

function updateFacingFromAngle(enemy: Fighter, angle: number): void {
  enemy.facingAngle = angle;
  enemy.facingDir = angleToFacingDir(angle);
  enemy.flipX = Math.cos(angle) < 0;
}

function getSpeciesTypes(pokemon: PlayerPokemon): string[] {
  const list: string[] = [];
  if (pokemon.species.type_primary) list.push(pokemon.species.type_primary);
  if (pokemon.species.type_secondary) list.push(pokemon.species.type_secondary);
  return list.length > 0 ? list : ['Normal'];
}

function evaluateMatchup(
  candidate: PlayerPokemon,
  candidateHp: number,
  playerPokemon: PlayerPokemon
): MatchupEvaluation {
  const candTypes = getSpeciesTypes(candidate);
  const playerTypes = getSpeciesTypes(playerPokemon);

  let offenseMult = 0;
  for (const ct of candTypes) {
    const mult = getTypeMultiplier(ct, playerTypes);
    if (mult > offenseMult) offenseMult = mult;
  }
  if (offenseMult <= 0) offenseMult = 1;

  let damageTakenMult = 0;
  for (const pt of playerTypes) {
    const mult = getTypeMultiplier(pt, candTypes);
    if (mult > damageTakenMult) damageTakenMult = mult;
  }
  if (damageTakenMult <= 0) damageTakenMult = 1;

  const maxHp = Math.max(1, candidate.max_hp);
  const safeHp = Math.max(0, Math.min(maxHp, candidateHp));
  const typeScore = Math.log2(Math.max(0.25, offenseMult)) - Math.log2(Math.max(0.25, damageTakenMult));

  return {
    pokemon: candidate,
    hp: safeHp,
    maxHp,
    hpPct: safeHp / maxHp,
    offenseMult,
    damageTakenMult,
    typeScore,
  };
}

function getAliveReserveEvaluations(
  state: ArenaState,
  excludePokemonId: number
): MatchupEvaluation[] {
  const list: MatchupEvaluation[] = [];
  for (const member of state.opponentTeam) {
    if (member.id === excludePokemonId) continue;
    const savedHp = state.opponentTeamHp.get(member.id) ?? member.current_hp;
    if (savedHp <= 0) continue;
    list.push(evaluateMatchup(member, savedHp, state.player.pokemon));
  }
  return list;
}

/**
 * Escolhe o melhor Pokémon reserva vivo após o Pokémon ativo do treinador desmaiar
 * (ignora cooldown de troca, priorizando melhor relação de tipo e maior HP).
 */
export function chooseBestOpponentReplacement(
  state: ArenaState,
  faintedPokemonId: number
): PlayerPokemon | null {
  const reserves = getAliveReserveEvaluations(state, faintedPokemonId);
  if (reserves.length === 0) return null;

  reserves.sort((a, b) => {
    const scoreA = a.typeScore * 2.2 + a.hpPct;
    const scoreB = b.typeScore * 2.2 + b.hpPct;
    return scoreB - scoreA;
  });

  return reserves[0].pokemon;
}

/**
 * Avalia se o Treinador Inimigo deve trocar voluntariamente de Pokémon:
 * a) Desvantagem de tipo (toma >= 2x ou causa <= 0.5x) -> busca reserva com vantagem ofensiva (>= 2x) ou defensiva (<= 0.5x).
 * b) HP baixo (<= switchLowHpThreshold) -> busca reserva com mais HP, priorizando melhor relação de tipo.
 * c) Proteção contra loop: nunca troca se o reserva estiver em situação pior (HP menor ou tipo pior).
 */
function evaluateTrainerSwitchDecision(
  state: ArenaState
): { target: PlayerPokemon; reason: TrainerSwitchReason } | null {
  if (state.opponentType !== 'TRAINER') return null;
  if (state.opponentSwitchAnim) return null;

  const enemy = state.opponent;
  const ai = state.enemyAi;
  if (enemy.hp <= 0 || ai.switchCooldown > 0) return null;

  const reserves = getAliveReserveEvaluations(state, enemy.pokemon.id);
  if (reserves.length === 0) return null;

  const current = evaluateMatchup(enemy.pokemon, enemy.hp, state.player.pokemon);
  const lowHpLimit = ai.config.switchLowHpThreshold;
  const hasTypeDisadvantage = current.damageTakenMult >= 2.0 || current.offenseMult <= 0.5;
  const isLowHp = current.hpPct <= lowHpLimit;

  // Critério (a): Desvantagem de Tipo
  if (hasTypeDisadvantage) {
    const typeCounters = reserves.filter((cand) => {
      const hasAdvantage = cand.offenseMult >= 2.0 || cand.damageTakenMult <= 0.5;
      if (!hasAdvantage) return false;

      // Proteção contra loop (c): exige saldo de tipo estritamente melhor e HP saudável/superior
      if (cand.typeScore <= current.typeScore) return false;
      const acceptableHp = cand.hpPct > lowHpLimit || cand.hpPct > current.hpPct + 0.12;
      return acceptableHp;
    });

    if (typeCounters.length > 0) {
      typeCounters.sort((a, b) => {
        const scoreA = a.typeScore * 2.5 + a.hpPct;
        const scoreB = b.typeScore * 2.5 + b.hpPct;
        return scoreB - scoreA;
      });
      return { target: typeCounters[0].pokemon, reason: 'TYPE_DISADVANTAGE' };
    }
  }

  // Critério (b): HP Baixo
  if (isLowHp) {
    const healthierCandidates = reserves.filter((cand) => {
      // Exige reserva com HP claramente maior que o atual
      const hasMoreHp = cand.hp > current.hp && cand.hpPct > current.hpPct + 0.12;
      if (!hasMoreHp) return false;

      // Proteção contra loop (c): nunca entra em desvantagem de tipo pior que a atual
      if (cand.typeScore < current.typeScore) return false;
      return true;
    });

    if (healthierCandidates.length > 0) {
      healthierCandidates.sort((a, b) => {
        const scoreA = a.typeScore * 2.0 + a.hpPct;
        const scoreB = b.typeScore * 2.0 + b.hpPct;
        return scoreB - scoreA;
      });
      return { target: healthierCandidates[0].pokemon, reason: 'LOW_HP' };
    }
  }

  return null;
}

const opponentMovePoolCache = new Map<string, MoveDefinition[]>();

function getOpponentMovePool(state: ArenaState): MoveDefinition[] {
  const p = state.opponent.pokemon;
  const key = `${p.id}:${p.species.pokedex_number}:${p.level}`;
  const cached = opponentMovePoolCache.get(key);
  if (cached) return cached;

  const slots = buildOpponentMoves(p);
  const defs = slots
    .map((s) => getMoveById(s.moveId))
    .filter((m): m is MoveDefinition => Boolean(m));
  if (defs.length === 0) {
    const fallback = getMoveById('tackle');
    if (fallback) defs.push(fallback);
  }
  if (opponentMovePoolCache.size > 48) {
    const firstKey = opponentMovePoolCache.keys().next().value;
    if (firstKey !== undefined) opponentMovePoolCache.delete(firstKey);
  }
  opponentMovePoolCache.set(key, defs);
  return defs;
}

type EnemyStyle = 'MELEE' | 'RANGED' | 'WAVE';

function resolveEnemyCombatStyle(
  enemy: Fighter,
  pool: MoveDefinition[],
  activeKind: 'MELEE' | 'RANGED' | 'WAVE' | 'SELF' | null
): EnemyStyle {
  if (activeKind === 'MELEE' || activeKind === 'RANGED' || activeKind === 'WAVE') {
    return activeKind;
  }
  let physicalWeight = 0;
  let specialWeight = 0;
  for (let i = 0; i < pool.length; i++) {
    const m = pool[i];
    if (m.category === 'physical') physicalWeight += 1;
    else if (m.category === 'special') specialWeight += 1;
  }
  const atk = enemy.pokemon.attack;
  const spAtk = enemy.pokemon.sp_attack ?? enemy.pokemon.attack;
  if (specialWeight > physicalWeight || (specialWeight === physicalWeight && spAtk > atk * 1.12)) {
    return 'RANGED';
  }
  return 'MELEE';
}

function isMoveUsableNow(move: MoveDefinition, enemy: Fighter): boolean {
  if (move.category === 'status' && move.effect?.kind === 'HEAL') {
    return enemy.hp / Math.max(1, enemy.maxHp) <= 0.72;
  }
  return true;
}

function chooseNextEnemyMove(
  pool: MoveDefinition[],
  dist: number,
  enemy: Fighter,
  canSeePlayer: boolean
): MoveDefinition | null {
  const usable = pool.filter((m) => isMoveUsableNow(m, enemy));
  const effectivePool = usable.length > 0 ? usable : pool;
  if (effectivePool.length === 0) return null;

  const damaging = effectivePool.filter((m) => m.power > 0);
  const candidates = damaging.length > 0 && Math.random() < 0.85 ? damaging : effectivePool;

  const weighted = candidates.map((m) => {
    let w = m.power > 0 ? 1.0 : 0.35;
    if (m.category === 'physical' && dist < 210) w *= 1.45;
    if (m.category === 'special' && dist >= 190 && canSeePlayer) w *= 1.45;
    if (m.category === 'special' && !canSeePlayer) w *= 0.6;
    if (m.effect?.kind === 'HEAL' && enemy.hp / Math.max(1, enemy.maxHp) <= 0.45) {
      w *= 2.2;
    }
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

function clearAttackTelegraphVisual(ai: EnemyAiRuntimeState): void {
  ai.telegraphShape = 'NONE';
  ai.telegraphRadius = 0;
  ai.telegraphSpread = 0;
  ai.attackWindupTimer = 0;
  ai.attackWindupDuration = 0;
}

function enterChaseState(ai: EnemyAiRuntimeState): void {
  clearAttackTelegraphVisual(ai);
  ai.state = 'CHASE';
  ai.stateTimer = 0;
  ai.stateDuration = 0;
  ai.pendingMoveId = null;
  ai.attackExecuted = false;
}

function enterCooldownState(
  ai: EnemyAiRuntimeState,
  enemy: Fighter,
  idleDuration: number,
  resetAttackCooldown: boolean
): void {
  clearAttackTelegraphVisual(ai);
  enemy.dashTimer = 0;

  if (resetAttackCooldown) {
    ai.attackCooldown = randomRange(ai.config.attackCooldownMin, ai.config.attackCooldownMax);
  }

  const clampedIdle = Math.max(0.14, idleDuration);
  ai.state = 'COOLDOWN';
  ai.stateTimer = clampedIdle;
  ai.stateDuration = clampedIdle;
  ai.pendingMoveId = null;
  ai.attackExecuted = false;
}

/**
 * Coloca a IA no estado SWITCHING enquanto ocorre a animação de recolhimento/Pokébola.
 */
export function enterEnemySwitchingState(
  ai: EnemyAiRuntimeState,
  enemy: Fighter,
  applySwitchCooldown: boolean
): void {
  clearAttackTelegraphVisual(ai);
  enemy.dashTimer = 0;
  enemy.vx = 0;
  enemy.vy = 0;
  enemy.knockVx = 0;
  enemy.knockVy = 0;

  if (applySwitchCooldown) {
    ai.switchCooldown = ai.config.switchCooldown;
  }

  ai.state = 'SWITCHING';
  ai.stateTimer = 0;
  ai.stateDuration = 0;
  ai.pendingMoveId = null;
  ai.activeMoveId = null;
  ai.attackExecuted = false;
}

/**
 * Finaliza a troca de Pokémon do treinador inimigo preservando o switchCooldown ativo.
 */
export function finishEnemySwitchingState(ai: EnemyAiRuntimeState): void {
  clearAttackTelegraphVisual(ai);
  ai.state = 'CHASE';
  ai.stateTimer = 0;
  ai.stateDuration = 0;
  ai.attackCooldown = Math.max(0.85, ai.config.initialAttackDelay * 0.85);
  ai.dashCooldown = Math.max(ai.dashCooldown, 1.2);
  ai.switchEvalTimer = ai.config.switchEvalInterval;
  ai.pendingMoveId = null;
  ai.activeMoveId = null;
  ai.moveCooldowns = {};
  ai.evadeCooldown = 0.7;
  ai.evadeReactionTimer = 0;
  ai.evadeSidestepTimer = 0;
  ai.evadeThreatKind = 'NONE';
  ai.attackExecuted = false;
}

function isDashPathClear(
  state: ArenaState,
  fromX: number,
  fromY: number,
  angle: number,
  distance: number
): boolean {
  const destX = fromX + Math.cos(angle) * distance;
  const destY = fromY + Math.sin(angle) * distance;
  const margin = state.opponent.radius + 14;
  if (
    destX < state.bounds.left + margin ||
    destX > state.bounds.right - margin ||
    destY < state.bounds.top + margin ||
    destY > state.bounds.bottom - margin
  ) {
    return false;
  }
  return hasLineOfSight(fromX, fromY, destX, destY, state.obstacles);
}

function chooseDashAngle(
  state: ArenaState,
  ai: EnemyAiRuntimeState,
  rangeKind: 'MELEE' | 'RANGED' | 'WAVE' | 'SELF' | null,
  dist: number,
  angleToPlayer: number,
  canSeePlayer: boolean
): { angle: number; towardPlayer: boolean } | null {
  const enemy = state.opponent;
  const dashDist = ai.config.dashSpeed * ai.config.dashDuration;

  // Pokémons de ataque à distância podem usar o dash para se reposicionar quando pressionados de perto
  if (rangeKind === 'RANGED' && dist < 215) {
    const candidates = [
      angleToPlayer + Math.PI + ai.strafeDir * 0.65,
      angleToPlayer + Math.PI - ai.strafeDir * 0.65,
      angleToPlayer + ai.strafeDir * (Math.PI * 0.55),
      angleToPlayer - ai.strafeDir * (Math.PI * 0.55),
    ];
    for (const candidateAngle of candidates) {
      if (isDashPathClear(state, enemy.x, enemy.y, candidateAngle, dashDist)) {
        return { angle: candidateAngle, towardPlayer: false };
      }
    }
  }

  // Avanço rápido direto na direção da posição atual do jogador
  if (canSeePlayer) {
    return { angle: angleToPlayer, towardPlayer: true };
  }

  return null;
}

function enterDashingState(
  ai: EnemyAiRuntimeState,
  enemy: Fighter,
  angle: number,
  towardPlayer: boolean,
  cb: AiCallbacks
): void {
  const cfg = ai.config;
  const dirX = Math.cos(angle);
  const dirY = Math.sin(angle);
  const dashColor = getTypePalette(enemy.pokemon.species.type_primary).accent;

  clearAttackTelegraphVisual(ai);

  // Zera vetores residuais para evitar qualquer conflito de velocidade durante o dash
  enemy.knockVx = 0;
  enemy.knockVy = 0;
  enemy.dashDirX = dirX;
  enemy.dashDirY = dirY;
  enemy.dashTimer = cfg.dashDuration;
  enemy.vx = dirX * cfg.dashSpeed;
  enemy.vy = dirY * cfg.dashSpeed;
  enemy.visualAngle = angle;
  updateFacingFromAngle(enemy, angle);

  ai.state = 'DASHING';
  ai.stateTimer = cfg.dashDuration;
  ai.stateDuration = cfg.dashDuration;
  ai.dashCooldown = cfg.dashCooldown; // Cooldown puramente interno (sem barra/indicador visual)
  ai.dashAfterimageAccum = 0;
  ai.dashTowardPlayer = towardPlayer;

  cb.onDashStart({
    x: enemy.x,
    y: enemy.y,
    angle,
    color: dashColor,
  });
}

function enterAttackingState(
  ai: EnemyAiRuntimeState,
  enemy: Fighter,
  player: Fighter,
  move: MoveDefinition,
  angleToPlayer: number,
  cb: AiCallbacks
): void {
  const cfg = ai.config;
  const rangeSpec = getMoveRangeSpec(move);
  const palette = getTypePalette(move.type);

  enemy.vx = 0;
  enemy.vy = 0;
  updateFacingFromAngle(enemy, angleToPlayer);

  let windup = cfg.meleeWindupDuration;
  let shape: EnemyAiRuntimeState['telegraphShape'] = 'CONE';
  let radius = rangeSpec.range;
  let spread = rangeSpec.spread;

  if (rangeSpec.kind === 'RANGED') {
    windup = cfg.rangedWindupDuration;
    shape = 'LINE';
    radius = rangeSpec.range;
    spread = 0;
  } else if (rangeSpec.kind === 'SELF') {
    windup = cfg.statusWindupDuration;
    shape = 'RING';
    radius = 56;
    spread = Math.PI * 2;
  } else if (rangeSpec.kind === 'WAVE') {
    windup = cfg.statusWindupDuration;
    shape = 'CONE';
    radius = rangeSpec.range;
    spread = rangeSpec.spread;
  }

  ai.state = 'ATTACKING';
  ai.attackWindupTimer = windup;
  ai.attackWindupDuration = windup;
  ai.stateTimer = cfg.attackRecoveryDuration;
  ai.stateDuration = cfg.attackRecoveryDuration;
  ai.telegraphShape = shape;
  ai.telegraphRadius = radius;
  ai.telegraphSpread = spread;
  ai.telegraphColor = palette.accent;
  ai.lockedAngle = angleToPlayer;
  ai.lockedTargetX = player.x;
  ai.lockedTargetY = player.y;
  ai.pendingMoveId = move.id;
  ai.attackExecuted = false;
  cb.onAttackWindup?.(move, angleToPlayer);
}

function executePendingAttack(
  state: ArenaState,
  ai: EnemyAiRuntimeState,
  cb: AiCallbacks
): void {
  if (ai.attackExecuted) return;
  ai.attackExecuted = true;

  const enemy = state.opponent;
  const player = state.player;
  const move = ai.pendingMoveId ? getMoveById(ai.pendingMoveId) : undefined;
  ai.pendingMoveId = null;
  ai.activeMoveId = null;
  clearAttackTelegraphVisual(ai);

  if (!move) return;

  const rangeSpec = getMoveRangeSpec(move);
  const palette = getTypePalette(move.type);
  const moveCooldown = getMoveCooldown(move);
  const angle = ai.lockedAngle;

  // Registra recarga individual do golpe imediatamente (evita qualquer loop)
  ai.moveCooldowns[move.id] = moveCooldown;
  cb.announceMove(`${enemy.pokemon.nickname.toUpperCase()}: ${move.name.toUpperCase()}`);

  const slowDuration =
    move.effect?.kind === 'STATUS' ||
    (move.effect?.kind === 'STAT_TARGET' && move.effect.stat === 'speed')
      ? 1.8
      : 0;

  // 1. Ataque Físico (MELEE)
  if (rangeSpec.kind === 'MELEE') {
    cb.onAttackStart(angle, 1.15);

    if (rangeSpec.lungeImpulse > 0) {
      enemy.knockVx += Math.cos(angle) * (rangeSpec.lungeImpulse * 0.45);
      enemy.knockVy += Math.sin(angle) * (rangeSpec.lungeImpulse * 0.45);
    }

    const hit = computeActionDamageResult({
      attacker: enemy,
      defender: player,
      power: move.power,
      category: 'PHYSICAL',
      attackType: move.type,
    });

    cb.executeConeAttack({
      move,
      x: enemy.x,
      y: enemy.y,
      angle,
      radius: rangeSpec.range,
      spread: rangeSpec.spread,
      damage: hit.damage,
      typeMultiplier: hit.typeMultiplier,
      knockback: move.power >= 70 ? 230 : 145,
      slowDuration,
      heavy: move.power >= 75,
      color: palette.accent,
    });
    return;
  }

  // 2. Ataque Especial (RANGED)
  if (rangeSpec.kind === 'RANGED') {
    cb.onAttackStart(angle, -0.75);

    const hit = computeActionDamageResult({
      attacker: enemy,
      defender: player,
      power: move.power,
      category: 'SPECIAL',
      attackType: move.type,
    });
    const isHeavy = move.power >= 80;
    const speed = isHeavy ? 440 : 510;
    const life = Math.max(0.55, rangeSpec.range / speed);

    cb.spawnProjectile({
      owner: 'OPPONENT',
      move,
      x: enemy.x + Math.cos(angle) * (enemy.radius + 10),
      y: enemy.y + Math.sin(angle) * (enemy.radius + 10),
      angle,
      speed,
      radius: isHeavy ? 11 : 8,
      damage: hit.damage,
      typeMultiplier: hit.typeMultiplier,
      color: palette.accent,
      glowColor: palette.accent,
      knockback: isHeavy ? 220 : 140,
      slowDuration,
      life,
      heavy: isHeavy,
    });
    return;
  }

  // 3. Golpe de Status no Próprio Usuário (SELF)
  if (rangeSpec.kind === 'SELF') {
    cb.onAttackStart(angle, 0.35);

    let healedAmount = 0;
    if (move.effect?.kind === 'HEAL') {
      const before = enemy.hp;
      const healAmt = Math.max(1, Math.round(enemy.maxHp * (move.effect.healPct ?? 0.35)));
      enemy.hp = Math.min(enemy.maxHp, enemy.hp + healAmt);
      enemy.trailHp = Math.max(enemy.trailHp, enemy.hp);
      state.opponentTeamHp.set(enemy.pokemon.id, Math.round(enemy.hp));
      healedAmount = Math.max(0, Math.round(enemy.hp - before));
    }

    cb.onSelfMove({
      move,
      x: enemy.x,
      y: enemy.y,
      color: palette.accent,
      healedAmount,
      label: healedAmount > 0 ? `+${healedAmount} HP` : move.name.toUpperCase(),
    });
    return;
  }

  // 4. Onda de Status direcional (WAVE)
  cb.onAttackStart(angle, 0.9);
  cb.executeConeAttack({
    move,
    x: enemy.x,
    y: enemy.y,
    angle,
    radius: rangeSpec.range,
    spread: rangeSpec.spread,
    damage: Math.max(2, Math.round(player.maxHp * 0.06)),
    typeMultiplier: 1,
    knockback: 115,
    slowDuration: slowDuration > 0 ? slowDuration : 1.4,
    heavy: false,
    color: palette.accent,
  });
}

function tryTriggerTrainerSwitch(
  state: ArenaState,
  ai: EnemyAiRuntimeState,
  dt: number,
  cb: AiCallbacks
): boolean {
  if (state.opponentType !== 'TRAINER' || ai.switchCooldown > 0 || state.opponentSwitchAnim) {
    return false;
  }

  ai.switchEvalTimer -= dt;
  if (ai.switchEvalTimer > 0) return false;
  ai.switchEvalTimer = ai.config.switchEvalInterval;

  const decision = evaluateTrainerSwitchDecision(state);
  if (!decision) return false;

  enterEnemySwitchingState(ai, state.opponent, true);
  cb.requestSwitch(decision.target.id, decision.reason);
  return true;
}

function applyTacticalMovement(
  state: ArenaState,
  ai: EnemyAiRuntimeState,
  enemy: Fighter,
  dx: number,
  dy: number,
  dist: number,
  style: EnemyStyle,
  targetRange: number,
  canSeePlayer: boolean,
  speedScale = 1.0
): void {
  const dirX = dx / dist;
  const dirY = dy / dist;
  const perpX = -dirY;
  const perpY = dirX;
  const weave = Math.sin(ai.weavePhase) * 0.24;

  let moveX = 0;
  let moveY = 0;

  if (ai.evadeSidestepTimer > 0) {
    moveX = Math.cos(ai.evadeSidestepAngle) * 1.15;
    moveY = Math.sin(ai.evadeSidestepAngle) * 1.15;
  } else if (style === 'MELEE') {
    const engageDist = Math.max(46, targetRange - 12);
    if (ai.attackCooldown > 0 && dist < engageDist + 52) {
      // Entre golpes corpo a corpo: orbita lateralmente mantendo pressão sem ficar colado ou parado
      const radialBias = dist < engageDist - 10 ? -0.35 : dist > engageDist + 24 ? 0.28 : 0;
      moveX = perpX * ai.strafeDir * 0.94 + dirX * radialBias;
      moveY = perpY * ai.strafeDir * 0.94 + dirY * radialBias;
    } else if (dist > engageDist + 16) {
      // Aproximação diagonal com leve desvio orgânico (nunca linha reta robótica)
      const lateralFactor = ai.strafeDir * 0.42 + weave;
      moveX = dirX * 0.9 + perpX * lateralFactor;
      moveY = dirY * 0.9 + perpY * lateralFactor;
    } else {
      moveX = perpX * ai.strafeDir * 0.85 + dirX * 0.35;
      moveY = perpY * ai.strafeDir * 0.85 + dirY * 0.35;
    }
  } else if (style === 'WAVE') {
    const idealDist = Math.max(96, targetRange - 36);
    if (dist < idealDist - 42) {
      moveX = -dirX * 0.72 + perpX * ai.strafeDir * 0.72;
      moveY = -dirY * 0.72 + perpY * ai.strafeDir * 0.72;
    } else if (dist > idealDist + 28) {
      moveX = dirX * 0.8 + perpX * ai.strafeDir * 0.55;
      moveY = dirY * 0.8 + perpY * ai.strafeDir * 0.55;
    } else {
      moveX = perpX * ai.strafeDir + dirX * weave * 0.5;
      moveY = perpY * ai.strafeDir + dirY * weave * 0.5;
    }
  } else {
    // RANGED / Especial: mantém distância média/longa, recua diagonalmente se o jogador colar demais
    const arenaMinSpan = Math.min(state.bounds.width, state.bounds.height);
    const minSafeDist = Math.min(200, arenaMinSpan * 0.38);
    const preferredDist = Math.min(295, arenaMinSpan * 0.56);

    if (!canSeePlayer && dist <= 460) {
      // Busca ângulo de visão contornando obstáculo
      moveX = dirX * 0.45 + perpX * ai.strafeDir * 0.95;
      moveY = dirY * 0.45 + perpY * ai.strafeDir * 0.95;
    } else if (dist < minSafeDist) {
      // Jogador colou demais: recua em diagonal (nunca reto para o canto)
      const urgency = Math.min(1.15, (minSafeDist - dist) / Math.max(60, minSafeDist) + 0.65);
      moveX = -dirX * urgency + perpX * ai.strafeDir * 0.78;
      moveY = -dirY * urgency + perpY * ai.strafeDir * 0.78;
    } else if (dist > preferredDist + 55) {
      moveX = dirX * 0.82 + perpX * (ai.strafeDir * 0.52 + weave * 0.4);
      moveY = dirY * 0.82 + perpY * (ai.strafeDir * 0.52 + weave * 0.4);
    } else {
      // Na faixa ideal: strafe contínuo com leve ajuste radial
      const radialErr = (dist - preferredDist) / 140;
      moveX = perpX * ai.strafeDir * 0.96 + dirX * radialErr * 0.42;
      moveY = perpY * ai.strafeDir * 0.96 + dirY * radialErr * 0.42;
    }
  }

  // Repulsão suave das bordas da arena (evita ficar preso em cantos ao recuar)
  const b = state.bounds;
  const wallMargin = 66;
  let nearWall = false;
  if (enemy.x < b.left + wallMargin) {
    moveX += ((b.left + wallMargin - enemy.x) / wallMargin) * 1.45;
    nearWall = true;
  } else if (enemy.x > b.right - wallMargin) {
    moveX -= ((enemy.x - (b.right - wallMargin)) / wallMargin) * 1.45;
    nearWall = true;
  }
  if (enemy.y < b.top + wallMargin) {
    moveY += ((b.top + wallMargin - enemy.y) / wallMargin) * 1.45;
    nearWall = true;
  } else if (enemy.y > b.bottom - wallMargin) {
    moveY -= ((enemy.y - (b.bottom - wallMargin)) / wallMargin) * 1.45;
    nearWall = true;
  }
  if (nearWall && style === 'RANGED' && dist < 210) {
    // Escapa tangencialmente ao longo da parede para não encurralar
    moveX += perpX * ai.strafeDir * 0.65;
    moveY += perpY * ai.strafeDir * 0.65;
  }

  // Repulsão + deslize tangencial suave para contornar obstáculos sem travar
  const obstacles = state.obstacles;
  for (let i = 0; i < obstacles.length; i++) {
    const obs = obstacles[i];
    const odx = enemy.x - obs.x;
    const ody = enemy.y - obs.y;
    const avoidRange = obs.radius + enemy.radius + 46;
    const oDistSq = odx * odx + ody * ody;
    if (oDistSq < avoidRange * avoidRange) {
      const oDist = Math.sqrt(oDistSq) || 1;
      const nx = odx / oDist;
      const ny = ody / oDist;
      const weight = ((avoidRange - oDist) / avoidRange) * 2.1;
      moveX += nx * weight + -ny * ai.strafeDir * weight * 0.55;
      moveY += ny * weight + nx * ai.strafeDir * weight * 0.55;
    }
  }

  const mLen = Math.hypot(moveX, moveY) || 1;
  const slowFactor = enemy.slowTimer > 0 ? 0.55 : 1;
  const baseFactor = style === 'MELEE' ? 0.94 : 0.87;
  const sidestepBoost = ai.evadeSidestepTimer > 0 ? 1.24 : 1.0;
  const aiSpeed = enemy.moveSpeed * baseFactor * slowFactor * speedScale * sidestepBoost;
  enemy.vx = (moveX / mLen) * aiSpeed;
  enemy.vy = (moveY / mLen) * aiSpeed;
}

function tryReactiveEvade(
  state: ArenaState,
  ai: EnemyAiRuntimeState,
  dt: number,
  dist: number,
  angleToPlayer: number,
  style: EnemyStyle,
  cb: AiCallbacks
): boolean {
  const enemy = state.opponent;
  const player = state.player;
  const cfg = ai.config;

  // Se já percebeu uma ameaça, aguarda o tempo de reação humano (180–280ms)
  if (ai.evadeReactionTimer > 0) {
    ai.evadeReactionTimer = Math.max(0, ai.evadeReactionTimer - dt);
    if (ai.evadeReactionTimer > 0) return false;

    if (ai.evadeCooldown > 0) {
      ai.evadeThreatKind = 'NONE';
      return false;
    }

    const baseAngle = ai.evadeThreatAngle + (Math.PI * 0.5) * ai.evadeTriggerDir;
    const backBias = style === 'RANGED' ? 0.28 * ai.evadeTriggerDir : 0;
    const errorOffset = randomRange(-cfg.evadeErrorAngle, cfg.evadeErrorAngle);
    const dodgeAngle = baseAngle + backBias + errorOffset;
    const dashDist = cfg.dashSpeed * cfg.dashDuration;

    ai.evadeThreatKind = 'NONE';

    if (ai.dashCooldown <= 0 && Math.random() < cfg.evadeDashChance) {
      const candidates = [dodgeAngle, baseAngle - errorOffset, dodgeAngle + Math.PI];
      for (let i = 0; i < candidates.length; i++) {
        if (isDashPathClear(state, enemy.x, enemy.y, candidates[i], dashDist)) {
          ai.evadeCooldown = cfg.evadeCooldown;
          enterDashingState(ai, enemy, candidates[i], false, cb);
          return true;
        }
      }
    }

    // Sem dash ou escolheu passo lateral: sidestep rápido porém previsível
    ai.strafeDir = ai.evadeTriggerDir;
    ai.evadeSidestepAngle = dodgeAngle;
    ai.evadeSidestepTimer = 0.34;
    ai.evadeCooldown = cfg.evadeCooldown * 0.78;
    return false;
  }

  if (ai.evadeCooldown > 0) return false;

  // 1. Detecta projétil do jogador em rota de colisão
  const projectiles = state.projectiles;
  for (let i = 0; i < projectiles.length; i++) {
    const proj = projectiles[i];
    if (proj.owner !== 'PLAYER') continue;
    const px = enemy.x - proj.x;
    const py = enemy.y - proj.y;
    const pDistSq = px * px + py * py;
    if (pDistSq > 265 * 265) continue;

    const pSpd = Math.hypot(proj.vx, proj.vy) || 1;
    const dirVx = proj.vx / pSpd;
    const dirVy = proj.vy / pSpd;
    const forwardDot = px * dirVx + py * dirVy;
    if (forwardDot <= 0) continue;

    const perpDist = Math.abs(px * -dirVy + py * dirVx);
    if (perpDist <= enemy.radius + proj.radius + 26) {
      const cross = dirVx * py - dirVy * px;
      const idealDir = cross >= 0 ? 1 : -1;
      // 18% de margem de erro na escolha do lado de esquiva
      ai.evadeTriggerDir = Math.random() < 0.18 ? -idealDir : idealDir;
      ai.evadeThreatAngle = Math.atan2(proj.vy, proj.vx);
      ai.evadeThreatKind = 'PROJECTILE';
      ai.evadeReactionTimer = randomRange(cfg.evadeReactionMin, cfg.evadeReactionMax);
      return false;
    }
  }

  // 2. Detecta aproximação rápida / dash do jogador
  if (dist < 175) {
    const pVx = player.vx + player.knockVx;
    const pVy = player.vy + player.knockVy;
    const pSpeed = Math.hypot(pVx, pVy);
    const isFastApproach = player.dashTimer > 0 || pSpeed > player.moveSpeed * 1.18;
    if (isFastApproach && pSpeed > 24) {
      const towardDot = ((enemy.x - player.x) * pVx + (enemy.y - player.y) * pVy) / (dist * pSpeed);
      if (towardDot > 0.48) {
        const idealDir = Math.random() < 0.5 ? 1 : -1;
        ai.evadeTriggerDir = idealDir;
        ai.evadeThreatAngle = angleToPlayer + Math.PI;
        ai.evadeThreatKind = 'RUSH';
        ai.evadeReactionTimer = randomRange(cfg.evadeReactionMin, cfg.evadeReactionMax);
      }
    }
  }

  return false;
}

function updateChaseState(
  state: ArenaState,
  ai: EnemyAiRuntimeState,
  dt: number,
  dx: number,
  dy: number,
  dist: number,
  angleToPlayer: number,
  cb: AiCallbacks
): void {
  const enemy = state.opponent;
  const player = state.player;
  const cfg = ai.config;

  updateFacingFromAngle(enemy, angleToPlayer);

  // 0. Avaliação de troca tática do Treinador Inimigo (desvantagem de tipo / HP baixo)
  if (tryTriggerTrainerSwitch(state, ai, dt, cb)) {
    return;
  }

  const canSeePlayer = hasLineOfSight(enemy.x, enemy.y, player.x, player.y, state.obstacles);
  const pool = getOpponentMovePool(state);
  const isReady = (m: MoveDefinition) => (ai.moveCooldowns[m.id] ?? 0) <= 0.01;
  const readyPool = pool.filter(isReady);

  let chosenMove =
    (ai.activeMoveId
      ? readyPool.find((m) => m.id === ai.activeMoveId && isMoveUsableNow(m, enemy))
      : undefined) ?? null;

  if (chosenMove && chosenMove.category === 'special' && !canSeePlayer && dist < 170) {
    const meleeAlt = readyPool.find((m) => m.category === 'physical');
    if (meleeAlt) {
      chosenMove = meleeAlt;
      ai.activeMoveId = meleeAlt.id;
    }
  }

  if (!chosenMove && readyPool.length > 0) {
    chosenMove = chooseNextEnemyMove(readyPool, dist, enemy, canSeePlayer);
    ai.activeMoveId = chosenMove?.id ?? null;
  }

  const movementMove =
    chosenMove ??
    pool.reduce<MoveDefinition | null>((best, m) => {
      if (!best) return m;
      return (ai.moveCooldowns[m.id] ?? 0) < (ai.moveCooldowns[best.id] ?? 0) ? m : best;
    }, null);

  const rangeSpec = movementMove ? getMoveRangeSpec(movementMove) : null;
  const style = resolveEnemyCombatStyle(enemy, pool, rangeSpec?.kind ?? null);

  // 0b. Esquiva reativa justa (projéteis ou aproximação rápida do jogador)
  if (tryReactiveEvade(state, ai, dt, dist, angleToPlayer, style, cb)) {
    return;
  }

  // 1. Checagem do Dash tático (faixa média + cooldown interno zerado; sem barra de carregamento)
  const inDashBand = dist >= cfg.dashMinRange && dist <= cfg.dashMaxRange;
  if (ai.dashCooldown <= 0 && inDashBand && ai.evadeReactionTimer <= 0) {
    const dashChoice = chooseDashAngle(
      state,
      ai,
      rangeSpec?.kind ?? null,
      dist,
      angleToPlayer,
      canSeePlayer
    );
    if (dashChoice) {
      enterDashingState(ai, enemy, dashChoice.angle, dashChoice.towardPlayer, cb);
      return;
    }
  }

  // 2. Checagem de Início de Ataque (estritamente bloqueado enquanto attackCooldown > 0)
  if (ai.attackCooldown <= 0 && chosenMove && rangeSpec && isReady(chosenMove)) {
    const meleeEngageRange = rangeSpec.range + player.radius - 6;
    const canStartAttack =
      (rangeSpec.kind === 'MELEE' && dist <= meleeEngageRange) ||
      (rangeSpec.kind === 'RANGED' && canSeePlayer && dist <= rangeSpec.range) ||
      (rangeSpec.kind === 'WAVE' && dist <= rangeSpec.range) ||
      (rangeSpec.kind === 'SELF' && isMoveUsableNow(chosenMove, enemy));

    if (canStartAttack) {
      enterAttackingState(ai, enemy, player, chosenMove, angleToPlayer, cb);
      return;
    }
  }

  // 3. Movimentação tática contínua (strafing, distância por estilo e contorno de obstáculos/bordas)
  const targetRange = rangeSpec ? rangeSpec.range : 96;
  applyTacticalMovement(state, ai, enemy, dx, dy, dist, style, targetRange, canSeePlayer, 1.0);
}

function updateDashingState(
  state: ArenaState,
  ai: EnemyAiRuntimeState,
  dt: number,
  dist: number
): void {
  const enemy = state.opponent;
  const player = state.player;
  const cfg = ai.config;

  // Movimentação normal completamente desativada durante o dash (sem conflito de velocidade)
  ai.stateTimer = Math.max(0, ai.stateTimer - dt);
  enemy.dashTimer = Math.max(0, enemy.dashTimer - dt);

  enemy.vx = enemy.dashDirX * cfg.dashSpeed;
  enemy.vy = enemy.dashDirY * cfg.dashSpeed;
  enemy.visualAngle = Math.atan2(enemy.dashDirY, enemy.dashDirX);
  updateFacingFromAngle(enemy, enemy.visualAngle);

  ai.dashAfterimageAccum += dt;
  if (ai.dashAfterimageAccum >= cfg.dashAfterimageInterval) {
    ai.dashAfterimageAccum = 0;
    enemy.afterimages.push({
      x: enemy.x,
      y: enemy.y,
      z: enemy.z,
      alpha: 0.88,
      flipX: enemy.flipX,
      facingDir: enemy.facingDir,
      facingAngle: enemy.visualAngle,
      animState: 'DASH',
      pokedexNumber: enemy.pokemon.species.pokedex_number,
      tintColor: getTypePalette(enemy.pokemon.species.type_primary).accent,
      frameIdx: Math.floor(enemy.animTime * 14),
    });
  }

  const reachedTargetContact =
    ai.dashTowardPlayer && dist <= enemy.radius + player.radius + 10;

  if (ai.stateTimer <= 0 || enemy.dashTimer <= 0 || reachedTargetContact) {
    enemy.dashTimer = 0;
    enemy.vx = 0;
    enemy.vy = 0;

    if (ai.attackCooldown <= 0) {
      enterChaseState(ai);
    } else {
      enterCooldownState(ai, enemy, 0.22, false);
    }
  }
}

function updateAttackingState(
  state: ArenaState,
  ai: EnemyAiRuntimeState,
  dt: number,
  cb: AiCallbacks
): void {
  const enemy = state.opponent;

  // Mantém posição firme durante preparação e execução do ataque
  enemy.vx = 0;
  enemy.vy = 0;
  updateFacingFromAngle(enemy, ai.lockedAngle);

  // Fase 1: Wind-up claro antes de disparar o golpe
  if (!ai.attackExecuted) {
    ai.attackWindupTimer = Math.max(0, ai.attackWindupTimer - dt);
    if (ai.attackWindupTimer > 0) return;

    // Executa o golpe exatamente uma vez ao término do wind-up
    executePendingAttack(state, ai, cb);
    return;
  }

  // Fase 2: Janela curta de recuperação após o impacto/disparo
  ai.stateTimer = Math.max(0, ai.stateTimer - dt);
  if (ai.stateTimer <= 0) {
    // Ativa cooldown global obrigatório de ataque e entra no estado COOLDOWN
    enterCooldownState(ai, enemy, ai.config.postAttackIdleDuration, true);
  }
}

function updateCooldownState(
  state: ArenaState,
  ai: EnemyAiRuntimeState,
  dt: number,
  dx: number,
  dy: number,
  dist: number,
  angleToPlayer: number,
  cb: AiCallbacks
): void {
  const enemy = state.opponent;
  updateFacingFromAngle(enemy, angleToPlayer);

  // Permite avaliar troca tática durante a recarga se o cooldown de troca estiver zerado
  if (tryTriggerTrainerSwitch(state, ai, dt, cb)) {
    return;
  }

  ai.stateTimer = Math.max(0, ai.stateTimer - dt);
  const elapsedInCooldown = ai.stateDuration - ai.stateTimer;

  if (elapsedInCooldown < 0.12) {
    // Breve acomodação pós-golpe para leitura visual clara antes de continuar reposicionando
    enemy.vx *= Math.max(0, 1 - dt * 16);
    enemy.vy *= Math.max(0, 1 - dt * 16);
  } else {
    const pool = getOpponentMovePool(state);
    const style = resolveEnemyCombatStyle(enemy, pool, null);
    if (tryReactiveEvade(state, ai, dt, dist, angleToPlayer, style, cb)) {
      return;
    }
    const canSeePlayer = hasLineOfSight(enemy.x, enemy.y, state.player.x, state.player.y, state.obstacles);
    applyTacticalMovement(state, ai, enemy, dx, dy, dist, style, 96, canSeePlayer, 0.82);
  }

  if (ai.stateTimer <= 0) {
    // Retorna à perseguição; ai.attackCooldown continua impedindo novos ataques até zerar
    enterChaseState(ai);
  }
}

function updateSwitchingState(
  state: ArenaState,
  ai: EnemyAiRuntimeState
): void {
  const enemy = state.opponent;
  enemy.vx = 0;
  enemy.vy = 0;
  enemy.dashTimer = 0;

  // Guarda de segurança caso a transição visual de Pokébola já tenha concluído
  if (!state.opponentSwitchAnim) {
    finishEnemySwitchingState(ai);
  }
}

/**
 * Máquina de Estados (FSM) da IA do Pokémon inimigo em tempo real:
 * - CHASE: persegue / posiciona-se, avalia Dash, Ataque e Troca tática de Treinador.
 * - DASHING: executa dash rápido com movimentação normal desativada (cooldown apenas interno).
 * - ATTACKING: prepara (wind-up finito), executa o golpe uma única vez e finaliza animação.
 * - COOLDOWN: recupera-se e aplica cooldown global obrigatório entre ataques.
 * - SWITCHING: aguarda a animação de recolhimento/Pokébola na troca de Pokémon do treinador.
 */
export function updateEnemyAi(state: ArenaState, dt: number, cb: AiCallbacks): void {
  const enemy = state.opponent;
  const player = state.player;
  const ai = state.enemyAi;

  if (state.status !== 'ONGOING' || player.hp <= 0) {
    enemy.dashTimer = 0;
    clearAttackTelegraphVisual(ai);
    return;
  }

  // Durante a animação de troca do oponente, mantém o estado SWITCHING ativo
  if (state.opponentSwitchAnim || ai.state === 'SWITCHING') {
    updateSwitchingState(state, ai);
    return;
  }

  // Cooldown de troca tática do treinador só contabiliza após a troca concluir
  ai.switchCooldown = Math.max(0, ai.switchCooldown - dt);

  if (enemy.hp <= 0) {
    enemy.dashTimer = 0;
    clearAttackTelegraphVisual(ai);
    return;
  }

  // Atualiza timers internos (ataque, dash, esquiva, golpes individuais e strafe)
  ai.attackCooldown = Math.max(0, ai.attackCooldown - dt);
  ai.dashCooldown = Math.max(0, ai.dashCooldown - dt);
  ai.evadeCooldown = Math.max(0, ai.evadeCooldown - dt);
  ai.evadeSidestepTimer = Math.max(0, ai.evadeSidestepTimer - dt);
  ai.weavePhase += dt * 3.1;

  for (const moveId of Object.keys(ai.moveCooldowns)) {
    const remaining = ai.moveCooldowns[moveId] - dt;
    if (remaining <= 0) {
      delete ai.moveCooldowns[moveId];
    } else {
      ai.moveCooldowns[moveId] = remaining;
    }
  }

  ai.strafeTimer -= dt;
  if (ai.strafeTimer <= 0) {
    ai.strafeDir = Math.random() < 0.5 ? -1 : 1;
    ai.strafeTimer = 1.15 + Math.random() * 1.15;
  }

  const dx = player.x - enemy.x;
  const dy = player.y - enemy.y;
  const dist = Math.hypot(dx, dy) || 1;
  const angleToPlayer = Math.atan2(dy, dx);

  // Despacha exatamente um estado por frame (exclusão mútua estrita)
  switch (ai.state) {
    case 'CHASE':
      updateChaseState(state, ai, dt, dx, dy, dist, angleToPlayer, cb);
      break;
    case 'DASHING':
      updateDashingState(state, ai, dt, dist);
      break;
    case 'ATTACKING':
      updateAttackingState(state, ai, dt, cb);
      break;
    case 'COOLDOWN':
      updateCooldownState(state, ai, dt, dx, dy, dist, angleToPlayer, cb);
      break;
  }
}
