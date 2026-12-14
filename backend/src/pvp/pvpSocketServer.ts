import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import { env } from '../config/env.js';
import { authService } from '../services/auth.service.js';
import { pvpRoomManager, type DisconnectOutcome } from './pvpRoomManager.js';
import type {
  ClientToServerEvents,
  InterServerEvents,
  PvpSocketData,
  ServerToClientEvents,
} from './pvpTypes.js';

export type PvpIoServer = Server<
  ClientToServerEvents,
  ServerToClientEvents,
  InterServerEvents,
  PvpSocketData
>;

function extractHandshakeToken(auth: Record<string, unknown>, headerAuth: string | undefined): string {
  if (typeof auth.token === 'string' && auth.token.trim().length > 0) {
    return auth.token.trim();
  }
  if (headerAuth && headerAuth.startsWith('Bearer ')) {
    return headerAuth.slice(7).trim();
  }
  return '';
}

function broadcastPresence(io: PvpIoServer): void {
  io.emit('pvp:presence_list', { players: pvpRoomManager.presence.listOnline() });
}

function emitDisconnectOutcome(io: PvpIoServer, outcome: DisconnectOutcome): void {
  for (const cancelled of outcome.cancelledInvites) {
    io.to(cancelled.notifySocketId).emit('pvp:invite_result', cancelled.payload);
  }
  if (outcome.roomClosed) {
    io.sockets.sockets.get(outcome.roomClosed.notifySocketId)?.leave(`pvp:${outcome.roomClosed.code}`);
    io.to(outcome.roomClosed.notifySocketId).emit('pvp:room_closed', {
      code: outcome.roomClosed.code,
      reason: outcome.roomClosed.reason,
    });
  }
  if (outcome.battleEnd) {
    io.sockets.sockets
      .get(outcome.battleEnd.notifySocketId)
      ?.leave(`pvp:${outcome.battleEnd.payload.roomCode}`);
    io.to(outcome.battleEnd.notifySocketId).emit('pvp:battle_end', outcome.battleEnd.payload);
  }
}

async function launchRoomBattle(io: PvpIoServer, roomCode: string): Promise<void> {
  try {
    const startResult = await pvpRoomManager.startBattle(roomCode);
    if (!startResult.ok) {
      const channel = `pvp:${roomCode}`;
      for (const sid of startResult.socketIdsToNotify) {
        io.sockets.sockets.get(sid)?.leave(channel);
        io.to(sid).emit('pvp:room_closed', { code: roomCode, reason: startResult.error });
      }
      broadcastPresence(io);
      return;
    }

    io.to(startResult.hostSocketId).emit('pvp:battle_start', startResult.forHost);
    io.to(startResult.guestSocketId).emit('pvp:battle_start', startResult.forGuest);
    broadcastPresence(io);
  } catch (err) {
    console.error('[PvP] Erro ao iniciar batalha na sala', roomCode, err);
    const socketIds = pvpRoomManager.destroyRoom(roomCode);
    const channel = `pvp:${roomCode}`;
    for (const sid of socketIds) {
      io.sockets.sockets.get(sid)?.leave(channel);
      io.to(sid).emit('pvp:room_closed', {
        code: roomCode,
        reason: 'Erro interno ao preparar as equipes para a batalha PvP.',
      });
    }
    broadcastPresence(io);
  }
}

