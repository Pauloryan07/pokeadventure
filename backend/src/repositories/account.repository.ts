import { execute, queryOne } from '../config/database.js';

export interface AccountRow {
  trainer_id: number;
  email: string;
  password_hash: string;
  password_salt: string;
  trainer_name: string | null;
  character_id: string | null;
  gender: 'M' | 'F' | null;
  profile_image: string | null;
  money: number;
  discovered_pokemon: string;
  world_state: string;
}

export class AccountRepository {
  async create(email: string, passwordHash: string, passwordSalt: string): Promise<number> {
    const inserted = await execute(
      `INSERT INTO game_accounts (email, password_hash, password_salt)
       VALUES (?, ?, ?)`,
      [email, passwordHash, passwordSalt]
    );
    return inserted.insertId;
  }

  findByEmail(email: string): Promise<AccountRow | null> {
    return queryOne<AccountRow>(
      `SELECT trainer_id, email, password_hash, password_salt, trainer_name,
              character_id, gender, profile_image, money, discovered_pokemon, world_state
       FROM game_accounts WHERE email = ?`,
      [email]
    );
  }

  findByTrainerId(trainerId: number): Promise<AccountRow | null> {
    return queryOne<AccountRow>(
      `SELECT trainer_id, email, password_hash, password_salt, trainer_name,
              character_id, gender, profile_image, money, discovered_pokemon, world_state
       FROM game_accounts WHERE trainer_id = ?`,
      [trainerId]
    );
  }

  async createSession(trainerId: number, tokenHash: string, expiresAt: string): Promise<void> {
    await execute(
      `INSERT INTO auth_sessions (token_hash, trainer_id, expires_at) VALUES (?, ?, ?)`,
      [tokenHash, trainerId, expiresAt]
    );
  }

  findBySession(tokenHash: string, nowIso: string): Promise<AccountRow | null> {
    return queryOne<AccountRow>(
      `SELECT a.trainer_id, a.email, a.password_hash, a.password_salt, a.trainer_name,
              a.character_id, a.gender, a.profile_image, a.money, a.discovered_pokemon, a.world_state
       FROM auth_sessions s JOIN game_accounts a ON a.trainer_id = s.trainer_id
       WHERE s.token_hash = ? AND s.expires_at > ?`,
      [tokenHash, nowIso]
    );
  }

  async deleteSession(tokenHash: string): Promise<void> {
    await execute('DELETE FROM auth_sessions WHERE token_hash = ?', [tokenHash]);
  }

  async updateProfile(
    trainerId: number,
    fields: Partial<Pick<AccountRow,
      'email' | 'password_hash' | 'password_salt' | 'trainer_name' | 'character_id' |
      'gender' | 'profile_image' | 'money' | 'discovered_pokemon' | 'world_state'>>
  ): Promise<void> {
    const updates: string[] = [];
    const values: Array<string | number | null> = [];
    for (const [key, value] of Object.entries(fields)) {
      updates.push(`${key} = ?`);
      values.push(value as string | number | null);
    }
    if (updates.length === 0) return;
    updates.push('updated_at = CURRENT_TIMESTAMP');
    values.push(trainerId);
    await execute(`UPDATE game_accounts SET ${updates.join(', ')} WHERE trainer_id = ?`, values);
  }
}

export const accountRepository = new AccountRepository();
