import {
  BattleStatus,
  ExpRewardSummary,
  OpponentType,
  PendingEvolution,
  PlayerPokemon,
} from '../types';
import type { ProjectileVfxStyle } from './vfxPresets';

export type ArenaTheme = 'GRASS' | 'CAVE' | 'ROUTE' | 'DARK_GYM' | 'GRASS_GYM' | 'METAL_GYM';
export type ObstacleKind = 'TREE' | 'LOG' | 'ROCK' | 'PILLAR';
export type ObstacleVariant =
  | 'TREE_BROADLEAF'
  | 'TREE_BROADLEAF_DEEP'
  | 'TREE_PINE'
  | 'TREE_WIDE'
  | 'TREE_CYPRESS'
  | 'LOG_HOLLOW'
  | 'LOG_SPLIT'
  | 'STUMP'
  | 'ROCK_CLUSTER_TALL'
  | 'ROCK_BOULDER_WIDE'
  | 'ROCK_OUTCROP_LOW'
  | 'ROCK_SPLIT_LARGE'
  | 'PILLAR_INTACT'
  | 'PILLAR_CRACKED';
export type TeamSide = 'PLAYER' | 'OPPONENT';
export type FacingDir = 'down' | 'up' | 'left' | 'right';
export type AnimState = 'IDLE' | 'RUN' | 'DASH' | 'ATTACK' | 'HURT' | 'FAINT';
export type TrainerReactState = 'IDLE' | 'COMMAND' | 'FLINCH';

export type EnemyAiState =
  | 'CHASE'      // Perseguindo / posicionamento tático
  | 'DASHING'    // Executando Dash rápido (sem barra/indicador visual de recarga)
  | 'ATTACKING'  // Preparando e executando o golpe
  | 'COOLDOWN'   // Em Recarga / recuperação após ação
  | 'SWITCHING'; // Trocando de Pokémon (animação de Pokébola em curso)

export type EnemyTelegraphShape = 'NONE' | 'CONE' | 'LINE' | 'RING';

export type SwitchPhase = 'RECALL' | 'DEPLOY';

export interface SwitchTransition {
  side: TeamSide;
  phase: SwitchPhase;
  elapsed: number;
  recallDuration: number;
  deployDuration: number;
  x: number;
  y: number;
  targetPokemonId: number;
  fromKnockout: boolean;
  swapped: boolean;
  accentColor: string;
}

export interface EnemyAiConfig {
  /** Cooldown global mínimo entre ataques (em segundos). */
  attackCooldownMin: number;
  /** Cooldown global máximo entre ataques (em segundos). */
  attackCooldownMax: number;
  /** Pequena pausa inicial antes de o inimigo realizar o primeiro ataque. */
  initialAttackDelay: number;
  /** Tempo de preparação (wind-up) antes do impacto para ataques corpo a corpo. */
  meleeWindupDuration: number;
  /** Tempo de preparação (wind-up) antes do disparo para ataques à distância. */
  rangedWindupDuration: number;
  /** Tempo de preparação (wind-up) para golpes de status (onda/cura). */
  statusWindupDuration: number;
  /** Janela de finalização/recuperação do estado ATTACKING após o golpe sair. */
  attackRecoveryDuration: number;
  /** Duração da pausa de recuperação no estado COOLDOWN após atacar. */
  postAttackIdleDuration: number;
  /** Velocidade do dash do inimigo (px/s). */
  dashSpeed: number;
  /** Duração do dash do inimigo (em segundos). */
  dashDuration: number;
  /** Cooldown interno do dash do inimigo (em segundos; sem barra visual). */
  dashCooldown: number;
  /** Distância mínima do jogador para acionar o dash. */
  dashMinRange: number;
  /** Distância máxima do jogador (faixa média) para acionar o dash. */
  dashMaxRange: number;
  /** Intervalo de geração de rastros translúcidos (afterimages) durante o dash. */
  dashAfterimageInterval: number;
  /** Cooldown obrigatório do treinador inimigo após uma troca voluntária (em segundos). */
  switchCooldown: number;
  /** Limite percentual de HP (0..1) abaixo do qual o treinador considera trocar (ex: 0.28 = 28%). */
  switchLowHpThreshold: number;
  /** Intervalo entre avaliações táticas de troca do treinador (em segundos). */
  switchEvalInterval: number;
  /** Tempo mínimo de reação humana antes de executar esquiva (segundos, ex: 0.18 = 180ms). */
  evadeReactionMin: number;
  /** Tempo máximo de reação antes de executar esquiva (segundos, ex: 0.28 = 280ms). */
  evadeReactionMax: number;
  /** Cooldown claro entre tentativas de esquiva reativa do inimigo (em segundos). */
  evadeCooldown: number;
  /** Margem de erro angular da esquiva em radianos (permite que o jogador preveja/acerte golpes). */
  evadeErrorAngle: number;
  /** Probabilidade (0..1) de usar dash na esquiva quando o dash estiver pronto; senão faz sidestep. */
  evadeDashChance: number;
}

