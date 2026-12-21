import { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { STARTER_BY_POKEDEX } from '../data/starters.js';
import { inventoryRepository } from '../repositories/inventory.repository.js';
import { moveRepository } from '../repositories/move.repository.js';
import { pokemonRepository } from '../repositories/pokemon.repository.js';
import { speciesRepository } from '../repositories/species.repository.js';
import { trainerProgressRepository } from '../repositories/trainerProgress.repository.js';
import { evolutionService } from '../services/evolution.service.js';
import { shopService } from '../services/shop.service.js';
import { pokeApiService } from '../services/pokeapi.service.js';
import { AppError } from '../utils/errors.js';
import { calculatePokemonStats, expForLevel, STARTER_LEVEL } from '../utils/stats.js';

const chooseStarterSchema = z.object({
  pokedexNumber: z.number().int().positive(),
});

const evolvePokemonSchema = z.object({
  targetPokedexNumber: z.number().int().positive().optional(),
});

const inventoryPokemonSchema = z.object({
  pokemonId: z.number().int().positive(),
});

const inventoryUseSchema = z.object({
  pokemonId: z.number().int().positive().optional(),
});

const shopPurchaseSchema = z.object({
  productKey: z.string().min(1).max(40),
  quantity: z.number().int().min(1).max(99),
});

const teamOrderSchema = z.object({
  pokemonIds: z.array(z.number().int().positive()).min(1).max(6),
});

const storagePokemonSchema = z.object({ pokemonId: z.number().int().positive() });

const inventoryDiscardSchema = z.object({
  quantity: z.number().int().positive(),
});

export class ResourceController {
  async listSpecies(_req: Request, res: Response, next: NextFunction) {
    try {
      const species = await speciesRepository.findAll();
      res.json(species);
    } catch (err) {
      next(err);
    }
  }

  async listMoves(_req: Request, res: Response, next: NextFunction) {
    try {
      const moves = await moveRepository.findAll();
      res.json(moves);
    } catch (err) {
      next(err);
    }
  }

  async getTeam(req: Request, res: Response, next: NextFunction) {
    try {
      const trainerId = req.auth!.trainerId;
      const [team, inventory] = await Promise.all([
        pokemonRepository.findByTrainer(trainerId),
        inventoryRepository.findByTrainer(trainerId),
      ]);
      res.json(team.map((pokemon) => {
        const heldItem = pokemon.held_item
          ? inventory.find((item) => item.name === pokemon.held_item)
          : undefined;
        return { ...pokemon, held_item_description: heldItem?.description ?? null };
      }));
    } catch (err) {
      next(err);
    }
  }

  async setActivePokemon(req: Request, res: Response, next: NextFunction) {
    try {
      const trainerId = req.auth!.trainerId;
      const { pokemonId } = inventoryPokemonSchema.parse(req.body ?? {});
      const pokemon = await pokemonRepository.findById(pokemonId);
      if (!pokemon || pokemon.trainer_id !== trainerId || pokemon.is_in_box) {
        throw new AppError('Pokémon não encontrado na sua equipe.', 404);
      }
      if (pokemon.current_hp <= 0) {
        throw new AppError('Esse Pokémon está desmaiado e não pode ficar em uso.', 400);
      }
      await pokemonRepository.setActiveForTrainer(trainerId, pokemon.id);
      res.json(await pokemonRepository.findByTrainer(trainerId));
    } catch (err) {
      next(err);
    }
  }

  async reorderTeam(req: Request, res: Response, next: NextFunction) {
    try {
      const trainerId = req.auth!.trainerId;
      const { pokemonIds } = teamOrderSchema.parse(req.body ?? {});
      if (new Set(pokemonIds).size !== pokemonIds.length) {
        throw new AppError('A ordem contém um Pokémon repetido.', 400);
      }
      const team = await pokemonRepository.findByTrainer(trainerId);
      const requested = new Set(pokemonIds);
      if (team.length !== pokemonIds.length || team.some((pokemon) => !requested.has(pokemon.id))) {
        throw new AppError('A equipe mudou. Atualize a tela e tente reorganizar novamente.', 409);
      }
      await pokemonRepository.reorderForTrainer(trainerId, pokemonIds);
      res.json(await pokemonRepository.findByTrainer(trainerId));
    } catch (err) {
      next(err);
    }
  }

  async getPokemonStorage(req: Request, res: Response, next: NextFunction) {
    try {
      const trainerId = req.auth!.trainerId;
      const [team, stored] = await Promise.all([
        pokemonRepository.findByTrainer(trainerId),
        pokemonRepository.findStoredByTrainer(trainerId),
      ]);
      res.json({ team, stored });
    } catch (err) {
      next(err);
    }
  }

  async openPokemonStorageAtCenter(req: Request, res: Response, next: NextFunction) {
    try {
      res.json(await pokemonRepository.openStorageAtPokemonCenter(req.auth!.trainerId));
    } catch (err) {
      next(err);
    }
  }

  async storePokemon(req: Request, res: Response, next: NextFunction) {
    try {
      const trainerId = req.auth!.trainerId;
      const { pokemonId } = storagePokemonSchema.parse(req.body ?? {});
      const [team, stored, pokemon] = await Promise.all([
        pokemonRepository.findByTrainer(trainerId),
        pokemonRepository.findStoredByTrainer(trainerId),
        pokemonRepository.findById(pokemonId),
      ]);
      if (!pokemon || pokemon.trainer_id !== trainerId || pokemon.is_in_box) {
        throw new AppError('Esse Pokémon não está no seu time.', 404);
      }
      if (team.length <= 1) throw new AppError('Mantenha pelo menos um Pokémon no time.', 400);

      const occupied = new Set(stored.map((member) => `${member.box_number}:${member.box_position}`));
      let boxNumber = 1;
      let boxPosition = 1;
      while (occupied.has(`${boxNumber}:${boxPosition}`)) {
        boxPosition += 1;
        if (boxPosition > 30) { boxNumber += 1; boxPosition = 1; }
      }
      if (!await pokemonRepository.storeForTrainer(pokemonId, trainerId, boxNumber, boxPosition)) {
        throw new AppError('Não foi possível guardar esse Pokémon.', 409);
      }
      if (pokemon.is_active) {
        const replacement = team.find((member) => member.id !== pokemonId && member.current_hp > 0)
          ?? team.find((member) => member.id !== pokemonId);
        if (replacement) await pokemonRepository.setActiveForTrainer(trainerId, replacement.id);
      }
      const [nextTeam, nextStored] = await Promise.all([
        pokemonRepository.findByTrainer(trainerId),
        pokemonRepository.findStoredByTrainer(trainerId),
      ]);
      res.json({ team: nextTeam, stored: nextStored });
    } catch (err) {
      next(err);
    }
  }

  async retrievePokemon(req: Request, res: Response, next: NextFunction) {
    try {
      const trainerId = req.auth!.trainerId;
      const { pokemonId } = storagePokemonSchema.parse(req.body ?? {});
      const [team, pokemon] = await Promise.all([
        pokemonRepository.findByTrainer(trainerId),
        pokemonRepository.findById(pokemonId),
      ]);
      if (!pokemon || pokemon.trainer_id !== trainerId || !pokemon.is_in_box) {
        throw new AppError('Esse Pokémon não está em uma box sua.', 404);
      }
      if (team.length >= 6) throw new AppError('Seu time já tem seis Pokémon. Guarde um antes de retirar outro.', 400);
      const occupied = new Set(team.map((member) => member.slot_position));
      const slotPosition = [1, 2, 3, 4, 5, 6].find((slot) => !occupied.has(slot));
      if (!slotPosition) throw new AppError('Não há espaço no time para esse Pokémon.', 409);
      const makeActive = !team.some((member) => member.is_active);
      if (!await pokemonRepository.retrieveFromBox(pokemonId, trainerId, slotPosition, makeActive)) {
        throw new AppError('Não foi possível retirar esse Pokémon da box.', 409);
      }
      const [nextTeam, stored] = await Promise.all([
        pokemonRepository.findByTrainer(trainerId),
        pokemonRepository.findStoredByTrainer(trainerId),
      ]);
      res.json({ team: nextTeam, stored });
    } catch (err) {
      next(err);
    }
  }

  async healTeam(req: Request, res: Response, next: NextFunction) {
    try {
      const trainerId = req.auth!.trainerId;
      const result = await pokemonRepository.healTrainerTeam(trainerId);
      res.json({ message: 'Equipe curada completamente no Centro Pokémon!', ...result });
    } catch (err) {
      next(err);
    }
  }

  async getInventory(req: Request, res: Response, next: NextFunction) {
    try {
      const trainerId = req.auth!.trainerId;
      const items = await inventoryRepository.findByTrainer(trainerId);
      res.json(items);
    } catch (err) {
      next(err);
    }
  }

  async receivePollutionMask(req: Request, res: Response, next: NextFunction) {
    try {
      res.json(await inventoryRepository.grantPollutionMask(req.auth!.trainerId));
    } catch (err) { next(err); }
  }

  async receiveNavDex(req: Request, res: Response, next: NextFunction) {
    try {
      res.json(await inventoryRepository.grantNavDex(req.auth!.trainerId));
    } catch (err) { next(err); }
  }

  async receiveExpShare(req: Request, res: Response, next: NextFunction) {
    try {
      res.json(await inventoryRepository.grantExpShare(req.auth!.trainerId));
    } catch (err) { next(err); }
  }

  async receiveTmCase(req: Request, res: Response, next: NextFunction) {
    try {
      res.json(await inventoryRepository.grantTmCase(req.auth!.trainerId));
    } catch (err) { next(err); }
  }

  async receiveSlateportCityPass(req: Request, res: Response, next: NextFunction) {
    try {
      res.json(await inventoryRepository.grantSlateportCityPass(req.auth!.trainerId));
    } catch (err) { next(err); }
  }

  async getShopCatalog(req: Request, res: Response, next: NextFunction) {
    try {
      const store = req.query.store === 'boxstore' ? 'boxstore' : req.query.store === 'tmshop' ? 'tmshop' : 'pokemart';
      res.json({ products: shopService.catalog(store) });
    } catch (err) {
      next(err);
    }
  }

  async purchaseShopItem(req: Request, res: Response, next: NextFunction) {
    try {
      const input = shopPurchaseSchema.parse(req.body ?? {});
      res.json(await shopService.purchase(req.auth!.trainerId, input.productKey, input.quantity));
    } catch (err) {
      next(err);
    }
  }

  async useInventoryItem(req: Request, res: Response, next: NextFunction) {
    try {
      const itemId = Number(req.params.id);
      const { pokemonId } = inventoryUseSchema.parse(req.body ?? {});
      const trainerId = req.auth!.trainerId;
      const item = Number.isInteger(itemId) && itemId > 0 ? await inventoryRepository.findById(itemId) : null;
      if (!item || item.trainer_id !== trainerId) throw new AppError('Item não encontrado na sua mochila.', 404);
      if (item.quantity <= 0) throw new AppError(`Você não possui mais ${item.name}.`, 400);

      const normalizedName = item.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
      if (item.name === 'Máscara de Poluição') {
        const activated = await inventoryRepository.activatePollutionMask(item.id, trainerId);
        if (!activated) throw new AppError('Não foi possível vestir a máscara.', 409);
        res.json({ message: 'Você vestiu a Máscara de Poluição. Seu time está protegido em Dewford.' });
        return;
      }
      if (item.category === 'STATUS' && normalizedName.includes('repel')) {
        const consumed = await inventoryRepository.decrementQuantity(item.id);
        if (!consumed) throw new AppError('O item não está mais disponível na mochila.', 409);
        res.json({
          message: `${item.name} ativo por ${item.effect_value} passos. Encontros selvagens ficarão afastados.`,
          repelSteps: Math.max(1, item.effect_value),
        });
        return;
      }

      if (!pokemonId) throw new AppError('Escolha um Pokémon para usar este item.', 400);

      const pokemon = await pokemonRepository.findById(pokemonId);
      if (!pokemon || pokemon.trainer_id !== trainerId) throw new AppError('Pokémon não encontrado na sua equipe.', 404);

      const stoneTargets: Record<string, Record<number, number>> = {
        'pedra do fogo': { 37: 38, 58: 59, 133: 136 },
        'pedra da agua': { 90: 91, 120: 121, 133: 134 },
        'pedra do trovao': { 25: 26, 133: 135 },
        'pedra da folha': { 44: 45, 102: 103, 274: 275 },
        'pedra da lua': { 30: 31, 33: 34, 35: 36, 39: 40 },
        'pedra do sol': { 44: 182, 191: 192 },
        'pedra do brilho': { 176: 468, 315: 407 },
        'pedra da aurora': pokemon.gender === 'F' ? { 361: 478 } : { 281: 475 },
        'pedra do crepusculo': { 198: 430, 200: 429 },
      };
      const targetPokedexNumber = stoneTargets[normalizedName]?.[pokemon.species.pokedex_number];
      if (targetPokedexNumber) {
        const targetSpecies = await speciesRepository.findByPokedexNumber(targetPokedexNumber);
        if (!targetSpecies) throw new AppError('A espécie evoluída ainda não está disponível no jogo.', 404);
        const stats = calculatePokemonStats(targetSpecies, pokemon.level, pokemon);
        const hpRatio = pokemon.max_hp > 0 ? pokemon.current_hp / pokemon.max_hp : 1;
        const evolved = await pokemonRepository.evolvePokemon(pokemon.id, {
          species_id: targetSpecies.id,
          nickname: pokemon.nickname.trim().toLowerCase() === pokemon.species.name.trim().toLowerCase()
            ? targetSpecies.name
            : pokemon.nickname,
          current_hp: Math.round(stats.max_hp * hpRatio),
          max_hp: stats.max_hp,
          attack: stats.attack,
          defense: stats.defense,
          sp_attack: stats.sp_attack,
          sp_defense: stats.sp_defense,
          speed: stats.speed,
        });
        const consumed = await inventoryRepository.decrementQuantity(item.id);
        if (!consumed) throw new AppError('A pedra não está mais disponível na mochila.', 409);
        res.json({ message: `${pokemon.nickname} evoluiu para ${evolved.species.name} com ${item.name}!` });
        return;
      }
      if (normalizedName.startsWith('pedra ')) {
        throw new AppError(`${pokemon.nickname} não pode evoluir com ${item.name}.`, 400);
      }

      if (normalizedName.includes('doce raro')) {
        if (pokemon.level >= 100) throw new AppError(`${pokemon.nickname} já está no nível máximo.`, 400);
        const nextLevel = pokemon.level + 1;
        const stats = calculatePokemonStats(pokemon.species, nextLevel, pokemon);
        const hpGain = Math.max(0, stats.max_hp - pokemon.max_hp);
        const nextHp = pokemon.current_hp > 0
          ? Math.min(stats.max_hp, pokemon.current_hp + hpGain)
          : 0;
        const consumed = await inventoryRepository.decrementQuantity(item.id);
        if (!consumed) throw new AppError('O item não está mais disponível na mochila.', 409);
        await pokemonRepository.updateProgression(pokemon.id, {
          level: nextLevel,
          exp: expForLevel(nextLevel),
          current_hp: nextHp,
          max_hp: stats.max_hp,
          attack: stats.attack,
          defense: stats.defense,
          sp_attack: stats.sp_attack,
          sp_defense: stats.sp_defense,
          speed: stats.speed,
        });
        res.json({ message: `${pokemon.nickname} subiu para o nível ${nextLevel}!` });
        return;
      }

      if (item.category === 'STATUS' && normalizedName.includes('reviv')) {
        if (pokemon.current_hp > 0) throw new AppError(`${pokemon.nickname} não está desmaiado.`, 400);
        const consumed = await inventoryRepository.decrementQuantity(item.id);
        if (!consumed) throw new AppError('O item não está mais disponível na mochila.', 409);
        const isMaxRevive = normalizedName.includes('reviver maximo');
        const nextHp = isMaxRevive
          ? pokemon.max_hp
          : Math.max(1, Math.ceil(pokemon.max_hp * Math.max(1, item.effect_value) / 100));
        await pokemonRepository.updateHp(pokemon.id, nextHp);
        res.json({ message: `${item.name} reviveu ${pokemon.nickname} com ${nextHp} HP.` });
        return;
      }

      if (item.category !== 'POTION') throw new AppError('Este item não pode ser usado fora de uma batalha.', 400);
      if (pokemon.current_hp <= 0) throw new AppError('Poções não podem reviver um Pokémon desmaiado.', 400);
      if (pokemon.current_hp >= pokemon.max_hp) throw new AppError(`${pokemon.nickname} já está com HP cheio.`, 400);

      const consumed = await inventoryRepository.decrementQuantity(item.id);
      if (!consumed) throw new AppError('O item não está mais disponível na mochila.', 409);
      const nextHp = Math.min(pokemon.max_hp, pokemon.current_hp + Math.max(1, item.effect_value));
      await pokemonRepository.updateHp(pokemon.id, nextHp);
      res.json({ message: `${item.name} foi usado em ${pokemon.nickname}. HP: ${pokemon.current_hp} → ${nextHp}.` });
    } catch (err) {
      next(err);
    }
  }

  async openInventoryBox(req: Request, res: Response, next: NextFunction) {
    try {
      const itemId = Number(req.params.id);
      const trainerId = req.auth!.trainerId;
      const item = Number.isInteger(itemId) && itemId > 0 ? await inventoryRepository.findById(itemId) : null;
      if (!item || item.trainer_id !== trainerId) throw new AppError('Box não encontrada na sua mochila.', 404);
      if (!['Box Normal', 'Box Rara', 'Box Épica'].includes(item.name)) {
        throw new AppError('Este item não é uma Box que possa ser aberta.', 400);
      }
      if (item.quantity <= 0) throw new AppError(`Você não possui mais ${item.name}.`, 400);
      const result = await inventoryRepository.openMysteryBox(trainerId, itemId);
      const amount = result.quantity > 1 ? `${result.quantity}× ` : '';
      const balance = result.money === undefined
        ? ''
        : ` Saldo atualizado: ₽ ${new Intl.NumberFormat('pt-BR').format(result.money)}.`;
      res.json({
        message: `Você abriu ${result.box} e encontrou ${amount}${result.reward}!${balance}`,
        money: result.money,
      });
    } catch (err) {
      next(err);
    }
  }

  async sellNuggets(req: Request, res: Response, next: NextFunction) {
    try {
      const itemId = Number(req.params.id);
      const trainerId = req.auth!.trainerId;
      const item = Number.isInteger(itemId) && itemId > 0 ? await inventoryRepository.findById(itemId) : null;
      if (!item || item.trainer_id !== trainerId || item.name !== 'Nugget') {
        throw new AppError('Nugget não encontrado na sua mochila.', 404);
      }
      const result = await inventoryRepository.sellNuggets(trainerId, itemId);
      res.json({
        message: `${result.quantity} Nugget${result.quantity === 1 ? '' : 's'} vendido${result.quantity === 1 ? '' : 's'} por ₽ ${new Intl.NumberFormat('pt-BR').format(result.total)}.`,
        money: result.money,
      });
    } catch (err) {
      next(err);
    }
  }

  async applyDewfordPollutionDamage(req: Request, res: Response, next: NextFunction) {
    try {
      const trainerId = req.auth!.trainerId;
      const mask = (await inventoryRepository.findByTrainer(trainerId))
        .some((item) => item.name === 'Máscara de Poluição' && item.quantity > 0 && item.effect_value > 0);
      if (mask) { res.json({ protected: true }); return; }
      const team = await pokemonRepository.findByTrainer(trainerId);
      const damaged: Array<{ id: number; current_hp: number }> = [];
      for (const pokemon of team) {
        if (pokemon.current_hp <= 0) continue;
        const damage = Math.max(1, Math.ceil(pokemon.max_hp * 0.1));
        const current_hp = Math.max(0, pokemon.current_hp - damage);
        await pokemonRepository.updateHp(pokemon.id, current_hp);
        damaged.push({ id: pokemon.id, current_hp });
      }
      res.json({ protected: false, damaged });
    } catch (err) { next(err); }
  }

  async giveInventoryItem(req: Request, res: Response, next: NextFunction) {
    try {
      const itemId = Number(req.params.id);
      const { pokemonId } = inventoryPokemonSchema.parse(req.body ?? {});
      const trainerId = req.auth!.trainerId;
      const item = Number.isInteger(itemId) && itemId > 0 ? await inventoryRepository.findById(itemId) : null;
      if (!item || item.trainer_id !== trainerId) throw new AppError('Item não encontrado na sua mochila.', 404);
      if (item.category === 'POKEBALL') throw new AppError('Pokébolas não podem ser seguradas por Pokémon.', 400);
      if (item.name === 'TM Case') throw new AppError('A TM Case é um estojo da mochila.', 400);
      if (item.quantity <= 0) throw new AppError(`Você não possui mais ${item.name}.`, 400);

      const pokemon = await pokemonRepository.findById(pokemonId);
      if (!pokemon || pokemon.trainer_id !== trainerId) throw new AppError('Pokémon não encontrado na sua equipe.', 404);
      if (pokemon.held_item) throw new AppError(`${pokemon.nickname} já está segurando ${pokemon.held_item}.`, 409);

      const assigned = await pokemonRepository.giveHeldItem(pokemon.id, trainerId, item.name);
      if (!assigned) throw new AppError('Este Pokémon já recebeu um item. Atualize a mochila e tente novamente.', 409);
      try {
        const consumed = await inventoryRepository.decrementQuantity(item.id);
        if (!consumed) throw new AppError('O item não está mais disponível na mochila.', 409);
      } catch (err) {
        await pokemonRepository.clearHeldItem(pokemon.id, trainerId);
        throw err;
      }

      res.json({ message: `${pokemon.nickname} agora está segurando ${item.name}.` });
    } catch (err) {
      next(err);
    }
  }

  async takePokemonHeldItem(req: Request, res: Response, next: NextFunction) {
    try {
      const { pokemonId } = inventoryPokemonSchema.parse(req.body ?? {});
      const trainerId = req.auth!.trainerId;
      const pokemon = await pokemonRepository.findById(pokemonId);
      if (!pokemon || pokemon.trainer_id !== trainerId || pokemon.is_in_box) {
        throw new AppError('Pokémon não encontrado na sua equipe.', 404);
      }
      if (!pokemon.held_item) throw new AppError(`${pokemon.nickname} não está segurando nenhum item.`, 409);
      const item = await inventoryRepository.returnHeldItemToTrainer(pokemon.id, trainerId);
      if (!item) throw new AppError('O item segurado mudou. Atualize a tela e tente novamente.', 409);
      res.json({ message: `${item.name} voltou para a mochila.` });
    } catch (err) {
      next(err);
    }
  }

  async trashInventoryItem(req: Request, res: Response, next: NextFunction) {
    try {
      const itemId = Number(req.params.id);
      const { quantity } = inventoryDiscardSchema.parse(req.body ?? {});
      const trainerId = req.auth!.trainerId;
      if (!Number.isInteger(itemId) || itemId <= 0) throw new AppError('Item inválido.', 400);
      const item = await inventoryRepository.findById(itemId);
      if (!item || item.trainer_id !== trainerId) throw new AppError('Item não encontrado na sua mochila.', 404);
      if (quantity > item.quantity) throw new AppError('A quantidade escolhida não está mais disponível.', 409);
      if (item.name === 'TM Case') throw new AppError('A TM Case não pode ser descartada.', 400);
      const discarded = await inventoryRepository.discardQuantityByTrainer(itemId, trainerId, quantity);
      if (!discarded) throw new AppError('A quantidade escolhida não está mais disponível. Atualize a mochila.', 409);
      const remaining = item.quantity - quantity;
      const message = remaining > 0
        ? `Você descartou ${quantity} × ${item.name}. Restam ${remaining} na mochila.`
        : `Você descartou ${item.name} da mochila.`;
      res.json({ message });
    } catch (err) {
      next(err);
    }
  }

  async getStarterStatus(req: Request, res: Response, next: NextFunction) {
    try {
      const trainerId = req.auth!.trainerId;
      const [progress, team] = await Promise.all([
        trainerProgressRepository.ensureRow(trainerId),
        pokemonRepository.findByTrainer(trainerId),
      ]);

      const starterPokemon =
        (progress.starterPokedexNumber
          ? team.find((p) => p.species.pokedex_number === progress.starterPokedexNumber)
          : undefined) ?? team[0] ?? null;

      res.json({
        hasChosenStarter: progress.hasChosenStarter,
        starterPokedexNumber: progress.starterPokedexNumber,
        starterPokemon,
      });
    } catch (err) {
      next(err);
    }
  }

  async chooseStarter(req: Request, res: Response, next: NextFunction) {
    try {
      const parsed = chooseStarterSchema.parse(req.body ?? {});
      const trainerId = req.auth!.trainerId;
      const starterSpec = STARTER_BY_POKEDEX.get(parsed.pokedexNumber);

      if (!starterSpec) {
        throw new AppError('Pokémon selecionado não é um inicial válido (Gen 1 a Gen 9).', 400);
      }

      const [progress, currentTeamCount] = await Promise.all([
        trainerProgressRepository.ensureRow(trainerId),
        pokemonRepository.countByTrainer(trainerId),
      ]);

      if (progress.hasChosenStarter || currentTeamCount > 0) {
        throw new AppError('Você já escolheu seu Pokémon inicial no laboratório!', 409);
      }

      // Garante que a espécie exista em pokemon_species (usa PokéAPI se online, senão fallback oficial)
      let species = await speciesRepository.findByPokedexNumber(starterSpec.pokedex_number);
      if (!species) {
        try {
          const fetched = await pokeApiService.fetchPokemon(starterSpec.pokedex_number);
          species = await speciesRepository.upsert(fetched);
        } catch {
          const { generation: _g, region: _r, ...speciesData } = starterSpec;
          species = await speciesRepository.upsert(speciesData);
        }
      }

      const stats = calculatePokemonStats(species, STARTER_LEVEL);
      const created = await pokemonRepository.create({
        trainer_id: trainerId,
        species_id: species.id,
        nickname: species.name,
        level: STARTER_LEVEL,
        exp: expForLevel(STARTER_LEVEL),
        gender: Math.random() < 0.875 ? 'M' : 'F',
        current_hp: stats.max_hp,
        max_hp: stats.max_hp,
        attack: stats.attack,
        defense: stats.defense,
        sp_attack: stats.sp_attack,
        sp_defense: stats.sp_defense,
        speed: stats.speed,
        is_active: true,
        slot_position: 1,
      });

      await trainerProgressRepository.markStarterChosen(trainerId, starterSpec.pokedex_number);
      const team = await pokemonRepository.findByTrainer(trainerId);

      res.status(201).json({
        hasChosenStarter: true,
        starterPokedexNumber: starterSpec.pokedex_number,
        pokemon: created,
        team,
      });
    } catch (err) {
      next(err);
    }
  }

  async getPendingEvolutions(req: Request, res: Response, next: NextFunction) {
    try {
      const trainerId = req.auth!.trainerId;
      const pendingEvolutions = await evolutionService.checkTeamPendingEvolutions(trainerId);
      res.json({ pendingEvolutions });
    } catch (err) {
      next(err);
    }
  }

  async getSpeciesEvolutions(req: Request, res: Response, next: NextFunction) {
    try {
      const pokedexNumber = Number(req.params.pokedexNumber);
      if (!Number.isInteger(pokedexNumber) || pokedexNumber <= 0) {
        throw new AppError('Número da Pokédex inválido.', 400);
      }
      const rules = await evolutionService.getEvolutionOptions(pokedexNumber);
      res.json({ pokedexNumber, rules });
    } catch (err) {
      next(err);
    }
  }

  async evolvePokemon(req: Request, res: Response, next: NextFunction) {
    try {
      const pokemonId = Number(req.params.id);
      if (!Number.isInteger(pokemonId) || pokemonId <= 0) {
        throw new AppError('ID de Pokémon inválido.', 400);
      }
      const parsed = evolvePokemonSchema.parse(req.body ?? {});
      const result = await evolutionService.confirmEvolution(
        pokemonId,
        parsed.targetPokedexNumber,
        req.auth!.trainerId
      );
      const team = await pokemonRepository.findByTrainer(result.evolvedPokemon.trainer_id);
      res.json({
        ...result,
        team,
      });
    } catch (err) {
      next(err);
    }
  }
}

export const resourceController = new ResourceController();
