CREATE TABLE IF NOT EXISTS pokepe_listings (
  id SERIAL PRIMARY KEY,
  seller_trainer_id INTEGER NOT NULL REFERENCES game_accounts(trainer_id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('ITEM', 'TM', 'HM', 'POKEMON')),
  item_name TEXT NULL,
  item_category TEXT NULL CHECK (item_category IN ('POTION', 'POKEBALL', 'STATUS')),
  item_effect_value INTEGER NULL,
  item_description TEXT NULL,
  quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity > 0),
  pokemon_id INTEGER NULL UNIQUE REFERENCES player_pokemons(id) ON DELETE RESTRICT,
  pokemon_was_in_box BOOLEAN NOT NULL DEFAULT FALSE,
  pokemon_slot_position INTEGER NOT NULL DEFAULT 1,
  price INTEGER NOT NULL CHECK (price BETWEEN 1 AND 2000000000),
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'SOLD', 'CANCELLED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (
    (kind = 'POKEMON' AND pokemon_id IS NOT NULL AND item_name IS NULL AND quantity = 1)
    OR (kind <> 'POKEMON' AND pokemon_id IS NULL AND item_name IS NOT NULL AND item_category IS NOT NULL)
  )
);
CREATE INDEX IF NOT EXISTS idx_pokepe_listings_open ON pokepe_listings(status, kind, id);
CREATE INDEX IF NOT EXISTS idx_pokepe_listings_seller ON pokepe_listings(seller_trainer_id, status, id);
