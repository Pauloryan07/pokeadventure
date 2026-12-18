export interface StarterOption {
  pokedexNumber: number;
  name: string;
  generation: number;
  region: string;
  types: string[];
  spriteUrl: string;
  fallbackSpriteUrl: string;
}

export interface StarterGenerationGroup {
  generation: number;
  label: string;
  region: string;
  starters: StarterOption[];
}

function starter(
  generation: number,
  region: string,
  pokedexNumber: number,
  name: string,
  types: string[]
): StarterOption {
  return {
    pokedexNumber,
    name,
    generation,
    region,
    types,
    spriteUrl: `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/${pokedexNumber}.png`,
    fallbackSpriteUrl: `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/${pokedexNumber}.png`,
  };
}

export const STARTER_GENERATIONS: StarterGenerationGroup[] = [
  {
    generation: 1,
    label: 'GEN 1',
    region: 'KANTO',
    starters: [
      starter(1, 'Kanto', 1, 'Bulbasaur', ['Grass', 'Poison']),
      starter(1, 'Kanto', 4, 'Charmander', ['Fire']),
      starter(1, 'Kanto', 7, 'Squirtle', ['Water']),
    ],
  },
  {
    generation: 2,
    label: 'GEN 2',
    region: 'JOHTO',
    starters: [
      starter(2, 'Johto', 152, 'Chikorita', ['Grass']),
      starter(2, 'Johto', 155, 'Cyndaquil', ['Fire']),
      starter(2, 'Johto', 158, 'Totodile', ['Water']),
    ],
  },
  {
    generation: 3,
    label: 'GEN 3',
    region: 'ELDORIA',
    starters: [
      starter(3, 'Eldoria', 252, 'Treecko', ['Grass']),
      starter(3, 'Eldoria', 255, 'Torchic', ['Fire']),
      starter(3, 'Eldoria', 258, 'Mudkip', ['Water']),
    ],
  },
  {
    generation: 4,
    label: 'GEN 4',
    region: 'SINNOH',
    starters: [
      starter(4, 'Sinnoh', 387, 'Turtwig', ['Grass']),
      starter(4, 'Sinnoh', 390, 'Chimchar', ['Fire']),
      starter(4, 'Sinnoh', 393, 'Piplup', ['Water']),
    ],
  },
  {
    generation: 5,
    label: 'GEN 5',
    region: 'UNOVA',
    starters: [
      starter(5, 'Unova', 495, 'Snivy', ['Grass']),
      starter(5, 'Unova', 498, 'Tepig', ['Fire']),
      starter(5, 'Unova', 501, 'Oshawott', ['Water']),
    ],
  },
  {
    generation: 6,
    label: 'GEN 6',
    region: 'KALOS',
    starters: [
      starter(6, 'Kalos', 650, 'Chespin', ['Grass']),
      starter(6, 'Kalos', 653, 'Fennekin', ['Fire']),
      starter(6, 'Kalos', 656, 'Froakie', ['Water']),
    ],
  },
  {
    generation: 7,
    label: 'GEN 7',
    region: 'ALOLA',
    starters: [
      starter(7, 'Alola', 722, 'Rowlet', ['Grass', 'Flying']),
      starter(7, 'Alola', 725, 'Litten', ['Fire']),
      starter(7, 'Alola', 728, 'Popplio', ['Water']),
    ],
  },
  {
    generation: 8,
    label: 'GEN 8',
    region: 'GALAR',
    starters: [
      starter(8, 'Galar', 810, 'Grookey', ['Grass']),
      starter(8, 'Galar', 813, 'Scorbunny', ['Fire']),
      starter(8, 'Galar', 816, 'Sobble', ['Water']),
    ],
  },
  {
    generation: 9,
    label: 'GEN 9',
    region: 'PALDEA',
    starters: [
      starter(9, 'Paldea', 906, 'Sprigatito', ['Grass']),
      starter(9, 'Paldea', 909, 'Fuecoco', ['Fire']),
      starter(9, 'Paldea', 912, 'Quaxly', ['Water']),
    ],
  },
];

export const ALL_STARTER_OPTIONS: StarterOption[] = STARTER_GENERATIONS.flatMap((g) => g.starters);

export const TYPE_PT_LABEL: Record<string, string> = {
  Steel: 'AÇO',
  Water: 'ÁGUA',
  Dragon: 'DRAGÃO',
  Electric: 'ELÉTRICO',
  Fairy: 'FADA',
  Ghost: 'FANTASMA',
  Fire: 'FOGO',
  Ice: 'GELO',
  Bug: 'INSETO',
  Fighting: 'LUTADOR',
  Normal: 'NORMAL',
  Rock: 'PEDRA',
  Grass: 'PLANTA',
  Psychic: 'PSÍQUICO',
  Dark: 'SOMBRIO',
  Ground: 'TERRA',
  Poison: 'VENENOSO',
  Flying: 'VOADOR',
};

export const TYPE_BADGE_COLORS: Record<string, string> = {
  Steel: '#475569',
  Water: '#1c74c7',
  Dragon: '#4f46e5',
  Electric: '#a16207',
  Fairy: '#be185d',
  Ghost: '#4338ca',
  Fire: '#d9531e',
  Ice: '#0e7490',
  Bug: '#4d7c0f',
  Fighting: '#b91c1c',
  Normal: '#57534e',
  Rock: '#78716c',
  Grass: '#2e8b47',
  Psychic: '#be185d',
  Dark: '#334155',
  Ground: '#92400e',
  Poison: '#8636a8',
  Flying: '#5b8fd9',
};
