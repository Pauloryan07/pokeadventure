import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execScript, execute, getDatabase, queryAll } from './database.js';
import { env } from './env.js';
import { runPostgresMigrations } from './postgresMigrations.js';
import { inventoryRepository } from '../repositories/inventory.repository.js';
import { moveRepository } from '../repositories/move.repository.js';
import { pokemonRepository } from '../repositories/pokemon.repository.js';
import { speciesRepository, UpsertSpeciesInput } from '../repositories/species.repository.js';
import { trainerProgressRepository } from '../repositories/trainerProgress.repository.js';
import { evolutionService } from '../services/evolution.service.js';
import { pokeApiService } from '../services/pokeapi.service.js';
import {
  calculatePokemonStats,
  estimateBaseExp,
  expForLevel,
  STARTER_LEVEL,
} from '../utils/stats.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const INITIAL_POKEDEX_IDS = [
  1, 4, 7, 10, 16, 19, 25, 39, 52, 54,
  58, 63, 66, 74, 92, 133, 143, 252, 255, 258,
];

// Fallback local caso a máquina esteja offline no primeiro start
const OFFLINE_FALLBACK_SPECIES: UpsertSpeciesInput[] = [
  {
    pokedex_number: 7, name: 'Squirtle', type_primary: 'Water', type_secondary: null,
    base_hp: 44, base_attack: 48, base_defense: 65, base_sp_attack: 50, base_sp_defense: 64, base_speed: 43, base_exp: 63,
    sprite_front_url: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/7.png',
    sprite_back_url: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/back/7.png',
    sprite_icon_url: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/7.png',
  },
  {
    pokedex_number: 25, name: 'Pikachu', type_primary: 'Electric', type_secondary: null,
    base_hp: 35, base_attack: 55, base_defense: 40, base_sp_attack: 50, base_sp_defense: 50, base_speed: 90, base_exp: 112,
    sprite_front_url: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/25.png',
    sprite_back_url: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/back/25.png',
    sprite_icon_url: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/25.png',
  },
  {
    pokedex_number: 1, name: 'Bulbasaur', type_primary: 'Grass', type_secondary: 'Poison',
    base_hp: 45, base_attack: 49, base_defense: 49, base_sp_attack: 65, base_sp_defense: 65, base_speed: 45, base_exp: 64,
    sprite_front_url: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/1.png',
    sprite_back_url: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/back/1.png',
    sprite_icon_url: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/1.png',
  },
  {
    pokedex_number: 4, name: 'Charmander', type_primary: 'Fire', type_secondary: null,
    base_hp: 39, base_attack: 52, base_defense: 43, base_sp_attack: 60, base_sp_defense: 50, base_speed: 65, base_exp: 62,
    sprite_front_url: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/4.png',
    sprite_back_url: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/back/4.png',
    sprite_icon_url: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/4.png',
  },
  {
    pokedex_number: 258, name: 'Mudkip', type_primary: 'Water', type_secondary: null,
    base_hp: 50, base_attack: 70, base_defense: 50, base_sp_attack: 50, base_sp_defense: 50, base_speed: 40, base_exp: 62,
    sprite_front_url: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/258.png',
    sprite_back_url: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/back/258.png',
    sprite_icon_url: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/258.png',
  },
  {
    pokedex_number: 133, name: 'Eevee', type_primary: 'Normal', type_secondary: null,
    base_hp: 55, base_attack: 55, base_defense: 50, base_sp_attack: 45, base_sp_defense: 65, base_speed: 55, base_exp: 65,
    sprite_front_url: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/133.png',
    sprite_back_url: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/back/133.png',
    sprite_icon_url: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/133.png',
  },
];

