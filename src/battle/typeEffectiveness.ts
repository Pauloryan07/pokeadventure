export type PokemonTypePT =
  | 'Aço'
  | 'Água'
  | 'Dragão'
  | 'Elétrico'
  | 'Fada'
  | 'Fantasma'
  | 'Fogo'
  | 'Gelo'
  | 'Inseto'
  | 'Lutador'
  | 'Normal'
  | 'Pedra'
  | 'Planta'
  | 'Psíquico'
  | 'Sombrio'
  | 'Terra'
  | 'Venenoso'
  | 'Voador';

export const TYPE_CHART: Record<
  PokemonTypePT,
  { vantagem: PokemonTypePT[]; desvantagem: PokemonTypePT[] }
> = {
  Aço: { vantagem: ['Fada', 'Gelo', 'Pedra'], desvantagem: ['Fogo', 'Terra', 'Lutador'] },
  Água: { vantagem: ['Fogo', 'Terra', 'Pedra'], desvantagem: ['Elétrico', 'Planta'] },
  Dragão: { vantagem: ['Dragão'], desvantagem: ['Dragão', 'Fada', 'Gelo'] },
  Elétrico: { vantagem: ['Água', 'Voador'], desvantagem: ['Terra'] },
  Fada: { vantagem: ['Dragão', 'Lutador', 'Sombrio'], desvantagem: ['Aço', 'Venenoso'] },
  Fantasma: { vantagem: ['Fantasma', 'Psíquico'], desvantagem: ['Fantasma', 'Sombrio'] },
  Fogo: { vantagem: ['Aço', 'Gelo', 'Inseto', 'Planta'], desvantagem: ['Água', 'Pedra', 'Terra'] },
  Gelo: { vantagem: ['Dragão', 'Planta', 'Terra', 'Voador'], desvantagem: ['Aço', 'Fogo', 'Lutador', 'Pedra'] },
  Inseto: { vantagem: ['Planta', 'Psíquico', 'Sombrio'], desvantagem: ['Fogo', 'Pedra', 'Voador'] },
  Lutador: { vantagem: ['Aço', 'Gelo', 'Normal', 'Pedra', 'Sombrio'], desvantagem: ['Fada', 'Psíquico', 'Voador'] },
  Normal: { vantagem: [], desvantagem: ['Lutador'] },
  Pedra: { vantagem: ['Fogo', 'Gelo', 'Inseto', 'Voador'], desvantagem: ['Aço', 'Água', 'Lutador', 'Planta', 'Terra'] },
  Planta: { vantagem: ['Água', 'Pedra', 'Terra'], desvantagem: ['Gelo', 'Fogo', 'Inseto', 'Venenoso', 'Voador'] },
  Psíquico: { vantagem: ['Lutador', 'Venenoso'], desvantagem: ['Inseto', 'Fantasma', 'Sombrio'] },
  Sombrio: { vantagem: ['Fantasma', 'Psíquico'], desvantagem: ['Fada', 'Inseto', 'Lutador'] },
  Terra: { vantagem: ['Aço', 'Elétrico', 'Fogo', 'Pedra', 'Venenoso'], desvantagem: ['Água', 'Gelo', 'Planta'] },
  Venenoso: { vantagem: ['Fada', 'Planta'], desvantagem: ['Psíquico', 'Terra'] },
  Voador: { vantagem: ['Inseto', 'Lutador', 'Planta'], desvantagem: ['Elétrico', 'Gelo', 'Pedra'] },
};

const TYPE_ALIAS_MAP: Record<string, PokemonTypePT> = {
  // Português (com e sem acento)
  aco: 'Aço',
  agua: 'Água',
  dragao: 'Dragão',
  eletrico: 'Elétrico',
  fada: 'Fada',
  fantasma: 'Fantasma',
  fogo: 'Fogo',
  gelo: 'Gelo',
  inseto: 'Inseto',
  lutador: 'Lutador',
  normal: 'Normal',
  pedra: 'Pedra',
  planta: 'Planta',
  grama: 'Planta',
  psiquico: 'Psíquico',
  sombrio: 'Sombrio',
  noturno: 'Sombrio',
  terra: 'Terra',
  terrestre: 'Terra',
  venenoso: 'Venenoso',
  veneno: 'Venenoso',
  voador: 'Voador',

  // Inglês (PokéAPI / banco de dados)
  steel: 'Aço',
  water: 'Água',
  dragon: 'Dragão',
  electric: 'Elétrico',
  fairy: 'Fada',
  ghost: 'Fantasma',
  fire: 'Fogo',
  ice: 'Gelo',
  bug: 'Inseto',
  fighting: 'Lutador',
  rock: 'Pedra',
  grass: 'Planta',
  psychic: 'Psíquico',
  dark: 'Sombrio',
  ground: 'Terra',
  poison: 'Venenoso',
  flying: 'Voador',
};

