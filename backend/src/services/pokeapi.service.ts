import { EVOLUTION_SPECIES_FALLBACK } from '../data/evolutions.js';
import { PokemonSpecies } from '../models/types.js';
import { speciesRepository, UpsertSpeciesInput } from '../repositories/species.repository.js';
import { estimateBaseExp } from '../utils/stats.js';

interface PokeApiStat {
  base_stat: number;
  stat: { name: string };
}

interface PokeApiType {
  slot: number;
  type: { name: string };
}

interface PokeApiResponse {
  id: number;
  name: string;
  base_experience?: number | null;
  stats: PokeApiStat[];
  types: PokeApiType[];
  sprites: {
    front_default: string | null;
    back_default: string | null;
    other?: {
      'official-artwork'?: { front_default: string | null };
      showdown?: { front_default: string | null; back_default: string | null };
    };
    versions?: {
      'generation-viii'?: {
        icons?: { front_default: string | null };
      };
    };
  };
}

function capitalize(str: string): string {
  if (!str) return str;
  return str.charAt(0).toUpperCase() + str.slice(1).toLowerCase();
}

function toPokeApiSlug(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[.']/g, '')
    .replace(/[\s_]+/g, '-');
}

export class PokeApiService {
  private readonly baseUrl = 'https://pokeapi.co/api/v2/pokemon';

  async fetchPokemon(idOrName: number | string): Promise<UpsertSpeciesInput> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8_000);
    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}/${idOrName}`, { signal: controller.signal });
    } finally {
      clearTimeout(timeout);
    }
    if (!response.ok) {
      throw new Error(`PokéAPI retornou status ${response.status} para "${idOrName}".`);
    }

    const data = (await response.json()) as PokeApiResponse;

    const statMap = new Map<string, number>();
    for (const s of data.stats) {
      statMap.set(s.stat.name, s.base_stat);
    }

    const sortedTypes = [...data.types].sort((a, b) => a.slot - b.slot);
    const typePrimary = capitalize(sortedTypes[0]?.type.name || 'normal');
    const typeSecondary = sortedTypes[1]?.type.name ? capitalize(sortedTypes[1].type.name) : null;

    const fallbackFront = `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/${data.id}.png`;
    const fallbackBack = `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/back/${data.id}.png`;

    const spriteFront =
      data.sprites.other?.showdown?.front_default ||
      data.sprites.front_default ||
      data.sprites.other?.['official-artwork']?.front_default ||
      fallbackFront;

    const spriteBack =
      data.sprites.other?.showdown?.back_default ||
      data.sprites.back_default ||
      data.sprites.front_default ||
      fallbackBack;

    const spriteIcon =
      data.sprites.versions?.['generation-viii']?.icons?.front_default ||
      data.sprites.front_default ||
      fallbackFront;

    const baseHp = statMap.get('hp') ?? 45;
    const baseAttack = statMap.get('attack') ?? 49;
    const baseDefense = statMap.get('defense') ?? 49;
    const baseSpAttack = statMap.get('special-attack') ?? 50;
    const baseSpDefense = statMap.get('special-defense') ?? 50;
    const baseSpeed = statMap.get('speed') ?? 45;
    const baseExp =
      data.base_experience && data.base_experience > 0
        ? Math.floor(data.base_experience)
        : estimateBaseExp({
            base_hp: baseHp,
            base_attack: baseAttack,
            base_defense: baseDefense,
            base_sp_attack: baseSpAttack,
            base_sp_defense: baseSpDefense,
            base_speed: baseSpeed,
          });

    return {
      pokedex_number: data.id,
      name: capitalize(data.name),
      type_primary: typePrimary,
      type_secondary: typeSecondary,
      base_hp: baseHp,
      base_attack: baseAttack,
      base_defense: baseDefense,
      base_sp_attack: baseSpAttack,
      base_sp_defense: baseSpDefense,
      base_speed: baseSpeed,
      base_exp: baseExp,
      sprite_front_url: spriteFront,
      sprite_back_url: spriteBack,
      sprite_icon_url: spriteIcon,
    };
  }

  async syncSpeciesList(pokedexIds: number[]): Promise<PokemonSpecies[]> {
    const synced: PokemonSpecies[] = [];

    for (const id of pokedexIds) {
      const payload = await this.fetchPokemon(id);
      const saved = await speciesRepository.upsert(payload);
      synced.push(saved);
    }

    return synced;
  }

  /**
   * Garante que uma espécie (por número da Pokédex ou nome) exista em `pokemon_species`.
   * Se não existir no MySQL, consulta a PokéAPI sob demanda e salva no banco.
   * Em caso de falha na PokéAPI, cria/retorna um fallback seguro para não travar a batalha.
   */
  async ensureSpecies(params: {
    pokedexNumber?: number;
    name?: string;
  }): Promise<PokemonSpecies | null> {
    if (params.pokedexNumber) {
      const existingByNum = await speciesRepository.findByPokedexNumber(params.pokedexNumber);
      if (existingByNum) return existingByNum;
    }

    if (params.name) {
      const existingByName = await speciesRepository.findByName(params.name);
      if (existingByName) return existingByName;
    }

    const queryKey =
      params.pokedexNumber ?? (params.name ? toPokeApiSlug(params.name) : null);

    if (!queryKey) return null;

    try {
      const fetched = await this.fetchPokemon(queryKey);
      return await speciesRepository.upsert(fetched);
    } catch (err) {
      console.warn(
        `[PokeAPI] Falha ao buscar "${queryKey}" sob demanda. Usando fallback seguro.`,
        err
      );

      if (params.pokedexNumber) {
        const offlineEvolutionSpec = EVOLUTION_SPECIES_FALLBACK.get(params.pokedexNumber);
        if (offlineEvolutionSpec) {
          return await speciesRepository.upsert(offlineEvolutionSpec);
        }

        const safeName = capitalize(params.name || `Pokemon-${params.pokedexNumber}`);
        return await speciesRepository.upsert({
          pokedex_number: params.pokedexNumber,
          name: safeName,
          type_primary: 'Normal',
          type_secondary: null,
          base_hp: 45,
          base_attack: 45,
          base_defense: 40,
          base_sp_attack: 40,
          base_sp_defense: 40,
          base_speed: 45,
          base_exp: 56,
          sprite_front_url: `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/${params.pokedexNumber}.png`,
          sprite_back_url: `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/back/${params.pokedexNumber}.png`,
          sprite_icon_url: `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/${params.pokedexNumber}.png`,
        });
      }

      return null;
    }
  }
}

export const pokeApiService = new PokeApiService();
