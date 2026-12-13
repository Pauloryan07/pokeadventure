import {
  MAX_MARKET_MONEY,
  PookpeKind,
  PookpeListingRow,
  pookpeRepository,
} from '../repositories/pookpe.repository.js';
import { AppError } from '../utils/errors.js';

function toPublic(row: PookpeListingRow) {
  return {
    id: row.id,
    sellerTrainerId: row.seller_trainer_id,
    sellerName: row.seller_name || 'Treinador',
    kind: row.kind,
    item: row.item_name ? {
      name: row.item_name,
      category: row.item_category,
      effectValue: row.item_effect_value,
      description: row.item_description,
      quantity: row.quantity,
    } : null,
    pokemon: row.pokemon_id ? {
      id: row.pokemon_id,
      name: row.pokemon_name || 'Pokémon',
      level: row.pokemon_level ?? 1,
      gender: row.pokemon_gender,
      hp: row.pokemon_hp ?? 0,
      maxHp: row.pokemon_max_hp ?? 1,
      sprite: row.pokemon_sprite,
      pokedexNumber: row.pokemon_pokedex_number,
    } : null,
    price: row.price,
    createdAt: row.created_at,
  };
}

export class PookpeService {
  async list(trainerId: number, kind?: PookpeKind) {
    return { listings: (await pookpeRepository.listOpen(trainerId, kind)).map(toPublic) };
  }

  async mine(trainerId: number) {
    return { listings: (await pookpeRepository.listMine(trainerId)).map(toPublic) };
  }

  async create(trainerId: number, input: { itemId?: number; pokemonId?: number; quantity?: number; price: number }) {
    if (!Number.isSafeInteger(input.price) || input.price < 1 || input.price > MAX_MARKET_MONEY) {
      throw new AppError('O preço precisa ser um valor inteiro entre ₽ 1 e ₽ 2.000.000.000.', 400);
    }
    const itemId = input.itemId;
    const pokemonId = input.pokemonId;
    if (Boolean(itemId) === Boolean(pokemonId)) {
      throw new AppError('Escolha um item ou um Pokémon para anunciar.', 400);
    }
    const quantity = input.quantity ?? 1;
    if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 999) {
      throw new AppError('A quantidade precisa ficar entre 1 e 999.', 400);
    }
    try {
      const id = await pookpeRepository.createListing({
        sellerTrainerId: trainerId, price: input.price, itemId, pokemonId, quantity,
      });
      return { id, message: 'Oferta publicada. O produto ficará reservado até a venda ou retirada.' };
    } catch (error) {
      throw new AppError(error instanceof Error ? error.message : 'Não foi possível publicar a oferta.', 400);
    }
  }

  async buy(listingId: number, buyerTrainerId: number) {
    try {
      const result = await pookpeRepository.buy(listingId, buyerTrainerId);
      return { ...result, message: 'Compra concluída. O produto e o dinheiro foram transferidos.' };
    } catch (error) {
      throw new AppError(error instanceof Error ? error.message : 'Não foi possível concluir a compra.', 409);
    }
  }

  async cancel(listingId: number, trainerId: number) {
    try {
      await pookpeRepository.cancel(listingId, trainerId);
      return { message: 'Oferta retirada e produto devolvido ao seu inventário.' };
    } catch (error) {
      throw new AppError(error instanceof Error ? error.message : 'Não foi possível retirar a oferta.', 409);
    }
  }
}

export const pookpeService = new PookpeService();
