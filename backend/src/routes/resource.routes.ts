import { Router } from 'express';
import { resourceController } from '../controllers/resource.controller.js';
import { requireAuth } from '../middlewares/auth.middleware.js';

export const resourceRouter = Router();

resourceRouter.get('/species', (req, res, next) => resourceController.listSpecies(req, res, next));
resourceRouter.get('/moves', (req, res, next) => resourceController.listMoves(req, res, next));
resourceRouter.use(requireAuth);
resourceRouter.get('/team', (req, res, next) => resourceController.getTeam(req, res, next));
resourceRouter.get('/boxes', (req, res, next) => resourceController.getPokemonStorage(req, res, next));
resourceRouter.post('/boxes/center-access', (req, res, next) => resourceController.openPokemonStorageAtCenter(req, res, next));
resourceRouter.post('/boxes/store', (req, res, next) => resourceController.storePokemon(req, res, next));
resourceRouter.post('/boxes/retrieve', (req, res, next) => resourceController.retrievePokemon(req, res, next));
resourceRouter.post('/team/active', (req, res, next) => resourceController.setActivePokemon(req, res, next));
resourceRouter.post('/team/reorder', (req, res, next) => resourceController.reorderTeam(req, res, next));
resourceRouter.post('/team/held-item/take', (req, res, next) => resourceController.takePokemonHeldItem(req, res, next));
resourceRouter.post('/team/heal', (req, res, next) => resourceController.healTeam(req, res, next));
resourceRouter.get('/inventory/shop', (req, res, next) => resourceController.getShopCatalog(req, res, next));
resourceRouter.post('/inventory/shop/purchase', (req, res, next) => resourceController.purchaseShopItem(req, res, next));
resourceRouter.get('/inventory', (req, res, next) => resourceController.getInventory(req, res, next));
resourceRouter.post('/inventory/karl-mask', (req, res, next) => resourceController.receivePollutionMask(req, res, next));
resourceRouter.post('/inventory/clara-nav-dex', (req, res, next) => resourceController.receiveNavDex(req, res, next));
resourceRouter.post('/inventory/carlos-exp-share', (req, res, next) => resourceController.receiveExpShare(req, res, next));
resourceRouter.post('/inventory/slateport-tm-case', (req, res, next) => resourceController.receiveTmCase(req, res, next));
resourceRouter.post('/inventory/slateport-city-pass', (req, res, next) => resourceController.receiveSlateportCityPass(req, res, next));
resourceRouter.post('/inventory/:id/use', (req, res, next) => resourceController.useInventoryItem(req, res, next));
resourceRouter.post('/inventory/:id/open-box', (req, res, next) => resourceController.openInventoryBox(req, res, next));
resourceRouter.post('/inventory/:id/sell-nuggets', (req, res, next) => resourceController.sellNuggets(req, res, next));
resourceRouter.post('/team/dewford-pollution', (req, res, next) => resourceController.applyDewfordPollutionDamage(req, res, next));
resourceRouter.post('/inventory/:id/give', (req, res, next) => resourceController.giveInventoryItem(req, res, next));
resourceRouter.delete('/inventory/:id', (req, res, next) => resourceController.trashInventoryItem(req, res, next));
resourceRouter.get('/starter/status', (req, res, next) => resourceController.getStarterStatus(req, res, next));
resourceRouter.post('/starter/choose', (req, res, next) => resourceController.chooseStarter(req, res, next));
resourceRouter.get('/evolutions/pending', (req, res, next) => resourceController.getPendingEvolutions(req, res, next));
resourceRouter.get('/evolutions/species/:pokedexNumber', (req, res, next) =>
  resourceController.getSpeciesEvolutions(req, res, next)
);
resourceRouter.post('/pokemons/:id/evolve', (req, res, next) => resourceController.evolvePokemon(req, res, next));
