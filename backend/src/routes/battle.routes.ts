import { Router } from 'express';
import { battleController } from '../controllers/battle.controller.js';

export const battleRouter = Router();

battleRouter.post('/start', (req, res, next) => battleController.start(req, res, next));
battleRouter.get('/:id', (req, res, next) => battleController.getById(req, res, next));
battleRouter.post('/:id/turn', (req, res, next) => battleController.turn(req, res, next));
battleRouter.post('/:id/switch', (req, res, next) => battleController.switchPokemon(req, res, next));
battleRouter.post('/:id/item', (req, res, next) => battleController.useItem(req, res, next));
battleRouter.post('/:id/run', (req, res, next) => battleController.run(req, res, next));
battleRouter.post('/:id/finish', (req, res, next) => battleController.finish(req, res, next));
