import { DatabaseTransaction, queryAll, withTransaction } from '../config/database.js';

export const MAX_MARKET_MONEY = 2_000_000_000;
const MARKET_ESCROW_TRAINER_ID = -1;

export type PookpeKind = 'ITEM' | 'TM' | 'HM' | 'POKEMON';

export type PookpeListingRow = {
  id: number;
  seller_trainer_id: number;
  seller_name: string;
  kind: PookpeKind;
  item_name: string | null;
  item_category: string | null;
  item_effect_value: number | null;
  item_description: string | null;
  quantity: number;
  pokemon_id: number | null;
  price: number;
  created_at: string;
  pokemon_name: string | null;
  pokemon_level: number | null;
  pokemon_gender: string | null;
  pokemon_hp: number | null;
  pokemon_max_hp: number | null;
  pokemon_sprite: string | null;
  pokemon_pokedex_number: number | null;
};

export type CreatePookpeListingInput = {
  sellerTrainerId: number;
  price: number;
  itemId?: number;
  pokemonId?: number;
  quantity?: number;
};

export class PookpeRepository {
  async listOpen(trainerId: number, kind?: PookpeKind): Promise<PookpeListingRow[]> {
    const params: Array<string | number> = [trainerId];
    const kindClause = kind ? ' AND l.kind = ?' : '';
    if (kind) params.push(kind);
    const rows = await queryAll<PookpeListingRow>(
      `SELECT l.id, l.seller_trainer_id, a.trainer_name AS seller_name, l.kind,
              l.item_name, l.item_category, l.item_effect_value, l.item_description,
              l.quantity, l.pokemon_id, l.price, l.created_at,
              p.nickname AS pokemon_name, p.level AS pokemon_level, p.gender AS pokemon_gender,
              p.current_hp AS pokemon_hp, p.max_hp AS pokemon_max_hp,
              s.sprite_icon_url AS pokemon_sprite, s.pokedex_number AS pokemon_pokedex_number
       FROM pokepe_listings l
       JOIN game_accounts a ON a.trainer_id = l.seller_trainer_id
       LEFT JOIN player_pokemons p ON p.id = l.pokemon_id
       LEFT JOIN pokemon_species s ON s.id = p.species_id
       WHERE l.status = 'OPEN' AND l.seller_trainer_id <> ?${kindClause}
       ORDER BY l.id DESC LIMIT 80`,
      params
    );
    return rows.map(mapListingRow);
  }

  async listMine(trainerId: number): Promise<PookpeListingRow[]> {
    const rows = await queryAll<PookpeListingRow>(
      `SELECT l.id, l.seller_trainer_id, a.trainer_name AS seller_name, l.kind,
              l.item_name, l.item_category, l.item_effect_value, l.item_description,
              l.quantity, l.pokemon_id, l.price, l.created_at,
              p.nickname AS pokemon_name, p.level AS pokemon_level, p.gender AS pokemon_gender,
              p.current_hp AS pokemon_hp, p.max_hp AS pokemon_max_hp,
              s.sprite_icon_url AS pokemon_sprite, s.pokedex_number AS pokemon_pokedex_number
       FROM pokepe_listings l
       JOIN game_accounts a ON a.trainer_id = l.seller_trainer_id
       LEFT JOIN player_pokemons p ON p.id = l.pokemon_id
       LEFT JOIN pokemon_species s ON s.id = p.species_id
       WHERE l.status = 'OPEN' AND l.seller_trainer_id = ?
       ORDER BY l.id DESC LIMIT 80`,
      [trainerId]
    );
    return rows.map(mapListingRow);
  }

  async createListing(input: CreatePookpeListingInput): Promise<number> {
    return withTransaction(async (tx) => {
      if (input.itemId) return this.createItemListing(tx, input);
      if (input.pokemonId) return this.createPokemonListing(tx, input);
      throw new Error('Escolha um item ou Pokémon para anunciar.');
    });
  }

