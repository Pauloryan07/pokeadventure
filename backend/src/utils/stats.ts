import { PokemonSpecies } from '../models/types.js';

export interface CalculatedStats {
  max_hp: number;
  attack: number;
  defense: number;
  speed: number;
}

/**
 * Fórmula clássica simplificada baseada nos base_stats e no level do Pokémon.
 * - HP: floor((2 * base_hp * level) / 100) + level + 10
 * - Demais status: floor((2 * base_stat * level) / 100) + 5
 */
export function calculatePokemonStats(
  species: Pick<PokemonSpecies, 'base_hp' | 'base_attack' | 'base_defense' | 'base_speed'>,
  level: number
): CalculatedStats {
  const safeLevel = Math.max(1, Math.min(100, Math.floor(level)));

  const max_hp = Math.floor((2 * species.base_hp * safeLevel) / 100) + safeLevel + 10;
  const attack = Math.floor((2 * species.base_attack * safeLevel) / 100) + 5;
  const defense = Math.floor((2 * species.base_defense * safeLevel) / 100) + 5;
  const speed = Math.floor((2 * species.base_speed * safeLevel) / 100) + 5;

  return { max_hp, attack, defense, speed };
}

/**
 * Calcula dano físico/especial simplificado com leve variação aleatória (0.85 a 1.00).
 * Se o alvo estiver em postura defensiva (usou Defesa na rodada), reduz o dano em 45%.
 */
export function calculateDamage(params: {
  attackerLevel: number;
  attackerAttack: number;
  defenderDefense: number;
  movePower: number;
  defenderGuarding?: boolean;
}): number {
  const { attackerLevel, attackerAttack, defenderDefense, movePower, defenderGuarding } = params;
  if (movePower <= 0) return 0;

  const baseDamage =
    (((2 * attackerLevel) / 5 + 2) * movePower * (attackerAttack / Math.max(1, defenderDefense))) /
      50 +
    2;

  const variance = 0.85 + Math.random() * 0.15;
  const guardMultiplier = defenderGuarding ? 0.55 : 1;

  return Math.max(1, Math.floor(baseDamage * variance * guardMultiplier));
}
