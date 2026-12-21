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
