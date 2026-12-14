import { execute, queryAll, queryOne, withTransaction, type DatabaseTransaction } from '../config/database.js';
import { Gender, PlayerPokemon, PokemonSpecies } from '../models/types.js';
import { calculatePokemonStats, estimateBaseExp, expForLevel } from '../utils/stats.js';
import { getPokemonNature, randomPokemonNature } from '../data/natures.js';
import { AppError } from '../utils/errors.js';

interface JoinedPokemonRow {
  id: number;
  trainer_id: number;
  species_id: number;
  nickname: string;
  level: number;
  exp: number | null;
  gender: Gender;
  current_hp: number;
  max_hp: number;
  attack: number;
  defense: number;
  sp_attack: number | null;
  sp_defense: number | null;
  speed: number;
  iv_hp: number | null; iv_attack: number | null; iv_defense: number | null;
  iv_sp_attack: number | null; iv_sp_defense: number | null; iv_speed: number | null;
  ev_hp: number | null; ev_attack: number | null; ev_defense: number | null;
  ev_sp_attack: number | null; ev_sp_defense: number | null; ev_speed: number | null;
  is_active: number;
  slot_position: number;
  is_in_box: number | boolean;
  box_number: number;
  box_position: number;
  held_item: string | null;
  nature: string | null;
  s_id: number;
  s_pokedex_number: number;
  s_name: string;
  s_type_primary: string;
  s_type_secondary: string | null;
  s_base_hp: number;
  s_base_attack: number;
  s_base_defense: number;
  s_base_sp_attack: number;
  s_base_sp_defense: number;
  s_base_speed: number;
  s_base_exp: number | null;
  s_sprite_front_url: string;
  s_sprite_back_url: string;
  s_sprite_icon_url: string;
}

const BASE_SELECT = `
  SELECT
    p.id, p.trainer_id, p.species_id, p.nickname, p.level, p.exp, p.gender,
    p.current_hp, p.max_hp, p.attack, p.defense, p.sp_attack, p.sp_defense, p.speed,
    p.iv_hp, p.iv_attack, p.iv_defense, p.iv_sp_attack, p.iv_sp_defense, p.iv_speed,
    p.ev_hp, p.ev_attack, p.ev_defense, p.ev_sp_attack, p.ev_sp_defense, p.ev_speed,
    p.is_active, p.slot_position, p.held_item, p.nature, p.is_in_box, p.box_number, p.box_position,
    s.id AS s_id, s.pokedex_number AS s_pokedex_number, s.name AS s_name,
    s.type_primary AS s_type_primary, s.type_secondary AS s_type_secondary,
    s.base_hp AS s_base_hp, s.base_attack AS s_base_attack, s.base_defense AS s_base_defense,
    s.base_sp_attack AS s_base_sp_attack, s.base_sp_defense AS s_base_sp_defense,
    s.base_speed AS s_base_speed, s.base_exp AS s_base_exp,
    s.sprite_front_url AS s_sprite_front_url,
    s.sprite_back_url AS s_sprite_back_url, s.sprite_icon_url AS s_sprite_icon_url
  FROM player_pokemons p
  INNER JOIN pokemon_species s ON s.id = p.species_id
`;

