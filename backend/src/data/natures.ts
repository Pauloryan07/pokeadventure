export type NatureStat = 'attack' | 'defense' | 'sp_attack' | 'sp_defense' | 'speed';

export interface PokemonNature {
  name: string;
  increasedStat: NatureStat | null;
  decreasedStat: NatureStat | null;
}

export const POKEMON_NATURES: readonly PokemonNature[] = [
  { name: 'Hardy', increasedStat: null, decreasedStat: null },
  { name: 'Lonely', increasedStat: 'attack', decreasedStat: 'defense' },
  { name: 'Adamant', increasedStat: 'attack', decreasedStat: 'sp_attack' },
  { name: 'Naughty', increasedStat: 'attack', decreasedStat: 'sp_defense' },
  { name: 'Brave', increasedStat: 'attack', decreasedStat: 'speed' },
  { name: 'Bold', increasedStat: 'defense', decreasedStat: 'attack' },
  { name: 'Docile', increasedStat: null, decreasedStat: null },
  { name: 'Impish', increasedStat: 'defense', decreasedStat: 'sp_attack' },
  { name: 'Lax', increasedStat: 'defense', decreasedStat: 'sp_defense' },
  { name: 'Relaxed', increasedStat: 'defense', decreasedStat: 'speed' },
  { name: 'Modest', increasedStat: 'sp_attack', decreasedStat: 'attack' },
  { name: 'Mild', increasedStat: 'sp_attack', decreasedStat: 'defense' },
  { name: 'Bashful', increasedStat: null, decreasedStat: null },
  { name: 'Rash', increasedStat: 'sp_attack', decreasedStat: 'sp_defense' },
  { name: 'Quiet', increasedStat: 'sp_attack', decreasedStat: 'speed' },
  { name: 'Calm', increasedStat: 'sp_defense', decreasedStat: 'attack' },
  { name: 'Gentle', increasedStat: 'sp_defense', decreasedStat: 'defense' },
  { name: 'Careful', increasedStat: 'sp_defense', decreasedStat: 'sp_attack' },
  { name: 'Quirky', increasedStat: null, decreasedStat: null },
  { name: 'Sassy', increasedStat: 'sp_defense', decreasedStat: 'speed' },
  { name: 'Timid', increasedStat: 'speed', decreasedStat: 'attack' },
  { name: 'Hasty', increasedStat: 'speed', decreasedStat: 'defense' },
  { name: 'Jolly', increasedStat: 'speed', decreasedStat: 'sp_attack' },
  { name: 'Naive', increasedStat: 'speed', decreasedStat: 'sp_defense' },
  { name: 'Serious', increasedStat: null, decreasedStat: null },
];

const NATURE_BY_NAME = new Map(POKEMON_NATURES.map((nature) => [nature.name.toLowerCase(), nature]));

export function getPokemonNature(name?: string | null): PokemonNature {
  return NATURE_BY_NAME.get(name?.trim().toLowerCase() ?? '') ?? POKEMON_NATURES[0];
}

export function randomPokemonNature(): PokemonNature {
  return POKEMON_NATURES[Math.floor(Math.random() * POKEMON_NATURES.length)];
}
