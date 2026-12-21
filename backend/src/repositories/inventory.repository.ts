import { execute, queryAll, queryOne, withTransaction } from '../config/database.js';
import { InventoryItem, ItemCategory } from '../models/types.js';

export interface UpsertItemInput {
  trainer_id: number;
  name: string;
  category: ItemCategory;
  effect_value: number;
  quantity: number;
  description: string | null;
}

export interface ShopPurchaseInput {
  trainerId: number;
  name: string;
  category: ItemCategory;
  effectValue: number;
  description: string;
  price: number;
  quantity: number;
}

export class InventoryRepository {
  async activatePollutionMask(itemId: number, trainerId: number): Promise<boolean> {
    const result = await execute(
      `UPDATE inventory_items SET effect_value = 1, updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND trainer_id = ? AND name = 'Máscara de Poluição' AND quantity > 0`,
      [itemId, trainerId]
    );
    return result.changes > 0;
  }
  async grantPollutionMask(trainerId: number): Promise<InventoryItem> {
    await execute(
      `INSERT INTO inventory_items (trainer_id, name, category, effect_value, quantity, description)
       VALUES (?, 'Máscara de Poluição', 'STATUS', 0, 1, 'Máscara entregue por Karl em Dewford para se proteger da poluição.')
       ON CONFLICT(trainer_id, name) DO UPDATE SET effect_value = 0, quantity = 1, updated_at = CURRENT_TIMESTAMP`,
      [trainerId]
    );
    const item = await queryOne<InventoryItem>(
      `SELECT id, trainer_id, name, category, effect_value, quantity, description
       FROM inventory_items WHERE trainer_id = ? AND name = 'Máscara de Poluição'`, [trainerId]
    );
    if (!item) throw new Error('Não foi possível adicionar a máscara ao inventário.');
    return item;
  }

  async grantNavDex(trainerId: number): Promise<InventoryItem> {
    await execute(
      `INSERT INTO inventory_items (trainer_id, name, category, effect_value, quantity, description)
       VALUES (?, 'Nav Dex', 'STATUS', 0, 1, 'Aparelho que informa quais Pokémon estão disponíveis em cada rota.')
       ON CONFLICT(trainer_id, name) DO UPDATE SET
         quantity = CASE WHEN inventory_items.quantity > 0 THEN inventory_items.quantity ELSE 1 END,
         updated_at = CURRENT_TIMESTAMP`,
      [trainerId]
    );
    const item = await queryOne<InventoryItem>(
      `SELECT id, trainer_id, name, category, effect_value, quantity, description
       FROM inventory_items WHERE trainer_id = ? AND name = 'Nav Dex'`, [trainerId]
    );
    if (!item) throw new Error('Não foi possível adicionar o Nav Dex ao inventário.');
    return item;
  }

  async grantExpShare(trainerId: number): Promise<InventoryItem> {
    await execute(
      `INSERT INTO inventory_items (trainer_id, name, category, effect_value, quantity, description)
       VALUES (?, 'Exp. Share', 'STATUS', 0, 1, 'Quando segurado por um Pokémon, ele recebe metade da experiência ganha pelo Pokémon que participou da batalha.')
       ON CONFLICT(trainer_id, name) DO UPDATE SET
         quantity = CASE WHEN inventory_items.quantity > 0 THEN inventory_items.quantity ELSE 1 END,
         updated_at = CURRENT_TIMESTAMP`,
      [trainerId]
    );
    const item = await queryOne<InventoryItem>(
      `SELECT id, trainer_id, name, category, effect_value, quantity, description
       FROM inventory_items WHERE trainer_id = ? AND name = 'Exp. Share'`, [trainerId]
    );
    if (!item) throw new Error('Não foi possível adicionar o Exp Share ao inventário.');
    return item;
  }

  async grantTmCase(trainerId: number): Promise<{ item: InventoryItem; alreadyOwned: boolean }> {
    const grant = await execute(
      `INSERT INTO inventory_items (trainer_id, name, category, effect_value, quantity, description)
       VALUES (?, 'TM Case', 'STATUS', 0, 1, 'Estojo para guardar e comprar TMs.')
       ON CONFLICT(trainer_id, name) DO NOTHING`,
      [trainerId]
    );
    const item = await queryOne<InventoryItem>(
      `SELECT id, trainer_id, name, category, effect_value, quantity, description
       FROM inventory_items WHERE trainer_id = ? AND name = 'TM Case'`, [trainerId]
    );
    if (!item) throw new Error('Não foi possível adicionar a TM Case ao inventário.');
    return { item, alreadyOwned: grant.changes === 0 };
  }

