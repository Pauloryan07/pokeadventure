import { EVOLUTION_SPECIES_FALLBACK, LOCAL_EVOLUTION_RULES } from '../data/evolutions.js';
import {
  EvolutionConfirmResult,
  PendingEvolution,
  PlayerPokemon,
  PokemonSpecies,
  PokemonStatsSnapshot,
  StatGains,
} from '../models/types.js';
import { evolutionRepository, EvolutionRuleRow } from '../repositories/evolution.repository.js';
import { pokemonRepository } from '../repositories/pokemon.repository.js';
import { speciesRepository } from '../repositories/species.repository.js';
import { AppError } from '../utils/errors.js';
import { calculatePokemonStats } from '../utils/stats.js';
import { pokeApiService } from './pokeapi.service.js';

interface PokeApiSpeciesResponse {
  id: number;
  name: string;
  evolution_chain?: { url?: string } | null;
}

interface PokeApiEvolutionDetail {
  min_level: number | null;
  trigger?: { name?: string } | null;
}

interface PokeApiChainLink {
  species: { name: string; url: string };
  evolution_details: PokeApiEvolutionDetail[];
  evolves_to: PokeApiChainLink[];
}

interface PokeApiEvolutionChainResponse {
  id: number;
  chain: PokeApiChainLink;
}

function capitalizePokemonName(slug: string): string {
  return slug
    .split('-')
    .map((part) => (part ? part.charAt(0).toUpperCase() + part.slice(1).toLowerCase() : part))
    .join('-');
}

function extractSpeciesIdFromUrl(url: string): number | null {
  const match = url.match(/\/pokemon-species\/(\d+)\/?$/);
  if (!match) return null;
  const id = Number(match[1]);
  return Number.isInteger(id) && id > 0 ? id : null;
}

function extractStatsSnapshot(pokemon: PlayerPokemon): PokemonStatsSnapshot {
  return {
    max_hp: pokemon.max_hp,
    attack: pokemon.attack,
    defense: pokemon.defense,
    sp_attack: pokemon.sp_attack,
    sp_defense: pokemon.sp_defense,
    speed: pokemon.speed,
  };
}

function computeStatDiff(
  before: PokemonStatsSnapshot,
  after: PokemonStatsSnapshot
): StatGains {
  return {
    max_hp: after.max_hp - before.max_hp,
    attack: after.attack - before.attack,
    defense: after.defense - before.defense,
    sp_attack: after.sp_attack - before.sp_attack,
    sp_defense: after.sp_defense - before.sp_defense,
    speed: after.speed - before.speed,
  };
}

function computePreservedHp(
  currentHp: number,
  oldMaxHp: number,
  newMaxHp: number
): number {
  if (currentHp <= 0) return 0;
  const safeOldMax = Math.max(1, oldMaxHp);
  const ratio = Math.max(0, Math.min(1, currentHp / safeOldMax));
  return Math.max(1, Math.min(newMaxHp, Math.round(newMaxHp * ratio)));
}

export class EvolutionService {
  private seededLocal = false;

  /**
   * Garante que a tabela local (Iniciais Gen 1–9 + selvagens do mapa) esteja salva no SQLite.
   */
  async ensureLocalRulesSeeded(): Promise<void> {
    if (this.seededLocal) return;
    await evolutionRepository.seedLocalRules(LOCAL_EVOLUTION_RULES);
    this.seededLocal = true;
  }

  /**
   * Busca regras de evolução por nível para uma espécie:
   * 1. Tabela SQLite local garantida (Iniciais Gen 1–9 + selvagens + cache prévio da PokéAPI)
   * 2. Caso ainda não consultada, consulta automaticamente a PokéAPI
   *    (`/api/v2/pokemon-species/{id}` -> `evolution_chain`) e salva no cache SQLite.
   */
  async getEvolutionOptions(fromPokedexNumber: number): Promise<EvolutionRuleRow[]> {
    if (!Number.isInteger(fromPokedexNumber) || fromPokedexNumber <= 0) return [];
    await this.ensureLocalRulesSeeded();

    const localRules = await evolutionRepository.findByFromPokedex(fromPokedexNumber);
    if (localRules.length > 0) {
      return localRules;
    }

    const alreadyChecked = await evolutionRepository.isFetchCached(fromPokedexNumber);
    if (alreadyChecked) {
      return [];
    }

    await this.fetchAndCacheFromPokeApi(fromPokedexNumber);
    return evolutionRepository.findByFromPokedex(fromPokedexNumber);
  }

