ALTER TABLE player_pokemons
  ADD COLUMN IF NOT EXISTS is_in_box boolean NOT NULL DEFAULT false;

ALTER TABLE player_pokemons
  ADD COLUMN IF NOT EXISTS box_number integer NOT NULL DEFAULT 1 CHECK (box_number >= 1);

ALTER TABLE player_pokemons
  ADD COLUMN IF NOT EXISTS box_position integer NOT NULL DEFAULT 1 CHECK (box_position BETWEEN 1 AND 30);

CREATE INDEX IF NOT EXISTS idx_player_pokemons_box
  ON player_pokemons(trainer_id, is_in_box, box_number, box_position);
