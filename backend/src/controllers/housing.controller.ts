import { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { HouseStyle } from '../repositories/housing.repository.js';
import { housingService } from '../services/housing.service.js';
import { AppError } from '../utils/errors.js';

const propertyIdSchema = z.string().min(3).max(80);

function parseListingId(raw: string | string[]) {
  const value = Number(Array.isArray(raw) ? raw[0] : raw);
  if (!Number.isSafeInteger(value) || value <= 0) throw new AppError('ID de anúncio inválido.', 400);
  return value;
}

export class HousingController {
  async status(req: Request, res: Response, next: NextFunction) {
    try {
      const propertyId = propertyIdSchema.parse(req.query.propertyId);
      res.json(await housingService.status(req.auth!.trainerId, propertyId));
    } catch (error) { next(error); }
  }

  async owned(req: Request, res: Response, next: NextFunction) {
    try { res.json(await housingService.owned(req.auth!.trainerId)); }
    catch (error) { next(error); }
  }

  async buy(req: Request, res: Response, next: NextFunction) {
    try {
      const input = z.object({ propertyId: propertyIdSchema }).parse(req.body ?? {});
      res.status(201).json(await housingService.buy(req.auth!.trainerId, input.propertyId));
    } catch (error) { next(error); }
  }

  async sell(req: Request, res: Response, next: NextFunction) {
    try {
      const input = z.object({ propertyId: propertyIdSchema }).parse(req.body ?? {});
      res.json(await housingService.sell(req.auth!.trainerId, input.propertyId));
    } catch (error) { next(error); }
  }

  async customize(req: Request, res: Response, next: NextFunction) {
    try {
      const input = z.object({
        propertyId: propertyIdSchema,
        style: z.enum(['classic', 'modern', 'garden']),
      }).parse(req.body ?? {});
      res.json(await housingService.customize(req.auth!.trainerId, input.propertyId, input.style as HouseStyle));
    } catch (error) { next(error); }
  }

  async catalog(_req: Request, res: Response) { res.json(housingService.catalog()); }
  async rename(req: Request, res: Response, next: NextFunction) {
    try { const input = z.object({ propertyId: propertyIdSchema, title: z.string().min(2).max(32) }).parse(req.body ?? {}); res.json(await housingService.rename(req.auth!.trainerId, input.propertyId, input.title)); }
    catch (error) { next(error); }
  }
  async furniture(req: Request, res: Response, next: NextFunction) {
    try { const propertyId = propertyIdSchema.parse(req.query.propertyId); res.json(await housingService.furniture(req.auth!.trainerId, propertyId)); }
    catch (error) { next(error); }
  }
  async chestContents(req: Request, res: Response, next: NextFunction) {
    try {
      const input = z.object({ propertyId: propertyIdSchema, furnitureId: z.string().uuid() }).parse(req.query);
      res.json(await housingService.chestContents(req.auth!.trainerId, input.propertyId, input.furnitureId));
    } catch (error) { next(error); }
  }
  async depositChestItem(req: Request, res: Response, next: NextFunction) {
    try {
      const input = z.object({ propertyId: propertyIdSchema, furnitureId: z.string().uuid(), inventoryItemId: z.number().int().positive(), quantity: z.number().int().positive().max(999) }).parse(req.body ?? {});
      res.json(await housingService.depositChestItem(req.auth!.trainerId, input.propertyId, input.furnitureId, input.inventoryItemId, input.quantity));
    } catch (error) { next(error); }
  }
  async withdrawChestItem(req: Request, res: Response, next: NextFunction) {
    try {
      const input = z.object({ propertyId: propertyIdSchema, furnitureId: z.string().uuid(), chestItemId: z.number().int().positive(), quantity: z.number().int().positive().max(999) }).parse(req.body ?? {});
      res.json(await housingService.withdrawChestItem(req.auth!.trainerId, input.propertyId, input.furnitureId, input.chestItemId, input.quantity));
    } catch (error) { next(error); }
  }
  async buyFurniture(req: Request, res: Response, next: NextFunction) {
    try { const input = z.object({ propertyId: propertyIdSchema, itemKey: z.string().min(1).max(40) }).parse(req.body ?? {}); res.status(201).json(await housingService.buyFurniture(req.auth!.trainerId, input.propertyId, input.itemKey)); }
    catch (error) { next(error); }
  }
  async placeFurniture(req: Request, res: Response, next: NextFunction) {
    try { const id = z.string().uuid().parse(req.params.id); const input = z.object({ propertyId: propertyIdSchema, x: z.number().int(), y: z.number().int() }).parse(req.body ?? {}); res.json(await housingService.placeFurniture(req.auth!.trainerId, input.propertyId, id, input.x, input.y)); }
    catch (error) { next(error); }
  }
  async healAtHome(req: Request, res: Response, next: NextFunction) {
    try { const id = z.string().uuid().parse(req.params.id); const input = z.object({ propertyId: propertyIdSchema }).parse(req.body ?? {}); res.json(await housingService.healAtHome(req.auth!.trainerId, input.propertyId, id)); }
    catch (error) { next(error); }
  }
  async breedingStatus(req: Request, res: Response, next: NextFunction) {
    try { const input = z.object({ propertyId: propertyIdSchema, furnitureId: z.string().uuid() }).parse(req.query); res.json(await housingService.breedingStatus(req.auth!.trainerId, input.propertyId, input.furnitureId)); }
    catch (error) { next(error); }
  }
  async startBreeding(req: Request, res: Response, next: NextFunction) {
    try { const id = z.string().uuid().parse(req.params.id); const input = z.object({ propertyId: propertyIdSchema, parent1Id: z.number().int().positive(), parent2Id: z.number().int().positive() }).parse(req.body ?? {}); res.status(201).json(await housingService.startBreeding(req.auth!.trainerId, input.propertyId, id, input.parent1Id, input.parent2Id)); }
    catch (error) { next(error); }
  }
  async collectBreeding(req: Request, res: Response, next: NextFunction) {
    try { const id = z.string().uuid().parse(req.params.id); const input = z.object({ propertyId: propertyIdSchema }).parse(req.body ?? {}); res.json(await housingService.collectBreeding(req.auth!.trainerId, input.propertyId, id)); }
    catch (error) { next(error); }
  }
  async visitors(req: Request, res: Response, next: NextFunction) {
    try { const propertyId = propertyIdSchema.parse(req.query.propertyId); res.json(await housingService.visitors(req.auth!.trainerId, propertyId)); }
    catch (error) { next(error); }
  }
  async addVisitor(req: Request, res: Response, next: NextFunction) {
    try { const input = z.object({ propertyId: propertyIdSchema, guestTrainerId: z.number().int().positive() }).parse(req.body ?? {}); res.json(await housingService.addVisitor(req.auth!.trainerId, input.propertyId, input.guestTrainerId)); }
    catch (error) { next(error); }
  }
  async removeVisitor(req: Request, res: Response, next: NextFunction) {
    try { const propertyId = propertyIdSchema.parse(req.query.propertyId); const guestId = Number(Array.isArray(req.params.id) ? req.params.id[0] : req.params.id); if (!Number.isSafeInteger(guestId) || guestId <= 0) throw new AppError('ID de treinador inválido.', 400); res.json(await housingService.removeVisitor(req.auth!.trainerId, propertyId, guestId)); }
    catch (error) { next(error); }
  }

  async list(req: Request, res: Response, next: NextFunction) {
    try { res.json(await housingService.list(req.auth!.trainerId)); }
    catch (error) { next(error); }
  }

  async mine(req: Request, res: Response, next: NextFunction) {
    try { res.json(await housingService.mine(req.auth!.trainerId)); }
    catch (error) { next(error); }
  }

  async createListing(req: Request, res: Response, next: NextFunction) {
    try {
      const input = z.object({ propertyId: propertyIdSchema, price: z.number().int().positive().max(2_000_000_000) }).parse(req.body ?? {});
      res.status(201).json(await housingService.createListing(req.auth!.trainerId, input.propertyId, input.price));
    } catch (error) { next(error); }
  }

  async buyListing(req: Request, res: Response, next: NextFunction) {
    try { res.json(await housingService.buyListing(parseListingId(req.params.id), req.auth!.trainerId)); }
    catch (error) { next(error); }
  }

  async cancelListing(req: Request, res: Response, next: NextFunction) {
    try { res.json(await housingService.cancelListing(parseListingId(req.params.id), req.auth!.trainerId)); }
    catch (error) { next(error); }
  }
}

export const housingController = new HousingController();