const GENERIC_MOVES = [
  {
    name: 'Investida',
    type: 'Normal',
    power: 40,
    accuracy: 100,
    category: 'PHYSICAL' as const,
    description: 'Avança contra o oponente com um impacto corporal direto.',
  },
  {
    name: 'Ataque Rápido',
    type: 'Normal',
    power: 40,
    accuracy: 100,
    category: 'PHYSICAL' as const,
    description: 'Um golpe veloz e preciso para pressionar o adversário.',
  },
  {
    name: 'Golpe Forte',
    type: 'Normal',
    power: 65,
    accuracy: 85,
    category: 'PHYSICAL' as const,
    description: 'Ataque poderoso com dano elevado, porém menor precisão.',
  },
  {
    name: 'Defesa',
    type: 'Normal',
    power: 0,
    accuracy: 100,
    category: 'STATUS' as const,
    description: 'Assume postura defensiva, reduzindo drasticamente o dano recebido na rodada.',
  },
];

const INITIAL_INVENTORY = [
  {
    trainer_id: 1,
    name: 'Poção',
    category: 'POTION' as const,
    effect_value: 20,
    quantity: 5,
    description: 'Restaura até 20 pontos de HP de um Pokémon ativo.',
  },
  {
    trainer_id: 1,
    name: 'Super Poção',
    category: 'POTION' as const,
    effect_value: 50,
    quantity: 2,
    description: 'Restaura até 50 pontos de HP de um Pokémon ativo.',
  },
  {
    trainer_id: 1,
    name: 'Pokébola',
    category: 'POKEBALL' as const,
    effect_value: 45,
    quantity: 6,
    description: 'Dispositivo para capturar Pokémon selvagens.',
  },
  {
    trainer_id: 1,
    name: 'Grande Bola',
    category: 'POKEBALL' as const,
    effect_value: 70,
    quantity: 2,
    description: 'Pokébola com taxa de captura superior.',
  },
];

async function getTableColumns(tableName: string): Promise<Set<string>> {
  const rows = await queryAll<{ name: string }>(`PRAGMA table_info(${tableName})`);
  return new Set(rows.map((r) => String(r.name)));
}

