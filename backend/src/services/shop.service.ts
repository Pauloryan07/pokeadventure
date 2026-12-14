import type { ItemCategory } from '../models/types.js';
import { inventoryRepository } from '../repositories/inventory.repository.js';
import { AppError } from '../utils/errors.js';

export type ShopProduct = {
  key: string;
  name: string;
  category: ItemCategory;
  effectValue: number;
  price: number;
  description: string;
};

const SHOP_PRODUCTS: ShopProduct[] = [
  { key: 'pokeball', name: 'Pokébola', category: 'POKEBALL', effectValue: 45, price: 200, description: 'Uma Pokébola comum para capturar Pokémon selvagens.' },
  { key: 'great-ball', name: 'Grande Bola', category: 'POKEBALL', effectValue: 70, price: 600, description: 'Uma Pokébola mais eficiente para capturar Pokémon selvagens.' },
  { key: 'ultra-ball', name: 'Ultra Bola', category: 'POKEBALL', effectValue: 90, price: 1200, description: 'Uma Pokébola de alta eficiência para capturar Pokémon selvagens.' },
  { key: 'master-ball', name: 'Master Ball', category: 'POKEBALL', effectValue: 100, price: 400000, description: 'Captura qualquer Pokémon selvagem sem falhar.' },
  { key: 'potion', name: 'Poção', category: 'POTION', effectValue: 20, price: 300, description: 'Restaura até 20 pontos de HP de um Pokémon.' },
  { key: 'super-potion', name: 'Super Poção', category: 'POTION', effectValue: 50, price: 700, description: 'Restaura até 50 pontos de HP de um Pokémon.' },
  { key: 'hyper-potion', name: 'Hiper Poção', category: 'POTION', effectValue: 200, price: 1200, description: 'Restaura até 200 pontos de HP de um Pokémon.' },
  { key: 'max-potion', name: 'Poção Máxima', category: 'POTION', effectValue: 9999, price: 2500, description: 'Restaura todo o HP de um Pokémon.' },
  { key: 'revive', name: 'Reviver', category: 'STATUS', effectValue: 50, price: 1500, description: 'Revive um Pokémon desmaiado com metade do HP máximo.' },
  { key: 'repel', name: 'Repelente', category: 'STATUS', effectValue: 100, price: 350, description: 'Evita encontros selvagens por 100 passos.' },
  { key: 'super-repel', name: 'Super Repelente', category: 'STATUS', effectValue: 200, price: 500, description: 'Evita encontros selvagens por 200 passos.' },
  { key: 'max-repel', name: 'Max Repelente', category: 'STATUS', effectValue: 300, price: 700, description: 'Evita encontros selvagens por 300 passos.' },
];

export class ShopService {
  catalog() {
    return SHOP_PRODUCTS;
  }

  async purchase(trainerId: number, productKey: string, quantity: number) {
    const product = SHOP_PRODUCTS.find((item) => item.key === productKey);
    if (!product) throw new AppError('Produto não encontrado no PokéMart.', 404);
    if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 99) {
      throw new AppError('Escolha uma quantidade entre 1 e 99.', 400);
    }

    try {
      const result = await inventoryRepository.purchaseFromShop({
        trainerId,
        name: product.name,
        category: product.category,
        effectValue: product.effectValue,
        description: product.description,
        price: product.price,
        quantity,
      });
      return {
        ...result,
        product,
        message: `${quantity === 1 ? '1 unidade' : `${quantity} unidades`} de ${product.name} comprada${quantity === 1 ? '' : 's'} por ₽ ${new Intl.NumberFormat('pt-BR').format(result.total)}.`,
      };
    } catch (error) {
      throw new AppError(error instanceof Error ? error.message : 'Não foi possível concluir a compra.', 409);
    }
  }
}

export const shopService = new ShopService();
