import { Router } from 'express';
import { resourceController } from '../controllers/resource.controller.js';

export const resourceRouter = Router();

resourceRouter.get('/species', (req, res, next) => resourceController.listSpecies(req, res, next));
resourceRouter.get('/moves', (req, res, next) => resourceController.listMoves(req, res, next));
resourceRouter.get('/team', (req, res, next) => resourceController.getTeam(req, res, next));
resourceRouter.post('/team/heal', (req, res, next) => resourceController.healTeam(req, res, next));
resourceRouter.get('/inventory', (req, res, next) => resourceController.getInventory(req, res, next));
