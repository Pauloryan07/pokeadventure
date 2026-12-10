import { execute, queryAll, queryOne } from '../config/database.js';
import { Move, MoveCategory } from '../models/types.js';

export interface UpsertMoveInput {
  name: string;
  type: string;
  power: number;
  accuracy: number;
  category: MoveCategory;
  description: string | null;
}

export class MoveRepository {
  async upsert(move: UpsertMoveInput): Promise<void> {
    await execute(
      `INSERT INTO moves (name, type, power, accuracy, category, description)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(name) DO UPDATE SET
         type = excluded.type,
         power = excluded.power,
         accuracy = excluded.accuracy,
         category = excluded.category,
         description = excluded.description`,
      [move.name, move.type, move.power, move.accuracy, move.category, move.description]
    );
  }

  async findAll(): Promise<Move[]> {
    return queryAll<Move>(
      `SELECT id, name, type, power, accuracy, category, description
       FROM moves
       ORDER BY id ASC`
    );
  }

  async findById(id: number): Promise<Move | null> {
    return queryOne<Move>(
      `SELECT id, name, type, power, accuracy, category, description
       FROM moves
       WHERE id = ?`,
      [id]
    );
  }
}

export const moveRepository = new MoveRepository();
