import { Router } from 'express';
import { pokegramController } from '../controllers/pokegram.controller.js';
import { requireAuth } from '../middlewares/auth.middleware.js';

export const pokegramRouter = Router();
pokegramRouter.use(requireAuth);

pokegramRouter.get('/overview', (req, res, next) => pokegramController.overview(req, res, next));
pokegramRouter.post('/groups', (req, res, next) => pokegramController.createGroup(req, res, next));
pokegramRouter.delete('/groups/:id', (req, res, next) => pokegramController.deleteGroup(req, res, next));
pokegramRouter.get('/groups/:id/members', (req, res, next) => pokegramController.members(req, res, next));
pokegramRouter.post('/groups/:id/invites', (req, res, next) => pokegramController.invitePlayer(req, res, next));
pokegramRouter.get('/groups/:id/messages', (req, res, next) => pokegramController.groupMessages(req, res, next));
pokegramRouter.post('/groups/:id/messages', (req, res, next) => pokegramController.sendGroupMessage(req, res, next));
pokegramRouter.post('/groups/:id/challenges', (req, res, next) => pokegramController.challengeMember(req, res, next));
pokegramRouter.post('/invites/:id/respond', (req, res, next) => pokegramController.respondInvite(req, res, next));
pokegramRouter.post('/challenges/:id/respond', (req, res, next) => pokegramController.respondChallenge(req, res, next));
pokegramRouter.get('/global/messages', (req, res, next) => pokegramController.globalMessages(req, res, next));
pokegramRouter.post('/global/messages', (req, res, next) => pokegramController.sendGlobalMessage(req, res, next));
pokegramRouter.get('/local/messages', (req, res, next) => pokegramController.localMessages(req, res, next));
pokegramRouter.post('/local/messages', (req, res, next) => pokegramController.sendLocalMessage(req, res, next));