export async function runMigrations(): Promise<void> {
  if (env.databaseUrl) {
    await runPostgresMigrations();
    await pokemonRepository.backfillMissingNatures();
    await evolutionService.ensureLocalRulesSeeded();
    return;
  }

  await getDatabase();
  const schemaPath = path.resolve(__dirname, '../../database/schema.sql');
  const sql = await fs.readFile(schemaPath, 'utf-8');
  await execScript(sql);

  const accountCols = await getTableColumns('game_accounts');
  if (!accountCols.has('world_state')) {
    await execute(`ALTER TABLE game_accounts ADD COLUMN world_state TEXT NOT NULL DEFAULT '{}'`);
  }

  // IDs de contas ficam fora dos intervalos usados por jogador legado e NPCs.
  await execute(`UPDATE sqlite_sequence SET seq = MAX(seq, 999999) WHERE name = 'game_accounts'`);
  await execute(`INSERT INTO sqlite_sequence (name, seq)
    SELECT 'game_accounts', 999999 WHERE NOT EXISTS (
      SELECT 1 FROM sqlite_sequence WHERE name = 'game_accounts'
    )`);

  // Migrações incrementais seguras para bancos SQLite já existentes
  const battleCols = await getTableColumns('battles');
  if (!battleCols.has('capture_fled')) {
    await execute(`ALTER TABLE battles ADD COLUMN capture_fled INTEGER NOT NULL DEFAULT 0 CHECK (capture_fled IN (0, 1))`);
  }
  if (!battleCols.has('trainer_key')) {
    await execute(`ALTER TABLE battles ADD COLUMN trainer_key TEXT NULL`);
  }

  const speciesCols = await getTableColumns('pokemon_species');
  let addedBaseExp = false;
  if (!speciesCols.has('base_exp')) {
    await execute(`ALTER TABLE pokemon_species ADD COLUMN base_exp INTEGER NOT NULL DEFAULT 64`);
    addedBaseExp = true;
  }

  const pokeCols = await getTableColumns('player_pokemons');
  let addedExpCol = false;
  let addedSpecialCols = false;
  if (!pokeCols.has('exp')) {
    await execute(`ALTER TABLE player_pokemons ADD COLUMN exp INTEGER NOT NULL DEFAULT 125`);
    addedExpCol = true;
  }
  if (!pokeCols.has('sp_attack')) {
    await execute(`ALTER TABLE player_pokemons ADD COLUMN sp_attack INTEGER NOT NULL DEFAULT 10`);
    addedSpecialCols = true;
  }
  if (!pokeCols.has('sp_defense')) {
    await execute(`ALTER TABLE player_pokemons ADD COLUMN sp_defense INTEGER NOT NULL DEFAULT 10`);
    addedSpecialCols = true;
  }
  if (!pokeCols.has('held_item')) {
    await execute(`ALTER TABLE player_pokemons ADD COLUMN held_item TEXT NULL`);
  }
  if (!pokeCols.has('nature')) {
    await execute(`ALTER TABLE player_pokemons ADD COLUMN nature TEXT NULL`);
  }
  for (const stat of ['hp', 'attack', 'defense', 'sp_attack', 'sp_defense', 'speed']) {
    if (!pokeCols.has(`iv_${stat}`)) await execute(`ALTER TABLE player_pokemons ADD COLUMN iv_${stat} INTEGER NOT NULL DEFAULT 0`);
    if (!pokeCols.has(`ev_${stat}`)) await execute(`ALTER TABLE player_pokemons ADD COLUMN ev_${stat} INTEGER NOT NULL DEFAULT 0`);
  }
  if (!pokeCols.has('is_in_box')) {
    await execute(`ALTER TABLE player_pokemons ADD COLUMN is_in_box INTEGER NOT NULL DEFAULT 0 CHECK (is_in_box IN (0, 1))`);
  }
  if (!pokeCols.has('box_number')) {
    await execute(`ALTER TABLE player_pokemons ADD COLUMN box_number INTEGER NOT NULL DEFAULT 1 CHECK (box_number >= 1)`);
  }
  if (!pokeCols.has('box_position')) {
    await execute(`ALTER TABLE player_pokemons ADD COLUMN box_position INTEGER NOT NULL DEFAULT 1 CHECK (box_position BETWEEN 1 AND 30)`);
  }
  await execute(`CREATE INDEX IF NOT EXISTS idx_player_pokemons_box ON player_pokemons(trainer_id, is_in_box, box_number, box_position)`);
  await pokemonRepository.backfillMissingNatures();
  await execScript(`
    CREATE TABLE IF NOT EXISTS trainer_house_breedings (
      machine_id TEXT PRIMARY KEY REFERENCES trainer_house_furniture(id) ON DELETE CASCADE,
      property_id TEXT NOT NULL REFERENCES trainer_houses(property_id) ON DELETE CASCADE,
      parent1_id INTEGER NOT NULL REFERENCES player_pokemons(id) ON DELETE CASCADE,
      parent2_id INTEGER NOT NULL REFERENCES player_pokemons(id) ON DELETE CASCADE,
      child_species_id INTEGER NOT NULL REFERENCES pokemon_species(id) ON DELETE RESTRICT,
      child_ivs TEXT NOT NULL,
      started_at_ms INTEGER NOT NULL,
      completes_at_ms INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_house_breedings_property ON trainer_house_breedings(property_id);
  `);

  // Backfill de base_exp proporcional aos Base Stats para espécies já salvas antes da migração
  if (addedBaseExp) {
    const allSpecies = await speciesRepository.findAll();
    const knownBaseExp = new Map(OFFLINE_FALLBACK_SPECIES.map((s) => [s.pokedex_number, s.base_exp]));
    for (const sp of allSpecies) {
      const targetBaseExp = knownBaseExp.get(sp.pokedex_number) ?? estimateBaseExp(sp);
      await speciesRepository.updateBaseExp(sp.id, targetBaseExp);
    }
  }

  // Recalcula atributos Gen 3 (6 stats) e normaliza equipe inicial para Level 5 na primeira migração
  if (addedExpCol || addedSpecialCols) {
    const allPokemons = await pokemonRepository.findAll();
    for (const p of allPokemons) {
      const normalizedLevel = addedExpCol && p.trainer_id === 1 ? STARTER_LEVEL : p.level;
      const stats = calculatePokemonStats(p.species, normalizedLevel, p);
      const normalizedExp =
        addedExpCol && p.trainer_id === 1
          ? expForLevel(STARTER_LEVEL)
          : Math.max(expForLevel(normalizedLevel), p.exp);
      const nextHp =
        addedExpCol && p.trainer_id === 1
          ? stats.max_hp
          : Math.min(stats.max_hp, Math.max(0, p.current_hp));

      await pokemonRepository.updateProgression(p.id, {
        level: normalizedLevel,
        exp: normalizedExp,
        current_hp: nextHp,
        max_hp: stats.max_hp,
        attack: stats.attack,
        defense: stats.defense,
        sp_attack: stats.sp_attack,
        sp_defense: stats.sp_defense,
        speed: stats.speed,
      });
    }
  }

  // Migração única para o novo início de jogo sem time pré-populado:
  // remove equipe pré-carregada antiga (se existir) e marca has_chosen_starter = 0
  // para que o jogador escolha seu 1º parceiro no Laboratório do Carlos Henrique.
  const existingProgress = await trainerProgressRepository.findByTrainer(1);
  if (!existingProgress) {
    await execute(`DELETE FROM battles WHERE player_trainer_id = 1`);
    await execute(`DELETE FROM player_pokemons WHERE trainer_id = 1`);
    await trainerProgressRepository.ensureRow(1);
    console.log('[DB] Progresso inicial criado (0 Pokémon — aguardando escolha no Laboratório).');
  }

  // Garante tabela local de evoluções (Iniciais Gen 1–9 + selvagens do mapa) no SQLite
  await evolutionService.ensureLocalRulesSeeded();
}

