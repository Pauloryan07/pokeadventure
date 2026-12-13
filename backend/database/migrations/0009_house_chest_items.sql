CREATE TABLE IF NOT EXISTS trainer_house_chest_items (
  id BIGSERIAL PRIMARY KEY,
  furniture_id TEXT NOT NULL REFERENCES trainer_house_furniture(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('POTION', 'POKEBALL', 'STATUS')),
  effect_value INTEGER NOT NULL DEFAULT 0,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (furniture_id, name)
);
