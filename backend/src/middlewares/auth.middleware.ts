import { NextFunction, Request, Response } from 'express';
import { authService } from '../services/auth.service.js';
import { AppError } from '../utils/errors.js';

declare global {
  namespace Express {
    interface Request {
      auth?: {
        trainerId: number;
        tokenHash: string;
        trainerName: string | null;
        character: string | null;
      };
    }
  }
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  try {
    const header = req.header('authorization') || '';
    const token = header.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!token) throw new AppError('Entre na sua conta para continuar.', 401);
    req.auth = await authService.authenticatePrincipal(token);
    next();
  } catch (err) {
    next(err);
  }
}