function mapRow(row: JoinedPokemonRow): PlayerPokemon {
  const species = {
    id: Number(row.s_id),
    pokedex_number: Number(row.s_pokedex_number),
    name: String(row.s_name),
    type_primary: String(row.s_type_primary),
    type_secondary: row.s_type_secondary ? String(row.s_type_secondary) : null,
    base_hp: Number(row.s_base_hp),
    base_attack: Number(row.s_base_attack),
    base_defense: Number(row.s_base_defense),
    base_sp_attack: Number(row.s_base_sp_attack),
    base_sp_defense: Number(row.s_base_sp_defense),
    base_speed: Number(row.s_base_speed),
    base_exp:
      row.s_base_exp && Number(row.s_base_exp) > 0
        ? Number(row.s_base_exp)
        : estimateBaseExp({
            base_hp: Number(row.s_base_hp),
            base_attack: Number(row.s_base_attack),
            base_defense: Number(row.s_base_defense),
            base_sp_attack: Number(row.s_base_sp_attack),
            base_sp_defense: Number(row.s_base_sp_defense),
            base_speed: Number(row.s_base_speed),
          }),
    sprite_front_url: String(row.s_sprite_front_url),
    sprite_back_url: String(row.s_sprite_back_url),
    sprite_icon_url: String(row.s_sprite_icon_url),
  };

  const level = Number(row.level);
  const nature = getPokemonNature(row.nature);
  const genetics = {
    nature: nature.name,
    iv_hp: Number(row.iv_hp ?? 0), iv_attack: Number(row.iv_attack ?? 0), iv_defense: Number(row.iv_defense ?? 0),
    iv_sp_attack: Number(row.iv_sp_attack ?? 0), iv_sp_defense: Number(row.iv_sp_defense ?? 0), iv_speed: Number(row.iv_speed ?? 0),
    ev_hp: Number(row.ev_hp ?? 0), ev_attack: Number(row.ev_attack ?? 0), ev_defense: Number(row.ev_defense ?? 0),
    ev_sp_attack: Number(row.ev_sp_attack ?? 0), ev_sp_defense: Number(row.ev_sp_defense ?? 0), ev_speed: Number(row.ev_speed ?? 0),
  };
  const derivedStats = calculatePokemonStats(species, level, genetics);
  const minExp = expForLevel(level);
  const rawExp = row.exp !== null && row.exp !== undefined ? Number(row.exp) : minExp;

  return {
    id: Number(row.id),
    trainer_id: Number(row.trainer_id),
    species_id: Number(row.species_id),
    nickname: String(row.nickname),
    level,
    exp: Math.max(minExp, rawExp),
    gender: row.gender,
    current_hp: Number(row.current_hp),
    max_hp: Number(row.max_hp),
    attack: Number(row.attack),
    defense: Number(row.defense),
    sp_attack:
      row.sp_attack !== null && row.sp_attack !== undefined && Number(row.sp_attack) > 0
        ? Number(row.sp_attack)
        : derivedStats.sp_attack,
    sp_defense:
      row.sp_defense !== null && row.sp_defense !== undefined && Number(row.sp_defense) > 0
        ? Number(row.sp_defense)
        : derivedStats.sp_defense,
    speed: Number(row.speed),
    nature_up: nature.increasedStat,
    nature_down: nature.decreasedStat,
    ...genetics,
    is_active: Boolean(row.is_active),
    slot_position: Number(row.slot_position),
    is_in_box: Boolean(row.is_in_box),
    box_number: Number(row.box_number || 1),
    box_position: Number(row.box_position || 1),
    held_item: row.held_item ? String(row.held_item) : null,
    species,
  };
}

export interface CreatePokemonInput {
  trainer_id: number;
  species_id: number;
  nickname: string;
  level: number;
  exp: number;
  gender: Gender;
  current_hp: number;
  max_hp: number;
  attack: number;
  defense: number;
  sp_attack: number;
  sp_defense: number;
  speed: number;
  iv_hp?: number; iv_attack?: number; iv_defense?: number;
  iv_sp_attack?: number; iv_sp_defense?: number; iv_speed?: number;
  ev_hp?: number; ev_attack?: number; ev_defense?: number;
  ev_sp_attack?: number; ev_sp_defense?: number; ev_speed?: number;
  nature?: string;
  is_active: boolean;
  slot_position: number;
  is_in_box?: boolean;
  box_number?: number;
  box_position?: number;
}

const GENETIC_KEYS = ['hp', 'attack', 'defense', 'sp_attack', 'sp_defense', 'speed'] as const;
type PokemonGeneticValues = {
  iv_hp: number; iv_attack: number; iv_defense: number; iv_sp_attack: number; iv_sp_defense: number; iv_speed: number;
  ev_hp: number; ev_attack: number; ev_defense: number; ev_sp_attack: number; ev_sp_defense: number; ev_speed: number;
};

