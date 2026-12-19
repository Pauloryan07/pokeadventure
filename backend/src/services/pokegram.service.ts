import { pokegramRepository } from '../repositories/pokegram.repository.js';
import { AppError } from '../utils/errors.js';

const cleanMessage = (value: string) => value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();

const LOCAL_CHAT_RADIUS_TILES = 10;
const MAX_LOCAL_CHAT_HISTORY = 250;

type LocalChatEntry = {
  id: number;
  channelType: 'LOCAL';
  groupId: null;
  senderTrainerId: number;
  senderName: string;
  message: string;
  createdAt: string;
  location: string;
  x: number;
  y: number;
};

let nextLocalMessageId = 1;
const localChatEntries: LocalChatEntry[] = [];

export class PokegramService {
  async getOverview(trainerId: number) {
    const [groups, invites, challenges] = await Promise.all([
      pokegramRepository.listGroups(trainerId),
      pokegramRepository.listPendingInvites(trainerId),
      pokegramRepository.listChallenges(trainerId),
    ]);
    return { groups, invites, challenges };
  }

  async createGroup(trainerId: number, rawName: string) {
    const name = rawName.trim().replace(/\s+/g, ' ');
    if (name.length < 2 || name.length > 32) throw new AppError('O nome do grupo deve ter de 2 a 32 caracteres.', 400);
    const groupId = await pokegramRepository.createGroup(trainerId, name);
    const groups = await pokegramRepository.listGroups(trainerId);
    const group = groups.find((candidate) => candidate.id === groupId);
    if (!group) throw new AppError('Não foi possível carregar o grupo criado.', 500);
    return group;
  }

  async deleteGroup(groupId: number, trainerId: number) {
    const membership = await pokegramRepository.isMember(groupId, trainerId);
    if (!membership) throw new AppError('Você não participa desse grupo.', 404);
    if (membership.role !== 'OWNER') throw new AppError('Somente o líder pode excluir o grupo.', 403);
    if (!await pokegramRepository.deleteGroup(groupId)) throw new AppError('Esse grupo não existe mais.', 404);
    return { deleted: true };
  }

  async invitePlayer(groupId: number, inviterTrainerId: number, inviteeTrainerId: number) {
    const owner = await pokegramRepository.isMember(groupId, inviterTrainerId);
    if (!owner) throw new AppError('Você não participa desse grupo.', 404);
    if (owner.role !== 'OWNER') throw new AppError('Somente o líder do grupo pode enviar convites.', 403);
    if (inviteeTrainerId === inviterTrainerId) throw new AppError('Você já faz parte desse grupo.', 400);
    const account = await pokegramRepository.findTrainer(inviteeTrainerId);
    if (!account?.trainer_name?.trim()) throw new AppError('Esse treinador não foi encontrado.', 404);
    if (await pokegramRepository.isMember(groupId, inviteeTrainerId)) {
      throw new AppError('Esse treinador já participa do grupo.', 409);
    }
    if (await pokegramRepository.findPendingInvite(groupId, inviteeTrainerId)) {
      throw new AppError('Já existe um convite pendente para esse treinador.', 409);
    }
    await pokegramRepository.createInvite(groupId, inviterTrainerId, inviteeTrainerId);
    return { message: `Convite enviado para ${account.trainer_name}.` };
  }

  async respondInvite(inviteId: number, trainerId: number, accept: boolean) {
    const groupId = await pokegramRepository.respondInvite(inviteId, trainerId, accept);
    if (groupId === null) throw new AppError('Esse convite não existe mais.', 404);
    return { groupId, status: accept ? 'ACCEPTED' : 'DECLINED' as const };
  }

  async listMembers(groupId: number, trainerId: number) {
    if (!await pokegramRepository.isMember(groupId, trainerId)) {
      throw new AppError('Você não participa desse grupo.', 404);
    }
    const members = await pokegramRepository.listMembers(groupId);
    return { members };
  }

  async getMessages(channel: 'GLOBAL' | 'GROUP', trainerId: number, afterId: number, groupId?: number) {
    if (channel === 'GROUP') {
      if (!groupId || !await pokegramRepository.isMember(groupId, trainerId)) {
        throw new AppError('Você não participa desse grupo.', 404);
      }
    }
    const messages = await pokegramRepository.listMessages(channel, afterId, groupId ?? null);
    return { messages };
  }

  async sendMessage(channel: 'GLOBAL' | 'GROUP', trainerId: number, rawMessage: string, groupId?: number) {
    const message = cleanMessage(rawMessage);
    if (!message || message.length > 400) throw new AppError('A mensagem deve ter de 1 a 400 caracteres.', 400);
    if (channel === 'GROUP' && (!groupId || !await pokegramRepository.isMember(groupId, trainerId))) {
      throw new AppError('Você não participa desse grupo.', 404);
    }
    const id = await pokegramRepository.insertMessage(channel, groupId ?? null, trainerId, message);
    return { id };
  }

  getLocalMessages(afterId: number, location: string, x: number, y: number) {
    const messages = localChatEntries
      .filter((entry) =>
        entry.id > afterId
        && entry.location === location
        && Math.hypot(entry.x - x, entry.y - y) <= LOCAL_CHAT_RADIUS_TILES
      )
      .slice(-60)
      .map(({ location: _loc, x: _x, y: _y, ...msg }) => msg);
    return { messages };
  }

  async sendLocalMessage(trainerId: number, rawMessage: string, location: string, x: number, y: number) {
    const message = cleanMessage(rawMessage);
    if (!message || message.length > 400) throw new AppError('A mensagem deve ter de 1 a 400 caracteres.', 400);
    const account = await pokegramRepository.findTrainer(trainerId);
    const senderName = account?.trainer_name?.trim() || 'Treinador';
    const id = nextLocalMessageId++;
    localChatEntries.push({
      id,
      channelType: 'LOCAL',
      groupId: null,
      senderTrainerId: trainerId,
      senderName,
      message,
      createdAt: new Date().toISOString(),
      location,
      x,
      y,
    });
    if (localChatEntries.length > MAX_LOCAL_CHAT_HISTORY) {
      localChatEntries.splice(0, localChatEntries.length - MAX_LOCAL_CHAT_HISTORY);
    }
    return { id };
  }

  async createChallenge(groupId: number, challengerTrainerId: number, challengedTrainerId: number) {
    if (challengedTrainerId === challengerTrainerId) throw new AppError('Escolha outro membro do grupo.', 400);
    const [challenger, challenged] = await Promise.all([
      pokegramRepository.isMember(groupId, challengerTrainerId),
      pokegramRepository.isMember(groupId, challengedTrainerId),
    ]);
    if (!challenger || !challenged) throw new AppError('Os dois treinadores precisam participar desse grupo.', 404);
    if (await pokegramRepository.findPendingChallenge(groupId, challengerTrainerId, challengedTrainerId)) {
      throw new AppError('Você já enviou um desafio pendente para esse membro.', 409);
    }
    await pokegramRepository.createChallenge(groupId, challengerTrainerId, challengedTrainerId);
    return { message: 'Desafio enviado.' };
  }

  async respondChallenge(challengeId: number, trainerId: number, accept: boolean) {
    const responded = await pokegramRepository.respondChallenge(challengeId, trainerId, accept);
    if (!responded) throw new AppError('Esse desafio não está mais pendente.', 404);
    return { status: accept ? 'ACCEPTED' as const : 'DECLINED' as const };
  }
}

export const pokegramService = new PokegramService();