  async grantSlateportCityPass(trainerId: number): Promise<{ item: InventoryItem; alreadyOwned: boolean }> {
    const name = 'Vale da Cidade';
    const existing = await queryOne<InventoryItem>(
      `SELECT id, trainer_id, name, category, effect_value, quantity, description
       FROM inventory_items WHERE trainer_id = ? AND name = ?`, [trainerId, name]
    );
    const alreadyOwned = (existing?.quantity ?? 0) > 0;
    await execute(
      `INSERT INTO inventory_items (trainer_id, name, category, effect_value, quantity, description)
       VALUES (?, ?, 'STATUS', 0, 1, 'Vale entregue pelo cientista-chefe de Slateport. Mostre-o ao guarda na entrada da cidade.')
       ON CONFLICT(trainer_id, name) DO UPDATE SET
         quantity = CASE WHEN inventory_items.quantity > 0 THEN inventory_items.quantity ELSE 1 END,
         updated_at = CURRENT_TIMESTAMP`,
      [trainerId, name]
    );
    const item = await queryOne<InventoryItem>(
      `SELECT id, trainer_id, name, category, effect_value, quantity, description
       FROM inventory_items WHERE trainer_id = ? AND name = ?`, [trainerId, name]
    );
    if (!item) throw new Error('Não foi possível adicionar o vale ao inventário.');
    return { item, alreadyOwned };
  }

  async copyStarterInventory(sourceTrainerId: number, targetTrainerId: number): Promise<void> {
    await execute(
      `INSERT INTO inventory_items (trainer_id, name, category, effect_value, quantity, description)
       SELECT ?, name, category, effect_value, quantity, description
       FROM inventory_items
       WHERE trainer_id = ?`,
      [targetTrainerId, sourceTrainerId]
    );
  }

  async upsert(item: UpsertItemInput): Promise<void> {
    await execute(
      `INSERT INTO inventory_items (trainer_id, name, category, effect_value, quantity, description)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(trainer_id, name) DO UPDATE SET
         category = excluded.category,
         effect_value = excluded.effect_value,
         quantity = excluded.quantity,
         description = excluded.description,
         updated_at = CURRENT_TIMESTAMP`,
      [
        item.trainer_id,
        item.name,
        item.category,
        item.effect_value,
        item.quantity,
        item.description,
      ]
    );
  }

  async findByTrainer(trainerId: number): Promise<InventoryItem[]> {
    return queryAll<InventoryItem>(
      `SELECT id, trainer_id, name, category, effect_value, quantity, description
       FROM inventory_items
       WHERE trainer_id = ?
       ORDER BY id ASC`,
      [trainerId]
    );
  }

  async findById(id: number): Promise<InventoryItem | null> {
    return queryOne<InventoryItem>(
      `SELECT id, trainer_id, name, category, effect_value, quantity, description
       FROM inventory_items
       WHERE id = ?`,
      [id]
    );
  }

  async decrementQuantity(id: number): Promise<boolean> {
    const result = await execute(
      `UPDATE inventory_items
       SET quantity = quantity - 1, updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND quantity > 0`,
      [id]
    );
    return result.changes > 0;
  }

