import {
  getLearnsetForSpecies,
  getMoveById,
  LearnsetEntry,
  MoveDefinition,
} from './movesData';
import { PlayerPokemon } from './types';

export type CombatSlotIndex = 0 | 1 | 2 | 3;

export interface CombatSlotDescriptor {
  index: CombatSlotIndex;
  label: string;
  hint: string;
}

export const COMBAT_SLOTS: ReadonlyArray<CombatSlotDescriptor> = [
  { index: 0, label: 'Botão E', hint: 'Botão Esquerdo do Mouse' },
  { index: 1, label: 'Botão D', hint: 'Botão Direito do Mouse' },
  { index: 2, label: 'Q', hint: 'Tecla Q' },
  { index: 3, label: 'E', hint: 'Tecla E' },
];

export interface PokemonMoveSlot {
  moveId: string;
}

export interface PokemonMovesState {
  pokemonId: number;
  pokedexNumber: number;
  lastSyncedLevel: number;
  /** Sempre 4 slots fixos: [0=Botão E, 1=Botão D, 2=Q, 3=E] */
  equipped: Array<PokemonMoveSlot | null>;
  unlocked: string[];
}

export interface LevelUpMoveSyncResult {
  state: PokemonMovesState;
  newlyUnlocked: MoveDefinition[];
  autoEquipped: MoveDefinition[];
}

export const MAX_ACTIVE_MOVES = 4;
const STORAGE_KEY = 'pokeadventure:pokemon-moves:v2';
const LEGACY_STORAGE_KEY = 'pokeadventure:pokemon-moves:v1';

type PersistedStore = Record<string, PokemonMovesState>;

let memoryCache: PersistedStore | null = null;

function readStore(): PersistedStore {
  if (memoryCache) return memoryCache;
  try {
    const raw = localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(LEGACY_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as PersistedStore;
      if (parsed && typeof parsed === 'object') {
        memoryCache = parsed;
        return memoryCache;
      }
    }
  } catch {
    // Fallback em memória se localStorage estiver indisponível
  }
  memoryCache = {};
  return memoryCache;
}

function writeStore(store: PersistedStore): void {
  memoryCache = store;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Mantém em memória durante a sessão
  }
}

function getUniqueLearnsetMoveIdsUpTo(learnset: LearnsetEntry[], maxLevel: number): string[] {
  const seen = new Set<string>();
  const list: string[] = [];
  for (const entry of learnset) {
    if (entry.level > maxLevel) continue;
    if (!getMoveById(entry.moveId)) continue;
    if (seen.has(entry.moveId)) continue;
    seen.add(entry.moveId);
    list.push(entry.moveId);
  }
  if (list.length === 0) {
    list.push('tackle');
  }
  return list;
}

function createSlot(moveId: string): PokemonMoveSlot {
  const def = getMoveById(moveId) ?? getMoveById('tackle')!;
  return { moveId: def.id };
}

function normalizeFixedSlots(
  rawEquipped: Array<PokemonMoveSlot | null> | undefined
): Array<PokemonMoveSlot | null> {
  const fixed: Array<PokemonMoveSlot | null> = [null, null, null, null];
  const seen = new Set<string>();
  if (!Array.isArray(rawEquipped)) return fixed;

  for (let i = 0; i < MAX_ACTIVE_MOVES; i++) {
    const slot = rawEquipped[i];
    if (!slot || !slot.moveId) continue;
    const def = getMoveById(slot.moveId);
    if (!def || seen.has(def.id)) continue;
    seen.add(def.id);
    fixed[i] = { moveId: def.id };
  }
  return fixed;
}

function firstEmptySlotIndex(equipped: Array<PokemonMoveSlot | null>): number {
  return equipped.findIndex((s) => s === null);
}

/**
 * Inicializa ou sincroniza os golpes de um Pokémon do jogador:
 * - No nível X, desbloqueia automaticamente todos os golpes com level <= X
 * - Mantém 4 slots fixos [Botão E, Botão D, Q, E] sem limite de usos (usa cooldown por força)
 */