function normalizeGenetics(input: CreatePokemonInput, randomizeMissing = false) {
  return Object.fromEntries(GENETIC_KEYS.flatMap((key) => [
    [`iv_${key}`, Math.max(0, Math.min(31, Math.floor((input[`iv_${key}` as keyof CreatePokemonInput] as number | undefined) ?? (randomizeMissing ? Math.floor(Math.random() * 32) : 0))))],
    [`ev_${key}`, Math.max(0, Math.min(252, Math.floor(input[`ev_${key}` as keyof CreatePokemonInput] as number ?? 0)))],
  ])) as PokemonGeneticValues;
}

async function insertPokemon(tx: DatabaseTransaction, input: CreatePokemonInput, genetics: PokemonGeneticValues = normalizeGenetics(input)): Promise<PlayerPokemon> {
  const species = await tx.queryOne<Pick<PokemonSpecies, 'name' | 'base_hp' | 'base_attack' | 'base_defense' | 'base_sp_attack' | 'base_sp_defense' | 'base_speed'>>(
    'SELECT name, base_hp, base_attack, base_defense, base_sp_attack, base_sp_defense, base_speed FROM pokemon_species WHERE id = ?',
    [input.species_id],
  );
  if (!species) throw new Error('Espécie de Pokémon não encontrada.');
  const nature = input.nature ? getPokemonNature(input.nature) : randomPokemonNature();
  const calculated = calculatePokemonStats(species, input.level, { ...genetics, nature: nature.name });
  const currentHp = input.current_hp >= input.max_hp
    ? calculated.max_hp
    : Math.max(0, Math.min(calculated.max_hp, input.current_hp));
  const result = await tx.execute(
    `INSERT INTO player_pokemons (
      trainer_id, species_id, nickname, level, exp, gender,
      current_hp, max_hp, attack, defense, sp_attack, sp_defense, speed,
      nature,
      iv_hp, iv_attack, iv_defense, iv_sp_attack, iv_sp_defense, iv_speed,
      ev_hp, ev_attack, ev_defense, ev_sp_attack, ev_sp_defense, ev_speed,
      is_active, slot_position, is_in_box, box_number, box_position
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)` ,
    [input.trainer_id, input.species_id, input.nickname.trim() || species.name, input.level, input.exp, input.gender,
      currentHp, calculated.max_hp, calculated.attack, calculated.defense, calculated.sp_attack, calculated.sp_defense, calculated.speed,
      nature.name,
      genetics.iv_hp, genetics.iv_attack, genetics.iv_defense, genetics.iv_sp_attack, genetics.iv_sp_defense, genetics.iv_speed,
      genetics.ev_hp, genetics.ev_attack, genetics.ev_defense, genetics.ev_sp_attack, genetics.ev_sp_defense, genetics.ev_speed,
      input.is_active ? 1 : 0, input.slot_position, input.is_in_box ? 1 : 0, input.box_number ?? 1, input.box_position ?? 1]
  );
  const row = await tx.queryOne<JoinedPokemonRow>(`${BASE_SELECT} WHERE p.id = ?`, [result.insertId]);
  if (!row) throw new Error('Falha ao buscar Pokémon criado.');
  return mapRow(row);
}

export interface UpdateProgressionInput {
  level: number;
  exp: number;
  current_hp: number;
  max_hp: number;
  attack: number;
  defense: number;
  sp_attack: number;
  sp_defense: number;
  speed: number;
}

export interface EvolvePokemonInput {
  species_id: number;
  nickname: string;
  current_hp: number;
  max_hp: number;
  attack: number;
  defense: number;
  sp_attack: number;
  sp_defense: number;
  speed: number;
}

export class PokemonRepository {
  async create(input: CreatePokemonInput): Promise<PlayerPokemon> {
    return withTransaction((tx) => insertPokemon(tx, input, normalizeGenetics(input, true)));
  }

