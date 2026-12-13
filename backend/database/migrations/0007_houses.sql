CREATE TABLE IF NOT EXISTS trainer_houses (
  property_id TEXT PRIMARY KEY,
  owner_trainer_id INTEGER NOT NULL REFERENCES game_accounts(trainer_id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  location TEXT NOT NULL,
  purchase_price INTEGER NOT NULL CHECK (purchase_price >= 0),
  interior_style TEXT NOT NULL DEFAULT 'classic' CHECK (interior_style IN ('classic', 'modern', 'garden')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_trainer_houses_owner ON trainer_houses(owner_trainer_id);

CREATE TABLE IF NOT EXISTS pookpe_house_listings (
  id SERIAL PRIMARY KEY,
  property_id TEXT NOT NULL REFERENCES trainer_houses(property_id) ON DELETE CASCADE,
  seller_trainer_id INTEGER NOT NULL REFERENCES game_accounts(trainer_id) ON DELETE CASCADE,
  price INTEGER NOT NULL CHECK (price BETWEEN 1 AND 2000000000),
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'SOLD', 'CANCELLED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_pookpe_house_listings_open ON pookpe_house_listings(status, id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_pookpe_house_listings_property_open
  ON pookpe_house_listings(property_id) WHERE status = 'OPEN';
