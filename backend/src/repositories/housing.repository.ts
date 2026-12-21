import { execute, queryAll, queryOne, withTransaction, type DatabaseTransaction } from '../config/database.js';
import type { InventoryItem, ItemCategory } from '../models/types.js';
import { pokemonRepository } from './pokemon.repository.js';

export const MAX_HOUSE_PRICE = 2_000_000_000;
export const HOUSE_STYLES = ['classic', 'modern', 'garden'] as const;
export const HOUSE_CHEST_CAPACITIES = { 'small-chest': 10, 'large-chest': 30 } as const;
export type HouseStyle = typeof HOUSE_STYLES[number];
type HouseChestKey = keyof typeof HOUSE_CHEST_CAPACITIES;

export type HouseRow = {
  property_id: string;
  owner_trainer_id: number;
  owner_name: string;
  title: string;
  location: string;
  purchase_price: number;
  interior_style: HouseStyle;
  listing_price: number | null;
};

export type HouseListingRow = HouseRow & {
  id: number;
  seller_trainer_id: number;
  seller_name: string;
  price: number;
  created_at: string;
};

export type HouseFurnitureRow = { id: string; property_id: string; item_key: string; grid_x: number | null; grid_y: number | null; breeding_started_at_ms: number | string | null; breeding_completes_at_ms: number | string | null };
export type HouseVisitorRow = { guest_trainer_id: number; trainer_name: string };
export type HouseChestItemRow = { id: number; furniture_id: string; name: string; category: ItemCategory; effect_value: number; quantity: number; description: string | null };
export type HouseBreedingSessionRow = { machine_id: string; property_id: string; parent1_id: number; parent2_id: number; child_species_id: number; child_ivs: string; started_at_ms: number | string; completes_at_ms: number | string };

export class HousingRepository {
  async findStatus(propertyId: string): Promise<HouseRow | null> {
    const row = await queryOne<HouseRow>(
      `SELECT h.property_id, h.owner_trainer_id, a.trainer_name AS owner_name,
              h.title, h.location, h.purchase_price, h.interior_style,
              (SELECT l.price FROM pookpe_house_listings l
               WHERE l.property_id = h.property_id AND l.status = 'OPEN' LIMIT 1) AS listing_price
       FROM trainer_houses h JOIN game_accounts a ON a.trainer_id = h.owner_trainer_id
       WHERE h.property_id = ?`,
      [propertyId]
    );
    return row ? mapHouse(row) : null;
  }

  async listOwned(trainerId: number): Promise<HouseRow[]> {
    const rows = await queryAll<HouseRow>(
      `SELECT h.property_id, h.owner_trainer_id, a.trainer_name AS owner_name,
              h.title, h.location, h.purchase_price, h.interior_style,
              (SELECT l.price FROM pookpe_house_listings l
               WHERE l.property_id = h.property_id AND l.status = 'OPEN' LIMIT 1) AS listing_price
       FROM trainer_houses h JOIN game_accounts a ON a.trainer_id = h.owner_trainer_id
       WHERE h.owner_trainer_id = ? ORDER BY h.created_at, h.property_id`,
      [trainerId]
    );
    return rows.map(mapHouse);
  }

  async buyAvailable(input: { trainerId: number; propertyId: string; title: string; location: string; price: number }) {
    await withTransaction(async (tx) => {
      const existing = await tx.queryOne<{ property_id: string }>(
        'SELECT property_id FROM trainer_houses WHERE property_id = ?', [input.propertyId]
      );
      if (existing) throw new Error('Esta casa já tem dono. Confira os anúncios no Pookpe.');
      const debited = await tx.execute(
        `UPDATE game_accounts SET money = money - ?, updated_at = CURRENT_TIMESTAMP
         WHERE trainer_id = ? AND money >= ?`,
        [input.price, input.trainerId, input.price]
      );
      if (debited.changes !== 1) throw new Error('Você não tem dinheiro suficiente para comprar esta casa.');
      await tx.execute(
        `INSERT INTO trainer_houses (property_id, owner_trainer_id, title, location, purchase_price)
         VALUES (?, ?, ?, ?, ?)`,
        [input.propertyId, input.trainerId, input.title, input.location, input.price]
      );
    });
    return this.findStatus(input.propertyId);
  }

