import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { AccountRow, accountRepository } from '../repositories/account.repository.js';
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

async function hashPassword(password: string, salt = randomBytes(16).toString('hex')) {
  const derived = await scrypt(password, salt, 64) as Buffer;
  return { salt, hash: derived.toString('hex') };
}

async function verifyPassword(password: string, salt: string, expectedHash: string) {
  const derived = await scrypt(password, salt, 64) as Buffer;
  const expected = Buffer.from(expectedHash, 'hex');
  return expected.length === derived.length && timingSafeEqual(expected, derived);
}

export class AuthService {
  async register(email: string, password: string) {
    const credentials = await hashPassword(password);
    const trainerId = await accountRepository.create(email, credentials.hash, credentials.salt);
    const starterItems = await inventoryRepository.findByTrainer(1);
    for (const item of starterItems) {
      await inventoryRepository.upsert({ ...item, trainer_id: trainerId });
    }
    return this.createSession(trainerId);
  }

  async login(email: string, password: string) {
    const account = await accountRepository.findByEmail(email);
    if (!account || !(await verifyPassword(password, account.password_salt, account.password_hash))) {
      throw new AppError('E-mail ou senha incorretos.', 401);
    }
    return this.createSession(Number(account.trainer_id));
  }

  async authenticate(token: string): Promise<{ account: AccountPublic; tokenHash: string }> {
    const tokenHash = hashSessionToken(token);
    const account = await accountRepository.findBySession(tokenHash, new Date().toISOString());
    if (!account) throw new AppError('Sua sessão expirou. Entre novamente.', 401);
    return { account: toPublic(account), tokenHash };
  }

  async updateAccount(
    trainerId: number,
    input: {
      currentPassword?: string;
      email?: string;
      newPassword?: string;
      trainer?: { name: string; character: string; gender: 'M' | 'F' };
      profileImage?: string | null;
      money?: number;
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
    if (input.money !== undefined) fields.money = input.money;
    if (input.discoveredPokemon !== undefined) fields.discovered_pokemon = JSON.stringify([...new Set(input.discoveredPokemon)]);
    if (input.worldState !== undefined) fields.world_state = JSON.stringify(input.worldState);
    await accountRepository.updateProfile(trainerId, fields);
    const updated = await accountRepository.findByTrainerId(trainerId);
    if (!updated) throw new AppError('Não foi possível carregar sua conta.', 500);
    return toPublic(updated);
  }

  async logout(tokenHash: string) {
    await accountRepository.deleteSession(tokenHash);
  }

  private async createSession(trainerId: number) {
    const token = randomBytes(32).toString('base64url');
    const tokenHash = hashSessionToken(token);
    const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000).toISOString();
    await accountRepository.createSession(trainerId, tokenHash, expiresAt);
    const account = await accountRepository.findByTrainerId(trainerId);
    if (!account) throw new AppError('Não foi possível criar sua conta.', 500);
    return { token, account: toPublic(account) };
  }
}

export const authService = new AuthService();
