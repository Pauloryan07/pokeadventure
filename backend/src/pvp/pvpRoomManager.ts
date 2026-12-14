import crypto from 'node:crypto';
import type { PlayerPokemon } from '../models/types.js';
import { pokemonRepository } from '../repositories/pokemon.repository.js';
import type {
  PvpArenaTheme,
  PvpBattleEndPayload,
  PvpBattleStartPayload,
  PvpDamagePayload,
  PvpInviteReceivedPayload,
  PvpInviteResultPayload,
  PvpMatchReadyPayload,
  PvpOnlinePlayer,
  PvpPlayerStatus,
  PvpRoomParticipant,
  PvpRoomSide,
  PvpRoomSnapshot,
} from './pvpTypes.js';

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const ROOM_CODE_LENGTH = 6;
const INVITE_TIMEOUT_MS = 15_000;
const STATE_UPDATE_MIN_INTERVAL_MS = 28; // ~35Hz teto no servidor (clientes emitem a 25Hz)
const ARENA_THEMES: readonly PvpArenaTheme[] = ['GRASS', 'ROUTE', 'CAVE'];

export interface ConnectedPlayer {
  socketId: string;
  playerId: number;
  username: string;
  character: string;
  status: PvpPlayerStatus;
  roomCode: string | null;
}

interface PvpRoomPlayerInternal {
  playerId: number;
  socketId: string;
  username: string;
  character: string;
  side: PvpRoomSide;
  ready: boolean;
  team: PlayerPokemon[];
  teamHp: Map<number, number>;
  activePokemonId: number;
}

interface PvpRoomInternal {
  code: string;
  hostPlayerId: number;
  status: 'waiting' | 'ready' | 'in_battle';
  arenaTheme: PvpArenaTheme;
  players: Map<number, PvpRoomPlayerInternal>;
  startedAt: number | null;
  lastStateUpdateAt: Map<number, number>;
  ended: boolean;
}

interface PvpInviteInternal {
  inviteId: string;
  fromPlayerId: number;
  fromSocketId: string;
  fromUsername: string;
  fromCharacter: string;
  targetPlayerId: number;
  targetSocketId: string;
  targetUsername: string;
  expiresAt: number;
  timer: NodeJS.Timeout;
}

export class PresenceManager {
  private bySocketId = new Map<string, ConnectedPlayer>();
  private byPlayerId = new Map<number, ConnectedPlayer>();

  public register(
    socketId: string,
    playerId: number,
    username: string,
    character: string
  ): { player: ConnectedPlayer; replacedSocketId: string | null } {
    const existing = this.byPlayerId.get(playerId);
    const replacedSocketId = existing && existing.socketId !== socketId ? existing.socketId : null;
    if (existing) {
      this.bySocketId.delete(existing.socketId);
    }

    const player: ConnectedPlayer = {
      socketId,
      playerId,
      username,
      character,
      status: 'idle',
      roomCode: null,
    };

    this.bySocketId.set(socketId, player);
    this.byPlayerId.set(playerId, player);
    return { player, replacedSocketId };
  }

  public unregisterBySocket(socketId: string): ConnectedPlayer | null {
    const entry = this.bySocketId.get(socketId);
    if (!entry) return null;
    this.bySocketId.delete(socketId);
    const byId = this.byPlayerId.get(entry.playerId);
    if (byId && byId.socketId === socketId) {
      this.byPlayerId.delete(entry.playerId);
      return entry;
    }
    return null;
  }

  public getBySocket(socketId: string): ConnectedPlayer | null {
    return this.bySocketId.get(socketId) ?? null;
  }

  public getByPlayerId(playerId: number): ConnectedPlayer | null {
    return this.byPlayerId.get(playerId) ?? null;
  }

  public setStatus(playerId: number, status: PvpPlayerStatus): boolean {
    const entry = this.byPlayerId.get(playerId);
    if (!entry) return false;
    if (entry.status === status) return false;
    entry.status = status;
    return true;
  }

  public setRoomCode(playerId: number, roomCode: string | null): void {
    const entry = this.byPlayerId.get(playerId);
    if (entry) entry.roomCode = roomCode;
  }

  public listOnline(): PvpOnlinePlayer[] {
    const list: PvpOnlinePlayer[] = [];
    for (const p of this.byPlayerId.values()) {
      list.push({
        playerId: p.playerId,
        username: p.username,
        character: p.character,
        status: p.status,
      });
    }
    list.sort((a, b) => a.username.localeCompare(b.username, 'pt-BR'));
    return list;
  }
}