  async returnHeldItemToTrainer(pokemonId: number, trainerId: number): Promise<InventoryItem | null> {
    return withTransaction(async (tx) => {
      const pokemon = await tx.queryOne<{ held_item: string | null }>(
        `SELECT held_item FROM player_pokemons WHERE id = ? AND trainer_id = ? AND is_in_box = 0`,
        [pokemonId, trainerId],
      );
      const heldItemName = pokemon?.held_item?.trim();
      if (!heldItemName) return null;

      // The inventory row remains at quantity 0 after an item is given, so it
      // retains the item's exact category, effect, and description here.
      let item = await tx.queryOne<InventoryItem>(
        `SELECT id, trainer_id, name, category, effect_value, quantity, description
         FROM inventory_items WHERE trainer_id = ? AND name = ?`,
        [trainerId, heldItemName],
      );
      const details = item ?? {
        id: 0,
        trainer_id: trainerId,
        name: heldItemName,
        category: 'STATUS' as const,
        effect_value: 0,
        quantity: 0,
        description: heldItemName === 'Exp. Share'
          ? 'Quando segurado por um Pokémon, ele recebe metade da experiência ganha pelo Pokémon que participou da batalha.'
          : heldItemName === 'Amuleto de Agilidade'
            ? 'Item segurado que aumenta a Velocidade do Pokémon em batalha.'
            : 'Item segurado pelo Pokémon.',
      };

      const cleared = await tx.execute(
        `UPDATE player_pokemons SET held_item = NULL, updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND trainer_id = ? AND is_in_box = 0 AND held_item = ?`,
        [pokemonId, trainerId, heldItemName],
      );
      if (cleared.changes !== 1) return null;

      await tx.execute(
        `INSERT INTO inventory_items (trainer_id, name, category, effect_value, quantity, description)
         VALUES (?, ?, ?, ?, 1, ?)
         ON CONFLICT(trainer_id, name) DO UPDATE SET
           category = excluded.category,
           effect_value = excluded.effect_value,
           quantity = inventory_items.quantity + 1,
           description = excluded.description,
           updated_at = CURRENT_TIMESTAMP`,
        [trainerId, heldItemName, details.category, details.effect_value, details.description],
      );
      item = await tx.queryOne<InventoryItem>(
        `SELECT id, trainer_id, name, category, effect_value, quantity, description
         FROM inventory_items WHERE trainer_id = ? AND name = ?`,
        [trainerId, heldItemName],
      );
      if (!item) throw new Error('Não foi possível devolver o item à mochila.');
      return item;
    });
  }

