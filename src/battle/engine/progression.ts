import { ExpRewardSummary, OpponentType, PlayerPokemon, PokemonSpecies, StatGains } from '../types';

export const MIN_LEVEL = 1;
export const MAX_LEVEL = 100;

export interface FullPokemonStats {
  max_hp: number;
  attack: number;
  defense: number;
  sp_attack: number;
  sp_defense: number;
  speed: number;
}

/** Curva Medium Fast da Gen 3 (FireRed): EXP total do início do nível L é L³ */
export function expForLevel(level: number): number {
  const lv = Math.max(MIN_LEVEL, Math.min(MAX_LEVEL, Math.floor(level)));
  return lv <= 1 ? 0 : lv * lv * lv;
}

export function estimateBaseExp(species: PokemonSpecies): number {
  const bst =
    species.base_hp +
    species.base_attack +
    species.base_defense +
    species.base_sp_attack +
    species.base_sp_defense +
    species.base_speed;
  return Math.max(36, Math.min(395, Math.round(bst * 0.2)));
}

/**
 * Fórmula Gen 3 de atributos: Base Stats + IVs + EVs, sem aplicar natureza.
 */
export function calculatePokemonStats(
  species: PokemonSpecies,
  level: number,
  genetics: Partial<Pick<PlayerPokemon, 'iv_hp' | 'iv_attack' | 'iv_defense' | 'iv_sp_attack' | 'iv_sp_defense' | 'iv_speed' | 'ev_hp' | 'ev_attack' | 'ev_defense' | 'ev_sp_attack' | 'ev_sp_defense' | 'ev_speed'>> = {},
): FullPokemonStats {
  const safeLevel = Math.max(MIN_LEVEL, Math.min(MAX_LEVEL, Math.floor(level)));
  const stat = (base: number, iv: number | undefined, ev: number | undefined, hp = false) =>
    Math.floor(((2 * base + Math.max(0, Math.min(31, Math.floor(iv ?? 0))) + Math.floor(Math.max(0, Math.min(252, Math.floor(ev ?? 0))) / 4)) * safeLevel) / 100) + (hp ? safeLevel + 10 : 5);
  return {
    max_hp: stat(species.base_hp, genetics.iv_hp, genetics.ev_hp, true),
    attack: stat(species.base_attack, genetics.iv_attack, genetics.ev_attack),
    defense: stat(species.base_defense, genetics.iv_defense, genetics.ev_defense),
    sp_attack: stat(species.base_sp_attack, genetics.iv_sp_attack, genetics.ev_sp_attack),
    sp_defense: stat(species.base_sp_defense, genetics.iv_sp_defense, genetics.ev_sp_defense),
    speed: stat(species.base_speed, genetics.iv_speed, genetics.ev_speed),
  };
}

/** Normaliza um PlayerPokemon garantindo que exp, sp_attack e sp_defense existam e sigam a Gen 3 */
export function normalizePokemonStats(pokemon: PlayerPokemon): PlayerPokemon {
  const level = Math.max(MIN_LEVEL, Math.min(MAX_LEVEL, Math.floor(pokemon.level)));
  const stats = calculatePokemonStats(pokemon.species, level, pokemon);
  const minExp = expForLevel(level);
  const exp = Math.max(minExp, Math.floor(pokemon.exp ?? minExp));

  return {
    ...pokemon,
    level,
    exp,
    max_hp: stats.max_hp,
    current_hp: Math.max(0, Math.min(stats.max_hp, Math.floor(pokemon.current_hp))),
    attack: stats.attack,
    defense: stats.defense,
    sp_attack: stats.sp_attack,
    sp_defense: stats.sp_defense,
    speed: stats.speed,
  };
}

/**
 * Fórmula Gen 3 (FireRed) de EXP ganha:
 * floor((multiplicadorBatalha * baseExp * nivelOponente) / 5)
 */
export function calculateExpGained(
  opponentType: OpponentType,
  opponentSpecies: PokemonSpecies,
  opponentLevel: number
): number {
  if (opponentType === 'PVP') return 0;
  const multiplier = opponentType === 'TRAINER' ? 1.5 : 1;
  const baseExp =
    opponentSpecies.base_exp && opponentSpecies.base_exp > 0
      ? opponentSpecies.base_exp
      : estimateBaseExp(opponentSpecies);
  const lv = Math.max(MIN_LEVEL, Math.min(MAX_LEVEL, Math.floor(opponentLevel)));
  return Math.max(1, Math.floor((multiplier * baseExp * lv) / 5));
}

export function getLevelExpProgress(level: number, exp: number): {
  currentInLevel: number;
  neededForNext: number;
  pct: number;
} {
  const lv = Math.max(MIN_LEVEL, Math.min(MAX_LEVEL, Math.floor(level)));
  if (lv >= MAX_LEVEL) {
    return { currentInLevel: 0, neededForNext: 1, pct: 100 };
  }
  const floorExp = expForLevel(lv);
  const nextExp = expForLevel(lv + 1);
  const span = Math.max(1, nextExp - floorExp);
  const currentInLevel = Math.max(0, Math.min(span, Math.floor(exp) - floorExp));
  return {
    currentInLevel,
    neededForNext: span,
    pct: Math.max(0, Math.min(100, (currentInLevel / span) * 100)),
  };
}

export function applyLocalExpGain(
  pokemon: PlayerPokemon,
  expGained: number
): { updated: PlayerPokemon; reward: ExpRewardSummary } {
  const norm = normalizePokemonStats(pokemon);
  const levelBefore = norm.level;
  const expBefore = norm.exp ?? expForLevel(levelBefore);
  const maxExp = expForLevel(MAX_LEVEL);
  const expAfter =
    levelBefore >= MAX_LEVEL
      ? maxExp
      : Math.min(maxExp, expBefore + Math.max(0, Math.floor(expGained)));

  let levelAfter = levelBefore;
  while (levelAfter < MAX_LEVEL && expAfter >= expForLevel(levelAfter + 1)) {
    levelAfter++;
  }

  const oldStats = calculatePokemonStats(norm.species, levelBefore, norm);
  const newStats = calculatePokemonStats(norm.species, levelAfter, norm);
  const statGains: StatGains = {
    max_hp: Math.max(0, newStats.max_hp - oldStats.max_hp),
    attack: Math.max(0, newStats.attack - oldStats.attack),
    defense: Math.max(0, newStats.defense - oldStats.defense),
    sp_attack: Math.max(0, newStats.sp_attack - oldStats.sp_attack),
    sp_defense: Math.max(0, newStats.sp_defense - oldStats.sp_defense),
    speed: Math.max(0, newStats.speed - oldStats.speed),
  };

  const nextHp =
    norm.current_hp > 0
      ? Math.min(newStats.max_hp, norm.current_hp + statGains.max_hp)
      : 0;

  const updated: PlayerPokemon = {
    ...norm,
    level: levelAfter,
    exp: expAfter,
    current_hp: nextHp,
    max_hp: newStats.max_hp,
    attack: newStats.attack,
    defense: newStats.defense,
    sp_attack: newStats.sp_attack,
    sp_defense: newStats.sp_defense,
    speed: newStats.speed,
  };

  const reward: ExpRewardSummary = {
    pokemonId: norm.id,
    nickname: norm.nickname,
    spriteUrl: norm.species.sprite_front_url,
    expGained,
    expBefore,
    expAfter,
    levelBefore,
    levelAfter,
    leveledUp: levelAfter > levelBefore,
    statGains,
  };

  return { updated, reward };
}
