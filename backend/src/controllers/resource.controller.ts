import { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { STARTER_BY_POKEDEX } from '../data/starters.js';
import { inventoryRepository } from '../repositories/inventory.repository.js';
import { moveRepository } from '../repositories/move.repository.js';
import { pokemonRepository } from '../repositories/pokemon.repository.js';
import { speciesRepository } from '../repositories/species.repository.js';
import { trainerProgressRepository } from '../repositories/trainerProgress.repository.js';
import { evolutionService } from '../services/evolution.service.js';
import { pokeApiService } from '../services/pokeapi.service.js';
import { AppError } from '../utils/errors.js';
import { calculatePokemonStats, expForLevel, STARTER_LEVEL } from '../utils/stats.js';

const chooseStarterSchema = z.object({
  trainerId: z.number().int().positive().optional(),
  pokedexNumber: z.number().int().positive(),
});

const evolvePokemonSchema = z.object({
  targetPokedexNumber: z.number().int().positive().optional(),
});

export class ResourceController {
  async listSpecies(_req: Request, res: Response, next: NextFunction) {
    try {
      const species = await speciesRepository.findAll();
      res.json(species);
    } catch (err) {
      next(err);
    }
  }

  async listMoves(_req: Request, res: Response, next: NextFunction) {
    try {
      const moves = await moveRepository.findAll();
      res.json(moves);
    } catch (err) {
      next(err);
    }
  }

  async getTeam(req: Request, res: Response, next: NextFunction) {
    try {
      const trainerId = Number(req.query.trainerId || 1);
      const team = await pokemonRepository.findByTrainer(trainerId);
      res.json(team);
    } catch (err) {
      next(err);
    }
  }

  async healTeam(req: Request, res: Response, next: NextFunction) {
    try {
      const trainerId = Number(req.body?.trainerId || 1);
      await pokemonRepository.healTrainerTeam(trainerId);
      const team = await pokemonRepository.findByTrainer(trainerId);
      res.json({ message: 'Equipe curada completamente no Centro Pokémon!', team });
    } catch (err) {
      next(err);
    }
  }

  async getInventory(req: Request, res: Response, next: NextFunction) {
    try {
      const trainerId = Number(req.query.trainerId || 1);
      const items = await inventoryRepository.findByTrainer(trainerId);
      res.json(items);
    } catch (err) {
      next(err);
    }
  }

  async getStarterStatus(req: Request, res: Response, next: NextFunction) {
    try {
      const trainerId = Number(req.query.trainerId || 1);
      const [progress, team] = await Promise.all([
        trainerProgressRepository.ensureRow(trainerId),
        pokemonRepository.findByTrainer(trainerId),
      ]);

      const starterPokemon =
        (progress.starterPokedexNumber
          ? team.find((p) => p.species.pokedex_number === progress.starterPokedexNumber)
          : undefined) ?? team[0] ?? null;

      res.json({
        hasChosenStarter: progress.hasChosenStarter,
        starterPokedexNumber: progress.starterPokedexNumber,
        starterPokemon,
      });
    } catch (err) {
      next(err);
    }
  }

  async chooseStarter(req: Request, res: Response, next: NextFunction) {
    try {
      const parsed = chooseStarterSchema.parse(req.body ?? {});
      const trainerId = parsed.trainerId ?? 1;
      const starterSpec = STARTER_BY_POKEDEX.get(parsed.pokedexNumber);

      if (!starterSpec) {
        throw new AppError('Pokémon selecionado não é um inicial válido (Gen 1 a Gen 9).', 400);
      }

      const [progress, currentTeamCount] = await Promise.all([
        trainerProgressRepository.ensureRow(trainerId),
        pokemonRepository.countByTrainer(trainerId),
      ]);

      if (progress.hasChosenStarter || currentTeamCount > 0) {
        throw new AppError('Você já escolheu seu Pokémon inicial no laboratório!', 409);
      }

      // Garante que a espécie exista em pokemon_species (usa PokéAPI se online, senão fallback oficial)
      let species = await speciesRepository.findByPokedexNumber(starterSpec.pokedex_number);
      if (!species) {
        try {
          const fetched = await pokeApiService.fetchPokemon(starterSpec.pokedex_number);
          species = await speciesRepository.upsert(fetched);
        } catch {
          const { generation: _g, region: _r, ...speciesData } = starterSpec;
          species = await speciesRepository.upsert(speciesData);
        }
      }

      const stats = calculatePokemonStats(species, STARTER_LEVEL);
      const created = await pokemonRepository.create({
        trainer_id: trainerId,
        species_id: species.id,
        nickname: species.name,
        level: STARTER_LEVEL,
        exp: expForLevel(STARTER_LEVEL),
        gender: Math.random() < 0.875 ? 'M' : 'F',
        current_hp: stats.max_hp,
        max_hp: stats.max_hp,
        attack: stats.attack,
        defense: stats.defense,
        sp_attack: stats.sp_attack,
        sp_defense: stats.sp_defense,
        speed: stats.speed,
        is_active: true,
        slot_position: 1,
      });

      await trainerProgressRepository.markStarterChosen(trainerId, starterSpec.pokedex_number);
      const team = await pokemonRepository.findByTrainer(trainerId);

      res.status(201).json({
        hasChosenStarter: true,
        starterPokedexNumber: starterSpec.pokedex_number,
        pokemon: created,
        team,
      });
    } catch (err) {
      next(err);
    }
  }

  async getPendingEvolutions(req: Request, res: Response, next: NextFunction) {
    try {
      const trainerId = Number(req.query.trainerId || 1);
      const pendingEvolutions = await evolutionService.checkTeamPendingEvolutions(trainerId);
      res.json({ pendingEvolutions });
    } catch (err) {
      next(err);
    }
  }

  async getSpeciesEvolutions(req: Request, res: Response, next: NextFunction) {
    try {
      const pokedexNumber = Number(req.params.pokedexNumber);
      if (!Number.isInteger(pokedexNumber) || pokedexNumber <= 0) {
        throw new AppError('Número da Pokédex inválido.', 400);
      }
      const rules = await evolutionService.getEvolutionOptions(pokedexNumber);
      res.json({ pokedexNumber, rules });
    } catch (err) {
      next(err);
    }
  }

  async evolvePokemon(req: Request, res: Response, next: NextFunction) {
    try {
      const pokemonId = Number(req.params.id);
      if (!Number.isInteger(pokemonId) || pokemonId <= 0) {
        throw new AppError('ID de Pokémon inválido.', 400);
      }
      const parsed = evolvePokemonSchema.parse(req.body ?? {});
      const result = await evolutionService.confirmEvolution(
        pokemonId,
        parsed.targetPokedexNumber
      );
      const team = await pokemonRepository.findByTrainer(result.evolvedPokemon.trainer_id);
      res.json({
        ...result,
        team,
      });
    } catch (err) {
      next(err);
    }
  }
}

export const resourceController = new ResourceController();
