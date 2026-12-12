import { execute, queryAll, queryOne } from '../config/database.js';
import { InventoryItem, ItemCategory } from '../models/types.js';

export interface UpsertItemInput {
  trainer_id: number;
  name: string;
  category: ItemCategory;
  effect_value: number;
  quantity: number;
  description: string | null;
}

export class InventoryRepository {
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
}

export const inventoryRepository = new InventoryRepository();
