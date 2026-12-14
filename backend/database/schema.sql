-- ============================================================================
-- PokeAdventure Battle System - SQLite Schema
-- ============================================================================

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS game_accounts (
  trainer_id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  trainer_name TEXT,
  character_id TEXT,
  gender TEXT CHECK (gender IN ('M', 'F')),
  profile_image TEXT,
  money INTEGER NOT NULL DEFAULT 3000 CHECK (money >= 0),
  discovered_pokemon TEXT NOT NULL DEFAULT '[]',
  world_state TEXT NOT NULL DEFAULT '{}',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS auth_sessions (
  token_hash TEXT PRIMARY KEY,
  trainer_id INTEGER NOT NULL REFERENCES game_accounts(trainer_id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_auth_sessions_trainer ON auth_sessions(trainer_id);

CREATE TABLE IF NOT EXISTS pokegram_groups (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_trainer_id INTEGER NOT NULL REFERENCES game_accounts(trainer_id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 2 AND 32),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS pokegram_group_members (
  group_id INTEGER NOT NULL REFERENCES pokegram_groups(id) ON DELETE CASCADE,
  trainer_id INTEGER NOT NULL REFERENCES game_accounts(trainer_id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'MEMBER' CHECK (role IN ('OWNER', 'MEMBER')),
  joined_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (group_id, trainer_id)
);
CREATE INDEX IF NOT EXISTS idx_pokegram_members_trainer ON pokegram_group_members(trainer_id, group_id);

CREATE TABLE IF NOT EXISTS pokegram_group_invites (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  group_id INTEGER NOT NULL REFERENCES pokegram_groups(id) ON DELETE CASCADE,
  inviter_trainer_id INTEGER NOT NULL REFERENCES game_accounts(trainer_id) ON DELETE CASCADE,
  invitee_trainer_id INTEGER NOT NULL REFERENCES game_accounts(trainer_id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'ACCEPTED', 'DECLINED')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_pokegram_invites_inbox ON pokegram_group_invites(invitee_trainer_id, status, id);

CREATE TABLE IF NOT EXISTS pokegram_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  channel_type TEXT NOT NULL CHECK (channel_type IN ('GLOBAL', 'GROUP')),
  group_id INTEGER NULL REFERENCES pokegram_groups(id) ON DELETE CASCADE,
  sender_trainer_id INTEGER NOT NULL REFERENCES game_accounts(trainer_id) ON DELETE CASCADE,
  message TEXT NOT NULL CHECK (length(message) BETWEEN 1 AND 400),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK ((channel_type = 'GLOBAL' AND group_id IS NULL) OR (channel_type = 'GROUP' AND group_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_pokegram_messages_global ON pokegram_messages(channel_type, id);
CREATE INDEX IF NOT EXISTS idx_pokegram_messages_group ON pokegram_messages(group_id, id);

CREATE TABLE IF NOT EXISTS pokegram_challenges (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  group_id INTEGER NOT NULL REFERENCES pokegram_groups(id) ON DELETE CASCADE,
  challenger_trainer_id INTEGER NOT NULL REFERENCES game_accounts(trainer_id) ON DELETE CASCADE,
  challenged_trainer_id INTEGER NOT NULL REFERENCES game_accounts(trainer_id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'ACCEPTED', 'DECLINED')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (challenger_trainer_id <> challenged_trainer_id)
);
CREATE INDEX IF NOT EXISTS idx_pokegram_challenges_inbox ON pokegram_challenges(challenged_trainer_id, status, id);
CREATE INDEX IF NOT EXISTS idx_pokegram_challenges_sender ON pokegram_challenges(challenger_trainer_id, status, id);

-- 1. Espécies de Pokémon (sincronizadas da PokéAPI)
CREATE TABLE IF NOT EXISTS pokemon_species (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  pokedex_number INTEGER NOT NULL UNIQUE,
  name TEXT NOT NULL,
  type_primary TEXT NOT NULL,
  type_secondary TEXT NULL,
  base_hp INTEGER NOT NULL,
  base_attack INTEGER NOT NULL,
  base_defense INTEGER NOT NULL,
  base_sp_attack INTEGER NOT NULL,
  base_sp_defense INTEGER NOT NULL,
  base_speed INTEGER NOT NULL,
  base_exp INTEGER NOT NULL DEFAULT 64,
  sprite_front_url TEXT NOT NULL,
  sprite_back_url TEXT NOT NULL,
  sprite_icon_url TEXT NOT NULL,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_species_pokedex ON pokemon_species(pokedex_number);
CREATE INDEX IF NOT EXISTS idx_species_name ON pokemon_species(name);

-- 2. Instâncias de Pokémon (equipe do jogador, oponentes selvagens e treinadores)
-- trainer_id = 1 -> Jogador principal
-- trainer_id = 0 -> Pokémon selvagem temporário
-- trainer_id >= 2 -> Treinadores NPC / Rivais
CREATE TABLE IF NOT EXISTS player_pokemons (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  trainer_id INTEGER NOT NULL DEFAULT 1,
  species_id INTEGER NOT NULL,
  nickname TEXT NOT NULL,
  level INTEGER NOT NULL DEFAULT 5,
  exp INTEGER NOT NULL DEFAULT 125,
  gender TEXT NOT NULL DEFAULT 'M' CHECK (gender IN ('M', 'F', 'N')),
  current_hp INTEGER NOT NULL,
  max_hp INTEGER NOT NULL,
  attack INTEGER NOT NULL,
  defense INTEGER NOT NULL,
  sp_attack INTEGER NOT NULL DEFAULT 10,
  sp_defense INTEGER NOT NULL DEFAULT 10,
  speed INTEGER NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 0,
  slot_position INTEGER NOT NULL DEFAULT 1 CHECK (slot_position BETWEEN 1 AND 6),
  is_in_box INTEGER NOT NULL DEFAULT 0 CHECK (is_in_box IN (0, 1)),
  box_number INTEGER NOT NULL DEFAULT 1 CHECK (box_number >= 1),
  box_position INTEGER NOT NULL DEFAULT 1 CHECK (box_position BETWEEN 1 AND 30),
  held_item TEXT NULL,
  nature TEXT NULL,
  iv_hp INTEGER NOT NULL DEFAULT 0 CHECK (iv_hp BETWEEN 0 AND 31),
  iv_attack INTEGER NOT NULL DEFAULT 0 CHECK (iv_attack BETWEEN 0 AND 31),
  iv_defense INTEGER NOT NULL DEFAULT 0 CHECK (iv_defense BETWEEN 0 AND 31),
  iv_sp_attack INTEGER NOT NULL DEFAULT 0 CHECK (iv_sp_attack BETWEEN 0 AND 31),
  iv_sp_defense INTEGER NOT NULL DEFAULT 0 CHECK (iv_sp_defense BETWEEN 0 AND 31),
  iv_speed INTEGER NOT NULL DEFAULT 0 CHECK (iv_speed BETWEEN 0 AND 31),
  ev_hp INTEGER NOT NULL DEFAULT 0 CHECK (ev_hp BETWEEN 0 AND 252),
  ev_attack INTEGER NOT NULL DEFAULT 0 CHECK (ev_attack BETWEEN 0 AND 252),
  ev_defense INTEGER NOT NULL DEFAULT 0 CHECK (ev_defense BETWEEN 0 AND 252),
  ev_sp_attack INTEGER NOT NULL DEFAULT 0 CHECK (ev_sp_attack BETWEEN 0 AND 252),
  ev_sp_defense INTEGER NOT NULL DEFAULT 0 CHECK (ev_sp_defense BETWEEN 0 AND 252),
  ev_speed INTEGER NOT NULL DEFAULT 0 CHECK (ev_speed BETWEEN 0 AND 252),
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (species_id) REFERENCES pokemon_species(id) ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_player_pokemons_trainer ON player_pokemons(trainer_id, slot_position);

-- 3. Ataques / Movimentos (estrutura pronta para expansão de movesets)
CREATE TABLE IF NOT EXISTS moves (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL,
  power INTEGER NOT NULL DEFAULT 0,
  accuracy INTEGER NOT NULL DEFAULT 100,
  category TEXT NOT NULL DEFAULT 'PHYSICAL' CHECK (category IN ('PHYSICAL', 'SPECIAL', 'STATUS')),
  description TEXT NULL,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

-- 4. Itens da Mochila (Inventário)
CREATE TABLE IF NOT EXISTS inventory_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  trainer_id INTEGER NOT NULL DEFAULT 1,
  name TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('POTION', 'POKEBALL', 'STATUS')),
  effect_value INTEGER NOT NULL DEFAULT 0,
  quantity INTEGER NOT NULL DEFAULT 0,
  description TEXT NULL,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (trainer_id, name)
);

-- Ofertas do Pookpe: os itens e Pokémon ficam em custódia até a venda ou retirada.
CREATE TABLE IF NOT EXISTS pokepe_listings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  seller_trainer_id INTEGER NOT NULL REFERENCES game_accounts(trainer_id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('ITEM', 'TM', 'HM', 'POKEMON')),
  item_name TEXT NULL,
  item_category TEXT NULL CHECK (item_category IN ('POTION', 'POKEBALL', 'STATUS')),
  item_effect_value INTEGER NULL,
  item_description TEXT NULL,
  quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity > 0),
  pokemon_id INTEGER NULL UNIQUE REFERENCES player_pokemons(id) ON DELETE RESTRICT,
  pokemon_was_in_box INTEGER NOT NULL DEFAULT 0 CHECK (pokemon_was_in_box IN (0, 1)),
  pokemon_slot_position INTEGER NOT NULL DEFAULT 1,
  price INTEGER NOT NULL CHECK (price BETWEEN 1 AND 2000000000),
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'SOLD', 'CANCELLED')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (
    (kind = 'POKEMON' AND pokemon_id IS NOT NULL AND item_name IS NULL AND quantity = 1)
    OR (kind <> 'POKEMON' AND pokemon_id IS NULL AND item_name IS NOT NULL AND item_category IS NOT NULL)
  )
);
CREATE INDEX IF NOT EXISTS idx_pokepe_listings_open ON pokepe_listings(status, kind, id);
CREATE INDEX IF NOT EXISTS idx_pokepe_listings_seller ON pokepe_listings(seller_trainer_id, status, id);

CREATE TABLE IF NOT EXISTS trainer_houses (
  property_id TEXT PRIMARY KEY,
  owner_trainer_id INTEGER NOT NULL REFERENCES game_accounts(trainer_id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  location TEXT NOT NULL,
  purchase_price INTEGER NOT NULL CHECK (purchase_price >= 0),
  interior_style TEXT NOT NULL DEFAULT 'classic' CHECK (interior_style IN ('classic', 'modern', 'garden')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_trainer_houses_owner ON trainer_houses(owner_trainer_id);

CREATE TABLE IF NOT EXISTS pookpe_house_listings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  property_id TEXT NOT NULL REFERENCES trainer_houses(property_id) ON DELETE CASCADE,
  seller_trainer_id INTEGER NOT NULL REFERENCES game_accounts(trainer_id) ON DELETE CASCADE,
  price INTEGER NOT NULL CHECK (price BETWEEN 1 AND 2000000000),
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'SOLD', 'CANCELLED')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_pookpe_house_listings_open ON pookpe_house_listings(status, id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_pookpe_house_listings_property_open
  ON pookpe_house_listings(property_id) WHERE status = 'OPEN';

CREATE TABLE IF NOT EXISTS trainer_house_furniture (
  id TEXT PRIMARY KEY,
  property_id TEXT NOT NULL REFERENCES trainer_houses(property_id) ON DELETE CASCADE,
  item_key TEXT NOT NULL,
  grid_x INTEGER,
  grid_y INTEGER,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK ((grid_x IS NULL AND grid_y IS NULL) OR (grid_x BETWEEN 1 AND 10 AND grid_y BETWEEN 1 AND 8))
);
CREATE INDEX IF NOT EXISTS idx_trainer_house_furniture_property ON trainer_house_furniture(property_id);
CREATE TABLE IF NOT EXISTS trainer_house_chest_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  furniture_id TEXT NOT NULL REFERENCES trainer_house_furniture(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('POTION', 'POKEBALL', 'STATUS')),
  effect_value INTEGER NOT NULL DEFAULT 0,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  description TEXT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (furniture_id, name)
);
CREATE TABLE IF NOT EXISTS trainer_house_visitors (
  property_id TEXT NOT NULL REFERENCES trainer_houses(property_id) ON DELETE CASCADE,
  guest_trainer_id INTEGER NOT NULL REFERENCES game_accounts(trainer_id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (property_id, guest_trainer_id)
);

-- 5. Sessões de Batalha
CREATE TABLE IF NOT EXISTS battles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  player_trainer_id INTEGER NOT NULL DEFAULT 1,
  opponent_trainer_id INTEGER NOT NULL DEFAULT 0,
  opponent_type TEXT NOT NULL DEFAULT 'WILD' CHECK (opponent_type IN ('WILD', 'TRAINER')),
  status TEXT NOT NULL DEFAULT 'ONGOING' CHECK (status IN ('ONGOING', 'PLAYER_WON', 'OPPONENT_WON', 'ESCAPED')),
  current_turn INTEGER NOT NULL DEFAULT 1,
  active_player_pokemon_id INTEGER NOT NULL,
  active_opponent_pokemon_id INTEGER NOT NULL,
  trainer_key TEXT NULL,
  capture_fled INTEGER NOT NULL DEFAULT 0 CHECK (capture_fled IN (0, 1)),
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (active_player_pokemon_id) REFERENCES player_pokemons(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY (active_opponent_pokemon_id) REFERENCES player_pokemons(id) ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_battles_status ON battles(status);
CREATE INDEX IF NOT EXISTS idx_battles_player ON battles(player_trainer_id);

CREATE TABLE IF NOT EXISTS trainer_battle_cooldowns (
  player_trainer_id INTEGER NOT NULL REFERENCES game_accounts(trainer_id) ON DELETE CASCADE,
  trainer_key TEXT NOT NULL,
  available_at TEXT NOT NULL,
  PRIMARY KEY (player_trainer_id, trainer_key)
);

-- 6. Histórico de Turnos / Logs de Batalha
CREATE TABLE IF NOT EXISTS battle_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  battle_id INTEGER NOT NULL,
  turn_number INTEGER NOT NULL,
  actor TEXT NOT NULL CHECK (actor IN ('PLAYER', 'OPPONENT', 'SYSTEM')),
  action_type TEXT NOT NULL CHECK (action_type IN ('FIGHT', 'SWITCH', 'ITEM', 'RUN', 'SYSTEM')),
  message TEXT NOT NULL,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (battle_id) REFERENCES battles(id) ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_battle_logs_battle_turn ON battle_logs(battle_id, turn_number, id);

-- 7. Progresso do Treinador (trava única de escolha do Pokémon inicial no Laboratório)
CREATE TABLE IF NOT EXISTS trainer_progress (
  trainer_id INTEGER PRIMARY KEY,
  has_chosen_starter INTEGER NOT NULL DEFAULT 0,
  starter_pokedex_number INTEGER NULL,
  starter_chosen_at TEXT NULL,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

-- 8. Tabela de Evoluções (regras locais garantidas + cache automático da PokéAPI)
CREATE TABLE IF NOT EXISTS pokemon_evolutions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  from_pokedex_number INTEGER NOT NULL,
  to_pokedex_number INTEGER NOT NULL,
  to_species_name TEXT NOT NULL,
  min_level INTEGER NOT NULL,
  source TEXT NOT NULL DEFAULT 'LOCAL' CHECK (source IN ('LOCAL', 'POKEAPI')),
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (from_pokedex_number, to_pokedex_number)
);

CREATE INDEX IF NOT EXISTS idx_pokemon_evolutions_from ON pokemon_evolutions(from_pokedex_number);

CREATE TABLE IF NOT EXISTS trainer_house_breedings (
  machine_id TEXT PRIMARY KEY REFERENCES trainer_house_furniture(id) ON DELETE CASCADE,
  property_id TEXT NOT NULL REFERENCES trainer_houses(property_id) ON DELETE CASCADE,
  parent1_id INTEGER NOT NULL REFERENCES player_pokemons(id) ON DELETE CASCADE,
  parent2_id INTEGER NOT NULL REFERENCES player_pokemons(id) ON DELETE CASCADE,
  child_species_id INTEGER NOT NULL REFERENCES pokemon_species(id) ON DELETE RESTRICT,
  child_ivs TEXT NOT NULL,
  started_at_ms INTEGER NOT NULL,
  completes_at_ms INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_house_breedings_property ON trainer_house_breedings(property_id);

-- 9. Cache de consulta de cadeia evolutiva da PokéAPI (evita chamadas repetidas para espécies sem evolução por nível)
CREATE TABLE IF NOT EXISTS pokemon_evolution_cache (
  pokedex_number INTEGER PRIMARY KEY,
  has_level_evolution INTEGER NOT NULL DEFAULT 0,
  fetched_at TEXT DEFAULT CURRENT_TIMESTAMP
);