  private async createItemListing(tx: DatabaseTransaction, input: CreatePookpeListingInput): Promise<number> {
    const quantity = input.quantity ?? 1;
    const item = await tx.queryOne<{
      id: number; trainer_id: number; name: string; category: string; effect_value: number; quantity: number; description: string | null;
    }>(
      `SELECT id, trainer_id, name, category, effect_value, quantity, description
       FROM inventory_items WHERE id = ? AND trainer_id = ?`,
      [input.itemId!, input.sellerTrainerId]
    );
    if (!item || Number(item.quantity) < quantity) throw new Error('Você não tem essa quantidade desse item.');
    const kind = getMarketKind(item.name, item.category);
    const reserved = await tx.execute(
      `UPDATE inventory_items SET quantity = quantity - ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND trainer_id = ? AND quantity >= ?`,
      [quantity, item.id, input.sellerTrainerId, quantity]
    );
    if (reserved.changes !== 1) throw new Error('O estoque desse item mudou. Atualize e tente novamente.');
    await tx.execute('DELETE FROM inventory_items WHERE id = ? AND quantity <= 0', [item.id]);
    const result = await tx.execute(
      `INSERT INTO pokepe_listings (
         seller_trainer_id, kind, item_name, item_category, item_effect_value,
         item_description, quantity, price
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [input.sellerTrainerId, kind, item.name, item.category, item.effect_value, item.description, quantity, input.price]
    );
    return result.insertId;
  }

  private async createPokemonListing(tx: DatabaseTransaction, input: CreatePookpeListingInput): Promise<number> {
    const battle = await tx.queryOne<{ id: number }>(
      `SELECT id FROM battles WHERE player_trainer_id = ? AND status = 'ONGOING' LIMIT 1`,
      [input.sellerTrainerId]
    );
    if (battle) throw new Error('Termine a batalha antes de anunciar um Pokémon.');
    const pokemon = await tx.queryOne<{
      id: number; trainer_id: number; is_active: number | boolean; is_in_box: number | boolean; slot_position: number;
    }>(
      `SELECT id, trainer_id, is_active, is_in_box, slot_position
       FROM player_pokemons WHERE id = ? AND trainer_id = ?`,
      [input.pokemonId!, input.sellerTrainerId]
    );
    if (!pokemon) throw new Error('Esse Pokémon não está mais com você.');
    if (Boolean(pokemon.is_active)) throw new Error('Troque o Pokémon ativo antes de anunciá-lo.');
    const reserved = await tx.execute(
      `UPDATE player_pokemons
       SET trainer_id = ?, is_in_box = TRUE, is_active = 0, updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND trainer_id = ? AND is_active = 0`,
      [MARKET_ESCROW_TRAINER_ID, pokemon.id, input.sellerTrainerId]
    );
    if (reserved.changes !== 1) throw new Error('Não foi possível reservar esse Pokémon. Atualize e tente novamente.');
    const wasInBox = pokemon.is_in_box ? 'TRUE' : 'FALSE';
    const result = await tx.execute(
      `INSERT INTO pokepe_listings (
         seller_trainer_id, kind, pokemon_id, pokemon_was_in_box, pokemon_slot_position, price
       ) VALUES (?, 'POKEMON', ?, ${wasInBox}, ?, ?)`,
      [input.sellerTrainerId, pokemon.id, pokemon.slot_position, input.price]
    );
    return result.insertId;
  }

  async buy(listingId: number, buyerTrainerId: number) {
    return withTransaction(async (tx) => {
      const listing = await findListingForUpdate(tx, listingId);
      if (!listing || listing.status !== 'OPEN') throw new Error('Essa oferta não está mais disponível.');
      if (Number(listing.seller_trainer_id) === buyerTrainerId) throw new Error('Você não pode comprar sua própria oferta.');

      const claimed = await tx.execute(
        `UPDATE pokepe_listings SET status = 'SOLD', updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND status = 'OPEN'`,
        [listingId]
      );
      if (claimed.changes !== 1) throw new Error('Outro treinador acabou de comprar essa oferta.');

      if (listing.kind === 'POKEMON') {
        // Serialize party-capacity checks for purchases by the same trainer.
        // Updating their account row acquires a row lock in PostgreSQL and is
        // also safe inside SQLite's BEGIN IMMEDIATE transaction.
        await tx.execute(
          'UPDATE game_accounts SET updated_at = CURRENT_TIMESTAMP WHERE trainer_id = ?',
          [buyerTrainerId]
        );
        const team = await tx.queryAll<{ slot_position: number; is_active: number | boolean }>(
          `SELECT slot_position, is_active
           FROM player_pokemons WHERE trainer_id = ? AND is_in_box = FALSE`,
          [buyerTrainerId]
        );
        const openSlot = findFreeTeamSlot(team);
        if (openSlot === null) throw new Error('Seu time está cheio. Libere um espaço antes de comprar um Pokémon.');
        const moved = await tx.execute(
          `UPDATE player_pokemons
           SET trainer_id = ?, is_in_box = FALSE, is_active = ?,
               slot_position = ?, box_number = 1, box_position = 1, updated_at = CURRENT_TIMESTAMP
           WHERE id = ? AND trainer_id = ?`,
          [buyerTrainerId, team.some((pokemon) => Boolean(pokemon.is_active)) ? 0 : 1, openSlot,
            listing.pokemon_id!, MARKET_ESCROW_TRAINER_ID]
        );
        if (moved.changes !== 1) throw new Error('Esse Pokémon não está mais em custódia.');
      } else {
        await tx.execute(
          `INSERT INTO inventory_items (trainer_id, name, category, effect_value, quantity, description)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(trainer_id, name) DO UPDATE SET
             quantity = inventory_items.quantity + excluded.quantity,
             category = excluded.category,
             effect_value = excluded.effect_value,
             description = excluded.description,
             updated_at = CURRENT_TIMESTAMP`,
          [buyerTrainerId, listing.item_name!, listing.item_category!, listing.item_effect_value ?? 0,
            listing.quantity, listing.item_description]
        );
      }

      const money = await tx.execute(
        `UPDATE game_accounts
         SET money = CASE WHEN trainer_id = ? THEN money - ? WHEN trainer_id = ? THEN money + ? ELSE money END,
             updated_at = CURRENT_TIMESTAMP
         WHERE trainer_id IN (?, ?)
           AND EXISTS (SELECT 1 FROM game_accounts buyer WHERE buyer.trainer_id = ? AND buyer.money >= ?)
           AND EXISTS (SELECT 1 FROM game_accounts seller WHERE seller.trainer_id = ? AND seller.money <= ?)`,
        [buyerTrainerId, listing.price, listing.seller_trainer_id, listing.price,
          buyerTrainerId, listing.seller_trainer_id, buyerTrainerId, listing.price,
          listing.seller_trainer_id, MAX_MARKET_MONEY - Number(listing.price)]
      );
      if (money.changes !== 2) throw new Error('Saldo insuficiente ou o vendedor atingiu o limite de dinheiro.');
      return { listingId, price: Number(listing.price), kind: listing.kind };
    });
  }

  async cancel(listingId: number, trainerId: number): Promise<void> {
    await withTransaction(async (tx) => {
      const listing = await findListingForUpdate(tx, listingId);
      if (!listing || listing.status !== 'OPEN' || Number(listing.seller_trainer_id) !== trainerId) {
        throw new Error('Essa oferta não está mais disponível para retirada.');
      }
      const cancelled = await tx.execute(
        `UPDATE pokepe_listings SET status = 'CANCELLED', updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND seller_trainer_id = ? AND status = 'OPEN'`,
        [listingId, trainerId]
      );
      if (cancelled.changes !== 1) throw new Error('Outro processo já atualizou essa oferta.');

      if (listing.kind === 'POKEMON') {
        const team = await tx.queryAll<{ slot_position: number }>(
          `SELECT slot_position FROM player_pokemons WHERE trainer_id = ? AND is_in_box = FALSE`,
          [trainerId]
        );
        let restoreToBox = Boolean(listing.pokemon_was_in_box);
        let slotPosition = Number(listing.pokemon_slot_position);
        if (!restoreToBox) {
          const openSlot = findFreeTeamSlot(team);
          if (openSlot === null) restoreToBox = true;
          else slotPosition = openSlot;
        }

        const heldPokemon = await tx.queryOne<{ box_number: number; box_position: number }>(
          'SELECT box_number, box_position FROM player_pokemons WHERE id = ? AND trainer_id = ?',
          [listing.pokemon_id!, MARKET_ESCROW_TRAINER_ID]
        );
        let boxNumber = Number(heldPokemon?.box_number ?? 1);
        let boxPosition = Number(heldPokemon?.box_position ?? 1);
        if (restoreToBox) {
          const occupied = await tx.queryAll<{ box_number: number; box_position: number }>(
            `SELECT box_number, box_position FROM player_pokemons
             WHERE trainer_id = ? AND is_in_box = TRUE AND id <> ?`,
            [trainerId, listing.pokemon_id!]
          );
          const occupiedBoxes = new Set(occupied.map((pokemon) => `${pokemon.box_number}:${pokemon.box_position}`));
          if (occupiedBoxes.has(`${boxNumber}:${boxPosition}`)) {
            boxNumber = 1;
            boxPosition = 1;
            while (occupiedBoxes.has(`${boxNumber}:${boxPosition}`)) {
              boxPosition += 1;
              if (boxPosition > 30) { boxNumber += 1; boxPosition = 1; }
            }
          }
        }
        const restored = await tx.execute(
          `UPDATE player_pokemons
           SET trainer_id = ?, is_in_box = ${restoreToBox ? 'TRUE' : 'FALSE'},
               is_active = 0, slot_position = ?, box_number = ?, box_position = ?, updated_at = CURRENT_TIMESTAMP
           WHERE id = ? AND trainer_id = ?`,
          [trainerId, slotPosition, boxNumber, boxPosition,
            listing.pokemon_id!, MARKET_ESCROW_TRAINER_ID]
        );
        if (restored.changes !== 1) throw new Error('Não foi possível devolver o Pokémon anunciado.');
      } else {
        await tx.execute(
          `INSERT INTO inventory_items (trainer_id, name, category, effect_value, quantity, description)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(trainer_id, name) DO UPDATE SET
             quantity = inventory_items.quantity + excluded.quantity,
             updated_at = CURRENT_TIMESTAMP`,
          [trainerId, listing.item_name!, listing.item_category!, listing.item_effect_value ?? 0,
            listing.quantity, listing.item_description]
        );
      }
    });
  }
}

async function findListingForUpdate(tx: DatabaseTransaction, id: number) {
  return tx.queryOne<{
    id: number; seller_trainer_id: number; kind: PookpeKind; item_name: string | null;
    item_category: string | null; item_effect_value: number | null; item_description: string | null;
    quantity: number; pokemon_id: number | null; pokemon_was_in_box: number | boolean;
    pokemon_slot_position: number; price: number; status: 'OPEN' | 'SOLD' | 'CANCELLED';
  }>('SELECT * FROM pokepe_listings WHERE id = ?', [id]);
}

function getMarketKind(name: string, category: string): PookpeKind {
  const normalized = `${category} ${name}`.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const machine = normalized.match(/\b(HM|TM)\s*[-#_]?\s*\d*\b/i);
  return machine ? machine[1].toUpperCase() as 'TM' | 'HM' : 'ITEM';
}

function mapListingRow(row: PookpeListingRow): PookpeListingRow {
  return {
    ...row,
    id: Number(row.id),
    seller_trainer_id: Number(row.seller_trainer_id),
    quantity: Number(row.quantity),
    pokemon_id: row.pokemon_id === null ? null : Number(row.pokemon_id),
    price: Number(row.price),
    pokemon_level: row.pokemon_level === null ? null : Number(row.pokemon_level),
    pokemon_hp: row.pokemon_hp === null ? null : Number(row.pokemon_hp),
    pokemon_max_hp: row.pokemon_max_hp === null ? null : Number(row.pokemon_max_hp),
    pokemon_pokedex_number: row.pokemon_pokedex_number === null ? null : Number(row.pokemon_pokedex_number),
  };
}

export const pookpeRepository = new PookpeRepository();

function findFreeTeamSlot(team: Array<{ slot_position: number }>): number | null {
  const occupied = new Set(team.map((pokemon) => Number(pokemon.slot_position)));
  return [1, 2, 3, 4, 5, 6].find((slot) => !occupied.has(slot)) ?? null;
}
