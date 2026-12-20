import { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { accountRepository } from '../repositories/account.repository.js';
import { authService } from '../services/auth.service.js';
import { AppError } from '../utils/errors.js';

const credentialsSchema = z.object({
  email: z.string().trim().email('Informe um e-mail válido.').max(254).transform((value) => value.toLowerCase()),
  password: z.string().min(8, 'A senha deve ter pelo menos 8 caracteres.').max(128),
});
const travelFareSchema = z.object({ amount: z.number().int().min(1).max(5000).default(350) });

const PROFILE_AVATARS = [
  '/assets/profile-avatars/avatar-01.png',
  '/assets/profile-avatars/avatar-02.png',
  '/assets/profile-avatars/avatar-03.png',
  '/assets/profile-avatars/avatar-04.png',
  '/assets/profile-avatars/avatar-05.png',
  '/assets/profile-avatars/avatar-06.png',
] as const;

const profileSchema = z.object({
  currentPassword: z.string().max(128).optional(),
  email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()).optional(),
  newPassword: z.string().min(8).max(128).optional(),
  trainer: z.object({
    name: z.string().trim().min(1).max(10),
    character: z.string().regex(/^[a-z0-9_-]{1,32}$/i),
    gender: z.enum(['M', 'F']),
  }).optional(),
  profileImage: z.union([
    z.enum(PROFILE_AVATARS),
    z.string().max(900_000).regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/),
  ]).nullable().optional(),
  discoveredPokemon: z.array(z.number().int().min(1).max(2000)).max(1500).optional(),
  worldState: z.object({
    location: z.string().regex(/^[a-zA-Z0-9_-]{1,40}$/),
    x: z.number().int().min(0).max(1000),
    y: z.number().int().min(0).max(1000),
  }).optional(),
});

function isDuplicateEmail(err: unknown) {
  if (typeof err === 'string') return err.includes('UNIQUE constraint failed');
  if (err instanceof Error && err.message.includes('UNIQUE constraint failed')) return true;
  return typeof err === 'object' && err !== null && 'code' in err &&
    ['23505', 'SQLITE_CONSTRAINT', 'SQLITE_CONSTRAINT_UNIQUE'].includes(String((err as { code: unknown }).code));
}

export class AuthController {
  async register(req: Request, res: Response, next: NextFunction) {
    try {
      const { email, password } = credentialsSchema.parse(req.body ?? {});
      if (await accountRepository.findByEmail(email)) throw new AppError('Este e-mail já possui uma conta.', 409);
      try {
        res.status(201).json(await authService.register(email, password));
      } catch (err) {
        if (isDuplicateEmail(err)) throw new AppError('Este e-mail já possui uma conta.', 409);
        throw err;
      }
    } catch (err) { next(err); }
  }

  async login(req: Request, res: Response, next: NextFunction) {
    try {
      const { email, password } = credentialsSchema.parse(req.body ?? {});
      res.json(await authService.login(email, password));
    } catch (err) { next(err); }
  }

  async me(req: Request, res: Response, next: NextFunction) {
    try {
      const header = req.header('authorization') || '';
      const token = header.match(/^Bearer\s+(.+)$/i)?.[1];
      if (!token) throw new AppError('Entre na sua conta para continuar.', 401);
      const { account } = await authService.authenticate(token);
      res.json({ account });
    } catch (err) { next(err); }
  }

  async searchPlayers(req: Request, res: Response, next: NextFunction) {
    try {
      const query = z.string().trim().min(2, 'Digite pelo menos 2 caracteres para buscar.').max(32).parse(req.query.q ?? '');
      const players = await authService.searchPlayers(query, req.auth!.trainerId);
      res.json({ players });
    } catch (err) { next(err); }
  }

  async transferMoney(req: Request, res: Response, next: NextFunction) {
    try {
      const payload = z.object({
        recipientTrainerId: z.number().int().positive(),
        amount: z.number().int().positive().max(2_000_000_000),
      }).parse(req.body ?? {});
      res.json(await authService.transferMoney(
        req.auth!.trainerId,
        payload.recipientTrainerId,
        payload.amount
      ));
    } catch (err) { next(err); }
  }

  async chargeTravelFare(req: Request, res: Response, next: NextFunction) {
    try {
      const { amount } = travelFareSchema.parse(req.body ?? {});
      res.json(await authService.chargeTravelFare(req.auth!.trainerId, amount));
    } catch (err) { next(err); }
  }

  async updateProfile(req: Request, res: Response, next: NextFunction) {
    try {
      const input = profileSchema.parse(req.body ?? {});
      if (Object.keys(input).length === 0) throw new AppError('Nenhuma alteração foi enviada.', 400);
      try {
        const account = await authService.updateAccount(req.auth!.trainerId, input);
        res.json({ account });
      } catch (err) {
        if (isDuplicateEmail(err)) throw new AppError('Este e-mail já está em uso.', 409);
        throw err;
      }
    } catch (err) { next(err); }
  }

  async logout(req: Request, res: Response, next: NextFunction) {
    try {
      await authService.logout(req.auth!.tokenHash);
      res.json({ message: 'Sessão encerrada.' });
    } catch (err) { next(err); }
  }
}

export const authController = new AuthController();
