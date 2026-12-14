import { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { multiplayerPresenceService, type PresenceDirection } from '../services/multiplayer-presence.service.js';

const presenceSchema = z.object({
  location: z.string().trim().min(1).max(64).regex(/^[a-zA-Z0-9:_-]+$/),
  x: z.number().finite().min(-10).max(500),
  y: z.number().finite().min(-10).max(500),
  direction: z.enum(['down', 'up', 'left', 'right']),
});

export class MultiplayerController {
  publish(req: Request, res: Response, next: NextFunction) {
    try {
      const body = presenceSchema.parse(req.body ?? {});
      const trainerId = req.auth!.trainerId;
      const trainerName = req.auth!.trainerName?.trim() || `Treinador ${String(trainerId).slice(-4)}`;
      const character = req.auth!.character || 'brendan';
      const players = multiplayerPresenceService.publish({
        trainerId,
        trainerName,
        character,
        location: body.location,
        x: Math.round(body.x * 100) / 100,
        y: Math.round(body.y * 100) / 100,
        direction: body.direction as PresenceDirection,
      });
      res.json({ players });
    } catch (err) {
      next(err);
    }
  }

  leave(req: Request, res: Response) {
    multiplayerPresenceService.remove(req.auth!.trainerId);
    res.json({ ok: true });
  }
}

export const multiplayerController = new MultiplayerController();
