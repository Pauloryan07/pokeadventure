import { OpponentType, PokemonSpecies, StatGains } from '../models/types.js';
import { getPokemonNature, type NatureStat } from '../data/natures.js';
import { getTypeMultiplier } from './typeEffectiveness.js';

export const MIN_LEVEL = 1;
export const MAX_LEVEL = 100;
export const STARTER_LEVEL = 5;

export interface CalculatedStats {
  max_hp: number;
  attack: number;
  defense: number;
  sp_attack: number;
  sp_defense: number;
  speed: number;
}

export interface PokemonGenetics {
  iv_hp?: number; iv_attack?: number; iv_defense?: number;
  iv_sp_attack?: number; iv_sp_defense?: number; iv_speed?: number;
  ev_hp?: number; ev_attack?: number; ev_defense?: number;
  ev_sp_attack?: number; ev_sp_defense?: number; ev_speed?: number;
  nature?: string | null;
}

/**
 * Curva Medium Fast da Gen 3 (FireRed):
 * EXP total acumulada para o início do nível L é L³ (nível 1 = 0, nível 5 = 125).
 */
export function expForLevel(level: number): number {
  const lv = Math.max(MIN_LEVEL, Math.min(MAX_LEVEL, Math.floor(level)));
  return lv <= 1 ? 0 : lv * lv * lv;
}

/**
 * Estima base_exp proporcional aos Base Stats quando o dado oficial da PokéAPI não está disponível.
 */
