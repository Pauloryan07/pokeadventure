export type Gender = 'M' | 'F' | 'N';
export type MoveCategory = 'PHYSICAL' | 'SPECIAL' | 'STATUS';
export type ItemCategory = 'POTION' | 'POKEBALL' | 'STATUS';
export type OpponentType = 'WILD' | 'TRAINER' | 'PVP';
export type BattleStatus = 'ONGOING' | 'PLAYER_WON' | 'OPPONENT_WON' | 'ESCAPED';
export type LogActor = 'PLAYER' | 'OPPONENT' | 'SYSTEM';
export type LogActionType = 'FIGHT' | 'SWITCH' | 'ITEM' | 'RUN' | 'SYSTEM';

export interface PokemonSpecies {
  id: number;
  pokedex_number: number;
  name: string;
  type_primary: string;
  type_secondary: string | null;
  base_hp: number;
  base_attack: number;
  base_defense: number;
  base_sp_attack: number;
  base_sp_defense: number;
  base_speed: number;
  base_exp?: number;
  sprite_front_url: string;
  sprite_back_url: string;
  sprite_icon_url: string;
}

export interface PlayerPokemon {
  id: number;
  trainer_id: number;
  species_id: number;
  nickname: string;
  level: number;
  exp?: number;
  gender: Gender;
  current_hp: number;
  max_hp: number;
  status_condition?: string | null;
  attack: number;
  defense: number;
  sp_attack?: number;
  sp_defense?: number;
  speed: number;
  iv_hp?: number;
  iv_attack?: number;
  iv_defense?: number;
  iv_sp_attack?: number;
  iv_sp_defense?: number;
  iv_speed?: number;
  ev_hp?: number;
  ev_attack?: number;
  ev_defense?: number;
  ev_sp_attack?: number;
  ev_sp_defense?: number;
  ev_speed?: number;
  nature?: string;
  nature_up?: string | null;
  nature_down?: string | null;
  is_active: boolean;
  slot_position: number;
  held_item?: string | null;
  held_item_description?: string | null;
  is_in_box?: boolean;
  box_number?: number;
  box_position?: number;
  species: PokemonSpecies;
}

export interface Move {
  id: number;
  name: string;
  type: string;
  power: number;
  accuracy: number;
  category: MoveCategory;
  description: string | null;
}

export interface InventoryItem {
  id: number;
  trainer_id: number;
  name: string;
  category: ItemCategory;
  effect_value: number;
  quantity: number;
  description: string | null;
}

export interface Battle {
  id: number;
  player_trainer_id: number;
  opponent_trainer_id: number;
  opponent_type: OpponentType;
  status: BattleStatus;
  current_turn: number;
  active_player_pokemon_id: number;
  active_opponent_pokemon_id: number;
  trainer_key?: string | null;
  created_at: string;
  updated_at: string;
}

export interface BattleLog {
  id: number;
  battle_id: number;
  turn_number: number;
  actor: LogActor;
  action_type: LogActionType;
  message: string;
  created_at: string;
}

export interface TurnEvent {
  actor: LogActor;
  actionType: LogActionType;
  message: string;
  damage?: number;
  heal?: number;
  target?: 'PLAYER' | 'OPPONENT';
  fainted?: boolean;
  caught?: boolean;
  escaped?: boolean;
  playerHpAfter?: number;
  opponentHpAfter?: number;
}

export interface StatGains {
  max_hp: number;
  attack: number;
  defense: number;
  sp_attack: number;
  sp_defense: number;
  speed: number;
}

export interface PokemonStatsSnapshot {
  max_hp: number;
  attack: number;
  defense: number;
  sp_attack: number;
  sp_defense: number;
  speed: number;
}

export interface PendingEvolution {
  pokemonId: number;
  currentName: string;
  currentSpeciesName: string;
  currentPokedexNumber: number;
  currentSpriteUrl: string;
  targetSpecies: PokemonSpecies;
  targetPokedexNumber: number;
  targetName: string;
  targetSpriteUrl: string;
  minLevel: number;
  level: number;
  statsBefore: PokemonStatsSnapshot;
  statsAfter: PokemonStatsSnapshot;
  statGains: StatGains;
}

export interface EvolutionConfirmResponse {
  evolvedPokemon: PlayerPokemon;
  previousName: string;
  previousSpeciesName: string;
  previousPokedexNumber: number;
  statsBefore: PokemonStatsSnapshot;
  statsAfter: PokemonStatsSnapshot;
  statGains: StatGains;
  nextEvolution: PendingEvolution | null;
  team: PlayerPokemon[];
}

export interface ExpRewardSummary {
  pokemonId: number;
  nickname: string;
  spriteUrl: string;
  expGained: number;
  expBefore: number;
  expAfter: number;
  levelBefore: number;
  levelAfter: number;
  leveledUp: boolean;
  statGains: StatGains;
}

export interface BattleStateDTO {
  battle: Battle;
  activePlayerPokemon: PlayerPokemon;
  activeOpponentPokemon: PlayerPokemon;
  playerTeam: PlayerPokemon[];
  opponentTeam: PlayerPokemon[];
  moves: Move[];
  inventory: InventoryItem[];
  logs: BattleLog[];
  mustSwitch: boolean;
  turnEvents?: TurnEvent[];
  expRewards?: ExpRewardSummary[];
  pendingEvolutions?: PendingEvolution[];
}

export interface StartBattleParams {
  opponentType: OpponentType;
  opponentSpeciesId?: number;
  opponentName?: string;
  opponentLevel?: number;
  trainerName?: string;
  trainerKey?: string;
}