  async createInTransaction(tx: DatabaseTransaction, input: CreatePokemonInput): Promise<PlayerPokemon> {
    return insertPokemon(tx, input);
  }

  async findById(id: number): Promise<PlayerPokemon | null> {
    const row = await queryOne<JoinedPokemonRow>(`${BASE_SELECT} WHERE p.id = ?`, [id]);
    return row ? mapRow(row) : null;
  }

  async findByTrainer(trainerId: number): Promise<PlayerPokemon[]> {
    const rows = await queryAll<JoinedPokemonRow>(
      `${BASE_SELECT} WHERE p.trainer_id = ? AND p.is_in_box = FALSE ORDER BY p.slot_position ASC, p.id ASC`,
      [trainerId]
    );
    return rows.map(mapRow);
  }

  async findStoredByTrainer(trainerId: number, boxNumber?: number): Promise<PlayerPokemon[]> {
    const boxFilter = boxNumber === undefined ? '' : ' AND p.box_number = ?';
    const params = boxNumber === undefined ? [trainerId] : [trainerId, boxNumber];
    const rows = await queryAll<JoinedPokemonRow>(
      `${BASE_SELECT} WHERE p.trainer_id = ? AND p.is_in_box = TRUE${boxFilter} ORDER BY p.box_number ASC, p.box_position ASC, p.id ASC`,
      params
    );
    return rows.map(mapRow);
  }

  async openStorageAtPokemonCenter(trainerId: number): Promise<{ team: PlayerPokemon[]; stored: PlayerPokemon[]; money: number }> {
    return withTransaction(async (tx) => {
      const payment = await tx.execute(
        `UPDATE game_accounts SET money = money - 100, updated_at = CURRENT_TIMESTAMP
         WHERE trainer_id = ? AND money >= 100`,
        [trainerId]
      );
      if (payment.changes !== 1) {
        throw new AppError('Você precisa de ₽ 100 para usar o PC do Centro Pokémon.', 400);
      }
      const teamRows = await tx.queryAll<JoinedPokemonRow>(
        `${BASE_SELECT} WHERE p.trainer_id = ? AND p.is_in_box = FALSE ORDER BY p.slot_position ASC, p.id ASC`,
        [trainerId]
      );
      const storedRows = await tx.queryAll<JoinedPokemonRow>(
        `${BASE_SELECT} WHERE p.trainer_id = ? AND p.is_in_box = TRUE ORDER BY p.box_number ASC, p.box_position ASC, p.id ASC`,
        [trainerId]
      );
      const account = await tx.queryOne<{ money: number }>('SELECT money FROM game_accounts WHERE trainer_id = ?', [trainerId]);
      if (!account) throw new AppError('Conta do treinador não encontrada.', 404);
      return { team: teamRows.map(mapRow), stored: storedRows.map(mapRow), money: Number(account.money) };
    });
  }

  async findAll(): Promise<PlayerPokemon[]> {
    const rows = await queryAll<JoinedPokemonRow>(`${BASE_SELECT} ORDER BY p.id ASC`);
    return rows.map(mapRow);
  }

