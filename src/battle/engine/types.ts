import { BattleStatus, OpponentType, PlayerPokemon } from '../types';

export type ArenaTheme = 'GRASS' | 'CAVE' | 'ROUTE';
export type ObstacleKind = 'TREE' | 'LOG' | 'ROCK' | 'PILLAR';
export type TeamSide = 'PLAYER' | 'OPPONENT';
export type FacingDir = 'down' | 'up' | 'left' | 'right';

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
  spriteUrl: string;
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
  facingDir: FacingDir;
  flipX: boolean;
  tilt: number;
  bobPhase: number;
  animTime: number;
  hp: number;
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
  color: string;
  glowColor: string;
  knockback: number;
  slowDuration: number;
  life: number;
  maxLife: number;
  ultGain: number;
  piercing?: boolean;
  isUltimate?: boolean;
}

export interface AreaEffect {
  id: number;
  owner: TeamSide;
  kind: 'CONE' | 'RING' | 'BEAM';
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
}

export interface ArenaHudSnapshot {
  elapsedSeconds: number;
  opponentType: OpponentType;
  theme: ArenaTheme;
  status: BattleStatus;
  player: {
    pokemon: PlayerPokemon;
    hp: number;
    maxHp: number;
  };
  opponent: {
    pokemon: PlayerPokemon;
    hp: number;
    maxHp: number;
  };
  playerTeam: Array<{ pokemon: PlayerPokemon; hp: number; maxHp: number; active: boolean }>;
  opponentTeam: Array<{ pokemon: PlayerPokemon; hp: number; maxHp: number; active: boolean }>;
  opponentMoveBanner: string | null;
  abilities: AbilitySlotState[];
  statusMessage: string | null;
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
  countdownTimer: number; // > 0 durante 3..2..1..GO!
  elapsed: number;
  screenShake: number;
  player: Fighter;
  opponent: Fighter;
  playerTeamHp: Map<number, number>;
  opponentTeamHp: Map<number, number>;
  playerTeam: PlayerPokemon[];
  opponentTeam: PlayerPokemon[];
  obstacles: Obstacle[];
  projectiles: Projectile[];
  areaEffects: AreaEffect[];
  telegraphs: Telegraph[];
  particles: Particle[];
  floatingTexts: FloatingText[];
  mouseWorld: Vec2;
  mouseScreen: Vec2;
  cooldowns: {
    dash: number;
    lmb: number;
    rmb: number;
    q: number;
  };
  ultimateCharge: number; // 0..100
  enemyAi: {
    basicCd: number;
    heavyCd: number;
    strafeDir: number;
    strafeTimer: number;
  };
  opponentMoveBanner: string | null;
  opponentMoveBannerTimer: number;
  nextEntityId: number;
}