export interface EnemyAiRuntimeState {
  state: EnemyAiState;
  stateTimer: number;
  stateDuration: number;
  /** Timer interno de recarga global de ataque. Bloqueia novos ataques enquanto > 0. */
  attackCooldown: number;
  /** Timer interno de recarga do dash (sem qualquer indicador visual). */
  dashCooldown: number;
  dashAfterimageAccum: number;
  /** Timer de recarga de troca voluntária do treinador inimigo. Ignorado em caso de desmaio. */
  switchCooldown: number;
  switchEvalTimer: number;
  /** Wind-up interno do estado ATTACKING (garante preparo claro sem loops). */
  attackWindupTimer: number;
  attackWindupDuration: number;
  telegraphShape: EnemyTelegraphShape;
  telegraphRadius: number;
  telegraphSpread: number;
  telegraphColor: string;
  lockedAngle: number;
  lockedTargetX: number;
  lockedTargetY: number;
  pendingMoveId: string | null;
  attackExecuted: boolean;
  dashTowardPlayer: boolean;
  strafeDir: number;
  strafeTimer: number;
  /** Fase contínua para aproximação orgânica em arco/diagonal. */
  weavePhase: number;
  /** Timer de cooldown entre esquivas reativas. */
  evadeCooldown: number;
  /** Timer de reação realista (180–280ms) antes de executar a esquiva detectada. */
  evadeReactionTimer: number;
  evadeThreatAngle: number;
  evadeTriggerDir: number;
  evadeThreatKind: 'NONE' | 'PROJECTILE' | 'RUSH';
  /** Impulso lateral curto quando esquiva sem gastar dash. */
  evadeSidestepTimer: number;
  evadeSidestepAngle: number;
  activeMoveId: string | null;
  moveCooldowns: Record<string, number>;
  config: EnemyAiConfig;
}

export interface Vec2 {
  x: number;
  y: number;
}

export interface ArenaBounds {
  left: number;
  right: number;
  top: number;
  bottom: number;
  width: number;
  height: number;
}

export interface Obstacle {
  id: string;
  kind: ObstacleKind;
  variant?: ObstacleVariant;
  flipX?: boolean;
  x: number;
  y: number;
  radius: number;
  height: number;
}

export interface Afterimage {
  x: number;
  y: number;
  z: number;
  alpha: number;
  flipX: boolean;
  facingDir: FacingDir;
  facingAngle: number;
  animState: AnimState;
  pokedexNumber: number;
  tintColor: string;
  frameIdx: number;
}

export interface FighterAnim {
  state: AnimState;
  stateTime: number;
  attackTimer: number;
  attackAngle: number;
  attackRecoil: number; // positivo = avança (lunge), negativo = recua (disparo pesado)
  hurtTimer: number;
  faintTimer: number;
  faintDuration: number;
  dustTimer: number;
  scaleX: number;
  scaleY: number;
  offsetX: number;
  offsetY: number;
  rotation: number;
}

