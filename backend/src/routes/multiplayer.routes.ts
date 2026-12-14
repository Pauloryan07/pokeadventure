import { Router } from 'express';
import { multiplayerController } from '../controllers/multiplayer.controller.js';
import { requireAuth } from '../middlewares/auth.middleware.js';

export const multiplayerRouter = Router();
multiplayerRouter.use(requireAuth);
multiplayerRouter.post('/presence', (req, res, next) => multiplayerController.publish(req, res, next));
multiplayerRouter.delete('/presence', (req, res) => multiplayerController.leave(req, res));
