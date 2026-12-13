import { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { PookpeKind } from '../repositories/pookpe.repository.js';
import { pookpeService } from '../services/pookpe.service.js';
import { AppError } from '../utils/errors.js';

function parseListingId(raw: string | string[]) {
  const value = Number(Array.isArray(raw) ? raw[0] : raw);
  if (!Number.isSafeInteger(value) || value <= 0) throw new AppError('ID de oferta inválido.', 400);
  return value;
}

export class PookpeController {
  async list(req: Request, res: Response, next: NextFunction) {
    try {
      const result = z.enum(['ITEM', 'TM', 'HM', 'POKEMON']).optional().safeParse(req.query.kind);
      if (!result.success) throw new AppError('Categoria de oferta inválida.', 400);
      res.json(await pookpeService.list(req.auth!.trainerId, result.data as PookpeKind | undefined));
    } catch (error) { next(error); }
  }

  async mine(req: Request, res: Response, next: NextFunction) {
    try { res.json(await pookpeService.mine(req.auth!.trainerId)); }
    catch (error) { next(error); }
  }

  async create(req: Request, res: Response, next: NextFunction) {
    try {
      const input = z.object({
        itemId: z.number().int().positive().optional(),
        pokemonId: z.number().int().positive().optional(),
        quantity: z.number().int().positive().max(999).optional(),
        price: z.number().int().positive().max(2_000_000_000),
      }).parse(req.body ?? {});
      res.status(201).json(await pookpeService.create(req.auth!.trainerId, input));
    } catch (error) { next(error); }
  }

  async buy(req: Request, res: Response, next: NextFunction) {
    try { res.json(await pookpeService.buy(parseListingId(req.params.id), req.auth!.trainerId)); }
    catch (error) { next(error); }
  }

  async cancel(req: Request, res: Response, next: NextFunction) {
    try { res.json(await pookpeService.cancel(parseListingId(req.params.id), req.auth!.trainerId)); }
    catch (error) { next(error); }
  }
}

export const pookpeController = new PookpeController();
