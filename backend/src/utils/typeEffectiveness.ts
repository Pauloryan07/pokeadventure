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

/**
 * Calcula o multiplicador de dano do ataque conforme a tabela oficial de 18 tipos:
 * - Vantagem: 2.0
 * - Desvantagem: 0.5
 * - Normal: 1.0
 * Se o defensor tiver 2 tipos, multiplica fatorTipo1 * fatorTipo2 (4x, 2x, 1x, 0.5x ou 0.25x).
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

export function getEffectivenessLogSuffix(multiplier: number): string {
  if (multiplier >= 4) return ' É extremamente efetivo! (4x)';
  if (multiplier >= 2) return ' É super efetivo! (2x)';
  if (multiplier <= 0.25) return ' É pouquíssimo efetivo... (0.25x)';
  if (multiplier <= 0.5) return ' Não é muito efetivo... (0.5x)';
  return '';
}
