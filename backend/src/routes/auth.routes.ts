import { Router } from 'express';
import { authController } from '../controllers/auth.controller.js';
import { requireAuth } from '../middlewares/auth.middleware.js';

export const authRouter = Router();

authRouter.post('/register', (req, res, next) => authController.register(req, res, next));
authRouter.post('/login', (req, res, next) => authController.login(req, res, next));
authRouter.get('/me', (req, res, next) => authController.me(req, res, next));
authRouter.get('/players', requireAuth, (req, res, next) => authController.searchPlayers(req, res, next));
authRouter.post('/transfers', requireAuth, (req, res, next) => authController.transferMoney(req, res, next));
authRouter.post('/travel-fare', requireAuth, (req, res, next) => authController.chargeTravelFare(req, res, next));
authRouter.patch('/profile', requireAuth, (req, res, next) => authController.updateProfile(req, res, next));
authRouter.post('/logout', requireAuth, (req, res, next) => authController.logout(req, res, next));
