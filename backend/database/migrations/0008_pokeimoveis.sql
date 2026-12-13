CREATE TABLE IF NOT EXISTS trainer_house_furniture (
  id TEXT PRIMARY KEY,
  property_id TEXT NOT NULL REFERENCES trainer_houses(property_id) ON DELETE CASCADE,
  item_key TEXT NOT NULL,
  grid_x INTEGER,
  grid_y INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK ((grid_x IS NULL AND grid_y IS NULL) OR (grid_x BETWEEN 1 AND 10 AND grid_y BETWEEN 1 AND 8))
);
CREATE INDEX IF NOT EXISTS idx_trainer_house_furniture_property ON trainer_house_furniture(property_id);

CREATE TABLE IF NOT EXISTS trainer_house_visitors (
  property_id TEXT NOT NULL REFERENCES trainer_houses(property_id) ON DELETE CASCADE,
  guest_trainer_id INTEGER NOT NULL REFERENCES game_accounts(trainer_id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (property_id, guest_trainer_id)
);