export interface Fighter {
  side: TeamSide;
  pokemon: PlayerPokemon;
  visualOverrideUrl?: string;
  visualOverrideFormId?: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  radius: number;
  facingAngle: number;
  visualAngle: number;
  facingDir: FacingDir;
  flipX: boolean;
  tilt: number;
  bobPhase: number;
  animTime: number;
  anim: FighterAnim;
  hp: number;
  trailHp: number; // Barra secundária que desliza mostrando dano recente
  maxHp: number;
  moveSpeed: number;
  dashTimer: number;
  dashDirX: number;
  dashDirY: number;
  invulnTimer: number;
  slowTimer: number;
  stunTimer: number;
  hitFlashTimer: number;
  knockVx: number;
  knockVy: number;
  afterimages: Afterimage[];
}

export interface Projectile {
  id: number;
  owner: TeamSide;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  radius: number;
  damage: number;
  typeMultiplier?: number;
  isCrit?: boolean;
  color: string;
  glowColor: string;
  knockback: number;
  slowDuration: number;
  life: number;
  maxLife: number;
  ultGain: number;
  heavy?: boolean;
  isUltimate?: boolean;
  healAttackerPct?: number;
  moveId?: string;
  moveType?: string;
  movePower?: number;
  vfxStyle?: ProjectileVfxStyle;
  vfxScale?: number;
  age?: number;
  trailAccum?: number;
  /** Em PvP, projéteis remotos são renderizados visualmente enquanto o dano é confirmado por `pvp:damage`. */
  visualOnly?: boolean;
}

export interface AreaEffect {
  id: number;
  owner: TeamSide;
  kind: 'CONE' | 'RING' | 'FLASH';
  x: number;
  y: number;
  angle: number;
  radius: number;
  spread: number;
  color: string;
  life: number;
  maxLife: number;
}

export interface Telegraph {
  id: number;
  owner: TeamSide;
  kind: 'CIRCLE' | 'CONE';
  x: number;
  y: number;
  angle: number;
  radius: number;
  spread: number;
  elapsed: number;
  duration: number;
  moveName: string;
  damage: number;
  typeMultiplier?: number;
  knockback: number;
  color: string;
}

export interface Particle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
  color: string;
  kind: 'SPARK' | 'DUST' | 'LEAF' | 'SMOKE';
  gravity: number;
  life: number;
  maxLife: number;
}

export interface AmbientParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  phase: number;
  size: number;
  color: string;
  kind: 'LEAF' | 'POLLEN';
}

export interface GroundDecal {
  id: number;
  x: number;
  y: number;
  radius: number;
  kind: 'SCORCH' | 'CRATER' | 'DUST_RING';
  life: number;
  maxLife: number;
}

export interface FloatingText {
  x: number;
  y: number;
  z: number;
  text: string;
  color: string;
  scale: number;
  life: number;
  maxLife: number;
}

export interface AbilitySlotState {
  key: 'SPACE' | 'LMB' | 'RMB' | 'Q' | 'E';
  keyLabel: string;
  name: string;
  typeColor: string;
  cooldown: number;
  maxCooldown: number;
  charge?: number; // 0..100 para Ultimate
  effectivenessMultiplier?: number;
}

export interface BattleMoveBarSlot {
  slotIndex: 0 | 1 | 2 | 3;
  keyLabel: string;
  keyHint: string;
  moveId: string;
  name: string;
  type: string;
  typeBg: string;
  typeAccent: string;
  category: 'physical' | 'special' | 'status';
  rangeLabel: 'PERTO' | 'LONGE' | 'STATUS';
  power: number;
  cooldown: number;
  maxCooldown: number;
  effectivenessMultiplier?: number;
  description: string;
}

export interface AimPreviewState {
  hasPhysical: boolean;
  hasSpecial: boolean;
  physicalRange: number;
  specialRange: number;
  highlightCategory?: 'physical' | 'special' | 'status';
  highlightRange?: number;
  highlightColor?: string;
}

