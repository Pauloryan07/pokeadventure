import {
  BattleStatus,
  ExpRewardSummary,
  OpponentType,
  PendingEvolution,
  PlayerPokemon,
} from '../types';

export type ArenaTheme = 'GRASS' | 'CAVE' | 'ROUTE';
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
}

export interface ArenaState {
  battleId: number;
  opponentType: OpponentType;
  trainerName: string;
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
  pendingKnockoutSide: TeamSide | null;
  playerTeamHp: Map<number, number>;
  opponentTeamHp: Map<number, number>;
  playerTeam: PlayerPokemon[];
  opponentTeam: PlayerPokemon[];
  obstacles: Obstacle[];
  projectiles: Projectile[];
  areaEffects: AreaEffect[];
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
  enemyAi: {
    basicCd: number;
    heavyCd: number;
    strafeDir: number;
    strafeTimer: number;
    activeMoveId: string | null;
    moveCooldowns: Record<string, number>;
  };
  opponentMoveBanner: string | null;
  opponentMoveBannerTimer: number;
  defeatedOpponents: Array<{ opponentPokemonId: number; victorPlayerPokemonId: number }>;
  expRewards: ExpRewardSummary[];
  pendingEvolutions: PendingEvolution[];
  nextEntityId: number;
}
