import { Router } from 'express';
import { pookpeController } from '../controllers/pookpe.controller.js';
import { requireAuth } from '../middlewares/auth.middleware.js';

export const pookpeRouter = Router();
pookpeRouter.use(requireAuth);
pookpeRouter.get('/listings', (req, res, next) => pookpeController.list(req, res, next));
pookpeRouter.get('/mine', (req, res, next) => pookpeController.mine(req, res, next));
pookpeRouter.post('/listings', (req, res, next) => pookpeController.create(req, res, next));
pookpeRouter.post('/listings/:id/buy', (req, res, next) => pookpeController.buy(req, res, next));
pookpeRouter.delete('/listings/:id', (req, res, next) => pookpeController.cancel(req, res, next));
