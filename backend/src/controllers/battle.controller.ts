import { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { battleService } from '../services/battle.service.js';
import { AppError } from '../utils/errors.js';

const startBattleSchema = z.object({
  opponentType: z.enum(['WILD', 'TRAINER']).optional(),
  opponent_type: z.enum(['WILD', 'TRAINER']).optional(),
  opponentSpeciesId: z.number().int().positive().optional(),
  opponent_species_id: z.number().int().positive().optional(),
  opponentName: z.string().min(1).max(80).optional(),
  opponent_name: z.string().min(1).max(80).optional(),
  opponentLevel: z.number().int().min(1).max(100).optional(),
  opponent_level: z.number().int().min(1).max(100).optional(),
  trainerName: z.string().min(1).max(80).optional(),
  trainer_name: z.string().min(1).max(80).optional(),
  trainerKey: z.string().min(1).max(80).optional(),
  trainer_key: z.string().min(1).max(80).optional(),
});

const turnSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('FIGHT'),
    moveId: z.number().int().positive(),
  }),
  z.object({
    action: z.literal('SWITCH'),
    pokemonId: z.number().int().positive(),
  }),
  z.object({
    action: z.literal('ITEM'),
    itemId: z.number().int().positive(),
  }),
  z.object({
    action: z.literal('RUN'),
  }),
]);

const finishBattleSchema = z.object({
  status: z.enum(['PLAYER_WON', 'OPPONENT_WON', 'ESCAPED']),
  activePlayerPokemonId: z.number().int().positive().optional(),
  playerTeamHp: z
    .array(
      z.object({
        id: z.number().int().positive(),
        currentHp: z.number().int().min(0),
      })
    )
    .optional(),
  opponentTeamHp: z
    .array(
      z.object({
        id: z.number().int().positive(),
        currentHp: z.number().int().min(0),
      })
    )
    .optional(),
  defeatedOpponents: z
    .array(
      z.object({
        opponentPokemonId: z.number().int().positive(),
        victorPlayerPokemonId: z.number().int().positive(),
      })
    )
    .optional(),
  durationSeconds: z.number().min(0).optional(),
  summary: z.string().max(400).optional(),
});

function parseBattleId(raw: string | string[]): number {
  const value = Array.isArray(raw) ? raw[0] : raw;
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError('ID de batalha inválido.', 400);
  }
  return id;
}

export class BattleController {
  async start(req: Request, res: Response, next: NextFunction) {
    try {
      const parsed = startBattleSchema.parse(req.body ?? {});
      const state = await battleService.startBattle({
        playerTrainerId: req.auth!.trainerId,
        opponentType: parsed.opponentType ?? parsed.opponent_type,
        opponentSpeciesId: parsed.opponentSpeciesId ?? parsed.opponent_species_id,
        opponentName: parsed.opponentName ?? parsed.opponent_name,
        opponentLevel: parsed.opponentLevel ?? parsed.opponent_level,
        trainerName: parsed.trainerName ?? parsed.trainer_name,
        trainerKey: parsed.trainerKey ?? parsed.trainer_key,
      });
      res.status(201).json(state);
    } catch (err) {
      next(err);
    }
  }

  async trainerCooldown(req: Request, res: Response, next: NextFunction) {
    try {
      res.json(await battleService.getTrainerCooldownStatus(req.auth!.trainerId, String(req.params.trainerKey ?? '')));
    } catch (err) {
      next(err);
    }
  }

  async getById(req: Request, res: Response, next: NextFunction) {
    try {
      const battleId = parseBattleId(req.params.id);
      const state = await battleService.getBattleState(battleId, req.auth!.trainerId);
      res.json(state);
    } catch (err) {
      next(err);
    }
  }

  async turn(req: Request, res: Response, next: NextFunction) {
    try {
      const battleId = parseBattleId(req.params.id);
      const payload = turnSchema.parse(req.body);
      const state = await battleService.executeTurn(battleId, payload, req.auth!.trainerId);
      res.json(state);
    } catch (err) {
      next(err);
    }
  }

  async switchPokemon(req: Request, res: Response, next: NextFunction) {
    try {
      const battleId = parseBattleId(req.params.id);
      const { pokemonId } = z.object({ pokemonId: z.number().int().positive() }).parse(req.body);
      const state = await battleService.executeTurn(battleId, { action: 'SWITCH', pokemonId }, req.auth!.trainerId);
      res.json(state);
    } catch (err) {
      next(err);
    }
  }

  async useItem(req: Request, res: Response, next: NextFunction) {
    try {
      const battleId = parseBattleId(req.params.id);
      const { itemId } = z.object({ itemId: z.number().int().positive() }).parse(req.body);
      const state = await battleService.executeTurn(battleId, { action: 'ITEM', itemId }, req.auth!.trainerId);
      res.json(state);
    } catch (err) {
      next(err);
    }
  }

  async run(req: Request, res: Response, next: NextFunction) {
    try {
      const battleId = parseBattleId(req.params.id);
      const state = await battleService.executeTurn(battleId, { action: 'RUN' }, req.auth!.trainerId);
      res.json(state);
    } catch (err) {
      next(err);
    }
  }

  async finish(req: Request, res: Response, next: NextFunction) {
    try {
      const battleId = parseBattleId(req.params.id);
      const payload = finishBattleSchema.parse(req.body);
      const state = await battleService.finishBattle(battleId, payload, req.auth!.trainerId);
      res.json(state);
    } catch (err) {
      next(err);
    }
  }

  async capture(req: Request, res: Response, next: NextFunction) {
    try {
      const battleId = parseBattleId(req.params.id);
      const payload = z.object({ itemId: z.number().int().positive() }).parse(req.body);
      const result = await battleService.captureAfterVictory(battleId, payload.itemId, req.auth!.trainerId);
      res.json(result);
    } catch (err) {
      next(err);
    }
  }
}

export const battleController = new BattleController();