  async openMysteryBox(trainerId: number, itemId: number): Promise<{
    box: string;
    reward: string;
    quantity: number;
    money?: number;
  }> {
    type Reward = {
      name: string;
      category: ItemCategory;
      effectValue: number;
      description: string;
      quantity: number;
      money?: number;
    };
    const item = (name: string, description: string, quantity = 1, category: ItemCategory = 'STATUS', effectValue = 0): Reward => ({
      name, description, quantity, category, effectValue,
    });
    const normalRewards: Reward[] = [
      item('Ultra Bola', 'Uma Pokébola de alta eficiência para capturar Pokémon selvagens.', 5, 'POKEBALL', 90),
      item('Nav Dex', 'Aparelho que informa quais Pokémon estão disponíveis em cada rota.'),
      item('Nugget', 'Pepita de ouro que pode ser vendida no PokéMart por ₽ 5.000.', 3),
      item('Reviver Máximo', 'Revive um Pokémon desmaiado com todo o HP.', 5, 'STATUS', 100),
      item('Doce Raro', 'Aumenta o nível de um Pokémon em 1.', 5, 'STATUS', 1),
    ];
    const evolutionStones: Reward[] = [
      item('Pedra do Fogo', 'Pedra de evolução capaz de evoluir algumas espécies.'),
      item('Pedra da Água', 'Pedra de evolução capaz de evoluir algumas espécies.'),
      item('Pedra do Trovão', 'Pedra de evolução capaz de evoluir algumas espécies.'),
      item('Pedra da Folha', 'Pedra de evolução capaz de evoluir algumas espécies.'),
      item('Pedra da Lua', 'Pedra de evolução capaz de evoluir algumas espécies.'),
      item('Pedra do Sol', 'Pedra de evolução capaz de evoluir algumas espécies.'),
      item('Pedra do Brilho', 'Pedra de evolução capaz de evoluir algumas espécies.'),
      item('Pedra da Aurora', 'Pedra de evolução capaz de evoluir algumas espécies.'),
      item('Pedra do Crepúsculo', 'Pedra de evolução capaz de evoluir algumas espécies.'),
    ];
    const rareRewards: Reward[] = [
      item('Exp. Share', 'Quando segurado por um Pokémon, ele recebe metade da experiência ganha pelo Pokémon que participou da batalha.'),
      item('Doce Raro', 'Aumenta o nível de um Pokémon em 1.', 1, 'STATUS', 1),
      item('Doce Raro', 'Aumenta o nível de um Pokémon em 1.', 10, 'STATUS', 1),
      item('Nugget', 'Pepita de ouro que pode ser vendida no PokéMart por ₽ 5.000.', 10),
    ];
    const megaSpecies = [
      'Sceptile', 'Blaziken', 'Swampert', 'Gardevoir', 'Sableye', 'Mawile', 'Aggron', 'Medicham',
      'Manectric', 'Sharpedo', 'Camerupt', 'Altaria', 'Banette', 'Absol', 'Glalie', 'Salamence',
      'Metagross', 'Latias', 'Latios', 'Lucario', 'Gengar', 'Garchomp', 'Tyranitar',
    ];
    const tmMoves = ['Flamethrower', 'Surf', 'Earthquake', 'Psychic', 'Thunderbolt', 'Protect'];

    return withTransaction(async (tx) => {
      const boxItem = await tx.queryOne<InventoryItem>(
        `SELECT id, trainer_id, name, category, effect_value, quantity, description
         FROM inventory_items WHERE id = ? AND trainer_id = ?`,
        [itemId, trainerId],
      );
      if (!boxItem || !['Box Normal', 'Box Rara', 'Box Épica'].includes(boxItem.name)) {
        throw new Error('Este item não é uma Box que possa ser aberta.');
      }
      if (boxItem.quantity <= 0) throw new Error(`Você não possui mais ${boxItem.name}.`);

      const pick = <T,>(values: T[]) => values[Math.floor(Math.random() * values.length)];
      let reward: Reward | undefined;
      if (boxItem.name === 'Box Normal') reward = pick(normalRewards);
      else if (boxItem.name === 'Box Rara') {
        const outcome = Math.floor(Math.random() * 5);
        reward = outcome === 4 ? pick(evolutionStones) : rareRewards[outcome];
      } else {
        const outcome = Math.floor(Math.random() * 6);
        if (outcome === 0) reward = item('Mega Pedra-Chave', 'Chave especial para habilitar Mega Evoluções no futuro.');
        else if (outcome === 1) reward = item(`Mega Pedra de ${pick(megaSpecies)}`, 'Mega Pedra aleatória, reservada para Mega Evoluções futuras.');
        else if (outcome === 2) reward = item('Prêmio em dinheiro', 'Prêmio de ₽ 250.000.', 1, 'STATUS', 0);
        else if (outcome === 3) {
          const move = pick(tmMoves);
          const number = String(tmMoves.indexOf(move) + 1).padStart(2, '0');
          reward = item(`TM${number} - ${move}`, `TM aleatório com o golpe ${move}.`);
        } else if (outcome === 4) reward = item('Cartão de Montaria', 'Cartão de montaria para uso futuro.');
        else reward = item('Amuleto de Agilidade', 'Item segurado que aumenta a Velocidade do Pokémon em batalha.');
        if (outcome === 2 && reward) reward.money = 250_000;
      }
      if (!reward) throw new Error('Não foi possível sortear o conteúdo da Box.');
      const consumed = boxItem.quantity === 1
        ? await tx.execute(
          `DELETE FROM inventory_items WHERE id = ? AND trainer_id = ? AND quantity = 1`,
          [itemId, trainerId],
        )
        : await tx.execute(
          `UPDATE inventory_items SET quantity = quantity - 1, updated_at = CURRENT_TIMESTAMP
           WHERE id = ? AND trainer_id = ? AND quantity > 1`,
          [itemId, trainerId],
        );
      if (consumed.changes !== 1) throw new Error('A Box não está mais disponível na mochila.');
      let money: number | undefined;
      if (reward.money) {
        await tx.execute(
          `UPDATE game_accounts SET money = money + ?, updated_at = CURRENT_TIMESTAMP WHERE trainer_id = ?`,
          [reward.money, trainerId],
        );
        const account = await tx.queryOne<{ money: number }>('SELECT money FROM game_accounts WHERE trainer_id = ?', [trainerId]);
        money = Number(account?.money ?? 0);
      } else {
        await tx.execute(
          `INSERT INTO inventory_items (trainer_id, name, category, effect_value, quantity, description)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(trainer_id, name) DO UPDATE SET
             category = excluded.category,
             effect_value = excluded.effect_value,
             quantity = inventory_items.quantity + excluded.quantity,
             description = excluded.description,
             updated_at = CURRENT_TIMESTAMP`,
          [trainerId, reward.name, reward.category, reward.effectValue, reward.quantity, reward.description],
        );
      }
      return { box: boxItem.name, reward: reward.money ? '₽ 250.000' : reward.name, quantity: reward.quantity, money };
    });
  }

