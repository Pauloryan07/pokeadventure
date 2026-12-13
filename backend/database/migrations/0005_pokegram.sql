CREATE TABLE IF NOT EXISTS pokegram_groups (
  id SERIAL PRIMARY KEY,
  owner_trainer_id INTEGER NOT NULL REFERENCES game_accounts(trainer_id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 2 AND 32),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS pokegram_group_members (
  group_id INTEGER NOT NULL REFERENCES pokegram_groups(id) ON DELETE CASCADE,
  trainer_id INTEGER NOT NULL REFERENCES game_accounts(trainer_id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'MEMBER' CHECK (role IN ('OWNER', 'MEMBER')),
  joined_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (group_id, trainer_id)
);
CREATE INDEX IF NOT EXISTS idx_pokegram_members_trainer ON pokegram_group_members(trainer_id, group_id);

CREATE TABLE IF NOT EXISTS pokegram_group_invites (
  id SERIAL PRIMARY KEY,
  group_id INTEGER NOT NULL REFERENCES pokegram_groups(id) ON DELETE CASCADE,
  inviter_trainer_id INTEGER NOT NULL REFERENCES game_accounts(trainer_id) ON DELETE CASCADE,
  invitee_trainer_id INTEGER NOT NULL REFERENCES game_accounts(trainer_id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'ACCEPTED', 'DECLINED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_pokegram_invites_inbox ON pokegram_group_invites(invitee_trainer_id, status, id);

CREATE TABLE IF NOT EXISTS pokegram_messages (
  id SERIAL PRIMARY KEY,
  channel_type TEXT NOT NULL CHECK (channel_type IN ('GLOBAL', 'GROUP')),
  group_id INTEGER NULL REFERENCES pokegram_groups(id) ON DELETE CASCADE,
  sender_trainer_id INTEGER NOT NULL REFERENCES game_accounts(trainer_id) ON DELETE CASCADE,
  message TEXT NOT NULL CHECK (char_length(message) BETWEEN 1 AND 400),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK ((channel_type = 'GLOBAL' AND group_id IS NULL) OR (channel_type = 'GROUP' AND group_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_pokegram_messages_global ON pokegram_messages(channel_type, id);
CREATE INDEX IF NOT EXISTS idx_pokegram_messages_group ON pokegram_messages(group_id, id);

CREATE TABLE IF NOT EXISTS pokegram_challenges (
  id SERIAL PRIMARY KEY,
  group_id INTEGER NOT NULL REFERENCES pokegram_groups(id) ON DELETE CASCADE,
  challenger_trainer_id INTEGER NOT NULL REFERENCES game_accounts(trainer_id) ON DELETE CASCADE,
  challenged_trainer_id INTEGER NOT NULL REFERENCES game_accounts(trainer_id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'ACCEPTED', 'DECLINED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (challenger_trainer_id <> challenged_trainer_id)
);
CREATE INDEX IF NOT EXISTS idx_pokegram_challenges_inbox ON pokegram_challenges(challenged_trainer_id, status, id);
CREATE INDEX IF NOT EXISTS idx_pokegram_challenges_sender ON pokegram_challenges(challenger_trainer_id, status, id);
