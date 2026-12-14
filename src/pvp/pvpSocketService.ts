import { io, type Socket } from 'socket.io-client';
import { getAuthToken } from '../battle/battleApi';
import type {
  ClientToServerEvents,
  PvpAck,
  PvpArenaTheme,
  PvpAttackPayload,
  PvpDamagePayload,
  PvpDashPayload,
  PvpOnlinePlayer,
  PvpPlayerStatus,
  PvpRoomSnapshot,
  PvpStateUpdatePayload,
  PvpSwitchPayload,
  ServerToClientEvents,
} from './pvpTypes';

export type PvpConnectionState = 'disconnected' | 'connecting' | 'connected';

type ServerEventName = keyof ServerToClientEvents;
type AnyServerHandler = (...args: unknown[]) => void;

const ACK_TIMEOUT_MS = 5_000;

function resolveSocketUrl(): string {
  const explicitWs = (import.meta.env.VITE_WS_URL as string | undefined)?.trim();
  if (explicitWs) return explicitWs.replace(/\/$/, '');

  const configuredApi = (import.meta.env.VITE_API_URL as string | undefined)?.trim();
  if (configuredApi && /^https?:\/\//i.test(configuredApi)) {
    return configuredApi.replace(/\/api\/?$/i, '').replace(/\/$/, '');
  }

  return window.location.origin;
}

class PvpSocketService {
  private socket: Socket<ServerToClientEvents, ClientToServerEvents> | null = null;
  private activeToken: string | null = null;
  private connectionState: PvpConnectionState = 'disconnected';
  private onlinePlayers: PvpOnlinePlayer[] = [];
  private currentRoom: PvpRoomSnapshot | null = null;
  private listeners = new Map<ServerEventName, Set<AnyServerHandler>>();
  private connectionListeners = new Set<(state: PvpConnectionState) => void>();

  public getConnectionState(): PvpConnectionState {
    return this.connectionState;
  }

  public isConnected(): boolean {
    return this.connectionState === 'connected' && Boolean(this.socket?.connected);
  }

  public getOnlinePlayers(): PvpOnlinePlayer[] {
    return this.onlinePlayers;
  }

  public getCurrentRoom(): PvpRoomSnapshot | null {
    return this.currentRoom;
  }

  public onConnectionChange(handler: (state: PvpConnectionState) => void): () => void {
    this.connectionListeners.add(handler);
    handler(this.connectionState);
    return () => {
      this.connectionListeners.delete(handler);
    };
  }

