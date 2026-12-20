import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { env } from '../config/env.js';
import {
  AccountRow,
  accountRepository,
  MAX_ACCOUNT_MONEY,
} from '../repositories/account.repository.js';
import { inventoryRepository } from '../repositories/inventory.repository.js';
import { AppError } from '../utils/errors.js';

const scrypt = promisify(scryptCallback);
const SESSION_DAYS = 30;

export type AccountPublic = {
  trainerId: number;
  email: string;
  trainer: { name: string; character: string; gender: 'M' | 'F' } | null;
  profileImage: string | null;
  money: number;
  discoveredPokemon: number[];
  worldState: { location: string; x: number; y: number } | null;
};

function toPublic(row: AccountRow): AccountPublic {
  let discoveredPokemon: number[] = [];
  try {
    const value = JSON.parse(row.discovered_pokemon || '[]');
    if (Array.isArray(value)) discoveredPokemon = value.map(Number).filter((n) => Number.isInteger(n) && n > 0);
  } catch { /* Migração segura de dados incompletos. */ }
  let worldState: AccountPublic['worldState'] = null;
  try {
    const value = JSON.parse(row.world_state || '{}') as Partial<NonNullable<AccountPublic['worldState']>>;
    if (typeof value.location === 'string' && Number.isInteger(value.x) && Number.isInteger(value.y)) {
      worldState = { location: value.location, x: Number(value.x), y: Number(value.y) };
    }
  } catch { /* Contas antigas ou sem posição iniciam no começo do mapa. */ }
  return {
    trainerId: Number(row.trainer_id),
    email: row.email,
    trainer: row.trainer_name && row.character_id && row.gender
      ? { name: row.trainer_name, character: row.character_id, gender: row.gender }
      : null,
    profileImage: row.profile_image,
    money: Number(row.money) || 0,
    discoveredPokemon,
    worldState,
  };
}

export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

const SCRYPT_KEY_LENGTH = 64;
const HEX_HASH_REGEX = /^[0-9a-f]+$/i;

type PasswordVerificationResult =
  | { ok: true }
  | { ok: false; reason: 'missing_hash_or_salt' | 'invalid_hash_format' | 'password_mismatch' };

async function hashPassword(password: string, salt = randomBytes(16).toString('hex')) {
  const derived = await scrypt(password, salt, SCRYPT_KEY_LENGTH) as Buffer;
  return { salt, hash: derived.toString('hex') };
}

async function verifyPasswordDetailed(
  password: string,
  salt: string | null | undefined,
  expectedHash: string | null | undefined
): Promise<PasswordVerificationResult> {
  if (typeof salt !== 'string' || salt.length === 0 || typeof expectedHash !== 'string' || expectedHash.length === 0) {
    return { ok: false, reason: 'missing_hash_or_salt' };
  }
  if (expectedHash.length !== SCRYPT_KEY_LENGTH * 2 || !HEX_HASH_REGEX.test(expectedHash)) {
    return { ok: false, reason: 'invalid_hash_format' };
  }
  const derived = await scrypt(password, salt, SCRYPT_KEY_LENGTH) as Buffer;
  const expected = Buffer.from(expectedHash, 'hex');
  if (expected.length !== derived.length || !timingSafeEqual(expected, derived)) {
    return { ok: false, reason: 'password_mismatch' };
  }
  return { ok: true };
}

async function verifyPassword(
  password: string,
  salt: string | null | undefined,
  expectedHash: string | null | undefined
) {
  const result = await verifyPasswordDetailed(password, salt, expectedHash);
  return result.ok;
}

export class AuthService {
  async register(email: string, password: string) {
    const credentials = await hashPassword(password);
    const trainerId = await accountRepository.create(email, credentials.hash, credentials.salt);
    await inventoryRepository.copyStarterInventory(1, trainerId);
    return this.createSession(trainerId);
  }

  async login(email: string, password: string) {
    const normalizedEmail = email.trim().toLowerCase();
    const dbTarget = env.databaseUrl ? 'postgres' : `sqlite (${env.dbPath})`;
    const account = await accountRepository.findByEmail(normalizedEmail);
    if (!account) {
      console.warn('[Auth][Login] Falha na autenticação:', {
        reason: 'user_not_found',
        email: normalizedEmail,
        db: dbTarget,
      });
      throw new AppError('E-mail ou senha incorretos.', 401);
    }
    const verification = await verifyPasswordDetailed(password, account.password_salt, account.password_hash);
    if (!verification.ok) {
      console.warn('[Auth][Login] Falha na autenticação:', {
        reason: verification.reason,
        email: normalizedEmail,
        trainerId: Number(account.trainer_id),
        db: dbTarget,
        hasSalt: Boolean(account.password_salt),
        hashLength: typeof account.password_hash === 'string' ? account.password_hash.length : 0,
      });
      throw new AppError('E-mail ou senha incorretos.', 401);
    }

    return this.createSession(Number(account.trainer_id), account);
  }

  async authenticate(token: string): Promise<{ account: AccountPublic; tokenHash: string }> {
    const tokenHash = hashSessionToken(token);
    const account = await accountRepository.findBySession(tokenHash, new Date().toISOString());
    if (!account) throw new AppError('Sua sessão expirou. Entre novamente.', 401);
    return { account: toPublic(account), tokenHash };
  }

  async authenticatePrincipal(token: string) {
    const tokenHash = hashSessionToken(token);
    const principal = await accountRepository.findSessionPrincipal(tokenHash, new Date().toISOString());
    if (!principal) throw new AppError('Sua sessão expirou. Entre novamente.', 401);
    return {
      trainerId: Number(principal.trainer_id),
      trainerName: principal.trainer_name,
      character: principal.character_id,
      tokenHash,
    };
  }

