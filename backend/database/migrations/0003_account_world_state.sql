ALTER TABLE game_accounts
  ADD COLUMN IF NOT EXISTS world_state text NOT NULL DEFAULT '{}';
