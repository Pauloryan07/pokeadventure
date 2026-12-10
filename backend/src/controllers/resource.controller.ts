import { NextFunction, Request, Response } from 'express';
import { inventoryRepository } from '../repositories/inventory.repository.js';
import { moveRepository } from '../repositories/move.repository.js';
import { pokemonRepository } from '../repositories/pokemon.repository.js';
import { speciesRepository } from '../repositories/species.repository.js';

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
}

export const resourceController = new ResourceController();