export interface ArenaHudSnapshot {
  elapsedSeconds: number;
  opponentType: OpponentType;
  theme: ArenaTheme;
  status: BattleStatus;
  player: {
    pokemon: PlayerPokemon;
    hp: number;
    trailHp: number;
    maxHp: number;
    exp: number;
    expInLevel: number;
    expNeededForNext: number;
    expPct: number;
  };
  opponent: {
    pokemon: PlayerPokemon;
    hp: number;
    trailHp: number;
    maxHp: number;
  };
  playerTeam: Array<{ pokemon: PlayerPokemon; hp: number; maxHp: number; active: boolean }>;
  opponentTeam: Array<{ pokemon: PlayerPokemon; hp: number; maxHp: number; active: boolean }>;
  playerSwitchCooldown: number;
  playerSwitchMaxCooldown: number;
  playerSwitching: boolean;
  opponentMoveBanner: string | null;
  dash: {
    cooldown: number;
    maxCooldown: number;
  };
  /** Sempre 4 posições: [0=Botão E, 1=Botão D, 2=Q, 3=E] */
  moves: Array<BattleMoveBarSlot | null>;
  abilities: AbilitySlotState[];
  statusMessage: string | null;
  expRewards?: ExpRewardSummary[];
  newlyUnlockedMoves?: Record<number, string[]>;
  pendingEvolutions?: PendingEvolution[];
  pvpOpponentName?: string;
  pvpEndReason?: 'KNOCKOUT' | 'FORFEIT' | 'DISCONNECT';
}

export interface DarkVoidHole {
  id: number;
  x: number;
  y: number;
  radius: number;
  warmup: number;
  life: number;
  maxLife: number;
}

export interface MetalSmokeCloud {
  id: number;
  x: number;
  y: number;
  radius: number;
  age: number;
  duration: number;
  persistent?: boolean;
}

export interface ArenaState {
  battleId: number;
  opponentType: OpponentType;
  trainerKey?: string;
  trainerName: string;
  playerCharacterId?: string;
  theme: ArenaTheme;
  worldWidth: number;
  worldHeight: number;
  bounds: ArenaBounds;
  status: BattleStatus;
  countdownTimer: number;
  elapsed: number;
  hitstopTimer: number;
  screenShake: number;
  player: Fighter;
  opponent: Fighter;
  playerTrainerReact: { state: TrainerReactState; timer: number };
  opponentTrainerReact: { state: TrainerReactState; timer: number };
  playerSwitchAnim: SwitchTransition | null;
  opponentSwitchAnim: SwitchTransition | null;
  pendingKnockoutSide: TeamSide | null;
  playerTeamHp: Map<number, number>;
  opponentTeamHp: Map<number, number>;
  playerTeam: PlayerPokemon[];
  opponentTeam: PlayerPokemon[];
  obstacles: Obstacle[];
  projectiles: Projectile[];
  areaEffects: AreaEffect[];
  voidHoles: DarkVoidHole[];
  metalSmokeClouds: MetalSmokeCloud[];
  metalSmokeSpawnTimer: number;
  telegraphs: Telegraph[];
  decals: GroundDecal[];
  particles: Particle[];
  ambientParticles: AmbientParticle[];
  floatingTexts: FloatingText[];
  mouseWorld: Vec2;
  mouseScreen: Vec2;
  aimPreview: AimPreviewState;
  hoveredMoveSlot: number | null;
  cooldowns: {
    dash: number;
    switch: number;
    lmb: number;
    rmb: number;
    q: number;
  };
  moveCooldowns: [number, number, number, number];
  moveMaxCooldowns: [number, number, number, number];
  playerBuffs: {
    attackMult: number;
    defenseMult: number;
    speedMult: number;
    critBonus: number;
  };
  opponentDebuffs: {
    defenseMult: number;
    attackMult: number;
  };
  ultimateCharge: number;
  enemyAi: EnemyAiRuntimeState;
  opponentMoveBanner: string | null;
  opponentMoveBannerTimer: number;
  defeatedOpponents: Array<{ opponentPokemonId: number; victorPlayerPokemonId: number }>;
  expRewards: ExpRewardSummary[];
  pendingEvolutions: PendingEvolution[];
  pvpLocalSide?: 'HOST' | 'GUEST';
  pvpOpponentName?: string;
  pvpEndReason?: 'KNOCKOUT' | 'FORFEIT' | 'DISCONNECT';
  nextEntityId: number;
}
