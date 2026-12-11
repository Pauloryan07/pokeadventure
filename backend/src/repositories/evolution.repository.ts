import { execute, queryAll, queryOne } from '../config/database.js';
import { LocalEvolutionRule } from '../data/evolutions.js';

export interface EvolutionRuleRow {
  id: number;
  from_pokedex_number: number;
  to_pokedex_number: number;
  to_species_name: string;
  min_level: number;
  source: 'LOCAL' | 'POKEAPI';
}

export class EvolutionRepository {
  async upsertRule(
    rule: LocalEvolutionRule,
    source: 'LOCAL' | 'POKEAPI' = 'LOCAL'
  ): Promise<void> {
    await execute(
      `INSERT INTO pokemon_evolutions (
        from_pokedex_number, to_pokedex_number, to_species_name, min_level, source
      ) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(from_pokedex_number, to_pokedex_number) DO UPDATE SET
        to_species_name = excluded.to_species_name,
        min_level = excluded.min_level,
        source = CASE WHEN pokemon_evolutions.source = 'LOCAL' THEN 'LOCAL' ELSE excluded.source END,
        updated_at = CURRENT_TIMESTAMP`,
      [
        rule.from_pokedex_number,
        rule.to_pokedex_number,
        rule.to_species_name,
        Math.max(1, Math.floor(rule.min_level)),
        source,
      ]
    );
  }

  async seedLocalRules(rules: LocalEvolutionRule[]): Promise<void> {
    for (const rule of rules) {
      await this.upsertRule(rule, 'LOCAL');
    }
  }

  async findByFromPokedex(fromPokedexNumber: number): Promise<EvolutionRuleRow[]> {
    const rows = await queryAll<EvolutionRuleRow>(
      `SELECT id, from_pokedex_number, to_pokedex_number, to_species_name, min_level, source
       FROM pokemon_evolutions
       WHERE from_pokedex_number = ?
       ORDER BY min_level ASC, to_pokedex_number ASC`,
      [fromPokedexNumber]
    );
    return rows.map((r) => ({
      id: Number(r.id),
      from_pokedex_number: Number(r.from_pokedex_number),
      to_pokedex_number: Number(r.to_pokedex_number),
      to_species_name: String(r.to_species_name),
      min_level: Number(r.min_level),
      source: r.source === 'POKEAPI' ? 'POKEAPI' : 'LOCAL',
    }));
  }

  async isFetchCached(pokedexNumber: number): Promise<boolean> {
    const row = await queryOne<{ pokedex_number: number }>(
      `SELECT pokedex_number FROM pokemon_evolution_cache WHERE pokedex_number = ?`,
      [pokedexNumber]
    );
    return Boolean(row);
  }

  async markFetchCached(pokedexNumber: number, hasLevelEvolution: boolean): Promise<void> {
    await execute(
      `INSERT INTO pokemon_evolution_cache (pokedex_number, has_level_evolution)
       VALUES (?, ?)
       ON CONFLICT(pokedex_number) DO UPDATE SET
         has_level_evolution = excluded.has_level_evolution,
         fetched_at = CURRENT_TIMESTAMP`,
      [pokedexNumber, hasLevelEvolution ? 1 : 0]
    );
  }

  async count(): Promise<number> {
    const row = await queryOne<{ total: number }>(
      `SELECT COUNT(*) AS total FROM pokemon_evolutions`
    );
    return Number(row?.total || 0);
  }
}

export const evolutionRepository = new EvolutionRepository();