  async sellOwned(propertyId: string, trainerId: number, salePrice: number): Promise<{ money: number; chestItemsReturned: number }> {
    return withTransaction(async (tx) => {
      const house = await tx.queryOne<{ property_id: string }>(
        'SELECT property_id FROM trainer_houses WHERE property_id = ? AND owner_trainer_id = ?',
        [propertyId, trainerId],
      );
      if (!house) throw new Error('Você não é o proprietário desta casa.');

      const activeBreeding = await tx.queryOne<{ machine_id: string }>(
        'SELECT machine_id FROM trainer_house_breedings WHERE property_id = ? LIMIT 1', [propertyId],
      );
      if (activeBreeding) throw new Error('Retire o ovo da máquina de breeding antes de vender esta casa.');

      const storedItems = await tx.queryAll<Pick<HouseChestItemRow, 'name' | 'category' | 'effect_value' | 'quantity' | 'description'>>(
        `SELECT i.name, i.category, i.effect_value, i.quantity, i.description
         FROM trainer_house_chest_items i
         JOIN trainer_house_furniture f ON f.id = i.furniture_id
         WHERE f.property_id = ?`,
        [propertyId],
      );
      for (const item of storedItems) {
        await tx.execute(
          `INSERT INTO inventory_items (trainer_id, name, category, effect_value, quantity, description)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(trainer_id, name) DO UPDATE SET
             category = excluded.category,
             effect_value = excluded.effect_value,
             quantity = inventory_items.quantity + excluded.quantity,
             description = excluded.description,
             updated_at = CURRENT_TIMESTAMP`,
          [trainerId, item.name, item.category, item.effect_value, item.quantity, item.description],
        );
      }

      const credited = await tx.execute(
        `UPDATE game_accounts SET money = money + ?, updated_at = CURRENT_TIMESTAMP
         WHERE trainer_id = ?`,
        [salePrice, trainerId],
      );
      if (credited.changes !== 1) throw new Error('Não foi possível creditar o valor da venda.');

      // Removing the owned property also closes any listing and removes its
      // furnishings and visitor access through the existing foreign keys.
      const removed = await tx.execute(
        'DELETE FROM trainer_houses WHERE property_id = ? AND owner_trainer_id = ?',
        [propertyId, trainerId],
      );
      if (removed.changes !== 1) throw new Error('A propriedade mudou. Atualize suas casas e tente novamente.');

      const account = await tx.queryOne<{ money: number }>(
        'SELECT money FROM game_accounts WHERE trainer_id = ?', [trainerId],
      );
      if (!account) throw new Error('Não foi possível consultar o saldo atualizado.');
      return {
        money: Number(account.money),
        chestItemsReturned: storedItems.reduce((total, item) => total + Number(item.quantity), 0),
      };
    });
  }

  async updateInterior(propertyId: string, trainerId: number, style: HouseStyle): Promise<void> {
    const updated = await execute(
      `UPDATE trainer_houses SET interior_style = ?, updated_at = CURRENT_TIMESTAMP
       WHERE property_id = ? AND owner_trainer_id = ?`,
      [style, propertyId, trainerId]
    );
    if (updated.changes !== 1) throw new Error('Só o dono pode alterar esta casa.');
  }

  async rename(propertyId: string, trainerId: number, title: string) {
    const result = await execute('UPDATE trainer_houses SET title = ?, updated_at = CURRENT_TIMESTAMP WHERE property_id = ? AND owner_trainer_id = ?', [title, propertyId, trainerId]);
    if (result.changes !== 1) throw new Error('Só o dono pode renomear esta casa.');
  }

  async getFurniture(propertyId: string, trainerId: number): Promise<HouseFurnitureRow[]> {
    const house = await queryOne<{ property_id: string }>('SELECT h.property_id FROM trainer_houses h WHERE h.property_id = ? AND (h.owner_trainer_id = ? OR EXISTS (SELECT 1 FROM trainer_house_visitors v WHERE v.property_id = h.property_id AND v.guest_trainer_id = ?))', [propertyId, trainerId, trainerId]);
    if (!house) throw new Error('Casa não encontrada ou sem permissão.');
    return queryAll<HouseFurnitureRow>(
      `SELECT f.id, f.property_id, f.item_key, f.grid_x, f.grid_y,
              b.started_at_ms AS breeding_started_at_ms, b.completes_at_ms AS breeding_completes_at_ms
       FROM trainer_house_furniture f LEFT JOIN trainer_house_breedings b ON b.machine_id = f.id
       WHERE f.property_id = ? ORDER BY f.created_at, f.id`, [propertyId]
    );
  }