export function estimateBaseExp(
  species: Pick<
    PokemonSpecies,
    'base_hp' | 'base_attack' | 'base_defense' | 'base_sp_attack' | 'base_sp_defense' | 'base_speed'
  >
): number {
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
 * Fórmula Gen 3 (Pokémon FireRed) de EXP ganha ao derrotar um oponente:
 * floor((multiplicadorBatalha * baseExp * nivelOponente) / 5)
 * - Selvagem: multiplicador = 1
 * - Treinador: multiplicador = 1.5
 */
export function calculateExpGained(params: {
  opponentType: OpponentType;
  opponentSpecies: PokemonSpecies;
  opponentLevel: number;
}): number {
  const multiplier = params.opponentType === 'TRAINER' ? 1.5 : 1;
  const baseExp =
    params.opponentSpecies.base_exp > 0
      ? params.opponentSpecies.base_exp
      : estimateBaseExp(params.opponentSpecies);
  const lv = Math.max(MIN_LEVEL, Math.min(MAX_LEVEL, Math.floor(params.opponentLevel)));
  return Math.max(1, Math.floor((multiplier * baseExp * lv) / 5));
}

/**
 * Fórmula Pokémon FireRed (Gen 3) para os 6 atributos usando Base Stats, IVs, EVs e Nature.
 * HP não recebe modificador de Nature; os outros atributos recebem o ajuste de 10%.
 */
export function calculatePokemonStats(
  species: Pick<
    PokemonSpecies,
    'base_hp' | 'base_attack' | 'base_defense' | 'base_sp_attack' | 'base_sp_defense' | 'base_speed'
  >,
  level: number,
  genetics: PokemonGenetics = {},
): CalculatedStats {
  const safeLevel = Math.max(MIN_LEVEL, Math.min(MAX_LEVEL, Math.floor(level)));
  const nature = getPokemonNature(genetics.nature);
  const stat = (
    base: number,
    iv: number | undefined,
    ev: number | undefined,
    key: NatureStat | null = null,
    hp = false,
  ) => {
    const raw = Math.floor(((2 * base + Math.max(0, Math.min(31, Math.floor(iv ?? 0))) + Math.floor(Math.max(0, Math.min(252, Math.floor(ev ?? 0))) / 4)) * safeLevel) / 100) + (hp ? safeLevel + 10 : 5);
    if (hp) return raw;
    if (key && nature.increasedStat === key) return Math.floor(raw * 1.1);
    if (key && nature.decreasedStat === key) return Math.floor(raw * 0.9);
    return raw;
  };

  const max_hp = stat(species.base_hp, genetics.iv_hp, genetics.ev_hp, null, true);
  const attack = stat(species.base_attack, genetics.iv_attack, genetics.ev_attack, 'attack');
  const defense = stat(species.base_defense, genetics.iv_defense, genetics.ev_defense, 'defense');
  const sp_attack = stat(species.base_sp_attack, genetics.iv_sp_attack, genetics.ev_sp_attack, 'sp_attack');
  const sp_defense = stat(species.base_sp_defense, genetics.iv_sp_defense, genetics.ev_sp_defense, 'sp_defense');
  const speed = stat(species.base_speed, genetics.iv_speed, genetics.ev_speed, 'speed');

  return { max_hp, attack, defense, sp_attack, sp_defense, speed };
}

/**
 * Aplica EXP ganha, processa múltiplos level ups preservando EXP excedente
 * e recalcula os 6 atributos + ganhos exatos de cada atributo.
 */
export function applyExperienceGain(params: {
  species: PokemonSpecies;
  currentLevel: number;
  currentExp: number;
  currentHp: number;
  expGained: number;
  genetics?: PokemonGenetics;
}): {
  levelBefore: number;
  levelAfter: number;
  expBefore: number;
  expAfter: number;
  leveledUp: boolean;
  newStats: CalculatedStats;
  newCurrentHp: number;
  statGains: StatGains;
} {
  const levelBefore = Math.max(MIN_LEVEL, Math.min(MAX_LEVEL, Math.floor(params.currentLevel)));
  const minExpForCurrent = expForLevel(levelBefore);
  const expBefore = Math.max(minExpForCurrent, Math.floor(params.currentExp));
  const maxExp = expForLevel(MAX_LEVEL);
  const expAfter =
    levelBefore >= MAX_LEVEL
      ? maxExp
      : Math.min(maxExp, expBefore + Math.max(0, Math.floor(params.expGained)));

  let levelAfter = levelBefore;
  while (levelAfter < MAX_LEVEL && expAfter >= expForLevel(levelAfter + 1)) {
    levelAfter++;
  }

  const oldStats = calculatePokemonStats(params.species, levelBefore, params.genetics);
  const newStats = calculatePokemonStats(params.species, levelAfter, params.genetics);

  const statGains: StatGains = {
    max_hp: Math.max(0, newStats.max_hp - oldStats.max_hp),
    attack: Math.max(0, newStats.attack - oldStats.attack),
    defense: Math.max(0, newStats.defense - oldStats.defense),
    sp_attack: Math.max(0, newStats.sp_attack - oldStats.sp_attack),
    sp_defense: Math.max(0, newStats.sp_defense - oldStats.sp_defense),
    speed: Math.max(0, newStats.speed - oldStats.speed),
  };

  const baseCurrentHp = Math.max(0, Math.min(oldStats.max_hp, Math.floor(params.currentHp)));
  const newCurrentHp =
    baseCurrentHp > 0
      ? Math.min(newStats.max_hp, baseCurrentHp + statGains.max_hp)
      : 0;

  return {
    levelBefore,
    levelAfter,
    expBefore,
    expAfter,
    leveledUp: levelAfter > levelBefore,
    newStats,
    newCurrentHp,
    statGains,
  };
}

/**
 * Calcula dano físico/especial com multiplicador de tipos (2x, 0.5x, 1x, 4x, 0.25x)
 * e leve variação aleatória (0.85 a 1.00).
 * Se o alvo estiver em postura defensiva (usou Defesa na rodada), reduz o dano em 45%.
 */
export function calculateDamage(params: {
  attackerLevel: number;
  attackerAttack: number;
  defenderDefense: number;
  movePower: number;
  defenderGuarding?: boolean;
  attackType?: string;
  defenderTypes?: Array<string | null | undefined>;
}): number {
  const {
    attackerLevel,
    attackerAttack,
    defenderDefense,
    movePower,
    defenderGuarding,
    attackType,
    defenderTypes,
  } = params;
  if (movePower <= 0) return 0;

  const baseDamage =
    (((2 * attackerLevel) / 5 + 2) * movePower * (attackerAttack / Math.max(1, defenderDefense))) /
      50 +
    2;

  const variance = 0.85 + Math.random() * 0.15;
  const guardMultiplier = defenderGuarding ? 0.55 : 1;
  const typeMultiplier =
    attackType && defenderTypes ? getTypeMultiplier(attackType, defenderTypes) : 1.0;

  return Math.max(1, Math.floor(baseDamage * variance * guardMultiplier * typeMultiplier));
}