export function ensurePokemonMoves(pokemon: PlayerPokemon): PokemonMovesState {
  const store = readStore();
  const key = String(pokemon.id);
  const existing = store[key];

  // Fast-path: já inicializado e sincronizado para este Pokémon e nível — zero alocações e zero I/O em localStorage
  if (
    existing &&
    existing.pokedexNumber === pokemon.species.pokedex_number &&
    existing.lastSyncedLevel >= pokemon.level &&
    existing.equipped.some((s) => s !== null)
  ) {
    return existing;
  }

  const learnset = getLearnsetForSpecies(
    pokemon.species.pokedex_number,
    pokemon.species.type_primary,
    pokemon.species.type_secondary
  );

  if (!existing) {
    const unlocked = getUniqueLearnsetMoveIdsUpTo(learnset, pokemon.level);
    const initialIds = unlocked.slice(-MAX_ACTIVE_MOVES);
    const fixed: Array<PokemonMoveSlot | null> = [null, null, null, null];
    for (let i = 0; i < initialIds.length && i < MAX_ACTIVE_MOVES; i++) {
      fixed[i] = createSlot(initialIds[i]);
    }
    const fresh: PokemonMovesState = {
      pokemonId: pokemon.id,
      pokedexNumber: pokemon.species.pokedex_number,
      lastSyncedLevel: pokemon.level,
      unlocked,
      equipped: fixed,
    };
    store[key] = fresh;
    writeStore(store);
    return fresh;
  }

  const fixedEquipped: (PokemonMoveSlot | null)[] = normalizeFixedSlots(existing.equipped);
  const unlockedSet = new Set(existing.unlocked.filter((id) => Boolean(getMoveById(id))));
  for (const slot of fixedEquipped) {
    if (slot) unlockedSet.add(slot.moveId);
  }

  const shouldUnlockIds = getUniqueLearnsetMoveIdsUpTo(learnset, pokemon.level);
  for (const id of shouldUnlockIds) {
    if (!unlockedSet.has(id)) {
      unlockedSet.add(id);
      const emptyIdx = firstEmptySlotIndex(fixedEquipped);
      if (emptyIdx >= 0 && !fixedEquipped.some((s) => s?.moveId === id)) {
        fixedEquipped[emptyIdx] = createSlot(id);
      }
    }
  }

  if (fixedEquipped.every((s): boolean => s === null)) {
    fixedEquipped[0] = createSlot(shouldUnlockIds[0] ?? 'tackle');
  }

  const nextState: PokemonMovesState = {
    pokemonId: pokemon.id,
    pokedexNumber: pokemon.species.pokedex_number,
    lastSyncedLevel: Math.max(existing.lastSyncedLevel, pokemon.level),
    unlocked: Array.from(unlockedSet),
    equipped: fixedEquipped,
  };

  store[key] = nextState;
  writeStore(store);
  return nextState;
}

/**
 * Processa desbloqueio de novos golpes ao subir de nível (levelBefore -> levelAfter):
 * - Desbloqueia todos os golpes do learnset com level <= levelAfter
 * - Preenche automaticamente slots vazios (se houver menos de 4 golpes equipados)
 */
export function syncLevelUpMoves(
  pokemon: PlayerPokemon,
  levelBefore: number,
  levelAfter: number
): LevelUpMoveSyncResult {
  const store = readStore();
  const key = String(pokemon.id);
  const learnset = getLearnsetForSpecies(
    pokemon.species.pokedex_number,
    pokemon.species.type_primary,
    pokemon.species.type_secondary
  );

  if (!store[key]) {
    ensurePokemonMoves({ ...pokemon, level: levelBefore });
  }

  const current = store[key];
  const unlockedSet = new Set(current.unlocked.filter((id) => Boolean(getMoveById(id))));
  const equipped = normalizeFixedSlots(current.equipped);
  const newlyUnlocked: MoveDefinition[] = [];
  const autoEquipped: MoveDefinition[] = [];

  for (const entry of learnset) {
    if (entry.level > levelAfter) continue;
    const def = getMoveById(entry.moveId);
    if (!def) continue;

    if (!unlockedSet.has(def.id)) {
      unlockedSet.add(def.id);
      if (entry.level > levelBefore || levelAfter > current.lastSyncedLevel) {
        newlyUnlocked.push(def);
      }
      const emptyIdx = firstEmptySlotIndex(equipped);
      if (emptyIdx >= 0 && !equipped.some((s) => s?.moveId === def.id)) {
        equipped[emptyIdx] = createSlot(def.id);
        autoEquipped.push(def);
      }
    }
  }

  const nextState: PokemonMovesState = {
    pokemonId: pokemon.id,
    pokedexNumber: pokemon.species.pokedex_number,
    lastSyncedLevel: Math.max(current.lastSyncedLevel, levelAfter),
    unlocked: Array.from(unlockedSet),
    equipped,
  };

  store[key] = nextState;
  writeStore(store);

  return { state: nextState, newlyUnlocked, autoEquipped };
}

