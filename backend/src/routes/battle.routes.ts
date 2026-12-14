import { Router } from 'express';
import { battleController } from '../controllers/battle.controller.js';
import { requireAuth } from '../middlewares/auth.middleware.js';

export const battleRouter = Router();

battleRouter.use(requireAuth);

battleRouter.post('/start', (req, res, next) => battleController.start(req, res, next));
battleRouter.get('/trainer-cooldowns/:trainerKey', (req, res, next) => battleController.trainerCooldown(req, res, next));
battleRouter.get('/:id', (req, res, next) => battleController.getById(req, res, next));
battleRouter.post('/:id/turn', (req, res, next) => battleController.turn(req, res, next));
battleRouter.post('/:id/switch', (req, res, next) => battleController.switchPokemon(req, res, next));
battleRouter.post('/:id/item', (req, res, next) => battleController.useItem(req, res, next));
battleRouter.post('/:id/run', (req, res, next) => battleController.run(req, res, next));
battleRouter.post('/:id/finish', (req, res, next) => battleController.finish(req, res, next));
battleRouter.post('/:id/capture', (req, res, next) => battleController.capture(req, res, next));
