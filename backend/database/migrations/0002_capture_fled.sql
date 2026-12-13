ALTER TABLE battles
  ADD COLUMN IF NOT EXISTS capture_fled boolean NOT NULL DEFAULT false;