  public on<K extends ServerEventName>(event: K, handler: ServerToClientEvents[K]): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set<AnyServerHandler>();
      this.listeners.set(event, set);
    }
    const wrapped = handler as unknown as AnyServerHandler;
    set.add(wrapped);
    return () => {
      set?.delete(wrapped);
    };
  }

  private emitLocal<K extends ServerEventName>(
    event: K,
    ...args: Parameters<ServerToClientEvents[K]>
  ): void {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const fn of Array.from(set)) {
      try {
        fn(...args);
      } catch (err) {
        console.warn(`[PvP] Erro em listener local de ${event}:`, err);
      }
    }
  }

  private setConnectionState(next: PvpConnectionState): void {
    if (this.connectionState === next) return;
    this.connectionState = next;
    for (const fn of Array.from(this.connectionListeners)) {
      try {
        fn(next);
      } catch {
        // Ignora erro de listener isolado
      }
    }
  }

  public connect(tokenOverride?: string | null): void {
    const token = tokenOverride ?? getAuthToken();
    if (!token) {
      this.disconnect();
      return;
    }

    if (this.socket && this.activeToken === token) {
      if (!this.socket.connected) {
        this.setConnectionState('connecting');
        this.socket.connect();
      }
      return;
    }

    this.disconnect();
    this.activeToken = token;
    this.setConnectionState('connecting');

    const socket: Socket<ServerToClientEvents, ClientToServerEvents> = io(resolveSocketUrl(), {
      path: '/socket.io',
      transports: ['websocket', 'polling'],
      auth: { token },
      autoConnect: true,
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
    });

    this.socket = socket;

    socket.on('connect', () => {
      this.setConnectionState('connected');
      socket.emit('pvp:request_presence');
    });

    socket.on('disconnect', () => {
      this.currentRoom = null;
      this.onlinePlayers = [];
      this.setConnectionState('disconnected');
    });

    socket.on('connect_error', () => {
      this.setConnectionState(socket.active ? 'connecting' : 'disconnected');
    });

    socket.on('pvp:presence_list', (payload) => {
      this.onlinePlayers = payload.players;
      this.emitLocal('pvp:presence_list', payload);
    });

    socket.on('pvp:room_updated', (room) => {
      this.currentRoom = room;
      this.emitLocal('pvp:room_updated', room);
    });

    socket.on('pvp:room_closed', (payload) => {
      if (this.currentRoom?.code === payload.code) {
        this.currentRoom = null;
      }
      this.emitLocal('pvp:room_closed', payload);
    });

    socket.on('pvp:invite_received', (payload) => {
      this.emitLocal('pvp:invite_received', payload);
    });

    socket.on('pvp:invite_result', (payload) => {
      this.emitLocal('pvp:invite_result', payload);
    });

    socket.on('pvp:match_ready', (payload) => {
      this.emitLocal('pvp:match_ready', payload);
    });

    socket.on('pvp:battle_start', (payload) => {
      this.emitLocal('pvp:battle_start', payload);
    });

    socket.on('pvp:state_update', (payload) => {
      this.emitLocal('pvp:state_update', payload);
    });

    socket.on('pvp:dash', (payload) => {
      this.emitLocal('pvp:dash', payload);
    });

    socket.on('pvp:attack', (payload) => {
      this.emitLocal('pvp:attack', payload);
    });

    socket.on('pvp:damage', (payload) => {
      this.emitLocal('pvp:damage', payload);
    });

    socket.on('pvp:switch', (payload) => {
      this.emitLocal('pvp:switch', payload);
    });

    socket.on('pvp:battle_end', (payload) => {
      if (this.currentRoom?.code === payload.roomCode) {
        this.currentRoom = null;
      }
      this.emitLocal('pvp:battle_end', payload);
    });
  }

  public reconnectWithFreshToken(): void {
    const token = getAuthToken();
    this.disconnect();
    if (token) this.connect(token);
  }

  public disconnect(): void {
    if (this.socket) {
      this.socket.removeAllListeners();
      this.socket.disconnect();
      this.socket = null;
    }
    this.activeToken = null;
    this.onlinePlayers = [];
    this.currentRoom = null;
    this.setConnectionState('disconnected');
  }

  private ensureSocket(): Socket<ServerToClientEvents, ClientToServerEvents> | null {
    if (!this.socket || !this.socket.connected) {
      const token = getAuthToken();
      if (token && !this.socket) this.connect(token);
      return this.socket?.connected ? this.socket : null;
    }
    return this.socket;
  }

  private withAckTimeout<T extends object = object>(
    executor: (resolve: (res: PvpAck<T>) => void) => void
  ): Promise<PvpAck<T>> {
    return new Promise((resolve) => {
      let settled = false;
      const done = (res: PvpAck<T>) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        resolve(res);
      };
      const timer = window.setTimeout(() => {
        done({ ok: false, error: 'Tempo esgotado ao comunicar com o servidor PvP.' });
      }, ACK_TIMEOUT_MS);
      executor(done);
    });
  }

  public requestPresence(): void {
    this.socket?.connected && this.socket.emit('pvp:request_presence');
  }

  public setStatus(status: PvpPlayerStatus): void {
    if (this.socket?.connected) {
      this.socket.emit('pvp:set_status', { status });
    }
  }

  public createRoom(arenaTheme?: PvpArenaTheme): Promise<PvpAck<{ room: PvpRoomSnapshot }>> {
    const socket = this.ensureSocket();
    if (!socket) {
      return Promise.resolve({
        ok: false,
        error: 'Sem conexão com o servidor PvP. Verifique se o backend está ativo.',
      });
    }
    return this.withAckTimeout((done) => {
      socket.emit('pvp:create_room', arenaTheme ? { arenaTheme } : undefined, (res) => {
        if (res.ok) this.currentRoom = res.room;
        done(res);
      });
    });
  }

  public joinRoom(code: string): Promise<PvpAck<{ room: PvpRoomSnapshot }>> {
    const socket = this.ensureSocket();
    if (!socket) {
      return Promise.resolve({
        ok: false,
        error: 'Sem conexão com o servidor PvP. Verifique se o backend está ativo.',
      });
    }
    return this.withAckTimeout((done) => {
      socket.emit('pvp:join_room', { code: code.trim().toUpperCase() }, (res) => {
        if (res.ok) this.currentRoom = res.room;
        done(res);
      });
    });
  }

  public leaveRoom(): Promise<PvpAck> {
    this.currentRoom = null;
    if (!this.socket?.connected) return Promise.resolve({ ok: true });
    const socket = this.socket;
    return this.withAckTimeout((done) => {
      socket.emit('pvp:leave_room', (res) => done(res ?? { ok: true }));
    });
  }

  public sendInvite(targetPlayerId: number): Promise<PvpAck<{ inviteId: string; expiresAt: number }>> {
    const socket = this.ensureSocket();
    if (!socket) {
      return Promise.resolve({
        ok: false,
        error: 'Sem conexão com o servidor PvP.',
      });
    }
    return this.withAckTimeout((done) => {
      socket.emit('pvp:invite_send', { targetPlayerId }, (res) => done(res));
    });
  }

  public respondInvite(inviteId: string, accept: boolean): Promise<PvpAck> {
    const socket = this.ensureSocket();
    if (!socket) {
      return Promise.resolve({
        ok: false,
        error: 'Sem conexão com o servidor PvP.',
      });
    }
    return this.withAckTimeout((done) => {
      socket.emit('pvp:invite_response', { inviteId, accept }, (res) => done(res));
    });
  }

  public emitStateUpdate(payload: PvpStateUpdatePayload): void {
    this.socket?.connected && this.socket.emit('pvp:state_update', payload);
  }

  public emitDash(payload: PvpDashPayload): void {
    this.socket?.connected && this.socket.emit('pvp:dash', payload);
  }

  public emitAttack(payload: PvpAttackPayload): void {
    this.socket?.connected && this.socket.emit('pvp:attack', payload);
  }

  public emitDamage(payload: PvpDamagePayload): void {
    this.socket?.connected && this.socket.emit('pvp:damage', payload);
  }

  public emitSwitch(payload: PvpSwitchPayload): void {
    this.socket?.connected && this.socket.emit('pvp:switch', payload);
  }

  public emitForfeit(roomCode: string): void {
    this.socket?.connected && this.socket.emit('pvp:forfeit', { roomCode });
  }
}

export const pvpSocketService = new PvpSocketService();