  /**
   * Consulta `/api/v2/pokemon-species/{id}` -> `evolution_chain` e persiste no SQLite
   * todas as transições por `min_level` da cadeia completa.
   */
  private async fetchAndCacheFromPokeApi(pokedexNumber: number): Promise<void> {
    try {
      const speciesRes = await fetch(
        `https://pokeapi.co/api/v2/pokemon-species/${pokedexNumber}`
      );
      if (!speciesRes.ok) {
        return;
      }

      const speciesData = (await speciesRes.json()) as PokeApiSpeciesResponse;
      const chainUrl = speciesData.evolution_chain?.url;
      if (!chainUrl) {
        await evolutionRepository.markFetchCached(pokedexNumber, false);
        return;
      }

      const chainRes = await fetch(chainUrl);
      if (!chainRes.ok) {
        return;
      }

      const chainData = (await chainRes.json()) as PokeApiEvolutionChainResponse;
      const visitedSpecies = new Map<number, boolean>();

      const walkChain = async (node: PokeApiChainLink): Promise<void> => {
        const fromId = extractSpeciesIdFromUrl(node.species.url);
        let hasLevelEvo = false;

        if (fromId) {
          for (const next of node.evolves_to || []) {
            const toId = extractSpeciesIdFromUrl(next.species.url);
            if (!toId) continue;

            const details = next.evolution_details || [];
            const levelDetail =
              details.find(
                (d) =>
                  typeof d.min_level === 'number' &&
                  d.min_level > 0 &&
                  (!d.trigger?.name || d.trigger.name === 'level-up')
              ) ?? details.find((d) => typeof d.min_level === 'number' && d.min_level > 0);

            if (levelDetail && typeof levelDetail.min_level === 'number' && levelDetail.min_level > 0) {
              hasLevelEvo = true;
              await evolutionRepository.upsertRule(
                {
                  from_pokedex_number: fromId,
                  to_pokedex_number: toId,
                  to_species_name: capitalizePokemonName(next.species.name),
                  min_level: levelDetail.min_level,
                },
                'POKEAPI'
              );
            }
          }

          visitedSpecies.set(fromId, (visitedSpecies.get(fromId) ?? false) || hasLevelEvo);
        }

        for (const next of node.evolves_to || []) {
          await walkChain(next);
        }
      };

      if (chainData.chain) {
        await walkChain(chainData.chain);
      }

      if (!visitedSpecies.has(pokedexNumber)) {
        visitedSpecies.set(pokedexNumber, false);
      }

      for (const [spId, hasEvo] of visitedSpecies.entries()) {
        await evolutionRepository.markFetchCached(spId, hasEvo);
      }
    } catch (err) {
      console.warn(
        `[EvolutionService] Falha ao consultar cadeia evolutiva da PokéAPI para #${pokedexNumber}:`,
        err
      );
    }
  }

  /**
   * Garante que a espécie evoluída esteja em `pokemon_species` (PokéAPI online ou fallback offline oficial).
   */
  private async ensureTargetSpecies(
    targetPokedexNumber: number,
    targetName: string
  ): Promise<PokemonSpecies> {
    const existing = await speciesRepository.findByPokedexNumber(targetPokedexNumber);
    if (existing) return existing;

    try {
      const fetched = await pokeApiService.fetchPokemon(targetPokedexNumber);
      return await speciesRepository.upsert(fetched);
    } catch {
      const offline = EVOLUTION_SPECIES_FALLBACK.get(targetPokedexNumber);
      if (offline) {
        return await speciesRepository.upsert(offline);
      }
      const ensured = await pokeApiService.ensureSpecies({
        pokedexNumber: targetPokedexNumber,
        name: targetName,
      });
      if (!ensured) {
        throw new AppError(
          `Não foi possível carregar os dados da espécie evoluída ${targetName} (#${targetPokedexNumber}).`,
          500
        );
      }
      return ensured;
    }
  }

