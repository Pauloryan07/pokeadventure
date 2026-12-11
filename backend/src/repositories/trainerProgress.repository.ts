import { execute, queryOne } from '../config/database.js';

export interface TrainerProgressRow {
  trainer_id: number;
  has_chosen_starter: number;
  starter_pokedex_number: number | null;
  starter_chosen_at: string | null;
}

export interface TrainerProgress {
  trainerId: number;
  hasChosenStarter: boolean;
  starterPokedexNumber: number | null;
  starterChosenAt: string | null;
}

export class TrainerProgressRepository {
  async findByTrainer(trainerId = 1): Promise<TrainerProgress | null> {
    const row = await queryOne<TrainerProgressRow>(
      `SELECT trainer_id, has_chosen_starter, starter_pokedex_number, starter_chosen_at
       FROM trainer_progress
       WHERE trainer_id = ?`,
      [trainerId]
    );
    if (!row) return null;
    return {
      trainerId: Number(row.trainer_id),
      hasChosenStarter: Boolean(row.has_chosen_starter),
      starterPokedexNumber:
        row.starter_pokedex_number !== null && row.starter_pokedex_number !== undefined
          ? Number(row.starter_pokedex_number)
          : null,
      starterChosenAt: row.starter_chosen_at ? String(row.starter_chosen_at) : null,
    };
  }

  async ensureRow(trainerId = 1): Promise<TrainerProgress> {
    const existing = await this.findByTrainer(trainerId);
    if (existing) return existing;

    await execute(
      `INSERT INTO trainer_progress (trainer_id, has_chosen_starter, starter_pokedex_number)
       VALUES (?, 0, NULL)`,
      [trainerId]
    );
    return {
      trainerId,
      hasChosenStarter: false,
      starterPokedexNumber: null,
      starterChosenAt: null,
    };
  }

  async markStarterChosen(trainerId: number, pokedexNumber: number): Promise<TrainerProgress> {
    await execute(
      `INSERT INTO trainer_progress (trainer_id, has_chosen_starter, starter_pokedex_number, starter_chosen_at, updated_at)
       VALUES (?, 1, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
       ON CONFLICT(trainer_id) DO UPDATE SET
         has_chosen_starter = 1,
         starter_pokedex_number = excluded.starter_pokedex_number,
         starter_chosen_at = CURRENT_TIMESTAMP,
         updated_at = CURRENT_TIMESTAMP`,
      [trainerId, pokedexNumber]
    );

    const updated = await this.findByTrainer(trainerId);
    if (!updated) {
      return {
        trainerId,
        hasChosenStarter: true,
        starterPokedexNumber: pokedexNumber,
        starterChosenAt: new Date().toISOString(),
      };
    }
    return updated;
  }
}

export const trainerProgressRepository = new TrainerProgressRepository();
