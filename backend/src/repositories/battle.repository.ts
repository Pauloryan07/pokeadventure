import { SqlValue } from 'sql.js';
import { execute, queryAll, queryOne } from '../config/database.js';
import {
  Battle,
  BattleLog,
  BattleStatus,
  LogActionType,
  LogActor,
  OpponentType,
} from '../models/types.js';

export interface CreateBattleInput {
  player_trainer_id: number;
  opponent_trainer_id: number;
  opponent_type: OpponentType;
  active_player_pokemon_id: number;
  active_opponent_pokemon_id: number;
}

export class BattleRepository {
  async create(input: CreateBattleInput): Promise<Battle> {
    const result = await execute(
      `INSERT INTO battles (
        player_trainer_id, opponent_trainer_id, opponent_type, status,
        current_turn, active_player_pokemon_id, active_opponent_pokemon_id
      ) VALUES (?, ?, ?, 'ONGOING', 1, ?, ?)`,
      [
        input.player_trainer_id,
        input.opponent_trainer_id,
        input.opponent_type,
        input.active_player_pokemon_id,
        input.active_opponent_pokemon_id,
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
              created_at, updated_at
       FROM battles
       WHERE id = ?`,
      [id]
    );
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