export function attachPvpSocketServer(httpServer: HttpServer): PvpIoServer {
  const allowedOrigin =
    env.corsOrigin === '*'
      ? true
      : env.corsOrigin.split(',').map((origin) => origin.trim());

  const io: PvpIoServer = new Server<
    ClientToServerEvents,
    ServerToClientEvents,
    InterServerEvents,
    PvpSocketData
  >(httpServer, {
    path: '/socket.io',
    cors: {
      origin: allowedOrigin,
      methods: ['GET', 'POST'],
    },
    pingInterval: 10_000,
    pingTimeout: 8_000,
  });

  // Autentica o socket usando o mesmo token Bearer de sessão do jogo
  io.use(async (socket, next) => {
    try {
      const token = extractHandshakeToken(
        socket.handshake.auth ?? {},
        socket.handshake.headers.authorization
      );
      if (!token) {
        next(new Error('Token de sessão obrigatório para conectar ao PvP.'));
        return;
      }
      const { account } = await authService.authenticate(token);
      socket.data.playerId = account.trainerId;
      socket.data.username = account.trainer?.name || `Treinador #${String(account.trainerId).slice(-5)}`;
      socket.data.character = account.trainer?.character || 'brendan';
      next();
    } catch {
      next(new Error('Sessão inválida ou expirada.'));
    }
  });

  io.on('connection', (socket) => {
    const { playerId, username, character } = socket.data;
    // Se já houver conexão anterior da mesma conta (ex.: aba recarregada), encerra-a de forma limpa antes de registrar a nova
    const existing = pvpRoomManager.presence.getByPlayerId(playerId);
    if (existing && existing.socketId !== socket.id) {
      const oldSocketId = existing.socketId;
      const replacedOutcome = pvpRoomManager.handleDisconnect(oldSocketId);
      emitDisconnectOutcome(io, replacedOutcome);
      io.sockets.sockets.get(oldSocketId)?.disconnect(true);
    }

    pvpRoomManager.presence.register(socket.id, playerId, username, character);
    broadcastPresence(io);

    socket.on('pvp:request_presence', () => {
      socket.emit('pvp:presence_list', { players: pvpRoomManager.presence.listOnline() });
    });

    socket.on('pvp:set_status', (payload) => {
      if (!payload || (payload.status !== 'idle' && payload.status !== 'in_lobby' && payload.status !== 'in_battle')) {
        return;
      }
      const current = pvpRoomManager.presence.getByPlayerId(playerId);
      // Não permite sobrescrever status enquanto estiver vinculado a uma sala PvP ativa
      if (!current || current.roomCode) return;
      if (pvpRoomManager.presence.setStatus(playerId, payload.status)) {
        broadcastPresence(io);
      }
    });

    socket.on('pvp:create_room', (payload, ack) => {
      const result = pvpRoomManager.createRoom(playerId, payload?.arenaTheme);
      if (!result.ok) {
        if (typeof ack === 'function') ack(result);
        return;
      }
      for (const cancelled of result.cancelledInvites) {
        for (const sid of cancelled.notifySocketIds) {
          io.to(sid).emit('pvp:invite_result', cancelled.payload);
        }
      }
      void socket.join(`pvp:${result.room.code}`);
      socket.emit('pvp:room_updated', result.room);
      broadcastPresence(io);
      if (typeof ack === 'function') ack({ ok: true, room: result.room });
    });

    socket.on('pvp:join_room', (payload, ack) => {
      const result = pvpRoomManager.joinRoom(playerId, payload?.code ?? '');
      if (!result.ok) {
        if (typeof ack === 'function') ack(result);
        return;
      }
      for (const cancelled of result.cancelledInvites) {
        for (const sid of cancelled.notifySocketIds) {
          io.to(sid).emit('pvp:invite_result', cancelled.payload);
        }
      }
      const roomChannel = `pvp:${result.room.code}`;
      void socket.join(roomChannel);
      io.to(result.hostSocketId).emit('pvp:room_updated', result.room);
      io.to(result.guestSocketId).emit('pvp:room_updated', result.room);
      io.to(result.hostSocketId).emit('pvp:match_ready', result.matchReady);
      io.to(result.guestSocketId).emit('pvp:match_ready', result.matchReady);
      broadcastPresence(io);
      if (typeof ack === 'function') ack({ ok: true, room: result.room });

      // Inicia automaticamente a sincronização dos times e a batalha na arena
      void launchRoomBattle(io, result.room.code);
    });

    socket.on('pvp:leave_room', (ack) => {
      const current = pvpRoomManager.presence.getByPlayerId(playerId);
      const prevCode = current?.roomCode ?? null;
      const outcome = pvpRoomManager.leaveRoom(playerId);

      if (prevCode) {
        void socket.leave(`pvp:${prevCode}`);
      }
      if (outcome.roomClosed) {
        io.sockets.sockets.get(outcome.roomClosed.notifySocketId)?.leave(`pvp:${outcome.roomClosed.code}`);
        io.to(outcome.roomClosed.notifySocketId).emit('pvp:room_closed', {
          code: outcome.roomClosed.code,
          reason: outcome.roomClosed.reason,
        });
      }
      if (outcome.battleEnd) {
        io.sockets.sockets.get(outcome.battleEnd.notifySocketId)?.leave(`pvp:${outcome.battleEnd.payload.roomCode}`);
        io.to(outcome.battleEnd.notifySocketId).emit('pvp:battle_end', outcome.battleEnd.payload);
      }
      broadcastPresence(io);
      if (typeof ack === 'function') ack({ ok: true });
    });

    socket.on('pvp:invite_send', (payload, ack) => {
      const targetId = Number(payload?.targetPlayerId);
      if (!Number.isInteger(targetId) || targetId <= 0) {
        if (typeof ack === 'function') ack({ ok: false, error: 'Jogador alvo inválido.' });
        return;
      }
      const result = pvpRoomManager.sendInvite(playerId, targetId, (fromSid, targetSid, expireResult) => {
        io.to(fromSid).emit('pvp:invite_result', expireResult);
        io.to(targetSid).emit('pvp:invite_result', expireResult);
      });
      if (!result.ok) {
        if (typeof ack === 'function') ack(result);
        return;
      }
      io.to(result.targetSocketId).emit('pvp:invite_received', result.payload);
      if (typeof ack === 'function') {
        ack({ ok: true, inviteId: result.inviteId, expiresAt: result.expiresAt });
      }
    });

    socket.on('pvp:invite_response', (payload, ack) => {
      const inviteId = typeof payload?.inviteId === 'string' ? payload.inviteId : '';
      const accept = Boolean(payload?.accept);
      const result = pvpRoomManager.respondInvite(playerId, inviteId, accept);

      if (!result.ok) {
        if (result.notifySender) {
          io.to(result.notifySender.socketId).emit('pvp:invite_result', result.notifySender.payload);
        }
        if (typeof ack === 'function') ack({ ok: false, error: result.error });
        return;
      }

      io.to(result.fromSocketId).emit('pvp:invite_result', result.resultPayload);

      if (!result.accepted) {
        if (typeof ack === 'function') ack({ ok: true });
        return;
      }

      for (const cancelled of result.cancelledInvites) {
        for (const sid of cancelled.notifySocketIds) {
          io.to(sid).emit('pvp:invite_result', cancelled.payload);
        }
      }

      const roomChannel = `pvp:${result.room.code}`;
      io.sockets.sockets.get(result.fromSocketId)?.join(roomChannel);
      void socket.join(roomChannel);

      io.to(result.fromSocketId).emit('pvp:room_updated', result.room);
      io.to(result.responderSocketId).emit('pvp:room_updated', result.room);
      io.to(result.fromSocketId).emit('pvp:match_ready', result.matchReady);
      io.to(result.responderSocketId).emit('pvp:match_ready', result.matchReady);
      broadcastPresence(io);

      if (typeof ack === 'function') ack({ ok: true });
      void launchRoomBattle(io, result.room.code);
    });

    // === Eventos de sincronização em tempo real na arena 2D ===

    socket.on('pvp:state_update', (payload) => {
      if (!payload?.roomCode) return;
      if (!pvpRoomManager.allowStateUpdate(payload.roomCode, playerId)) return;
      const oppSid = pvpRoomManager.getOpponentSocketId(payload.roomCode, playerId);
      if (!oppSid) return;
      io.to(oppSid).emit('pvp:state_update', { ...payload, playerId });
    });

    socket.on('pvp:dash', (payload) => {
      if (!payload?.roomCode || !pvpRoomManager.isActiveBattleMember(payload.roomCode, playerId)) return;
      const oppSid = pvpRoomManager.getOpponentSocketId(payload.roomCode, playerId);
      if (!oppSid) return;
      io.to(oppSid).emit('pvp:dash', { ...payload, playerId });
    });

    socket.on('pvp:attack', (payload) => {
      if (!payload?.roomCode || !pvpRoomManager.isActiveBattleMember(payload.roomCode, playerId)) return;
      if (typeof payload.healAmount === 'number' && payload.healAmount > 0) {
        pvpRoomManager.applyHeal(payload.roomCode, playerId, payload.healAmount);
      }
      const oppSid = pvpRoomManager.getOpponentSocketId(payload.roomCode, playerId);
      if (!oppSid) return;
      io.to(oppSid).emit('pvp:attack', { ...payload, playerId });
    });

    socket.on('pvp:damage', (payload) => {
      if (!payload?.roomCode) return;
      const outcome = pvpRoomManager.applyDamage(payload.roomCode, playerId, payload);
      if (!outcome) return;

      for (const sid of outcome.roomSocketIds) {
        io.to(sid).emit('pvp:damage', outcome.authoritativePayload);
      }

      if (outcome.battleEnd) {
        const channel = `pvp:${outcome.battleEnd.roomCode}`;
        for (const sid of outcome.roomSocketIds) {
          io.sockets.sockets.get(sid)?.leave(channel);
          io.to(sid).emit('pvp:battle_end', outcome.battleEnd);
        }
        broadcastPresence(io);
      }
    });

    socket.on('pvp:switch', (payload) => {
      if (!payload?.roomCode || !pvpRoomManager.isActiveBattleMember(payload.roomCode, playerId)) return;
      if (!pvpRoomManager.applySwitch(payload.roomCode, playerId, payload.pokemonId)) return;
      const oppSid = pvpRoomManager.getOpponentSocketId(payload.roomCode, playerId);
      if (!oppSid) return;
      io.to(oppSid).emit('pvp:switch', { ...payload, playerId });
    });

    socket.on('pvp:forfeit', (payload) => {
      if (!payload?.roomCode) return;
      const outcome = pvpRoomManager.forfeitBattle(payload.roomCode, playerId);
      if (!outcome) return;
      const channel = `pvp:${outcome.battleEnd.roomCode}`;
      for (const sid of outcome.roomSocketIds) {
        io.sockets.sockets.get(sid)?.leave(channel);
        io.to(sid).emit('pvp:battle_end', outcome.battleEnd);
      }
      broadcastPresence(io);
    });

    socket.on('disconnect', () => {
      const outcome = pvpRoomManager.handleDisconnect(socket.id);
      if (!outcome.disconnectedPlayer) return;
      emitDisconnectOutcome(io, outcome);
      broadcastPresence(io);
    });
  });

  return io;
}
