import type { PlayerPokemon } from '../models/types.js';

export type PvpPlayerStatus = 'idle' | 'in_lobby' | 'in_battle';
export type PvpRoomSide = 'HOST' | 'GUEST';
export type PvpArenaTheme = 'GRASS' | 'CAVE' | 'ROUTE';
export type PvpFacingDir = 'down' | 'up' | 'left' | 'right';
export type PvpAnimState = 'IDLE' | 'RUN' | 'DASH' | 'ATTACK' | 'HURT' | 'FAINT';
export type PvpEndReason = 'KNOCKOUT' | 'FORFEIT' | 'DISCONNECT';

export interface PvpOnlinePlayer {
  playerId: number;
  username: string;
  character: string;
  status: PvpPlayerStatus;
}

export interface PvpRoomParticipant {
  playerId: number;
  username: string;
  character: string;
  side: PvpRoomSide;
  ready: boolean;
}

export interface PvpRoomSnapshot {
  code: string;
  hostPlayerId: number;
  status: 'waiting' | 'ready' | 'in_battle';
  players: PvpRoomParticipant[];
  arenaTheme: PvpArenaTheme;
}

export interface PvpInviteReceivedPayload {
  inviteId: string;
  fromPlayerId: number;
  fromUsername: string;
  fromCharacter: string;
  expiresAt: number;
  timeoutMs: number;
}

export interface PvpInviteResultPayload {
  inviteId: string;
  targetPlayerId: number;
  targetUsername: string;
  accepted: boolean;
  reason?: string;
}

export interface PvpMatchReadyPayload {
  roomCode: string;
  arenaTheme: PvpArenaTheme;
  host: PvpRoomParticipant;
  guest: PvpRoomParticipant;
}

export interface PvpBattleStartPayload {
  roomCode: string;
  arenaTheme: PvpArenaTheme;
  yourSide: PvpRoomSide;
  yourPlayer: {
    playerId: number;
    username: string;
    character: string;
  };
  opponentPlayer: {
    playerId: number;
    username: string;
    character: string;
  };
  yourTeam: PlayerPokemon[];
  opponentTeam: PlayerPokemon[];
  startedAt: number;
}

export interface PvpStateUpdatePayload {
  roomCode: string;
  playerId?: number;
  /** Coordenada X normalizada (0..1) dentro de ArenaBounds */
  nx: number;
  /** Coordenada Y normalizada (0..1) dentro de ArenaBounds */
  ny: number;
  vx: number;
  vy: number;
  z: number;
  facingAngle: number;
  visualAngle: number;
  facingDir: PvpFacingDir;
  flipX: boolean;
  animState: PvpAnimState;
  hp: number;
  maxHp: number;
  activePokemonId: number;
  seq: number;
  ts: number;
}

export interface PvpDashPayload {
  roomCode: string;
  playerId?: number;
  nx: number;
  ny: number;
  dirX: number;
  dirY: number;
  duration: number;
  ts: number;
}

export interface PvpAttackPayload {
  roomCode: string;
  playerId?: number;
  moveId: string;
  nx: number;
  ny: number;
  aimAngle: number;
  isCrit: boolean;
  healAmount?: number;
  ts: number;
}

export interface PvpDamagePayload {
  roomCode: string;
  attackerPlayerId?: number;
  targetPlayerId: number;
  targetPokemonId: number;
  damage: number;
  remainingHp?: number;
  hitAngle: number;
  knockback: number;
  slowDuration?: number;
  isCrit?: boolean;
  heavy?: boolean;
  typeMultiplier?: number;
  moveType?: string;
  movePower?: number;
  hitShake?: number;
  decal?: 'SCORCH' | 'CRATER' | 'DUST_RING';
  attackerHealAmount?: number;
  attackerRemainingHp?: number;
}

export interface PvpSwitchPayload {
  roomCode: string;
  playerId?: number;
  pokemonId: number;
  fromKnockout: boolean;
  nx: number;
  ny: number;
  ts: number;
}

export interface PvpBattleEndPayload {
  roomCode: string;
  winnerPlayerId: number;
  loserPlayerId: number;
  winnerUsername: string;
  loserUsername: string;
  reason: PvpEndReason;
  durationSeconds: number;
}

export type PvpAck<T extends object = object> =
  | ({ ok: true } & T)
  | { ok: false; error: string };

export interface ClientToServerEvents {
  'pvp:request_presence': () => void;
  'pvp:set_status': (payload: { status: PvpPlayerStatus }) => void;
  'pvp:create_room': (
    payload: { arenaTheme?: PvpArenaTheme } | undefined,
    ack: (res: PvpAck<{ room: PvpRoomSnapshot }>) => void
  ) => void;
  'pvp:join_room': (
    payload: { code: string },
    ack: (res: PvpAck<{ room: PvpRoomSnapshot }>) => void
  ) => void;
  'pvp:leave_room': (ack?: (res: PvpAck) => void) => void;
  'pvp:invite_send': (
    payload: { targetPlayerId: number },
    ack: (res: PvpAck<{ inviteId: string; expiresAt: number }>) => void
  ) => void;
  'pvp:invite_response': (
    payload: { inviteId: string; accept: boolean },
    ack: (res: PvpAck) => void
  ) => void;
  'pvp:state_update': (payload: PvpStateUpdatePayload) => void;
  'pvp:dash': (payload: PvpDashPayload) => void;
  'pvp:attack': (payload: PvpAttackPayload) => void;
  'pvp:damage': (payload: PvpDamagePayload) => void;
  'pvp:switch': (payload: PvpSwitchPayload) => void;
  'pvp:forfeit': (payload: { roomCode: string }) => void;
}

export interface ServerToClientEvents {
  'pvp:presence_list': (payload: { players: PvpOnlinePlayer[] }) => void;
  'pvp:room_updated': (payload: PvpRoomSnapshot) => void;
  'pvp:room_closed': (payload: { code: string; reason: string }) => void;
  'pvp:invite_received': (payload: PvpInviteReceivedPayload) => void;
  'pvp:invite_result': (payload: PvpInviteResultPayload) => void;
  'pvp:match_ready': (payload: PvpMatchReadyPayload) => void;
  'pvp:battle_start': (payload: PvpBattleStartPayload) => void;
  'pvp:state_update': (payload: PvpStateUpdatePayload) => void;
  'pvp:dash': (payload: PvpDashPayload) => void;
  'pvp:attack': (payload: PvpAttackPayload) => void;
  'pvp:damage': (payload: PvpDamagePayload) => void;
  'pvp:switch': (payload: PvpSwitchPayload) => void;
  'pvp:battle_end': (payload: PvpBattleEndPayload) => void;
}

export interface InterServerEvents {}

export interface PvpSocketData {
  playerId: number;
  username: string;
  character: string;
}
