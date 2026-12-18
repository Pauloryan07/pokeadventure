import { UpsertSpeciesInput } from '../repositories/species.repository.js';

export interface StarterSpec extends UpsertSpeciesInput {
  generation: number;
  region: string;
}

function makeStarter(
  generation: number,
  region: string,
  pokedex_number: number,
  name: string,
  type_primary: string,
  type_secondary: string | null,
  stats: [number, number, number, number, number, number],
  base_exp: number
): StarterSpec {
  const [base_hp, base_attack, base_defense, base_sp_attack, base_sp_defense, base_speed] = stats;
  const front = `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/${pokedex_number}.png`;
  const back = `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/back/${pokedex_number}.png`;
  return {
    generation,
    region,
    pokedex_number,
    name,
    type_primary,
    type_secondary,
    base_hp,
    base_attack,
    base_defense,
    base_sp_attack,
    base_sp_defense,
    base_speed,
    base_exp,
    sprite_front_url: front,
    sprite_back_url: back,
    sprite_icon_url: front,
  };
}

/** Todos os 27 Pokémon iniciais oficiais da 1ª à 9ª Geração com base stats e base_exp reais */
export const ALL_STARTERS: StarterSpec[] = [
  // Gen 1 — Kanto
  makeStarter(1, 'Kanto', 1, 'Bulbasaur', 'Grass', 'Poison', [45, 49, 49, 65, 65, 45], 64),
  makeStarter(1, 'Kanto', 4, 'Charmander', 'Fire', null, [39, 52, 43, 60, 50, 65], 62),
  makeStarter(1, 'Kanto', 7, 'Squirtle', 'Water', null, [44, 48, 65, 50, 64, 43], 63),

  // Gen 2 — Johto
  makeStarter(2, 'Johto', 152, 'Chikorita', 'Grass', null, [45, 49, 65, 49, 65, 45], 64),
  makeStarter(2, 'Johto', 155, 'Cyndaquil', 'Fire', null, [39, 52, 43, 60, 50, 65], 62),
  makeStarter(2, 'Johto', 158, 'Totodile', 'Water', null, [50, 65, 64, 44, 48, 43], 63),

  // Gen 3 — Hoenn
  makeStarter(3, 'Eldoria', 252, 'Treecko', 'Grass', null, [40, 45, 35, 65, 55, 70], 62),
  makeStarter(3, 'Eldoria', 255, 'Torchic', 'Fire', null, [45, 60, 40, 70, 50, 45], 62),
  makeStarter(3, 'Eldoria', 258, 'Mudkip', 'Water', null, [50, 70, 50, 50, 50, 40], 62),

  // Gen 4 — Sinnoh
  makeStarter(4, 'Sinnoh', 387, 'Turtwig', 'Grass', null, [55, 68, 64, 45, 55, 31], 64),
  makeStarter(4, 'Sinnoh', 390, 'Chimchar', 'Fire', null, [44, 58, 44, 58, 44, 61], 62),
  makeStarter(4, 'Sinnoh', 393, 'Piplup', 'Water', null, [53, 51, 53, 61, 56, 40], 63),

  // Gen 5 — Unova
  makeStarter(5, 'Unova', 495, 'Snivy', 'Grass', null, [45, 45, 55, 45, 55, 63], 62),
  makeStarter(5, 'Unova', 498, 'Tepig', 'Fire', null, [65, 63, 45, 45, 45, 45], 62),
  makeStarter(5, 'Unova', 501, 'Oshawott', 'Water', null, [55, 55, 45, 63, 45, 45], 62),

  // Gen 6 — Kalos
  makeStarter(6, 'Kalos', 650, 'Chespin', 'Grass', null, [56, 61, 65, 48, 45, 38], 63),
  makeStarter(6, 'Kalos', 653, 'Fennekin', 'Fire', null, [40, 45, 40, 62, 60, 60], 61),
  makeStarter(6, 'Kalos', 656, 'Froakie', 'Water', null, [41, 56, 40, 62, 44, 71], 63),

  // Gen 7 — Alola
  makeStarter(7, 'Alola', 722, 'Rowlet', 'Grass', 'Flying', [68, 55, 55, 50, 50, 42], 64),
  makeStarter(7, 'Alola', 725, 'Litten', 'Fire', null, [45, 65, 40, 60, 40, 70], 64),
  makeStarter(7, 'Alola', 728, 'Popplio', 'Water', null, [50, 54, 54, 66, 56, 40], 64),

  // Gen 8 — Galar
  makeStarter(8, 'Galar', 810, 'Grookey', 'Grass', null, [50, 65, 50, 40, 40, 65], 62),
  makeStarter(8, 'Galar', 813, 'Scorbunny', 'Fire', null, [50, 71, 40, 40, 40, 69], 62),
  makeStarter(8, 'Galar', 816, 'Sobble', 'Water', null, [50, 40, 40, 70, 40, 70], 62),

  // Gen 9 — Paldea
  makeStarter(9, 'Paldea', 906, 'Sprigatito', 'Grass', null, [40, 61, 54, 45, 45, 65], 62),
  makeStarter(9, 'Paldea', 909, 'Fuecoco', 'Fire', null, [67, 45, 59, 63, 40, 36], 62),
  makeStarter(9, 'Paldea', 912, 'Quaxly', 'Water', null, [55, 65, 45, 50, 45, 50], 62),
];

export const STARTER_BY_POKEDEX = new Map<number, StarterSpec>(
  ALL_STARTERS.map((s) => [s.pokedex_number, s])
);
