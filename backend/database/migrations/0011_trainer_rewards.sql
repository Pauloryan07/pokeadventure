ALTER TABLE battles ADD COLUMN IF NOT EXISTS trainer_key text;

CREATE TABLE IF NOT EXISTS trainer_battle_cooldowns (
  player_trainer_id integer NOT NULL REFERENCES game_accounts(trainer_id) ON DELETE CASCADE,
  trainer_key text NOT NULL,
  available_at timestamptz NOT NULL,
  PRIMARY KEY (player_trainer_id, trainer_key)
);
