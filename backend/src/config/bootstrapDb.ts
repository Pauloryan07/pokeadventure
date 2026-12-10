import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execScript, getDatabase } from './database.js';
import { env } from './env.js';
import { Gender } from '../models/types.js';
import { inventoryRepository } from '../repositories/inventory.repository.js';
import { moveRepository } from '../repositories/move.repository.js';
import { pokemonRepository } from '../repositories/pokemon.repository.js';
import { speciesRepository, UpsertSpeciesInput } from '../repositories/species.repository.js';
import { pokeApiService } from '../services/pokeapi.service.js';
import { calculatePokemonStats } from '../utils/stats.js';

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
    base_hp: 44, base_attack: 48, base_defense: 65, base_sp_attack: 50, base_sp_defense: 64, base_speed: 43,
    sprite_front_url: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/7.png',
    sprite_back_url: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/back/7.png',
    sprite_icon_url: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/7.png',
  },
  {
    pokedex_number: 25, name: 'Pikachu', type_primary: 'Electric', type_secondary: null,
    base_hp: 35, base_attack: 55, base_defense: 40, base_sp_attack: 50, base_sp_defense: 50, base_speed: 90,
    sprite_front_url: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/25.png',
    sprite_back_url: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/back/25.png',
    sprite_icon_url: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/25.png',
  },
  {
    pokedex_number: 1, name: 'Bulbasaur', type_primary: 'Grass', type_secondary: 'Poison',
    base_hp: 45, base_attack: 49, base_defense: 49, base_sp_attack: 65, base_sp_defense: 65, base_speed: 45,
    sprite_front_url: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/1.png',
    sprite_back_url: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/back/1.png',
    sprite_icon_url: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/1.png',
  },
  {
    pokedex_number: 4, name: 'Charmander', type_primary: 'Fire', type_secondary: null,
    base_hp: 39, base_attack: 52, base_defense: 43, base_sp_attack: 60, base_sp_defense: 50, base_speed: 65,
    sprite_front_url: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/4.png',
    sprite_back_url: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/back/4.png',
    sprite_icon_url: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/4.png',
  },
  {
    pokedex_number: 258, name: 'Mudkip', type_primary: 'Water', type_secondary: null,
    base_hp: 50, base_attack: 70, base_defense: 50, base_sp_attack: 50, base_sp_defense: 50, base_speed: 40,
    sprite_front_url: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/258.png',
    sprite_back_url: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/back/258.png',
    sprite_icon_url: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/258.png',
  },
  {
    pokedex_number: 133, name: 'Eevee', type_primary: 'Normal', type_secondary: null,
    base_hp: 55, base_attack: 55, base_defense: 50, base_sp_attack: 45, base_sp_defense: 65, base_speed: 55,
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

const DEFAULT_PLAYER_TEAM: Array<{ pokedexNumber: number; level: number; gender: Gender }> = [
  { pokedexNumber: 7, level: 6, gender: 'M' },   // Squirtle
  { pokedexNumber: 25, level: 6, gender: 'F' },  // Pikachu
  { pokedexNumber: 1, level: 5, gender: 'M' },   // Bulbasaur
  { pokedexNumber: 4, level: 5, gender: 'M' },   // Charmander
  { pokedexNumber: 258, level: 5, gender: 'F' }, // Mudkip
  { pokedexNumber: 133, level: 5, gender: 'F' }, // Eevee
];

export async function runMigrations(): Promise<void> {
  await getDatabase();
  const schemaPath = path.resolve(__dirname, '../../database/schema.sql');
  const sql = await fs.readFile(schemaPath, 'utf-8');
  await execScript(sql);
}

export async function runSeed(): Promise<void> {
  console.log(`[Seed] Sincronizando ${INITIAL_POKEDEX_IDS.length} espécies da PokéAPI...`);
  let syncedCount = 0;

  for (const id of INITIAL_POKEDEX_IDS) {
    try {
      const payload = await pokeApiService.fetchPokemon(id);
      await speciesRepository.upsert(payload);
      syncedCount++;
    } catch {
      // Continua mesmo se uma requisição falhar
    }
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

  const existingTeamCount = await pokemonRepository.countByTrainer(1);
  if (existingTeamCount === 0) {
    for (let i = 0; i < DEFAULT_PLAYER_TEAM.length; i++) {
      const entry = DEFAULT_PLAYER_TEAM[i];
      const species = await speciesRepository.findByPokedexNumber(entry.pokedexNumber);
      if (!species) continue;

      const stats = calculatePokemonStats(species, entry.level);
      await pokemonRepository.create({
        trainer_id: 1,
        species_id: species.id,
        nickname: species.name,
        level: entry.level,
        gender: entry.gender,
        current_hp: stats.max_hp,
        max_hp: stats.max_hp,
        attack: stats.attack,
        defense: stats.defense,
        speed: stats.speed,
        is_active: i === 0,
        slot_position: i + 1,
      });
    }
    console.log('[Seed] Equipe inicial do jogador (6 Pokémon) criada!');
  }
}

export async function ensureDatabaseReady(): Promise<void> {
  console.log(`[DB] Inicializando SQLite local em: ${env.dbPath}`);
  await runMigrations();

  const [speciesCount, teamCount] = await Promise.all([
    speciesRepository.count(),
    pokemonRepository.countByTrainer(1),
  ]);

  if (speciesCount === 0 || teamCount === 0) {
    console.log('[DB] Banco vazio detectado — executando auto-seed inicial...');
    await runSeed();
  } else {
    console.log(`[DB] SQLite pronto (${speciesCount} espécies, ${teamCount} Pokémon na equipe).`);
  }
}