  /**
   * Verifica se um Pokémon atingiu `level >= min_level` para evoluir e retorna os dados
   * completos da evolução pendente (incluindo prévia dos 6 atributos recalculados).
   */
  async checkPendingEvolution(pokemon: PlayerPokemon): Promise<PendingEvolution | null> {
    const rules = await this.getEvolutionOptions(pokemon.species.pokedex_number);
    const eligible = rules.filter((r) => pokemon.level >= r.min_level);
    if (eligible.length === 0) return null;

    // Para evoluções ramificadas (ex.: Wurmple -> Silcoon/Cascoon), escolhe de forma determinística pelo ID
    const chosen = eligible[pokemon.id % eligible.length];
    const targetSpecies = await this.ensureTargetSpecies(
      chosen.to_pokedex_number,
      chosen.to_species_name
    );

    const statsBefore = extractStatsSnapshot(pokemon);
    const statsAfter = calculatePokemonStats(targetSpecies, pokemon.level, pokemon);
    const statGains = computeStatDiff(statsBefore, statsAfter);

    return {
      pokemonId: pokemon.id,
      currentName: pokemon.nickname,
      currentSpeciesName: pokemon.species.name,
      currentPokedexNumber: pokemon.species.pokedex_number,
      currentSpriteUrl: pokemon.species.sprite_front_url,
      targetSpecies,
      targetPokedexNumber: targetSpecies.pokedex_number,
      targetName: targetSpecies.name,
      targetSpriteUrl: targetSpecies.sprite_front_url,
      minLevel: chosen.min_level,
      level: pokemon.level,
      statsBefore,
      statsAfter,
      statGains,
    };
  }

  async checkTeamPendingEvolutions(trainerId = 1): Promise<PendingEvolution[]> {
    const team = await pokemonRepository.findByTrainer(trainerId);
    const pending: PendingEvolution[] = [];
    for (const member of team) {
      const evo = await this.checkPendingEvolution(member);
      if (evo) pending.push(evo);
    }
    return pending;
  }

  /**
   * Confirma e persiste a evolução no SQLite:
   * - Atualiza espécie, tipos e sprites
   * - Recalcula todos os 6 atributos usando os base stats da nova forma no nível atual (FireRed)
   * - Preserva a proporção de HP atual
   * - Atualiza o nickname automaticamente apenas se ainda for igual ao nome da espécie anterior
   */
  async confirmEvolution(
    pokemonId: number,
    targetPokedexNumber?: number,
    trainerId?: number
  ): Promise<EvolutionConfirmResult> {
    const pokemon = await pokemonRepository.findById(pokemonId);
    if (!pokemon || (trainerId !== undefined && pokemon.trainer_id !== trainerId)) {
      throw new AppError(`Pokémon #${pokemonId} não encontrado.`, 404);
    }

    const rules = await this.getEvolutionOptions(pokemon.species.pokedex_number);
    const eligible = rules.filter((r) => pokemon.level >= r.min_level);
    if (eligible.length === 0) {
      throw new AppError(
        `${pokemon.nickname} (Nv. ${pokemon.level}) ainda não atingiu os requisitos de evolução.`,
        400
      );
    }

    const chosenRule = targetPokedexNumber
      ? eligible.find((r) => r.to_pokedex_number === targetPokedexNumber) ?? eligible[0]
      : eligible[pokemon.id % eligible.length];

    const targetSpecies = await this.ensureTargetSpecies(
      chosenRule.to_pokedex_number,
      chosenRule.to_species_name
    );

    const statsBefore = extractStatsSnapshot(pokemon);
    const statsAfter = calculatePokemonStats(targetSpecies, pokemon.level, pokemon);
    const statGains = computeStatDiff(statsBefore, statsAfter);
    const preservedHp = computePreservedHp(
      pokemon.current_hp,
      pokemon.max_hp,
      statsAfter.max_hp
    );

    const hasDefaultSpeciesName =
      pokemon.nickname.trim().toLowerCase() === pokemon.species.name.trim().toLowerCase();
    const nextNickname = hasDefaultSpeciesName ? targetSpecies.name : pokemon.nickname;

    const evolvedPokemon = await pokemonRepository.evolvePokemon(pokemon.id, {
      species_id: targetSpecies.id,
      nickname: nextNickname,
      current_hp: preservedHp,
      max_hp: statsAfter.max_hp,
      attack: statsAfter.attack,
      defense: statsAfter.defense,
      sp_attack: statsAfter.sp_attack,
      sp_defense: statsAfter.sp_defense,
      speed: statsAfter.speed,
    });

    const nextEvolution = await this.checkPendingEvolution(evolvedPokemon);

    return {
      evolvedPokemon,
      previousName: pokemon.nickname,
      previousSpeciesName: pokemon.species.name,
      previousPokedexNumber: pokemon.species.pokedex_number,
      statsBefore,
      statsAfter,
      statGains,
      nextEvolution,
    };
  }
}

export const evolutionService = new EvolutionService();