function stripAccentsLower(value: string): string {
  return value
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function normalizePokemonType(rawType: string | null | undefined): PokemonTypePT | null {
  if (!rawType) return null;
  const key = stripAccentsLower(rawType);
  return TYPE_ALIAS_MAP[key] ?? null;
}

export function formatPokemonTypePT(rawType: string | null | undefined): string {
  const normalized = normalizePokemonType(rawType);
  return normalized ?? (rawType ? rawType.trim() : 'Normal');
}

/**
 * Calcula o multiplicador de dano de um ataque contra 1 ou 2 tipos defensores:
 * - Vantagem: 2.0
 * - Desvantagem: 0.5
 * - Normal: 1.0
 * Para 2 tipos defensores: fatorTipo1 * fatorTipo2 (4x, 2x, 1x, 0.5x ou 0.25x).
 */
export function getTypeMultiplier(
  attackType: string | null | undefined,
  defenderTypes: string | Array<string | null | undefined>
): number {
  const atk = normalizePokemonType(attackType);
  if (!atk) return 1.0;

  const entry = TYPE_CHART[atk];
  const rawList = Array.isArray(defenderTypes) ? defenderTypes : [defenderTypes];
  const uniqueDefenders = new Set<PokemonTypePT>();

  for (const raw of rawList) {
    const def = normalizePokemonType(raw);
    if (def) uniqueDefenders.add(def);
  }

  let multiplier = 1.0;
  for (const defType of uniqueDefenders) {
    if (entry.vantagem.includes(defType)) {
      multiplier *= 2.0;
    } else if (entry.desvantagem.includes(defType)) {
      multiplier *= 0.5;
    }
  }

  return multiplier;
}

export type EffectivenessTier = 'SUPER' | 'NORMAL' | 'WEAK';

export function getEffectivenessTier(multiplier: number): EffectivenessTier {
  if (multiplier > 1.01) return 'SUPER';
  if (multiplier < 0.99) return 'WEAK';
  return 'NORMAL';
}

export function formatMultiplierBadge(multiplier: number): string {
  if (multiplier === 4) return '4x';
  if (multiplier === 2) return '2x';
  if (multiplier === 0.5) return '0.5x';
  if (multiplier === 0.25) return '0.25x';
  return `${Number(multiplier.toFixed(2))}x`;
}

export function getEffectivenessMessage(multiplier: number): string | null {
  if (multiplier >= 4) return 'É extremamente efetivo! (4x)';
  if (multiplier >= 2) return 'É super efetivo! (2x)';
  if (multiplier <= 0.25) return 'É pouquíssimo efetivo... (0.25x)';
  if (multiplier <= 0.5) return 'Não é muito efetivo... (0.5x)';
  return null;
}

export const TYPE_HEX_COLORS: Record<PokemonTypePT, { bg: string; accent: string }> = {
  Aço: { bg: '#475569', accent: '#94a3b8' },
  Água: { bg: '#0369a1', accent: '#38bdf8' },
  Dragão: { bg: '#4f46e5', accent: '#818cf8' },
  Elétrico: { bg: '#a16207', accent: '#facc15' },
  Fada: { bg: '#be185d', accent: '#f9a8d4' },
  Fantasma: { bg: '#4338ca', accent: '#818cf8' },
  Fogo: { bg: '#c2410c', accent: '#f97316' },
  Gelo: { bg: '#0e7490', accent: '#67e8f9' },
  Inseto: { bg: '#4d7c0f', accent: '#84cc16' },
  Lutador: { bg: '#b91c1c', accent: '#ef4444' },
  Normal: { bg: '#57534e', accent: '#a8a29e' },
  Pedra: { bg: '#78716c', accent: '#d6d3d1' },
  Planta: { bg: '#15803d', accent: '#34d399' },
  Psíquico: { bg: '#be185d', accent: '#f472b6' },
  Sombrio: { bg: '#334155', accent: '#94a3b8' },
  Terra: { bg: '#92400e', accent: '#d97706' },
  Venenoso: { bg: '#7e22ce', accent: '#c084fc' },
  Voador: { bg: '#0284c7', accent: '#7dd3fc' },
};

export function getTypePalette(rawType: string | null | undefined): { bg: string; accent: string } {
  const pt = normalizePokemonType(rawType);
  if (!pt) return { bg: '#1f3a34', accent: '#34d399' };
  return TYPE_HEX_COLORS[pt];
}
