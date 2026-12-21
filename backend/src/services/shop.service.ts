import type { ItemCategory } from '../models/types.js';
import { inventoryRepository } from '../repositories/inventory.repository.js';
import { AppError } from '../utils/errors.js';

export type ShopStoreId = 'pokemart' | 'boxstore' | 'tmshop';

export type ShopProduct = {
  key: string;
  name: string;
  category: ItemCategory;
  effectValue: number;
  price: number;
  description: string;
  store?: ShopStoreId;
};

const TM_SHOP_MOVES: Array<[string, number]> = [
  ['Flamethrower', 25000], ['Surf', 22000], ['Earthquake', 30000], ['Psychic', 18000], ['Thunderbolt', 20000],
  ['Protect', 8000], ['Fire Blast', 24000], ['Hydro Pump', 26000], ['Solar Beam', 21000], ['Ice Beam', 22000],
  ['Shadow Ball', 19000], ['Dragon Claw', 28000], ['Dazzling Gleam', 20000], ['Sludge Bomb', 18000], ['Aerial Ace', 10000],
  ['Giga Drain', 16000], ['Leaf Blade', 20000], ['Water Pulse', 12000], ['Fire Fang', 12000], ['Blaze Kick', 18000],
  ['Thunder Wave', 9000], ['Calm Mind', 15000], ['Swords Dance', 15000], ['Double Team', 9000], ['Facade', 12000],
  ['Double-Edge', 18000], ['Hyper Voice', 20000], ['Quick Attack', 5000], ['Headbutt', 8000], ['Rock Tomb', 9000],
  ['Ancient Power', 13000], ['Mud Shot', 8000], ['Magnitude', 12000], ['Mach Punch', 9000], ['Sky Uppercut', 16000],
  ['Crunch', 14000], ['Poison Fang', 11000], ['Psybeam', 10000], ['Aurora Beam', 12000], ['Dragon Breath', 15000],
  ['Metal Claw', 9000], ['Iron Tail', 17000], ['Disarming Voice', 9000], ['Sand-Attack', 5000], ['Take Down', 10000],
  ['Body Slam', 14000], ['Recover', 16000], ['Stun Spore', 7000], ['Leech Seed', 12000], ['Bubble Beam', 10000],
];

const TM_SHOP_PRODUCTS: ShopProduct[] = TM_SHOP_MOVES.map(([move, price], index) => {
  const number = String(index + 1).padStart(2, '0');
  const slug = move.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return {
    key: `tm-${number}-${slug}`,
    name: `TM${number} - ${move}`,
    category: 'STATUS',
    effectValue: 0,
    price,
    description: `Ensina o golpe ${move}.`,
    store: 'tmshop',
  };
});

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
  { key: 'tm-case', name: 'TM Case', category: 'STATUS', effectValue: 0, price: 5000, description: 'Estojo necessário para guardar e comprar TMs.' },
  ...TM_SHOP_PRODUCTS,
  {
    key: 'box-normal',
    name: 'Box Normal',
    category: 'STATUS',
    effectValue: 1,
    price: 10000,
    description: 'Pode conter 5 Ultra Bolas, um Nav Dex, 3 Nuggets, 5 Reviver Máximo ou 5 Doces Raros.',
    store: 'boxstore',
  },
  {
    key: 'box-rare',
    name: 'Box Rara',
    category: 'STATUS',
    effectValue: 2,
    price: 50000,
    description: 'Pode conter um Exp. Share, 1 ou 10 Doces Raros, 10 Nuggets ou uma Pedra de Evolução.',
    store: 'boxstore',
  },
  {
    key: 'box-epic',
    name: 'Box Épica',
    category: 'STATUS',
    effectValue: 3,
    price: 100000,
    description: 'Pode conter uma Mega Pedra-Chave, Mega Pedra aleatória, ₽ 250.000, TM, Cartão de Montaria ou Amuleto de Agilidade.',
    store: 'boxstore',
  },
];

export class ShopService {
  catalog(store: ShopStoreId = 'pokemart') {
    return SHOP_PRODUCTS.filter((item) => (item.store ?? 'pokemart') === store);
  }

  async purchase(trainerId: number, productKey: string, quantity: number) {
    const product = SHOP_PRODUCTS.find((item) => item.key === productKey);
    if (!product) throw new AppError('Produto não encontrado no PokéMart.', 404);
    if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 99) {
      throw new AppError('Escolha uma quantidade entre 1 e 99.', 400);
    }
    if (product.store === 'tmshop') {
      const inventory = await inventoryRepository.findByTrainer(trainerId);
      const hasTmCase = inventory.some((item) => item.name.toLowerCase() === 'tm case' && item.quantity > 0);
      if (!hasTmCase) throw new AppError('Você precisa ter a TM Case para comprar TMs.', 403);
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