  async backfillMissingNatures(): Promise<void> {
    const rows = await queryAll<JoinedPokemonRow>(
      `${BASE_SELECT} WHERE p.nature IS NULL OR TRIM(p.nature) = '' ORDER BY p.id ASC`
    );
    for (const row of rows) {
      const pokemon = mapRow(row);
      const nature = randomPokemonNature();
      const stats = calculatePokemonStats(pokemon.species, pokemon.level, { ...pokemon, nature: nature.name });
      await execute(
        `UPDATE player_pokemons
         SET nature = ?, current_hp = ?, max_hp = ?, attack = ?, defense = ?,
             sp_attack = ?, sp_defense = ?, speed = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [
          nature.name,
          Math.max(0, Math.min(stats.max_hp, pokemon.current_hp)),
          stats.max_hp,
          stats.attack,
          stats.defense,
          stats.sp_attack,
          stats.sp_defense,
          stats.speed,
          pokemon.id,
        ]
      );
    }
  }

  async updateHp(id: number, currentHp: number): Promise<void> {
    const safeHp = Math.max(0, Math.floor(currentHp));
    await execute(
      `UPDATE player_pokemons SET current_hp = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [safeHp, id]
    );
  }

  async giveHeldItem(id: number, trainerId: number, itemName: string): Promise<boolean> {
    const result = await execute(
      `UPDATE player_pokemons
       SET held_item = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND trainer_id = ? AND held_item IS NULL`,
      [itemName, id, trainerId]
    );
    return result.changes > 0;
  }

  async clearHeldItem(id: number, trainerId: number): Promise<void> {
    await execute(
      `UPDATE player_pokemons
       SET held_item = NULL, updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND trainer_id = ?`,
      [id, trainerId]
    );
  }

  async updateProgression(id: number, input: UpdateProgressionInput): Promise<void> {
    await execute(
      `UPDATE player_pokemons
       SET level = ?,
           exp = ?,
           current_hp = ?,
           max_hp = ?,
           attack = ?,
           defense = ?,
           sp_attack = ?,
           sp_defense = ?,
           speed = ?,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [
        Math.max(1, Math.min(100, Math.floor(input.level))),
        Math.max(0, Math.floor(input.exp)),
        Math.max(0, Math.min(Math.floor(input.max_hp), Math.floor(input.current_hp))),
        Math.max(1, Math.floor(input.max_hp)),
        Math.max(1, Math.floor(input.attack)),
        Math.max(1, Math.floor(input.defense)),
        Math.max(1, Math.floor(input.sp_attack)),
        Math.max(1, Math.floor(input.sp_defense)),
        Math.max(1, Math.floor(input.speed)),
        id,
      ]
    );
  }

  async evolvePokemon(id: number, input: EvolvePokemonInput): Promise<PlayerPokemon> {
    await execute(
      `UPDATE player_pokemons
       SET species_id = ?,
           nickname = ?,
           current_hp = ?,
           max_hp = ?,
           attack = ?,
           defense = ?,
           sp_attack = ?,
           sp_defense = ?,
           speed = ?,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [
        input.species_id,
        input.nickname,
        Math.max(0, Math.min(Math.floor(input.max_hp), Math.floor(input.current_hp))),
        Math.max(1, Math.floor(input.max_hp)),
        Math.max(1, Math.floor(input.attack)),
        Math.max(1, Math.floor(input.defense)),
        Math.max(1, Math.floor(input.sp_attack)),
        Math.max(1, Math.floor(input.sp_defense)),
        Math.max(1, Math.floor(input.speed)),
        id,
      ]
    );

    const updated = await this.findById(id);
    if (!updated) {
      throw new Error(`Pokémon #${id} não encontrado após evolução.`);
    }
    return updated;
  }

  async setActiveForTrainer(trainerId: number, pokemonId: number): Promise<void> {
    await execute(
      `UPDATE player_pokemons SET is_active = 0, updated_at = CURRENT_TIMESTAMP WHERE trainer_id = ? AND is_in_box = FALSE`,
      [trainerId]
    );
    await execute(
      `UPDATE player_pokemons SET is_active = 1, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND trainer_id = ? AND is_in_box = FALSE`,
      [pokemonId, trainerId]
    );
  }

  async reorderForTrainer(trainerId: number, pokemonIds: number[]): Promise<void> {
    if (pokemonIds.length === 0) return;
    const positions = pokemonIds.map((_id, index) => `WHEN ? THEN ?`).join(' ');
    const idPlaceholders = pokemonIds.map(() => '?').join(', ');
    const orderedValues = pokemonIds.flatMap((pokemonId, index) => [pokemonId, index + 1]);
    await execute(
      `UPDATE player_pokemons
       SET slot_position = CASE id ${positions} ELSE slot_position END,
           updated_at = CURRENT_TIMESTAMP
       WHERE trainer_id = ? AND id IN (${idPlaceholders})`,
      [...orderedValues, trainerId, ...pokemonIds]
    );
  }

  async transferToTrainer(pokemonId: number, fromTrainerId: number, toTrainerId: number, slotPosition: number): Promise<boolean> {
    const result = await execute(
      `UPDATE player_pokemons
       SET trainer_id = ?, slot_position = ?, is_active = 0, is_in_box = FALSE, updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND trainer_id = ?`,
      [toTrainerId, slotPosition, pokemonId, fromTrainerId]
    );
    return result.changes > 0;
  }

  async transferToTrainerBox(pokemonId: number, fromTrainerId: number, toTrainerId: number, boxNumber: number, boxPosition: number): Promise<boolean> {
    const result = await execute(
      `UPDATE player_pokemons
       SET trainer_id = ?, slot_position = 1, is_active = 0, is_in_box = TRUE,
           box_number = ?, box_position = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND trainer_id = ?`,
      [toTrainerId, boxNumber, boxPosition, pokemonId, fromTrainerId]
    );
    return result.changes > 0;
  }

  async storeForTrainer(pokemonId: number, trainerId: number, boxNumber: number, boxPosition: number): Promise<boolean> {
    const result = await execute(
      `UPDATE player_pokemons
       SET is_in_box = TRUE, is_active = 0, box_number = ?, box_position = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND trainer_id = ? AND is_in_box = FALSE`,
      [boxNumber, boxPosition, pokemonId, trainerId]
    );
    return result.changes > 0;
  }

  async retrieveFromBox(pokemonId: number, trainerId: number, slotPosition: number, makeActive: boolean): Promise<boolean> {
    const result = await execute(
      `UPDATE player_pokemons
       SET is_in_box = FALSE, slot_position = ?, is_active = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND trainer_id = ? AND is_in_box = TRUE`,
      [slotPosition, makeActive ? 1 : 0, pokemonId, trainerId]
    );
    return result.changes > 0;
  }

  async healTrainerTeam(trainerId: number, cost = 100): Promise<{ team: PlayerPokemon[]; money: number }> {
    return withTransaction(async (tx) => {
      if (cost > 0) {
        const payment = await tx.execute(
          `UPDATE game_accounts SET money = money - ?, updated_at = CURRENT_TIMESTAMP
           WHERE trainer_id = ? AND money >= ?`,
          [cost, trainerId, cost]
        );
        if (payment.changes !== 1) {
          throw new AppError(`Você precisa de ₽ ${cost} para curar seu time no Centro Pokémon.`, 400);
        }
      }

      await tx.execute(
        `UPDATE player_pokemons
         SET current_hp = max_hp, updated_at = CURRENT_TIMESTAMP
         WHERE trainer_id = ? AND COALESCE(is_in_box, FALSE) = FALSE`,
        [trainerId]
      );
      const rows = await tx.queryAll<JoinedPokemonRow>(
        `${BASE_SELECT} WHERE p.trainer_id = ? AND p.is_in_box = FALSE ORDER BY p.slot_position ASC, p.id ASC`,
        [trainerId]
      );
      const team = rows.map(mapRow);
      if (team.some((pokemon) => pokemon.current_hp < pokemon.max_hp)) {
        throw new AppError('Nem todos os Pokémon do time foram curados.', 500);
      }
      const account = await tx.queryOne<{ money: number }>(
        'SELECT money FROM game_accounts WHERE trainer_id = ?', [trainerId]
      );
      if (!account) throw new AppError('Conta do treinador não encontrada.', 404);
      return { team, money: Number(account.money) };
    });
  }

  async countByTrainer(trainerId: number): Promise<number> {
    const row = await queryOne<{ total: number }>(
      `SELECT COUNT(*) AS total FROM player_pokemons WHERE trainer_id = ?`,
      [trainerId]
    );
    return Number(row?.total || 0);
  }
}

export const pokemonRepository = new PokemonRepository();