  async getBreedingStatus(propertyId: string, furnitureId: string, trainerId: number) {
    const machine = await queryOne<{ id: string }>(
      `SELECT f.id FROM trainer_house_furniture f JOIN trainer_houses h ON h.property_id = f.property_id
       WHERE f.id = ? AND f.property_id = ? AND f.item_key = 'breeding-machine'
         AND f.grid_x IS NOT NULL AND f.grid_y IS NOT NULL AND h.owner_trainer_id = ?`,
      [furnitureId, propertyId, trainerId],
    );
    if (!machine) throw new Error('Máquina de breeding não encontrada, não colocada ou sem permissão.');
    return queryOne<HouseBreedingSessionRow>(
      'SELECT machine_id, property_id, parent1_id, parent2_id, child_species_id, child_ivs, started_at_ms, completes_at_ms FROM trainer_house_breedings WHERE machine_id = ?',
      [furnitureId],
    );
  }

  async startBreeding(propertyId: string, furnitureId: string, trainerId: number, parent1Id: number, parent2Id: number) {
    await withTransaction(async (tx) => {
      const machine = await tx.queryOne<{ id: string }>(
        `SELECT f.id FROM trainer_house_furniture f JOIN trainer_houses h ON h.property_id = f.property_id
         WHERE f.id = ? AND f.property_id = ? AND f.item_key = 'breeding-machine'
           AND f.grid_x IS NOT NULL AND f.grid_y IS NOT NULL AND h.owner_trainer_id = ?`,
        [furnitureId, propertyId, trainerId],
      );
      if (!machine) throw new Error('Máquina de breeding não encontrada, não colocada ou sem permissão.');
      if (parent1Id === parent2Id) throw new Error('Escolha dois Pokémon diferentes.');
      const existing = await tx.queryOne<{ machine_id: string }>('SELECT machine_id FROM trainer_house_breedings WHERE machine_id = ?', [furnitureId]);
      if (existing) throw new Error('A máquina já está sendo usada. Retire o ovo antes de começar outro cruzamento.');
      await tx.execute('UPDATE player_pokemons SET updated_at = updated_at WHERE trainer_id = ? AND id IN (?, ?)', [trainerId, parent1Id, parent2Id]);
      const parents = await tx.queryAll<{ id: number; trainer_id: number; gender: string; species_id: number; iv_hp: number; iv_attack: number; iv_defense: number; iv_sp_attack: number; iv_sp_defense: number; iv_speed: number }>(
        `SELECT id, trainer_id, gender, species_id, iv_hp, iv_attack, iv_defense, iv_sp_attack, iv_sp_defense, iv_speed
         FROM player_pokemons WHERE trainer_id = ? AND id IN (?, ?)`,
        [trainerId, parent1Id, parent2Id],
      );
      if (parents.length !== 2) throw new Error('Os dois Pokémon precisam pertencer a você.');
      const mother = parents.find((parent) => parent.gender === 'F');
      const father = parents.find((parent) => parent.gender === 'M');
      if (!mother || !father) throw new Error('O cruzamento precisa de um Pokémon macho e um fêmea. Pokémon sem gênero não podem cruzar.');
      const lockedParent = await tx.queryOne<{ machine_id: string }>(
        `SELECT machine_id FROM trainer_house_breedings WHERE parent1_id IN (?, ?) OR parent2_id IN (?, ?) LIMIT 1`,
        [parent1Id, parent2Id, parent1Id, parent2Id],
      );
      if (lockedParent) throw new Error('Um dos Pokémon já está participando de outro cruzamento.');

      const keys = ['hp', 'attack', 'defense', 'sp_attack', 'sp_defense', 'speed'] as const;
      const shuffled = [...keys];
      for (let index = shuffled.length - 1; index > 0; index--) {
        const swapIndex = Math.floor(Math.random() * (index + 1));
        [shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]];
      }
      const inherit = shuffled.slice(0, 3);
      const childIvs = Object.fromEntries(keys.map((key) => {
        const inherited = inherit.includes(key);
        const parent = Math.random() < 0.5 ? father : mother;
        return [`iv_${key}`, inherited ? parent[`iv_${key}` as keyof typeof parent] as number : Math.floor(Math.random() * 32)];
      }));
      const now = Date.now();
      await tx.execute(
        `INSERT INTO trainer_house_breedings (machine_id, property_id, parent1_id, parent2_id, child_species_id, child_ivs, started_at_ms, completes_at_ms)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [furnitureId, propertyId, father.id, mother.id, mother.species_id, JSON.stringify(childIvs), now, now + 60_000],
      );
    });
    return this.getBreedingStatus(propertyId, furnitureId, trainerId);
  }

  async collectBreeding(propertyId: string, furnitureId: string, trainerId: number) {
    return withTransaction(async (tx) => {
      const machine = await tx.queryOne<{ id: string }>(
        `SELECT f.id FROM trainer_house_furniture f JOIN trainer_houses h ON h.property_id = f.property_id
         WHERE f.id = ? AND f.property_id = ? AND f.item_key = 'breeding-machine'
           AND f.grid_x IS NOT NULL AND f.grid_y IS NOT NULL AND h.owner_trainer_id = ?`,
        [furnitureId, propertyId, trainerId],
      );
      if (!machine) throw new Error('Máquina de breeding não encontrada, não colocada ou sem permissão.');
      const session = await tx.queryOne<HouseBreedingSessionRow>(
        'SELECT machine_id, property_id, parent1_id, parent2_id, child_species_id, child_ivs, started_at_ms, completes_at_ms FROM trainer_house_breedings WHERE machine_id = ?',
        [furnitureId],
      );
      if (!session) throw new Error('Ainda não há um ovo para retirar.');
      if (Date.now() < Number(session.completes_at_ms)) throw new Error('O ovo ainda está chocando. Aguarde chegar a 100%.');

      const team = await tx.queryAll<{ id: number; slot_position: number }>(
        'SELECT id, slot_position FROM player_pokemons WHERE trainer_id = ? AND is_in_box = FALSE ORDER BY slot_position, id', [trainerId]
      );
      const isInBox = team.length >= 6;
      const occupiedTeamSlots = new Set(team.map((member) => Number(member.slot_position)));
      let teamSlot = 1;
      while (occupiedTeamSlots.has(teamSlot) && teamSlot <= 6) teamSlot++;
      let boxNumber = 1, boxPosition = 1;
      if (isInBox) {
        const stored = await tx.queryAll<{ box_number: number; box_position: number }>(
          'SELECT box_number, box_position FROM player_pokemons WHERE trainer_id = ? AND is_in_box = TRUE ORDER BY box_number, box_position', [trainerId]
        );
        const occupied = new Set(stored.map((item) => `${item.box_number}:${item.box_position}`));
        boxNumber = 1;
        while (occupied.has(`${boxNumber}:${boxPosition}`)) {
          boxPosition++;
          if (boxPosition > 30) { boxNumber++; boxPosition = 1; }
        }
      }
      const ivs = JSON.parse(session.child_ivs) as Record<string, number>;
      const babyLevel = 5;
      const baseExp = babyLevel ** 3;
      const child = await pokemonRepository.createInTransaction(tx, {
        trainer_id: trainerId,
        species_id: session.child_species_id,
        nickname: '',
        level: babyLevel,
        exp: baseExp,
        gender: Math.random() < 0.5 ? 'M' : 'F',
        current_hp: 1, max_hp: 1, attack: 1, defense: 1, sp_attack: 1, sp_defense: 1, speed: 1,
        ...ivs,
        ev_hp: 0, ev_attack: 0, ev_defense: 0, ev_sp_attack: 0, ev_sp_defense: 0, ev_speed: 0,
        is_active: false,
        slot_position: isInBox ? 1 : Math.max(1, Math.min(6, teamSlot)),
        is_in_box: isInBox,
        box_number: boxNumber,
        box_position: boxPosition,
      });
      await tx.execute('DELETE FROM trainer_house_breedings WHERE machine_id = ?', [furnitureId]);
      return { pokemon: child, stored: isInBox };
    });
  }

  async assertPlacedHealingMachine(propertyId: string, furnitureId: string, trainerId: number): Promise<void> {
    const machine = await queryOne<{ id: string }>(
      `SELECT f.id FROM trainer_house_furniture f
       JOIN trainer_houses h ON h.property_id = f.property_id
       WHERE f.id = ? AND f.property_id = ? AND h.owner_trainer_id = ?
         AND f.item_key = 'healing-machine' AND f.grid_x IS NOT NULL AND f.grid_y IS NOT NULL`,
      [furnitureId, propertyId, trainerId],
    );
    if (!machine) throw new Error('Máquina de cura não encontrada ou ainda não colocada nesta casa.');
  }

  private async assertChestOwner(tx: DatabaseTransaction, propertyId: string, furnitureId: string, trainerId: number): Promise<{ id: string; item_key: HouseChestKey }> {
    const chest = await tx.queryOne<{ id: string; item_key: HouseChestKey }>(
      `SELECT f.id, f.item_key FROM trainer_house_furniture f
       JOIN trainer_houses h ON h.property_id = f.property_id
       WHERE f.id = ? AND f.property_id = ? AND h.owner_trainer_id = ?
         AND f.item_key IN ('small-chest', 'large-chest')`,
      [furnitureId, propertyId, trainerId]
    );
    if (!chest) throw new Error('Baú não encontrado nesta casa ou você não tem permissão.');
    return chest;
  }

  async chestContents(propertyId: string, furnitureId: string, trainerId: number): Promise<{ items: HouseChestItemRow[]; inventory: InventoryItem[]; capacity: number }> {
    const chest = await queryOne<{ id: string; item_key: HouseChestKey }>(
      `SELECT f.id, f.item_key FROM trainer_house_furniture f
       JOIN trainer_houses h ON h.property_id = f.property_id
       WHERE f.id = ? AND f.property_id = ? AND h.owner_trainer_id = ?
         AND f.item_key IN ('small-chest', 'large-chest')`,
      [furnitureId, propertyId, trainerId]
    );
    if (!chest) throw new Error('Baú não encontrado nesta casa ou você não tem permissão.');
    const [items, inventory] = await Promise.all([
      queryAll<HouseChestItemRow>(
        'SELECT id, furniture_id, name, category, effect_value, quantity, description FROM trainer_house_chest_items WHERE furniture_id = ? ORDER BY name',
        [furnitureId]
      ),
      queryAll<InventoryItem>(
        'SELECT id, trainer_id, name, category, effect_value, quantity, description FROM inventory_items WHERE trainer_id = ? AND quantity > 0 ORDER BY name',
        [trainerId]
      ),
    ]);
    return { items, inventory, capacity: HOUSE_CHEST_CAPACITIES[chest.item_key] };
  }

  async depositChestItem(propertyId: string, furnitureId: string, trainerId: number, inventoryItemId: number, quantity: number) {
    await withTransaction(async (tx) => {
      const chest = await this.assertChestOwner(tx, propertyId, furnitureId, trainerId);
      const item = await tx.queryOne<InventoryItem>(
        'SELECT id, trainer_id, name, category, effect_value, quantity, description FROM inventory_items WHERE id = ? AND trainer_id = ?',
        [inventoryItemId, trainerId]
      );
      if (!item || item.quantity < quantity) throw new Error('Esse item ou quantidade não está mais disponível na mochila.');
      const stored = await tx.queryOne<{ quantity: number }>(
        'SELECT COALESCE(SUM(quantity), 0) AS quantity FROM trainer_house_chest_items WHERE furniture_id = ?',
        [furnitureId]
      );
      const storedQuantity = Number(stored?.quantity ?? 0);
      const capacity = HOUSE_CHEST_CAPACITIES[chest.item_key];
      if (storedQuantity + quantity > capacity) {
        const available = Math.max(0, capacity - storedQuantity);
        throw new Error(available === 0
          ? `O baú está cheio (${capacity} itens).`
          : `Há espaço para apenas ${available} item(ns); o limite deste baú é ${capacity}.`);
      }
      const removed = await tx.execute(
        'UPDATE inventory_items SET quantity = quantity - ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND trainer_id = ? AND quantity >= ?',
        [quantity, inventoryItemId, trainerId, quantity]
      );
      if (removed.changes !== 1) throw new Error('O item mudou na mochila. Atualize e tente novamente.');
      await tx.execute('DELETE FROM inventory_items WHERE id = ? AND trainer_id = ? AND quantity <= 0', [inventoryItemId, trainerId]);
      await tx.execute(
        `INSERT INTO trainer_house_chest_items (furniture_id, name, category, effect_value, quantity, description)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(furniture_id, name) DO UPDATE SET
           quantity = trainer_house_chest_items.quantity + excluded.quantity,
           category = excluded.category,
           effect_value = excluded.effect_value,
           description = excluded.description,
           updated_at = CURRENT_TIMESTAMP`,
        [furnitureId, item.name, item.category, item.effect_value, quantity, item.description]
      );
    });
    return this.chestContents(propertyId, furnitureId, trainerId);
  }

  async withdrawChestItem(propertyId: string, furnitureId: string, trainerId: number, chestItemId: number, quantity: number) {
    await withTransaction(async (tx) => {
      await this.assertChestOwner(tx, propertyId, furnitureId, trainerId);
      const item = await tx.queryOne<HouseChestItemRow>(
        'SELECT id, furniture_id, name, category, effect_value, quantity, description FROM trainer_house_chest_items WHERE id = ? AND furniture_id = ?',
        [chestItemId, furnitureId]
      );
      if (!item || item.quantity < quantity) throw new Error('Esse item ou quantidade não está mais disponível no baú.');
      const removed = await tx.execute(
        'UPDATE trainer_house_chest_items SET quantity = quantity - ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND furniture_id = ? AND quantity >= ?',
        [quantity, chestItemId, furnitureId, quantity]
      );
      if (removed.changes !== 1) throw new Error('O baú mudou. Atualize e tente novamente.');
      await tx.execute('DELETE FROM trainer_house_chest_items WHERE id = ? AND quantity <= 0', [chestItemId]);
      await tx.execute(
        `INSERT INTO inventory_items (trainer_id, name, category, effect_value, quantity, description)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(trainer_id, name) DO UPDATE SET
           quantity = inventory_items.quantity + excluded.quantity,
           category = excluded.category,
           effect_value = excluded.effect_value,
           description = excluded.description,
           updated_at = CURRENT_TIMESTAMP`,
        [trainerId, item.name, item.category, item.effect_value, quantity, item.description]
      );
    });
    return this.chestContents(propertyId, furnitureId, trainerId);
  }

  async buyFurniture(input: { id: string; propertyId: string; trainerId: number; itemKey: string; price: number }) {
    await withTransaction(async (tx) => {
      const house = await tx.queryOne<{ property_id: string }>('SELECT property_id FROM trainer_houses WHERE property_id = ? AND owner_trainer_id = ?', [input.propertyId, input.trainerId]);
      if (!house) throw new Error('Só o dono pode comprar móveis para esta casa.');
      if (input.itemKey === 'poke-pc' || input.itemKey === 'healing-machine' || input.itemKey === 'breeding-machine') {
        const existing = await tx.queryOne<{ id: string }>('SELECT id FROM trainer_house_furniture WHERE property_id = ? AND item_key = ?', [input.propertyId, input.itemKey]);
        if (existing) throw new Error(input.itemKey === 'poke-pc' ? 'Esta casa já tem um PC Pokémon.' : input.itemKey === 'healing-machine' ? 'Esta casa já tem uma máquina de cura.' : 'Esta casa já tem uma máquina de breeding.');
      }
      const debited = await tx.execute('UPDATE game_accounts SET money = money - ?, updated_at = CURRENT_TIMESTAMP WHERE trainer_id = ? AND money >= ?', [input.price, input.trainerId, input.price]);
      if (debited.changes !== 1) throw new Error('Saldo insuficiente para esta compra.');
      await tx.execute('INSERT INTO trainer_house_furniture (id, property_id, item_key) VALUES (?, ?, ?)', [input.id, input.propertyId, input.itemKey]);
    });
  }

  async placeFurniture(input: { id: string; propertyId: string; trainerId: number; x: number; y: number }) {
    await withTransaction(async (tx) => {
      const row = await tx.queryOne<{ id: string; item_key: string }>(
        'SELECT f.id, f.item_key FROM trainer_house_furniture f JOIN trainer_houses h ON h.property_id = f.property_id WHERE f.id = ? AND f.property_id = ? AND h.owner_trainer_id = ?',
        [input.id, input.propertyId, input.trainerId],
      );
      if (!row) throw new Error('Móvel não encontrado nesta casa.');

      const width = row.item_key === 'poke-pc' ? 2 : 1;
      if (!Number.isInteger(input.x) || input.x < 1 || input.x + width - 1 > 10
        || !Number.isInteger(input.y) || input.y < 1 || input.y > 8) {
        throw new Error(row.item_key === 'poke-pc'
          ? 'O PC ocupa dois quadrados lado a lado. Escolha uma posição que caiba no cômodo.'
          : 'Escolha uma posição válida no cômodo.');
      }
      if (input.y >= 7 && input.x <= 6 && input.x + width > 6) {
        throw new Error('Essa posição bloquearia a porta da casa.');
      }

      const occupied = await tx.queryOne<{ id: string }>(
        `SELECT id FROM trainer_house_furniture
         WHERE property_id = ? AND id <> ? AND grid_y = ?
           AND ? < grid_x + CASE WHEN item_key = 'poke-pc' THEN 2 ELSE 1 END
           AND grid_x < ?
         LIMIT 1`,
        [input.propertyId, input.id, input.y, input.x, input.x + width],
      );
      if (occupied) throw new Error('Esse espaço já está ocupado por outro móvel.');

      const updated = await tx.execute('UPDATE trainer_house_furniture SET grid_x = ?, grid_y = ? WHERE id = ?', [input.x, input.y, input.id]);
      if (updated.changes !== 1) throw new Error('Não foi possível posicionar o móvel.');
    });
  }

  async visitors(propertyId: string, trainerId: number): Promise<HouseVisitorRow[]> {
    const house = await queryOne<{ property_id: string }>('SELECT property_id FROM trainer_houses WHERE property_id = ? AND owner_trainer_id = ?', [propertyId, trainerId]);
    if (!house) throw new Error('Casa não encontrada ou sem permissão.');
    return queryAll<HouseVisitorRow>('SELECT v.guest_trainer_id, a.trainer_name FROM trainer_house_visitors v JOIN game_accounts a ON a.trainer_id = v.guest_trainer_id WHERE v.property_id = ? ORDER BY a.trainer_name', [propertyId]);
  }

  async addVisitor(propertyId: string, trainerId: number, guestId: number) {
    const house = await queryOne<{ property_id: string }>('SELECT property_id FROM trainer_houses WHERE property_id = ? AND owner_trainer_id = ?', [propertyId, trainerId]);
    if (!house) throw new Error('Só o dono pode gerenciar os visitantes.');
    const guest = await queryOne<{ trainer_id: number }>('SELECT trainer_id FROM game_accounts WHERE trainer_id = ?', [guestId]);
    if (!guest || guestId === trainerId) throw new Error('Escolha o ID de outro treinador válido.');
    await execute('INSERT INTO trainer_house_visitors (property_id, guest_trainer_id) VALUES (?, ?) ON CONFLICT(property_id, guest_trainer_id) DO NOTHING', [propertyId, guestId]);
  }

  async removeVisitor(propertyId: string, trainerId: number, guestId: number) {
    const house = await queryOne<{ property_id: string }>('SELECT property_id FROM trainer_houses WHERE property_id = ? AND owner_trainer_id = ?', [propertyId, trainerId]);
    if (!house) throw new Error('Só o dono pode gerenciar os visitantes.');
    await execute('DELETE FROM trainer_house_visitors WHERE property_id = ? AND guest_trainer_id = ?', [propertyId, guestId]);
  }

  async canVisit(propertyId: string, trainerId: number) {
    const result = await queryOne<{ allowed: number }>('SELECT CASE WHEN h.owner_trainer_id = ? OR EXISTS (SELECT 1 FROM trainer_house_visitors v WHERE v.property_id = h.property_id AND v.guest_trainer_id = ?) THEN 1 ELSE 0 END AS allowed FROM trainer_houses h WHERE h.property_id = ?', [trainerId, trainerId, propertyId]);
    return Number(result?.allowed ?? 0) === 1;
  }

  async listOpenListings(trainerId: number): Promise<HouseListingRow[]> {
    const rows = await queryAll<HouseListingRow>(
      `SELECT l.id, l.property_id, l.seller_trainer_id, seller.trainer_name AS seller_name,
              l.price, l.created_at, h.owner_trainer_id, owner.trainer_name AS owner_name,
              h.title, h.location, h.purchase_price, h.interior_style, l.price AS listing_price
       FROM pookpe_house_listings l
       JOIN trainer_houses h ON h.property_id = l.property_id
       JOIN game_accounts seller ON seller.trainer_id = l.seller_trainer_id
       JOIN game_accounts owner ON owner.trainer_id = h.owner_trainer_id
       WHERE l.status = 'OPEN' AND l.seller_trainer_id <> ?
       ORDER BY l.id DESC LIMIT 80`,
      [trainerId]
    );
    return rows.map(mapHouseListing);
  }

  async listMine(trainerId: number): Promise<HouseListingRow[]> {
    const rows = await queryAll<HouseListingRow>(
      `SELECT l.id, l.property_id, l.seller_trainer_id, seller.trainer_name AS seller_name,
              l.price, l.created_at, h.owner_trainer_id, owner.trainer_name AS owner_name,
              h.title, h.location, h.purchase_price, h.interior_style, l.price AS listing_price
       FROM pookpe_house_listings l
       JOIN trainer_houses h ON h.property_id = l.property_id
       JOIN game_accounts seller ON seller.trainer_id = l.seller_trainer_id
       JOIN game_accounts owner ON owner.trainer_id = h.owner_trainer_id
       WHERE l.status = 'OPEN' AND l.seller_trainer_id = ?
       ORDER BY l.id DESC LIMIT 80`,
      [trainerId]
    );
    return rows.map(mapHouseListing);
  }

  async createListing(propertyId: string, sellerTrainerId: number, price: number): Promise<number> {
    return withTransaction(async (tx) => {
      const house = await tx.queryOne<{ property_id: string; owner_trainer_id: number }>(
        'SELECT property_id, owner_trainer_id FROM trainer_houses WHERE property_id = ?', [propertyId]
      );
      if (!house || Number(house.owner_trainer_id) !== sellerTrainerId) throw new Error('Você não é dono desta casa.');
      const result = await tx.execute(
        `INSERT INTO pookpe_house_listings (property_id, seller_trainer_id, price)
         VALUES (?, ?, ?)`,
        [propertyId, sellerTrainerId, price]
      );
      return result.insertId;
    });
  }

  async buyListing(listingId: number, buyerTrainerId: number) {
    return withTransaction(async (tx) => {
      const listing = await tx.queryOne<{
        id: number; property_id: string; seller_trainer_id: number; owner_trainer_id: number;
        price: number; status: 'OPEN' | 'SOLD' | 'CANCELLED';
      }>(
        `SELECT l.id, l.property_id, l.seller_trainer_id, h.owner_trainer_id, l.price, l.status
         FROM pookpe_house_listings l JOIN trainer_houses h ON h.property_id = l.property_id
         WHERE l.id = ?`,
        [listingId]
      );
      if (!listing || listing.status !== 'OPEN') throw new Error('Este anúncio não está mais disponível.');
      if (Number(listing.seller_trainer_id) === buyerTrainerId) throw new Error('Você não pode comprar sua própria casa.');
      if (Number(listing.owner_trainer_id) !== Number(listing.seller_trainer_id)) throw new Error('O proprietário desta casa mudou. Atualize os anúncios.');
      const claimed = await tx.execute(
        `UPDATE pookpe_house_listings SET status = 'SOLD', updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND status = 'OPEN'`, [listingId]
      );
      if (claimed.changes !== 1) throw new Error('Outro treinador comprou esta casa primeiro.');
      const transferred = await tx.execute(
        `UPDATE game_accounts
         SET money = CASE WHEN trainer_id = ? THEN money - ? WHEN trainer_id = ? THEN money + ? ELSE money END,
             updated_at = CURRENT_TIMESTAMP
         WHERE trainer_id IN (?, ?)
           AND EXISTS (SELECT 1 FROM game_accounts buyer WHERE buyer.trainer_id = ? AND buyer.money >= ?)
           AND EXISTS (SELECT 1 FROM game_accounts seller WHERE seller.trainer_id = ? AND seller.money <= ?)`,
        [buyerTrainerId, listing.price, listing.seller_trainer_id, listing.price,
          buyerTrainerId, listing.seller_trainer_id, buyerTrainerId, listing.price,
          listing.seller_trainer_id, MAX_HOUSE_PRICE - Number(listing.price)]
      );
      if (transferred.changes !== 2) throw new Error('Saldo insuficiente ou o vendedor atingiu o limite de dinheiro.');
      const moved = await tx.execute(
        `UPDATE trainer_houses SET owner_trainer_id = ?, purchase_price = ?, updated_at = CURRENT_TIMESTAMP
         WHERE property_id = ? AND owner_trainer_id = ?`,
        [buyerTrainerId, listing.price, listing.property_id, listing.seller_trainer_id]
      );
      if (moved.changes !== 1) throw new Error('O proprietário da casa mudou durante a compra.');
      await tx.execute('DELETE FROM trainer_house_visitors WHERE property_id = ?', [listing.property_id]);
      return { listingId, propertyId: listing.property_id, price: Number(listing.price) };
    });
  }

  async cancelListing(listingId: number, trainerId: number): Promise<void> {
    const result = await execute(
      `UPDATE pookpe_house_listings SET status = 'CANCELLED', updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND seller_trainer_id = ? AND status = 'OPEN'`,
      [listingId, trainerId]
    );
    if (result.changes !== 1) throw new Error('Este anúncio não pode mais ser retirado.');
  }
}

function mapHouse(row: HouseRow): HouseRow {
  return {
    ...row,
    owner_trainer_id: Number(row.owner_trainer_id),
    purchase_price: Number(row.purchase_price),
    listing_price: row.listing_price === null ? null : Number(row.listing_price),
  };
}

function mapHouseListing(row: HouseListingRow): HouseListingRow {
  return {
    ...mapHouse(row),
    id: Number(row.id),
    seller_trainer_id: Number(row.seller_trainer_id),
    seller_name: row.seller_name || 'Treinador',
    price: Number(row.price),
    created_at: row.created_at,
  };
}

export const housingRepository = new HousingRepository();