/**
 * Atribui manualmente um ataque desbloqueado diretamente a um dos 4 slots fixos:
 * 0 = Botão E (Mouse Esquerdo), 1 = Botão D (Mouse Direito), 2 = Q, 3 = E.
 * - Se o golpe já estava em outro slot, troca/move entre os slots.
 * - Se não estava equipado, coloca no slot destino substituindo o anterior.
 */
export function assignMoveToSlot(
  pokemon: PlayerPokemon,
  moveId: string,
  targetSlotIndex: CombatSlotIndex
): PokemonMovesState {
  const current = ensurePokemonMoves(pokemon);
  const def = getMoveById(moveId);
  if (!def) return current;
  if (!current.unlocked.includes(moveId)) return current;

  const nextEquipped = normalizeFixedSlots(current.equipped);
  const existingIdx = nextEquipped.findIndex((s) => s?.moveId === moveId);

  if (existingIdx === targetSlotIndex) {
    return current;
  }

  if (existingIdx >= 0) {
    const movingSlot = nextEquipped[existingIdx];
    const displacedSlot = nextEquipped[targetSlotIndex];
    nextEquipped[targetSlotIndex] = movingSlot;
    nextEquipped[existingIdx] = displacedSlot;
  } else {
    nextEquipped[targetSlotIndex] = createSlot(moveId);
  }

  const store = readStore();
  const updated: PokemonMovesState = {
    ...current,
    equipped: nextEquipped,
  };
  store[String(pokemon.id)] = updated;
  writeStore(store);
  return updated;
}

export function unlockTmMove(
  pokemon: PlayerPokemon,
  moveId: string
): { state: PokemonMovesState; autoEquippedSlot: CombatSlotIndex | null } {
  const current = ensurePokemonMoves(pokemon);
  const def = getMoveById(moveId);
  if (!def) return { state: current, autoEquippedSlot: null };

  const unlockedSet = new Set(current.unlocked);
  unlockedSet.add(moveId);
  const nextEquipped = normalizeFixedSlots(current.equipped);
  let autoEquippedSlot: CombatSlotIndex | null = null;

  if (!nextEquipped.some((s) => s?.moveId === moveId)) {
    const emptyIdx = firstEmptySlotIndex(nextEquipped);
    if (emptyIdx >= 0) {
      nextEquipped[emptyIdx] = createSlot(moveId);
      autoEquippedSlot = emptyIdx as CombatSlotIndex;
    }
  }

  const store = readStore();
  const updated: PokemonMovesState = {
    ...current,
    unlocked: Array.from(unlockedSet),
    equipped: nextEquipped,
  };
  store[String(pokemon.id)] = updated;
  writeStore(store);
  return { state: updated, autoEquippedSlot };
}

/**
 * Monta os até 4 golpes ativos de um Pokémon oponente (selvagem ou treinador)
 * de acordo com o learnset oficial da espécie no nível atual.
 */
export function buildOpponentMoves(opponent: PlayerPokemon): PokemonMoveSlot[] {
  const learnset = getLearnsetForSpecies(
    opponent.species.pokedex_number,
    opponent.species.type_primary,
    opponent.species.type_secondary
  );
  const unlocked = getUniqueLearnsetMoveIdsUpTo(learnset, opponent.level);
  return unlocked.slice(-MAX_ACTIVE_MOVES).map(createSlot);
}