export interface DisconnectOutcome {
  disconnectedPlayer: ConnectedPlayer | null;
  roomClosed: { code: string; notifySocketId: string; reason: string } | null;
  battleEnd: { notifySocketId: string; payload: PvpBattleEndPayload } | null;
  cancelledInvites: Array<{ notifySocketId: string; payload: PvpInviteResultPayload }>;
}

export class PvpRoomManager {
  public readonly presence = new PresenceManager();
  private rooms = new Map<string, PvpRoomInternal>();
  private invites = new Map<string, PvpInviteInternal>();

  private generateUniqueRoomCode(): string {
    for (let attempt = 0; attempt < 100; attempt++) {
      const bytes = crypto.randomBytes(ROOM_CODE_LENGTH);
      let code = '';
      for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
        code += ROOM_CODE_ALPHABET[bytes[i] % ROOM_CODE_ALPHABET.length];
      }
      if (!this.rooms.has(code)) return code;
    }
    return `P${Date.now().toString(36).toUpperCase().slice(-5)}`;
  }

  private pickArenaTheme(requested?: PvpArenaTheme): PvpArenaTheme {
    if (requested && ARENA_THEMES.includes(requested)) return requested;
    return ARENA_THEMES[Math.floor(Math.random() * ARENA_THEMES.length)];
  }

  private toSnapshot(room: PvpRoomInternal): PvpRoomSnapshot {
    const players: PvpRoomParticipant[] = Array.from(room.players.values()).map((p) => ({
      playerId: p.playerId,
      username: p.username,
      character: p.character,
      side: p.side,
      ready: p.ready,
    }));
    return {
      code: room.code,
      hostPlayerId: room.hostPlayerId,
      status: room.status,
      players,
      arenaTheme: room.arenaTheme,
    };
  }

  private buildMatchReady(room: PvpRoomInternal): PvpMatchReadyPayload | null {
    const list = Array.from(room.players.values());
    const host = list.find((p) => p.side === 'HOST');
    const guest = list.find((p) => p.side === 'GUEST');
    if (!host || !guest) return null;
    return {
      roomCode: room.code,
      arenaTheme: room.arenaTheme,
      host: {
        playerId: host.playerId,
        username: host.username,
        character: host.character,
        side: 'HOST',
        ready: host.ready,
      },
      guest: {
        playerId: guest.playerId,
        username: guest.username,
        character: guest.character,
        side: 'GUEST',
        ready: guest.ready,
      },
    };
  }

  public getRoomByCode(code: string): PvpRoomInternal | null {
    return this.rooms.get(code.trim().toUpperCase()) ?? null;
  }

  public getOpponentSocketId(roomCode: string, senderPlayerId: number): string | null {
    const room = this.rooms.get(roomCode);
    if (!room) return null;
    for (const participant of room.players.values()) {
      if (participant.playerId !== senderPlayerId) {
        return participant.socketId;
      }
    }
    return null;
  }

  public getRoomSocketIds(roomCode: string): string[] {
    const room = this.rooms.get(roomCode);
    if (!room) return [];
    return Array.from(room.players.values()).map((p) => p.socketId);
  }

  public destroyRoom(roomCode: string): string[] {
    const room = this.rooms.get(roomCode.trim().toUpperCase());
    if (!room) return [];
    const socketIds = Array.from(room.players.values()).map((p) => p.socketId);
    this.destroyRoomAndResetPlayers(room);
    return socketIds;
  }

  private cancelPendingInvitesForPlayers(
    playerIds: readonly number[],
    reason: string
  ): Array<{ notifySocketIds: string[]; payload: PvpInviteResultPayload }> {
    const idSet = new Set(playerIds);
    const cancelled: Array<{ notifySocketIds: string[]; payload: PvpInviteResultPayload }> = [];
    for (const [id, inv] of this.invites.entries()) {
      if (idSet.has(inv.fromPlayerId) || idSet.has(inv.targetPlayerId)) {
        clearTimeout(inv.timer);
        this.invites.delete(id);
        const notifySocketIds: string[] = [];
        if (inv.fromSocketId) notifySocketIds.push(inv.fromSocketId);
        if (inv.targetSocketId && inv.targetSocketId !== inv.fromSocketId) {
          notifySocketIds.push(inv.targetSocketId);
        }
        cancelled.push({
          notifySocketIds,
          payload: {
            inviteId: id,
            targetPlayerId: inv.targetPlayerId,
            targetUsername: inv.targetUsername,
            accepted: false,
            reason,
          },
        });
      }
    }
    return cancelled;
  }

  public createRoom(
    playerId: number,
    arenaTheme?: PvpArenaTheme
  ):
    | {
        ok: true;
        room: PvpRoomSnapshot;
        cancelledInvites: Array<{ notifySocketIds: string[]; payload: PvpInviteResultPayload }>;
      }
    | { ok: false; error: string } {
    const player = this.presence.getByPlayerId(playerId);
    if (!player) return { ok: false, error: 'Jogador não autenticado na sessão PvP.' };
    if (player.status !== 'idle' || player.roomCode) {
      return { ok: false, error: 'Você já está em uma sala ou batalha.' };
    }

    const cancelledInvites = this.cancelPendingInvitesForPlayers(
      [playerId],
      `${player.username} criou uma sala PvP.`
    );

    const code = this.generateUniqueRoomCode();
    const room: PvpRoomInternal = {
      code,
      hostPlayerId: playerId,
      status: 'waiting',
      arenaTheme: this.pickArenaTheme(arenaTheme),
      players: new Map(),
      startedAt: null,
      lastStateUpdateAt: new Map(),
      ended: false,
    };

    room.players.set(playerId, {
      playerId,
      socketId: player.socketId,
      username: player.username,
      character: player.character,
      side: 'HOST',
      ready: true,
      team: [],
      teamHp: new Map(),
      activePokemonId: 0,
    });

    this.rooms.set(code, room);
    this.presence.setStatus(playerId, 'in_lobby');
    this.presence.setRoomCode(playerId, code);

    return { ok: true, room: this.toSnapshot(room), cancelledInvites };
  }

  public joinRoom(
    playerId: number,
    rawCode: string
  ):
    | {
        ok: true;
        room: PvpRoomSnapshot;
        matchReady: PvpMatchReadyPayload;
        hostSocketId: string;
        guestSocketId: string;
        cancelledInvites: Array<{ notifySocketIds: string[]; payload: PvpInviteResultPayload }>;
      }
    | { ok: false; error: string } {
    const player = this.presence.getByPlayerId(playerId);
    if (!player) return { ok: false, error: 'Jogador não autenticado na sessão PvP.' };
    if (player.status !== 'idle' || player.roomCode) {
      return { ok: false, error: 'Saia da sala atual antes de entrar em outra.' };
    }

    const code = rawCode.trim().toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(code)) {
      return { ok: false, error: 'Código inválido. Use o código de 6 caracteres da sala.' };
    }

    const room = this.rooms.get(code);
    if (!room) {
      return { ok: false, error: `Sala ${code} não encontrada.` };
    }
    if (room.status !== 'waiting') {
      return { ok: false, error: 'Esta sala já iniciou a batalha.' };
    }
    if (room.players.size >= 2) {
      return { ok: false, error: 'Esta sala já está cheia (2/2 jogadores).' };
    }
    if (room.players.has(playerId)) {
      return { ok: false, error: 'Você já está nesta sala.' };
    }

    const host = room.players.get(room.hostPlayerId);
    if (!host) {
      this.rooms.delete(code);
      return { ok: false, error: 'A sala não está mais disponível.' };
    }

    const cancelledInvites = this.cancelPendingInvitesForPlayers(
      [playerId, host.playerId],
      `${player.username} entrou em outra batalha PvP.`
    );

    room.players.set(playerId, {
      playerId,
      socketId: player.socketId,
      username: player.username,
      character: player.character,
      side: 'GUEST',
      ready: true,
      team: [],
      teamHp: new Map(),
      activePokemonId: 0,
    });
    room.status = 'ready';

    this.presence.setStatus(playerId, 'in_lobby');
    this.presence.setRoomCode(playerId, code);

    const matchReady = this.buildMatchReady(room)!;
    return {
      ok: true,
      room: this.toSnapshot(room),
      matchReady,
      hostSocketId: host.socketId,
      guestSocketId: player.socketId,
      cancelledInvites,
    };
  }

  public sendInvite(
    fromPlayerId: number,
    targetPlayerId: number,
    onExpire: (fromSocketId: string, targetSocketId: string, result: PvpInviteResultPayload) => void
  ):
    | {
        ok: true;
        inviteId: string;
        expiresAt: number;
        targetSocketId: string;
        payload: PvpInviteReceivedPayload;
      }
    | { ok: false; error: string } {
    if (fromPlayerId === targetPlayerId) {
      return { ok: false, error: 'Você não pode desafiar a si mesmo.' };
    }

    const sender = this.presence.getByPlayerId(fromPlayerId);
    if (!sender) return { ok: false, error: 'Sua conexão PvP não está ativa.' };
    if (sender.status !== 'idle' || sender.roomCode) {
      return { ok: false, error: 'Você precisa estar disponível para enviar um desafio.' };
    }

    const target = this.presence.getByPlayerId(targetPlayerId);
    if (!target) {
      return { ok: false, error: 'O jogador não está online no momento.' };
    }
    if (target.status !== 'idle' || target.roomCode) {
      const stateCopy = target.status === 'in_battle' ? 'em batalha' : 'em um lobby';
      return { ok: false, error: `${target.username} já está ${stateCopy}.` };
    }

    for (const inv of this.invites.values()) {
      if (inv.fromPlayerId === fromPlayerId && inv.targetPlayerId === targetPlayerId) {
        return { ok: false, error: `Já existe um convite pendente para ${target.username}.` };
      }
    }

    const inviteId = crypto.randomBytes(8).toString('hex');
    const expiresAt = Date.now() + INVITE_TIMEOUT_MS;

    const timer = setTimeout(() => {
      const pending = this.invites.get(inviteId);
      if (!pending) return;
      this.invites.delete(inviteId);
      onExpire(pending.fromSocketId, pending.targetSocketId, {
        inviteId,
        targetPlayerId: pending.targetPlayerId,
        targetUsername: pending.targetUsername,
        accepted: false,
        reason: `O convite para ${pending.targetUsername} expirou.`,
      });
    }, INVITE_TIMEOUT_MS);

    const invite: PvpInviteInternal = {
      inviteId,
      fromPlayerId: sender.playerId,
      fromSocketId: sender.socketId,
      fromUsername: sender.username,
      fromCharacter: sender.character,
      targetPlayerId: target.playerId,
      targetSocketId: target.socketId,
      targetUsername: target.username,
      expiresAt,
      timer,
    };

    this.invites.set(inviteId, invite);

    return {
      ok: true,
      inviteId,
      expiresAt,
      targetSocketId: target.socketId,
      payload: {
        inviteId,
        fromPlayerId: sender.playerId,
        fromUsername: sender.username,
        fromCharacter: sender.character,
        expiresAt,
        timeoutMs: INVITE_TIMEOUT_MS,
      },
    };
  }

  public respondInvite(
    responderPlayerId: number,
    inviteId: string,
    accept: boolean
  ):
    | {
        ok: true;
        accepted: false;
        fromSocketId: string;
        resultPayload: PvpInviteResultPayload;
      }
    | {
        ok: true;
        accepted: true;
        fromSocketId: string;
        responderSocketId: string;
        resultPayload: PvpInviteResultPayload;
        room: PvpRoomSnapshot;
        matchReady: PvpMatchReadyPayload;
        cancelledInvites: Array<{ notifySocketIds: string[]; payload: PvpInviteResultPayload }>;
      }
    | {
        ok: false;
        error: string;
        notifySender?: { socketId: string; payload: PvpInviteResultPayload };
      } {
    const invite = this.invites.get(inviteId);
    if (!invite) {
      return { ok: false, error: 'Convite expirado ou não encontrado.' };
    }
    if (invite.targetPlayerId !== responderPlayerId) {
      return { ok: false, error: 'Este convite não pertence à sua conta.' };
    }

    clearTimeout(invite.timer);
    this.invites.delete(inviteId);

    const sender = this.presence.getByPlayerId(invite.fromPlayerId);
    const responder = this.presence.getByPlayerId(responderPlayerId);

    if (!accept) {
      return {
        ok: true,
        accepted: false,
        fromSocketId: sender?.socketId ?? invite.fromSocketId,
        resultPayload: {
          inviteId,
          targetPlayerId: invite.targetPlayerId,
          targetUsername: responder?.username ?? invite.targetUsername,
          accepted: false,
          reason: `${responder?.username ?? invite.targetUsername} recusou o desafio.`,
        },
      };
    }

    if (!sender || sender.status !== 'idle' || sender.roomCode) {
      return {
        ok: false,
        error: `${invite.fromUsername} não está mais disponível para batalhar.`,
        notifySender: sender
          ? {
              socketId: sender.socketId,
              payload: {
                inviteId,
                targetPlayerId: invite.targetPlayerId,
                targetUsername: responder?.username ?? invite.targetUsername,
                accepted: false,
                reason: 'O desafio não pôde ser iniciado porque você não estava mais disponível.',
              },
            }
          : undefined,
      };
    }
    if (!responder || responder.status !== 'idle' || responder.roomCode) {
      return {
        ok: false,
        error: 'Você não está disponível para aceitar o desafio agora.',
        notifySender: {
          socketId: sender.socketId,
          payload: {
            inviteId,
            targetPlayerId: invite.targetPlayerId,
            targetUsername: responder?.username ?? invite.targetUsername,
            accepted: false,
            reason: `${responder?.username ?? invite.targetUsername} não está mais disponível.`,
          },
        },
      };
    }

    const cancelledInvites = this.cancelPendingInvitesForPlayers(
      [sender.playerId, responder.playerId],
      'O jogador já entrou em uma partida PvP.'
    );

    // Cria sala privada automaticamente e move ambos os jogadores para ela
    const code = this.generateUniqueRoomCode();
    const room: PvpRoomInternal = {
      code,
      hostPlayerId: sender.playerId,
      status: 'ready',
      arenaTheme: this.pickArenaTheme(),
      players: new Map(),
      startedAt: null,
      lastStateUpdateAt: new Map(),
      ended: false,
    };

    room.players.set(sender.playerId, {
      playerId: sender.playerId,
      socketId: sender.socketId,
      username: sender.username,
      character: sender.character,
      side: 'HOST',
      ready: true,
      team: [],
      teamHp: new Map(),
      activePokemonId: 0,
    });

    room.players.set(responder.playerId, {
      playerId: responder.playerId,
      socketId: responder.socketId,
      username: responder.username,
      character: responder.character,
      side: 'GUEST',
      ready: true,
      team: [],
      teamHp: new Map(),
      activePokemonId: 0,
    });

    this.rooms.set(code, room);
    this.presence.setStatus(sender.playerId, 'in_lobby');
    this.presence.setRoomCode(sender.playerId, code);
    this.presence.setStatus(responder.playerId, 'in_lobby');
    this.presence.setRoomCode(responder.playerId, code);

    const matchReady = this.buildMatchReady(room)!;
    return {
      ok: true,
      accepted: true,
      fromSocketId: sender.socketId,
      responderSocketId: responder.socketId,
      resultPayload: {
        inviteId,
        targetPlayerId: responder.playerId,
        targetUsername: responder.username,
        accepted: true,
      },
      room: this.toSnapshot(room),
      matchReady,
      cancelledInvites,
    };
  }

  public async startBattle(roomCode: string): Promise<
    | {
        ok: true;
        hostSocketId: string;
        guestSocketId: string;
        forHost: PvpBattleStartPayload;
        forGuest: PvpBattleStartPayload;
      }
    | { ok: false; error: string; socketIdsToNotify: string[] }
  > {
    const room = this.rooms.get(roomCode);
    if (!room) return { ok: false, error: 'Sala não encontrada.', socketIdsToNotify: [] };

    const list = Array.from(room.players.values());
    const host = list.find((p) => p.side === 'HOST');
    const guest = list.find((p) => p.side === 'GUEST');
    if (!host || !guest) {
      return {
        ok: false,
        error: 'A sala precisa de 2 jogadores para iniciar.',
        socketIdsToNotify: list.map((p) => p.socketId),
      };
    }

    const [rawHostTeam, rawGuestTeam] = await Promise.all([
      pokemonRepository.findByTrainer(host.playerId),
      pokemonRepository.findByTrainer(guest.playerId),
    ]);

    // Revalida estado após I/O assíncrono (evita race condition se alguém saiu ou desconectou)
    const currentRoom = this.rooms.get(roomCode);
    const currentHost = this.presence.getByPlayerId(host.playerId);
    const currentGuest = this.presence.getByPlayerId(guest.playerId);
    if (
      !currentRoom ||
      currentRoom !== room ||
      room.ended ||
      !currentHost ||
      !currentGuest ||
      currentHost.socketId !== host.socketId ||
      currentGuest.socketId !== guest.socketId
    ) {
      if (currentRoom === room && !room.ended) {
        this.destroyRoomAndResetPlayers(room);
      }
      const notify: string[] = [];
      if (currentHost && currentHost.socketId === host.socketId) notify.push(currentHost.socketId);
      if (currentGuest && currentGuest.socketId === guest.socketId) notify.push(currentGuest.socketId);
      return {
        ok: false,
        error: 'Um dos jogadores desconectou antes do início da batalha.',
        socketIdsToNotify: notify,
      };
    }

    const hostTeam = rawHostTeam.slice(0, 6);
    const guestTeam = rawGuestTeam.slice(0, 6);

    if (hostTeam.length === 0) {
      this.destroyRoomAndResetPlayers(room);
      return {
        ok: false,
        error: `${host.username} ainda não possui Pokémon na equipe.`,
        socketIdsToNotify: [host.socketId, guest.socketId],
      };
    }
    if (guestTeam.length === 0) {
      this.destroyRoomAndResetPlayers(room);
      return {
        ok: false,
        error: `${guest.username} ainda não possui Pokémon na equipe.`,
        socketIdsToNotify: [host.socketId, guest.socketId],
      };
    }

    // Em batalhas PvP amistosas na arena, garante equipe pronta com HP cheio na cópia da partida
    // (sem alterar o HP salvo na campanha PvE no banco de dados).
    const preparedHostTeam = hostTeam.map((p) => ({
      ...p,
      current_hp: Math.max(1, p.max_hp),
    }));
    const preparedGuestTeam = guestTeam.map((p) => ({
      ...p,
      current_hp: Math.max(1, p.max_hp),
    }));

    host.team = preparedHostTeam;
    host.teamHp = new Map(preparedHostTeam.map((p) => [p.id, p.current_hp]));
    host.activePokemonId = (preparedHostTeam.find((p) => p.is_active) ?? preparedHostTeam[0]).id;

    guest.team = preparedGuestTeam;
    guest.teamHp = new Map(preparedGuestTeam.map((p) => [p.id, p.current_hp]));
    guest.activePokemonId = (preparedGuestTeam.find((p) => p.is_active) ?? preparedGuestTeam[0]).id;

    room.status = 'in_battle';
    room.startedAt = Date.now();
    this.presence.setStatus(host.playerId, 'in_battle');
    this.presence.setStatus(guest.playerId, 'in_battle');

    const startedAt = room.startedAt;
    const forHost: PvpBattleStartPayload = {
      roomCode: room.code,
      arenaTheme: room.arenaTheme,
      yourSide: 'HOST',
      yourPlayer: { playerId: host.playerId, username: host.username, character: host.character },
      opponentPlayer: { playerId: guest.playerId, username: guest.username, character: guest.character },
      yourTeam: preparedHostTeam,
      opponentTeam: preparedGuestTeam,
      startedAt,
    };

    const forGuest: PvpBattleStartPayload = {
      roomCode: room.code,
      arenaTheme: room.arenaTheme,
      yourSide: 'GUEST',
      yourPlayer: { playerId: guest.playerId, username: guest.username, character: guest.character },
      opponentPlayer: { playerId: host.playerId, username: host.username, character: host.character },
      yourTeam: preparedGuestTeam,
      opponentTeam: preparedHostTeam,
      startedAt,
    };

    return {
      ok: true,
      hostSocketId: host.socketId,
      guestSocketId: guest.socketId,
      forHost,
      forGuest,
    };
  }

  public allowStateUpdate(roomCode: string, playerId: number): boolean {
    const room = this.rooms.get(roomCode);
    if (!room || room.status !== 'in_battle' || room.ended || !room.players.has(playerId)) {
      return false;
    }
    const now = Date.now();
    const last = room.lastStateUpdateAt.get(playerId) ?? 0;
    if (now - last < STATE_UPDATE_MIN_INTERVAL_MS) {
      return false;
    }
    room.lastStateUpdateAt.set(playerId, now);
    return true;
  }

  public isActiveBattleMember(roomCode: string, playerId: number): boolean {
    const room = this.rooms.get(roomCode);
    return Boolean(room && room.status === 'in_battle' && !room.ended && room.players.has(playerId));
  }

  public applyHeal(roomCode: string, playerId: number, healAmount: number): void {
    const room = this.rooms.get(roomCode);
    if (!room || room.status !== 'in_battle' || room.ended) return;
    const player = room.players.get(playerId);
    if (!player || !Number.isFinite(healAmount) || healAmount <= 0) return;
    const activeMon = player.team.find((m) => m.id === player.activePokemonId);
    if (!activeMon) return;
    const current = player.teamHp.get(activeMon.id) ?? 0;
    if (current <= 0) return;
    player.teamHp.set(activeMon.id, Math.min(activeMon.max_hp, current + Math.round(healAmount)));
  }

  public applySwitch(roomCode: string, playerId: number, pokemonId: number): boolean {
    const room = this.rooms.get(roomCode);
    if (!room || room.status !== 'in_battle' || room.ended) return false;
    const player = room.players.get(playerId);
    if (!player) return false;
    const hp = player.teamHp.get(pokemonId) ?? 0;
    if (hp <= 0) return false;
    player.activePokemonId = pokemonId;
    return true;
  }

  public applyDamage(
    roomCode: string,
    attackerPlayerId: number,
    payload: PvpDamagePayload
  ): {
    roomSocketIds: string[];
    authoritativePayload: PvpDamagePayload;
    battleEnd: PvpBattleEndPayload | null;
  } | null {
    const room = this.rooms.get(roomCode);
    if (!room || room.status !== 'in_battle' || room.ended) return null;

    const attacker = room.players.get(attackerPlayerId);
    const target = room.players.get(payload.targetPlayerId);
    if (!attacker || !target || attacker.playerId === target.playerId) return null;
    if (!Number.isFinite(payload.damage) || payload.damage <= 0) return null;

    // Aplica dano apenas ao Pokémon atualmente ativo do alvo (ignora acertos atrasados em reservas)
    const targetMon = target.team.find((m) => m.id === target.activePokemonId);
    if (!targetMon || targetMon.id !== payload.targetPokemonId) return null;

    const prevHp = target.teamHp.get(targetMon.id) ?? 0;
    if (prevHp <= 0) return null;

    const safeDamage = Math.max(1, Math.min(targetMon.max_hp, Math.round(payload.damage)));
    const remainingHp = Math.max(0, prevHp - safeDamage);
    target.teamHp.set(targetMon.id, remainingHp);

    let attackerHealAmount: number | undefined;
    let attackerRemainingHp: number | undefined;
    if (
      typeof payload.attackerHealAmount === 'number' &&
      Number.isFinite(payload.attackerHealAmount) &&
      payload.attackerHealAmount > 0
    ) {
      const attackerMon = attacker.team.find((m) => m.id === attacker.activePokemonId);
      if (attackerMon) {
        const attackerPrevHp = attacker.teamHp.get(attackerMon.id) ?? 0;
        if (attackerPrevHp > 0) {
          const safeHeal = Math.max(1, Math.min(attackerMon.max_hp, Math.round(payload.attackerHealAmount)));
          const nextAttackerHp = Math.min(attackerMon.max_hp, attackerPrevHp + safeHeal);
          attacker.teamHp.set(attackerMon.id, nextAttackerHp);
          attackerHealAmount = safeHeal;
          attackerRemainingHp = nextAttackerHp;
        }
      }
    }

    const roomSocketIds = Array.from(room.players.values()).map((p) => p.socketId);
    const authoritativePayload: PvpDamagePayload = {
      ...payload,
      roomCode: room.code,
      attackerPlayerId: attacker.playerId,
      targetPlayerId: target.playerId,
      targetPokemonId: targetMon.id,
      damage: safeDamage,
      remainingHp,
      attackerHealAmount,
      attackerRemainingHp,
    };

    const anyAlive = Array.from(target.teamHp.values()).some((hp) => hp > 0);
    if (anyAlive) {
      return { roomSocketIds, authoritativePayload, battleEnd: null };
    }

    const durationSeconds = room.startedAt
      ? Math.max(1, Math.round((Date.now() - room.startedAt) / 1000))
      : 1;
    const battleEnd: PvpBattleEndPayload = {
      roomCode: room.code,
      winnerPlayerId: attacker.playerId,
      loserPlayerId: target.playerId,
      winnerUsername: attacker.username,
      loserUsername: target.username,
      reason: 'KNOCKOUT',
      durationSeconds,
    };

    this.destroyRoomAndResetPlayers(room);
    return { roomSocketIds, authoritativePayload, battleEnd };
  }

  public forfeitBattle(
    roomCode: string,
    playerId: number
  ): { roomSocketIds: string[]; battleEnd: PvpBattleEndPayload } | null {
    const room = this.rooms.get(roomCode);
    if (!room || room.status !== 'in_battle' || room.ended) return null;

    const loser = room.players.get(playerId);
    const winner = Array.from(room.players.values()).find((p) => p.playerId !== playerId);
    if (!loser || !winner) return null;

    const roomSocketIds = [loser.socketId, winner.socketId];
    const durationSeconds = room.startedAt
      ? Math.max(1, Math.round((Date.now() - room.startedAt) / 1000))
      : 1;

    const battleEnd: PvpBattleEndPayload = {
      roomCode: room.code,
      winnerPlayerId: winner.playerId,
      loserPlayerId: loser.playerId,
      winnerUsername: winner.username,
      loserUsername: loser.username,
      reason: 'FORFEIT',
      durationSeconds,
    };

    this.destroyRoomAndResetPlayers(room);
    return { roomSocketIds, battleEnd };
  }

  public leaveRoom(playerId: number): {
    roomClosed: { code: string; notifySocketId: string; reason: string } | null;
    battleEnd: { notifySocketId: string; payload: PvpBattleEndPayload } | null;
  } {
    const player = this.presence.getByPlayerId(playerId);
    if (!player || !player.roomCode) {
      return { roomClosed: null, battleEnd: null };
    }
    const room = this.rooms.get(player.roomCode);
    if (!room) {
      this.presence.setRoomCode(playerId, null);
      this.presence.setStatus(playerId, 'idle');
      return { roomClosed: null, battleEnd: null };
    }

    const other = Array.from(room.players.values()).find((p) => p.playerId !== playerId);

    if (room.status === 'in_battle' && !room.ended && other) {
      const durationSeconds = room.startedAt
        ? Math.max(1, Math.round((Date.now() - room.startedAt) / 1000))
        : 1;
      const payload: PvpBattleEndPayload = {
        roomCode: room.code,
        winnerPlayerId: other.playerId,
        loserPlayerId: player.playerId,
        winnerUsername: other.username,
        loserUsername: player.username,
        reason: 'FORFEIT',
        durationSeconds,
      };
      this.destroyRoomAndResetPlayers(room);
      return { roomClosed: null, battleEnd: { notifySocketId: other.socketId, payload } };
    }

    const code = room.code;
    this.destroyRoomAndResetPlayers(room);
    return {
      roomClosed: other
        ? {
            code,
            notifySocketId: other.socketId,
            reason: `${player.username} saiu da sala.`,
          }
        : null,
      battleEnd: null,
    };
  }

  public handleDisconnect(socketId: string): DisconnectOutcome {
    const disconnected = this.presence.unregisterBySocket(socketId);
    if (!disconnected) {
      return {
        disconnectedPlayer: null,
        roomClosed: null,
        battleEnd: null,
        cancelledInvites: [],
      };
    }

    const cancelledInvites: DisconnectOutcome['cancelledInvites'] = [];
    for (const [id, inv] of this.invites.entries()) {
      if (inv.fromPlayerId === disconnected.playerId || inv.targetPlayerId === disconnected.playerId) {
        clearTimeout(inv.timer);
        this.invites.delete(id);
        const notifySocketId =
          inv.fromPlayerId === disconnected.playerId ? inv.targetSocketId : inv.fromSocketId;
        cancelledInvites.push({
          notifySocketId,
          payload: {
            inviteId: id,
            targetPlayerId: inv.targetPlayerId,
            targetUsername: inv.targetUsername,
            accepted: false,
            reason: `${disconnected.username} desconectou.`,
          },
        });
      }
    }

    if (!disconnected.roomCode) {
      return {
        disconnectedPlayer: disconnected,
        roomClosed: null,
        battleEnd: null,
        cancelledInvites,
      };
    }

    const room = this.rooms.get(disconnected.roomCode);
    if (!room) {
      return {
        disconnectedPlayer: disconnected,
        roomClosed: null,
        battleEnd: null,
        cancelledInvites,
      };
    }

    const other = Array.from(room.players.values()).find(
      (p) => p.playerId !== disconnected.playerId
    );

    if (room.status === 'in_battle' && !room.ended && other) {
      const durationSeconds = room.startedAt
        ? Math.max(1, Math.round((Date.now() - room.startedAt) / 1000))
        : 1;
      const payload: PvpBattleEndPayload = {
        roomCode: room.code,
        winnerPlayerId: other.playerId,
        loserPlayerId: disconnected.playerId,
        winnerUsername: other.username,
        loserUsername: disconnected.username,
        reason: 'DISCONNECT',
        durationSeconds,
      };
      this.destroyRoomAndResetPlayers(room);
      return {
        disconnectedPlayer: disconnected,
        roomClosed: null,
        battleEnd: { notifySocketId: other.socketId, payload },
        cancelledInvites,
      };
    }

    const code = room.code;
    this.destroyRoomAndResetPlayers(room);
    return {
      disconnectedPlayer: disconnected,
      roomClosed: other
        ? {
            code,
            notifySocketId: other.socketId,
            reason: `${disconnected.username} desconectou da sala.`,
          }
        : null,
      battleEnd: null,
      cancelledInvites,
    };
  }

  private destroyRoomAndResetPlayers(room: PvpRoomInternal): void {
    room.ended = true;
    this.rooms.delete(room.code);
    for (const participant of room.players.values()) {
      this.presence.setRoomCode(participant.playerId, null);
      this.presence.setStatus(participant.playerId, 'idle');
    }
  }
}

export const pvpRoomManager = new PvpRoomManager();