export async function runSeed(): Promise<void> {
  console.log(`[Seed] Sincronizando ${INITIAL_POKEDEX_IDS.length} espécies da PokéAPI...`);
  let syncedCount = 0;

  // Lotes pequenos evitam que uma fonte externa lenta segure a inicialização
  // por muitas chamadas sequenciais ou sobrecarregue a PokéAPI de uma vez.
  for (let index = 0; index < INITIAL_POKEDEX_IDS.length; index += 5) {
    const batch = INITIAL_POKEDEX_IDS.slice(index, index + 5);
    const results = await Promise.all(batch.map(async (id) => {
      try {
        const payload = await pokeApiService.fetchPokemon(id);
        await speciesRepository.upsert(payload);
        return true;
      } catch {
        return false;
      }
    }));
    syncedCount += results.filter(Boolean).length;
  }

  if (syncedCount < INITIAL_POKEDEX_IDS.length) {
    console.warn(`[Seed] ${INITIAL_POKEDEX_IDS.length - syncedCount} espécies não foram sincronizadas agora.`);
  }

  if (syncedCount === 0) {
    console.warn('[Seed] Sem acesso à PokéAPI no momento. Populando espécies com fallback local...');
    for (const sp of OFFLINE_FALLBACK_SPECIES) {
      await speciesRepository.upsert(sp);
    }
  } else {
    console.log(`[Seed] ${syncedCount} espécies sincronizadas da PokéAPI.`);
  }

  for (const move of GENERIC_MOVES) {
    await moveRepository.upsert(move);
  }

  for (const item of INITIAL_INVENTORY) {
    await inventoryRepository.upsert(item);
  }

  // Garante registro de progresso inicial sem pré-popular Pokémon no time do jogador
  await trainerProgressRepository.ensureRow(1);
}

export async function ensureDatabaseReady(): Promise<void> {
  console.log(
    env.databaseUrl
      ? '[DB] Inicializando Supabase Postgres...'
      : `[DB] Inicializando SQLite local em: ${env.dbPath}`
  );
  await runMigrations();

  const [speciesCount, teamCount] = await Promise.all([
    speciesRepository.count(),
    pokemonRepository.countByTrainer(1),
  ]);

  if (speciesCount === 0) {
    console.log('[DB] Banco sem espécies detectado — executando auto-seed inicial...');
    await runSeed();
  } else {
    console.log(`[DB] Banco pronto (${speciesCount} espécies, ${teamCount} Pokémon na equipe).`);
  }
}
