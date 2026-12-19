import { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { pokegramService } from '../services/pokegram.service.js';
import { AppError } from '../utils/errors.js';

function parseId(raw: string | string[]) {
  const value = Number(Array.isArray(raw) ? raw[0] : raw);
  if (!Number.isSafeInteger(value) || value <= 0) throw new AppError('ID inválido.', 400);
  return value;
}

function parseAfterId(raw: unknown) {
  const result = z.coerce.number().int().min(0).safeParse(raw ?? 0);
  if (!result.success) throw new AppError('Cursor de mensagens inválido.', 400);
  return result.data;
}

export class PokegramController {
  async overview(req: Request, res: Response, next: NextFunction) {
    try { res.json(await pokegramService.getOverview(req.auth!.trainerId)); }
    catch (error) { next(error); }
  }

  async createGroup(req: Request, res: Response, next: NextFunction) {
    try {
      const { name } = z.object({ name: z.string().trim().min(2).max(32) }).parse(req.body ?? {});
      res.status(201).json({ group: await pokegramService.createGroup(req.auth!.trainerId, name) });
    } catch (error) { next(error); }
  }

  async deleteGroup(req: Request, res: Response, next: NextFunction) {
    try { res.json(await pokegramService.deleteGroup(parseId(req.params.id), req.auth!.trainerId)); }
    catch (error) { next(error); }
  }

  async invitePlayer(req: Request, res: Response, next: NextFunction) {
    try {
      const { trainerId } = z.object({ trainerId: z.number().int().positive() }).parse(req.body ?? {});
      res.status(201).json(await pokegramService.invitePlayer(parseId(req.params.id), req.auth!.trainerId, trainerId));
    } catch (error) { next(error); }
  }

  async respondInvite(req: Request, res: Response, next: NextFunction) {
    try {
      const { accept } = z.object({ accept: z.boolean() }).parse(req.body ?? {});
      res.json(await pokegramService.respondInvite(parseId(req.params.id), req.auth!.trainerId, accept));
    } catch (error) { next(error); }
  }

  async members(req: Request, res: Response, next: NextFunction) {
    try { res.json(await pokegramService.listMembers(parseId(req.params.id), req.auth!.trainerId)); }
    catch (error) { next(error); }
  }

  async globalMessages(req: Request, res: Response, next: NextFunction) {
    try { res.json(await pokegramService.getMessages('GLOBAL', req.auth!.trainerId, parseAfterId(req.query.after))); }
    catch (error) { next(error); }
  }

  async sendGlobalMessage(req: Request, res: Response, next: NextFunction) {
    try {
      const { message } = z.object({ message: z.string().min(1).max(400) }).parse(req.body ?? {});
      res.status(201).json(await pokegramService.sendMessage('GLOBAL', req.auth!.trainerId, message));
    } catch (error) { next(error); }
  }

  async localMessages(req: Request, res: Response, next: NextFunction) {
    try {
      const query = z.object({
        after: z.coerce.number().int().min(0).default(0),
        location: z.string().trim().min(1).max(64),
        x: z.coerce.number().finite(),
        y: z.coerce.number().finite(),
      }).parse(req.query ?? {});
      res.json(pokegramService.getLocalMessages(query.after, query.location, query.x, query.y));
    } catch (error) { next(error); }
  }

  async sendLocalMessage(req: Request, res: Response, next: NextFunction) {
    try {
      const body = z.object({
        message: z.string().min(1).max(400),
        location: z.string().trim().min(1).max(64),
        x: z.coerce.number().finite(),
        y: z.coerce.number().finite(),
      }).parse(req.body ?? {});
      res.status(201).json(await pokegramService.sendLocalMessage(req.auth!.trainerId, body.message, body.location, body.x, body.y));
    } catch (error) { next(error); }
  }

  async groupMessages(req: Request, res: Response, next: NextFunction) {
    try {
      res.json(await pokegramService.getMessages('GROUP', req.auth!.trainerId, parseAfterId(req.query.after), parseId(req.params.id)));
    } catch (error) { next(error); }
  }

  async sendGroupMessage(req: Request, res: Response, next: NextFunction) {
    try {
      const { message } = z.object({ message: z.string().min(1).max(400) }).parse(req.body ?? {});
      res.status(201).json(await pokegramService.sendMessage('GROUP', req.auth!.trainerId, message, parseId(req.params.id)));
    } catch (error) { next(error); }
  }

  async challengeMember(req: Request, res: Response, next: NextFunction) {
    try {
      const { trainerId } = z.object({ trainerId: z.number().int().positive() }).parse(req.body ?? {});
      res.status(201).json(await pokegramService.createChallenge(parseId(req.params.id), req.auth!.trainerId, trainerId));
    } catch (error) { next(error); }
  }

  async respondChallenge(req: Request, res: Response, next: NextFunction) {
    try {
      const { accept } = z.object({ accept: z.boolean() }).parse(req.body ?? {});
      res.json(await pokegramService.respondChallenge(parseId(req.params.id), req.auth!.trainerId, accept));
    } catch (error) { next(error); }
  }
}

export const pokegramController = new PokegramController();
