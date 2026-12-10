import { execute, queryAll, queryOne } from '../config/database.js';
import { PokemonSpecies } from '../models/types.js';

export type UpsertSpeciesInput = Omit<PokemonSpecies, 'id'>;

export class SpeciesRepository {
  async upsert(data: UpsertSpeciesInput): Promise<PokemonSpecies> {
    await execute(
      `INSERT INTO pokemon_species (
        pokedex_number, name, type_primary, type_secondary,
        base_hp, base_attack, base_defense, base_sp_attack, base_sp_defense, base_speed,
        sprite_front_url, sprite_back_url, sprite_icon_url
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(pokedex_number) DO UPDATE SET
        name = excluded.name,
        type_primary = excluded.type_primary,
        type_secondary = excluded.type_secondary,
        base_hp = excluded.base_hp,
        base_attack = excluded.base_attack,
        base_defense = excluded.base_defense,
        base_sp_attack = excluded.base_sp_attack,
        base_sp_defense = excluded.base_sp_defense,
        base_speed = excluded.base_speed,
        sprite_front_url = excluded.sprite_front_url,
        sprite_back_url = excluded.sprite_back_url,
        sprite_icon_url = excluded.sprite_icon_url,
        updated_at = CURRENT_TIMESTAMP`,
      [
        data.pokedex_number,
        data.name,
        data.type_primary,
        data.type_secondary,
        data.base_hp,
        data.base_attack,
        data.base_defense,
        data.base_sp_attack,
        data.base_sp_defense,
        data.base_speed,
        data.sprite_front_url,
        data.sprite_back_url,
        data.sprite_icon_url,
      ]
    );

    const found = await this.findByPokedexNumber(data.pokedex_number);
    if (!found) {
      throw new Error(`Falha ao recuperar espécie #${data.pokedex_number} após upsert.`);
    }
    return found;
  }

  async count(): Promise<number> {
    const row = await queryOne<{ total: number }>(`SELECT COUNT(*) AS total FROM pokemon_species`);
    return Number(row?.total || 0);
  }

  async findAll(): Promise<PokemonSpecies[]> {
    return queryAll<PokemonSpecies>(
      `SELECT id, pokedex_number, name, type_primary, type_secondary,
              base_hp, base_attack, base_defense, base_sp_attack, base_sp_defense, base_speed,
              sprite_front_url, sprite_back_url, sprite_icon_url
       FROM pokemon_species
       ORDER BY pokedex_number ASC`
    );
  }

  async findById(id: number): Promise<PokemonSpecies | null> {
    return queryOne<PokemonSpecies>(
      `SELECT id, pokedex_number, name, type_primary, type_secondary,
              base_hp, base_attack, base_defense, base_sp_attack, base_sp_defense, base_speed,
              sprite_front_url, sprite_back_url, sprite_icon_url
       FROM pokemon_species
       WHERE id = ?`,
      [id]
    );
  }

  async findByPokedexNumber(pokedexNumber: number): Promise<PokemonSpecies | null> {
    return queryOne<PokemonSpecies>(
      `SELECT id, pokedex_number, name, type_primary, type_secondary,
              base_hp, base_attack, base_defense, base_sp_attack, base_sp_defense, base_speed,
              sprite_front_url, sprite_back_url, sprite_icon_url
       FROM pokemon_species
       WHERE pokedex_number = ?`,
      [pokedexNumber]
    );
  }

  async findByName(name: string): Promise<PokemonSpecies | null> {
    return queryOne<PokemonSpecies>(
      `SELECT id, pokedex_number, name, type_primary, type_secondary,
              base_hp, base_attack, base_defense, base_sp_attack, base_sp_defense, base_speed,
              sprite_front_url, sprite_back_url, sprite_icon_url
       FROM pokemon_species
       WHERE LOWER(name) = LOWER(?)
       LIMIT 1`,
      [name.trim()]
    );
  }

  async findRandom(): Promise<PokemonSpecies | null> {
    return queryOne<PokemonSpecies>(
      `SELECT id, pokedex_number, name, type_primary, type_secondary,
              base_hp, base_attack, base_defense, base_sp_attack, base_sp_defense, base_speed,
              sprite_front_url, sprite_back_url, sprite_icon_url
       FROM pokemon_species
       ORDER BY RANDOM()
       LIMIT 1`
    );
  }
}

export const speciesRepository = new SpeciesRepository();
