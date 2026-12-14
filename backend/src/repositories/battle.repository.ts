import { SqlValue } from 'sql.js';
import { execute, queryAll, queryOne, withTransaction } from '../config/database.js';
import {
  Battle,
  BattleLog,
  BattleStatus,
  LogActionType,
  LogActor,
  OpponentType,
} from '../models/types.js';

const TRAINER_COOLDOWN_MS = 60_000;
const MAX_ACCOUNT_MONEY = 2_000_000_000;

export interface CreateBattleInput {
  player_trainer_id: number;
  opponent_trainer_id: number;
  opponent_type: OpponentType;
  active_player_pokemon_id: number;
  active_opponent_pokemon_id: number;
  trainer_key?: string | null;
}

export interface TrainerCooldownStatus {
  availableAt: string | null;
  remainingMs: number;
}

export class BattleRepository {
  async create(input: CreateBattleInput): Promise<Battle> {
    const result = await execute(
      `INSERT INTO battles (
        player_trainer_id, opponent_trainer_id, opponent_type, status,
        current_turn, active_player_pokemon_id, active_opponent_pokemon_id, trainer_key
      ) VALUES (?, ?, ?, 'ONGOING', 1, ?, ?, ?)`,
      [
        input.player_trainer_id,
        input.opponent_trainer_id,
        input.opponent_type,
        input.active_player_pokemon_id,
        input.active_opponent_pokemon_id,
        input.trainer_key ?? null,
      ]
    );

    const created = await this.findById(result.insertId);
    if (!created) {
      throw new Error('Falha ao carregar batalha criada.');
    }
    return created;
  }

  async findById(id: number): Promise<Battle | null> {
    return queryOne<Battle>(
      `SELECT id, player_trainer_id, opponent_trainer_id, opponent_type, status,
              current_turn, active_player_pokemon_id, active_opponent_pokemon_id,
              trainer_key, created_at, updated_at
       FROM battles
       WHERE id = ?`,
      [id]
    );
  }

  async getTrainerCooldown(playerTrainerId: number, trainerKey: string): Promise<TrainerCooldownStatus> {
    const row = await queryOne<{ available_at: string }>(
      'SELECT available_at FROM trainer_battle_cooldowns WHERE player_trainer_id = ? AND trainer_key = ?',
      [playerTrainerId, trainerKey]
    );
    if (!row) return { availableAt: null, remainingMs: 0 };
    const availableAt = new Date(row.available_at).toISOString();
    return { availableAt, remainingMs: Math.max(0, Date.parse(availableAt) - Date.now()) };
  }

  async awardTrainerVictory(input: {
    battleId: number;
    playerTrainerId: number;
    trainerKey: string;
    requestedReward: number;
  }): Promise<{ amount: number; availableAt: string } | null> {
    return withTransaction(async (tx) => {
      // Lock this player's account row so simultaneous trainer victories cannot bypass the same cooldown.
      const accountLock = await tx.execute(
        'UPDATE game_accounts SET updated_at = CURRENT_TIMESTAMP WHERE trainer_id = ?',
        [input.playerTrainerId]
      );
      if (accountLock.changes !== 1) return null;
      const cooldown = await tx.queryOne<{ available_at: string }>(
        'SELECT available_at FROM trainer_battle_cooldowns WHERE player_trainer_id = ? AND trainer_key = ?',
        [input.playerTrainerId, input.trainerKey]
      );
      if (cooldown && Date.parse(String(cooldown.available_at)) > Date.now()) return null;
      const account = await tx.queryOne<{ money: number }>(
        'SELECT money FROM game_accounts WHERE trainer_id = ?', [input.playerTrainerId]
      );
      if (!account) return null;
      const amount = Math.max(0, Math.min(input.requestedReward, MAX_ACCOUNT_MONEY - Number(account.money)));
      const availableAt = new Date(Date.now() + TRAINER_COOLDOWN_MS).toISOString();
      const claimed = await tx.execute(
        `UPDATE battles SET status = 'PLAYER_WON', updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND player_trainer_id = ? AND opponent_type = 'TRAINER'
           AND trainer_key = ? AND status = 'ONGOING'`,
        [input.battleId, input.playerTrainerId, input.trainerKey]
      );
      if (claimed.changes !== 1) return null;
      if (amount > 0) {
        const credited = await tx.execute(
          'UPDATE game_accounts SET money = money + ?, updated_at = CURRENT_TIMESTAMP WHERE trainer_id = ?',
          [amount, input.playerTrainerId]
        );
        if (credited.changes !== 1) throw new Error('Não foi possível creditar a recompensa da batalha.');
      }
      await tx.execute(
        `INSERT INTO trainer_battle_cooldowns (player_trainer_id, trainer_key, available_at)
         VALUES (?, ?, ?)
         ON CONFLICT(player_trainer_id, trainer_key) DO UPDATE SET available_at = excluded.available_at`,
        [input.playerTrainerId, input.trainerKey, availableAt]
      );
      return { amount, availableAt };
    });
  }

  async hasCaptureFled(id: number): Promise<boolean> {
    const row = await queryOne<{ capture_fled: number | boolean }>(
      'SELECT capture_fled FROM battles WHERE id = ?',
      [id]
    );
    return Boolean(row?.capture_fled);
  }

  async markCaptureFled(id: number): Promise<void> {
    await execute(
      'UPDATE battles SET capture_fled = TRUE, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
      [id]
    );
  }

  async updateState(
    id: number,
    fields: Partial<{
      status: BattleStatus;
      current_turn: number;
      active_player_pokemon_id: number;
      active_opponent_pokemon_id: number;
    }>
  ): Promise<void> {
    const updates: string[] = [];
    const values: SqlValue[] = [];

    if (fields.status !== undefined) {
      updates.push('status = ?');
      values.push(fields.status);
    }
    if (fields.current_turn !== undefined) {
      updates.push('current_turn = ?');
      values.push(fields.current_turn);
    }
    if (fields.active_player_pokemon_id !== undefined) {
      updates.push('active_player_pokemon_id = ?');
      values.push(fields.active_player_pokemon_id);
    }
    if (fields.active_opponent_pokemon_id !== undefined) {
      updates.push('active_opponent_pokemon_id = ?');
      values.push(fields.active_opponent_pokemon_id);
    }

    if (updates.length === 0) return;

    updates.push('updated_at = CURRENT_TIMESTAMP');
    values.push(id);
    await execute(`UPDATE battles SET ${updates.join(', ')} WHERE id = ?`, values);
  }

  async addLog(input: {
    battle_id: number;
    turn_number: number;
    actor: LogActor;
    action_type: LogActionType;
    message: string;
  }): Promise<void> {
    await execute(
      `INSERT INTO battle_logs (battle_id, turn_number, actor, action_type, message)
       VALUES (?, ?, ?, ?, ?)`,
      [input.battle_id, input.turn_number, input.actor, input.action_type, input.message]
    );
  }

  async getLogs(battleId: number, limit = 50): Promise<BattleLog[]> {
    const rows = await queryAll<BattleLog>(
      `SELECT id, battle_id, turn_number, actor, action_type, message, created_at
       FROM battle_logs
       WHERE battle_id = ?
       ORDER BY id DESC
       LIMIT ?`,
      [battleId, limit]
    );
    return rows.reverse();
  }
}

export const battleRepository = new BattleRepository();