  async updateAccount(
    trainerId: number,
    input: {
      currentPassword?: string;
      email?: string;
      newPassword?: string;
      trainer?: { name: string; character: string; gender: 'M' | 'F' };
      profileImage?: string | null;
      discoveredPokemon?: number[];
      worldState?: { location: string; x: number; y: number };
    }
  ) {
    const account = await accountRepository.findByTrainerId(trainerId);
    if (!account) throw new AppError('Conta não encontrada.', 404);

    const changingCredentials = input.email !== undefined || input.newPassword !== undefined;
    if (changingCredentials) {
      if (!input.currentPassword || !(await verifyPassword(input.currentPassword, account.password_salt, account.password_hash))) {
        throw new AppError('Informe sua senha atual corretamente para alterar e-mail ou senha.', 401);
      }
    }

    const fields: Parameters<typeof accountRepository.updateProfile>[1] = {};
    if (input.email !== undefined) fields.email = input.email;
    if (input.newPassword) {
      const credentials = await hashPassword(input.newPassword);
      fields.password_hash = credentials.hash;
      fields.password_salt = credentials.salt;
    }
    if (input.trainer) {
      fields.trainer_name = input.trainer.name;
      fields.character_id = input.trainer.character;
      fields.gender = input.trainer.gender;
    }
    if (input.profileImage !== undefined) fields.profile_image = input.profileImage;
    if (input.discoveredPokemon !== undefined) fields.discovered_pokemon = JSON.stringify([...new Set(input.discoveredPokemon)]);
    if (input.worldState !== undefined) fields.world_state = JSON.stringify(input.worldState);
    await accountRepository.updateProfile(trainerId, fields);
    const updated = await accountRepository.findByTrainerId(trainerId);
    if (!updated) throw new AppError('Não foi possível carregar sua conta.', 500);
    return toPublic(updated);
  }

  async searchPlayers(query: string, trainerId: number) {
    const players = await accountRepository.searchPublicTrainers(query, trainerId);
    return players.map((player) => ({
      trainerId: Number(player.trainer_id),
      trainerName: player.trainer_name,
    }));
  }

  async transferMoney(senderId: number, recipientId: number, amount: number) {
    if (recipientId === senderId) throw new AppError('Escolha outro treinador para enviar dinheiro.', 400);
    if (!Number.isSafeInteger(amount) || amount <= 0 || amount > MAX_ACCOUNT_MONEY) {
      throw new AppError('O valor da transferência é inválido.', 400);
    }

    const [sender, recipient] = await Promise.all([
      accountRepository.findByTrainerId(senderId),
      accountRepository.findByTrainerId(recipientId),
    ]);
    if (!sender) throw new AppError('Sua conta não foi encontrada.', 404);
    if (!recipient || !recipient.trainer_name?.trim()) {
      throw new AppError('Esse treinador não foi encontrado.', 404);
    }
    if (Number(sender.money) < amount) throw new AppError('Saldo insuficiente para essa transferência.', 400);
    if (Number(recipient.money) > MAX_ACCOUNT_MONEY - amount) {
      throw new AppError('O destinatário atingiu o limite de dinheiro.', 409);
    }

    const transferred = await accountRepository.transferMoney(senderId, recipientId, amount);
    if (!transferred) {
      const [latestSender, latestRecipient] = await Promise.all([
        accountRepository.findByTrainerId(senderId),
        accountRepository.findByTrainerId(recipientId),
      ]);
      if (!latestSender || Number(latestSender.money) < amount) {
        throw new AppError('Seu saldo mudou. Você não tem dinheiro suficiente para essa transferência.', 409);
      }
      if (!latestRecipient || Number(latestRecipient.money) > MAX_ACCOUNT_MONEY - amount) {
        throw new AppError('O saldo do destinatário atingiu o limite.', 409);
      }
      throw new AppError('Não foi possível concluir a transferência. Tente novamente.', 409);
    }

    const updatedSender = await accountRepository.findByTrainerId(senderId);
    if (!updatedSender) throw new AppError('Não foi possível atualizar seu saldo.', 500);
    return {
      account: toPublic(updatedSender),
      recipient: { trainerId: Number(recipient.trainer_id), trainerName: recipient.trainer_name },
      amount,
    };
  }

  async chargeTravelFare(trainerId: number) {
    const fare = 350;
    const charged = await accountRepository.chargeMoney(trainerId, fare);
    if (!charged) {
      const account = await accountRepository.findByTrainerId(trainerId);
      if (!account) throw new AppError('Sua conta não foi encontrada.', 404);
      throw new AppError('Saldo insuficiente para pagar a viagem de ₽ 350.', 400);
    }
    const account = await accountRepository.findByTrainerId(trainerId);
    if (!account) throw new AppError('Não foi possível atualizar seu saldo.', 500);
    return { money: Number(account.money) };
  }

  async logout(tokenHash: string) {
    await accountRepository.deleteSession(tokenHash);
  }

  private async createSession(trainerId: number, knownAccount?: AccountRow) {
    const token = randomBytes(32).toString('base64url');
    const tokenHash = hashSessionToken(token);
    const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000).toISOString();
    await accountRepository.createSession(trainerId, tokenHash, expiresAt);
    const account = knownAccount ?? await accountRepository.findByTrainerId(trainerId);
    if (!account) throw new AppError('Não foi possível criar sua conta.', 500);
    return { token, account: toPublic(account) };
  }
}

export const authService = new AuthService();