  async sellNuggets(trainerId: number, itemId: number): Promise<{ quantity: number; total: number; money: number }> {
    return withTransaction(async (tx) => {
      const nugget = await tx.queryOne<InventoryItem>(
        `SELECT id, trainer_id, name, category, effect_value, quantity, description
         FROM inventory_items WHERE id = ? AND trainer_id = ?`,
        [itemId, trainerId],
      );
      if (!nugget || nugget.name !== 'Nugget') throw new Error('Nugget não encontrado na sua mochila.');
      if (nugget.quantity <= 0) throw new Error('Você não possui Nuggets para vender.');
      const total = nugget.quantity * 5_000;
      const removed = await tx.execute(
        `DELETE FROM inventory_items WHERE id = ? AND trainer_id = ? AND name = 'Nugget' AND quantity = ?`,
        [itemId, trainerId, nugget.quantity],
      );
      if (removed.changes !== 1) throw new Error('Os Nuggets mudaram; atualize a mochila e tente novamente.');
      const credit = await tx.execute(
        `UPDATE game_accounts SET money = money + ?, updated_at = CURRENT_TIMESTAMP WHERE trainer_id = ?`,
        [total, trainerId],
      );
      if (credit.changes !== 1) throw new Error('Não foi possível adicionar o dinheiro à sua conta.');
      const account = await tx.queryOne<{ money: number }>('SELECT money FROM game_accounts WHERE trainer_id = ?', [trainerId]);
      if (!account) throw new Error('Conta do treinador não encontrada.');
      return { quantity: nugget.quantity, total, money: Number(account.money) };
    });
  }

  async discardQuantityByTrainer(id: number, trainerId: number, quantity: number): Promise<boolean> {
    const deleted = await execute(
      `DELETE FROM inventory_items WHERE id = ? AND trainer_id = ? AND quantity = ?`,
      [id, trainerId, quantity]
    );
    if (deleted.changes > 0) return true;

    const updated = await execute(
      `UPDATE inventory_items
       SET quantity = quantity - ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND trainer_id = ? AND quantity > ?`,
      [quantity, id, trainerId, quantity]
    );
    return updated.changes > 0;
  }

  async purchaseFromShop(input: ShopPurchaseInput): Promise<{ item: InventoryItem; money: number; total: number }> {
    const total = input.price * input.quantity;
    return withTransaction(async (tx) => {
      const debit = await tx.execute(
        `UPDATE game_accounts
         SET money = money - ?, updated_at = CURRENT_TIMESTAMP
         WHERE trainer_id = ? AND money >= ?`,
        [total, input.trainerId, total]
      );
      if (debit.changes !== 1) throw new Error('Saldo insuficiente para essa compra.');

      await tx.execute(
        `INSERT INTO inventory_items (trainer_id, name, category, effect_value, quantity, description)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(trainer_id, name) DO UPDATE SET
           category = excluded.category,
           effect_value = excluded.effect_value,
           quantity = inventory_items.quantity + excluded.quantity,
           description = excluded.description,
           updated_at = CURRENT_TIMESTAMP`,
        [input.trainerId, input.name, input.category, input.effectValue, input.quantity, input.description]
      );

      const [item, account] = await Promise.all([
        tx.queryOne<InventoryItem>(
          `SELECT id, trainer_id, name, category, effect_value, quantity, description
           FROM inventory_items WHERE trainer_id = ? AND name = ?`,
          [input.trainerId, input.name]
        ),
        tx.queryOne<{ money: number }>('SELECT money FROM game_accounts WHERE trainer_id = ?', [input.trainerId]),
      ]);
      if (!item || !account) throw new Error('Não foi possível concluir a compra.');
      return { item, money: Number(account.money), total };
    });
  }
}

export const inventoryRepository = new InventoryRepository();
