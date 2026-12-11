import { UpsertSpeciesInput } from '../repositories/species.repository.js';

export interface LocalEvolutionRule {
  from_pokedex_number: number;
  to_pokedex_number: number;
  to_species_name: string;
  min_level: number;
}

function makeSpeciesFallback(
  pokedex_number: number,
  name: string,
  type_primary: string,
  type_secondary: string | null,
  stats: [number, number, number, number, number, number],
  base_exp: number
): UpsertSpeciesInput {
  const [base_hp, base_attack, base_defense, base_sp_attack, base_sp_defense, base_speed] = stats;
  const front =
    pokedex_number <= 151
      ? `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/versions/generation-iii/firered-leafgreen/${pokedex_number}.png`
      : pokedex_number <= 386
      ? `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/versions/generation-iii/emerald/${pokedex_number}.png`
      : `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/${pokedex_number}.png`;
  const back =
    pokedex_number <= 151
      ? `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/versions/generation-iii/firered-leafgreen/back/${pokedex_number}.png`
      : pokedex_number <= 386
      ? `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/versions/generation-iii/emerald/back/${pokedex_number}.png`
      : `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/back/${pokedex_number}.png`;
  const icon = `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/${pokedex_number}.png`;

  return {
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
    sprite_icon_url: icon,
  };
}

/**
 * Tabela local garantida de evoluções por nível:
 * - Todos os 27 Iniciais das Gerações 1 a 9 (linhas evolutivas completas com níveis oficiais exatos)
 * - Pokémon selvagens presentes no mapa de Hoenn e clássicos
 */
export const LOCAL_EVOLUTION_RULES: LocalEvolutionRule[] = [
  // =========================================================================
  // GEN 1 — KANTO STARTERS
  // =========================================================================
  { from_pokedex_number: 1, to_pokedex_number: 2, to_species_name: 'Ivysaur', min_level: 16 },
  { from_pokedex_number: 2, to_pokedex_number: 3, to_species_name: 'Venusaur', min_level: 32 },
  { from_pokedex_number: 4, to_pokedex_number: 5, to_species_name: 'Charmeleon', min_level: 16 },
  { from_pokedex_number: 5, to_pokedex_number: 6, to_species_name: 'Charizard', min_level: 36 },
  { from_pokedex_number: 7, to_pokedex_number: 8, to_species_name: 'Wartortle', min_level: 16 },
  { from_pokedex_number: 8, to_pokedex_number: 9, to_species_name: 'Blastoise', min_level: 36 },

  // =========================================================================
  // GEN 2 — JOHTO STARTERS
  // =========================================================================
  { from_pokedex_number: 152, to_pokedex_number: 153, to_species_name: 'Bayleef', min_level: 16 },
  { from_pokedex_number: 153, to_pokedex_number: 154, to_species_name: 'Meganium', min_level: 32 },
  { from_pokedex_number: 155, to_pokedex_number: 156, to_species_name: 'Quilava', min_level: 14 },
  { from_pokedex_number: 156, to_pokedex_number: 157, to_species_name: 'Typhlosion', min_level: 36 },
  { from_pokedex_number: 158, to_pokedex_number: 159, to_species_name: 'Croconaw', min_level: 18 },
  { from_pokedex_number: 159, to_pokedex_number: 160, to_species_name: 'Feraligatr', min_level: 30 },

  // =========================================================================
  // GEN 3 — HOENN STARTERS
  // =========================================================================
  { from_pokedex_number: 252, to_pokedex_number: 253, to_species_name: 'Grovyle', min_level: 16 },
  { from_pokedex_number: 253, to_pokedex_number: 254, to_species_name: 'Sceptile', min_level: 36 },
  { from_pokedex_number: 255, to_pokedex_number: 256, to_species_name: 'Combusken', min_level: 16 },
  { from_pokedex_number: 256, to_pokedex_number: 257, to_species_name: 'Blaziken', min_level: 36 },
  { from_pokedex_number: 258, to_pokedex_number: 259, to_species_name: 'Marshtomp', min_level: 16 },
  { from_pokedex_number: 259, to_pokedex_number: 260, to_species_name: 'Swampert', min_level: 36 },

  // =========================================================================
  // GEN 4 — SINNOH STARTERS
  // =========================================================================
  { from_pokedex_number: 387, to_pokedex_number: 388, to_species_name: 'Grotle', min_level: 18 },
  { from_pokedex_number: 388, to_pokedex_number: 389, to_species_name: 'Torterra', min_level: 32 },
  { from_pokedex_number: 390, to_pokedex_number: 391, to_species_name: 'Monferno', min_level: 14 },
  { from_pokedex_number: 391, to_pokedex_number: 392, to_species_name: 'Infernape', min_level: 36 },
  { from_pokedex_number: 393, to_pokedex_number: 394, to_species_name: 'Prinplup', min_level: 16 },
  { from_pokedex_number: 394, to_pokedex_number: 395, to_species_name: 'Empoleon', min_level: 36 },

  // =========================================================================
  // GEN 5 — UNOVA STARTERS
  // =========================================================================
  { from_pokedex_number: 495, to_pokedex_number: 496, to_species_name: 'Servine', min_level: 17 },
  { from_pokedex_number: 496, to_pokedex_number: 497, to_species_name: 'Serperior', min_level: 36 },
  { from_pokedex_number: 498, to_pokedex_number: 499, to_species_name: 'Pignite', min_level: 17 },
  { from_pokedex_number: 499, to_pokedex_number: 500, to_species_name: 'Emboar', min_level: 36 },
  { from_pokedex_number: 501, to_pokedex_number: 502, to_species_name: 'Dewott', min_level: 17 },
  { from_pokedex_number: 502, to_pokedex_number: 503, to_species_name: 'Samurott', min_level: 36 },

  // =========================================================================
  // GEN 6 — KALOS STARTERS
  // =========================================================================
  { from_pokedex_number: 650, to_pokedex_number: 651, to_species_name: 'Quilladin', min_level: 16 },
  { from_pokedex_number: 651, to_pokedex_number: 652, to_species_name: 'Chesnaught', min_level: 36 },
  { from_pokedex_number: 653, to_pokedex_number: 654, to_species_name: 'Braixen', min_level: 16 },
  { from_pokedex_number: 654, to_pokedex_number: 655, to_species_name: 'Delphox', min_level: 36 },
  { from_pokedex_number: 656, to_pokedex_number: 657, to_species_name: 'Frogadier', min_level: 16 },
  { from_pokedex_number: 657, to_pokedex_number: 658, to_species_name: 'Greninja', min_level: 36 },

  // =========================================================================
  // GEN 7 — ALOLA STARTERS
  // =========================================================================
  { from_pokedex_number: 722, to_pokedex_number: 723, to_species_name: 'Dartrix', min_level: 17 },
  { from_pokedex_number: 723, to_pokedex_number: 724, to_species_name: 'Decidueye', min_level: 34 },
  { from_pokedex_number: 725, to_pokedex_number: 726, to_species_name: 'Torracat', min_level: 17 },
  { from_pokedex_number: 726, to_pokedex_number: 727, to_species_name: 'Incineroar', min_level: 34 },
  { from_pokedex_number: 728, to_pokedex_number: 729, to_species_name: 'Brionne', min_level: 17 },
  { from_pokedex_number: 729, to_pokedex_number: 730, to_species_name: 'Primarina', min_level: 34 },

  // =========================================================================
  // GEN 8 — GALAR STARTERS
  // =========================================================================
  { from_pokedex_number: 810, to_pokedex_number: 811, to_species_name: 'Thwackey', min_level: 16 },
  { from_pokedex_number: 811, to_pokedex_number: 812, to_species_name: 'Rillaboom', min_level: 35 },
  { from_pokedex_number: 813, to_pokedex_number: 814, to_species_name: 'Raboot', min_level: 16 },
  { from_pokedex_number: 814, to_pokedex_number: 815, to_species_name: 'Cinderace', min_level: 35 },
  { from_pokedex_number: 816, to_pokedex_number: 817, to_species_name: 'Drizzile', min_level: 16 },
  { from_pokedex_number: 817, to_pokedex_number: 818, to_species_name: 'Inteleon', min_level: 35 },

  // =========================================================================
  // GEN 9 — PALDEA STARTERS
  // =========================================================================
  { from_pokedex_number: 906, to_pokedex_number: 907, to_species_name: 'Floragato', min_level: 16 },
  { from_pokedex_number: 907, to_pokedex_number: 908, to_species_name: 'Meowscarada', min_level: 36 },
  { from_pokedex_number: 909, to_pokedex_number: 910, to_species_name: 'Crocalor', min_level: 16 },
  { from_pokedex_number: 910, to_pokedex_number: 911, to_species_name: 'Skeledirge', min_level: 36 },
  { from_pokedex_number: 912, to_pokedex_number: 913, to_species_name: 'Quaxwell', min_level: 16 },
  { from_pokedex_number: 913, to_pokedex_number: 914, to_species_name: 'Quaquaval', min_level: 36 },

  // =========================================================================
  // SELVAGENS CLÁSSICOS & MAPA DE HOENN
  // =========================================================================
  { from_pokedex_number: 10, to_pokedex_number: 11, to_species_name: 'Metapod', min_level: 7 },
  { from_pokedex_number: 11, to_pokedex_number: 12, to_species_name: 'Butterfree', min_level: 10 },
  { from_pokedex_number: 13, to_pokedex_number: 14, to_species_name: 'Kakuna', min_level: 7 },
  { from_pokedex_number: 14, to_pokedex_number: 15, to_species_name: 'Beedrill', min_level: 10 },
  { from_pokedex_number: 16, to_pokedex_number: 17, to_species_name: 'Pidgeotto', min_level: 18 },
  { from_pokedex_number: 17, to_pokedex_number: 18, to_species_name: 'Pidgeot', min_level: 36 },
  { from_pokedex_number: 19, to_pokedex_number: 20, to_species_name: 'Raticate', min_level: 20 },
  { from_pokedex_number: 52, to_pokedex_number: 53, to_species_name: 'Persian', min_level: 28 },
  { from_pokedex_number: 54, to_pokedex_number: 55, to_species_name: 'Golduck', min_level: 33 },
  { from_pokedex_number: 63, to_pokedex_number: 64, to_species_name: 'Kadabra', min_level: 16 },
  { from_pokedex_number: 66, to_pokedex_number: 67, to_species_name: 'Machoke', min_level: 28 },
  { from_pokedex_number: 72, to_pokedex_number: 73, to_species_name: 'Tentacruel', min_level: 30 },
  { from_pokedex_number: 74, to_pokedex_number: 75, to_species_name: 'Graveler', min_level: 25 },
  { from_pokedex_number: 92, to_pokedex_number: 93, to_species_name: 'Haunter', min_level: 25 },
  { from_pokedex_number: 129, to_pokedex_number: 130, to_species_name: 'Gyarados', min_level: 20 },
  { from_pokedex_number: 183, to_pokedex_number: 184, to_species_name: 'Azumarill', min_level: 18 },
  { from_pokedex_number: 261, to_pokedex_number: 262, to_species_name: 'Mightyena', min_level: 18 },
  { from_pokedex_number: 263, to_pokedex_number: 264, to_species_name: 'Linoone', min_level: 20 },
  { from_pokedex_number: 265, to_pokedex_number: 266, to_species_name: 'Silcoon', min_level: 7 },
  { from_pokedex_number: 265, to_pokedex_number: 268, to_species_name: 'Cascoon', min_level: 7 },
  { from_pokedex_number: 266, to_pokedex_number: 267, to_species_name: 'Beautifly', min_level: 10 },
  { from_pokedex_number: 268, to_pokedex_number: 269, to_species_name: 'Dustox', min_level: 10 },
  { from_pokedex_number: 270, to_pokedex_number: 271, to_species_name: 'Lombre', min_level: 14 },
  { from_pokedex_number: 273, to_pokedex_number: 274, to_species_name: 'Nuzleaf', min_level: 14 },
  { from_pokedex_number: 276, to_pokedex_number: 277, to_species_name: 'Swellow', min_level: 22 },
  { from_pokedex_number: 278, to_pokedex_number: 279, to_species_name: 'Pelipper', min_level: 25 },
  { from_pokedex_number: 280, to_pokedex_number: 281, to_species_name: 'Kirlia', min_level: 20 },
  { from_pokedex_number: 281, to_pokedex_number: 282, to_species_name: 'Gardevoir', min_level: 30 },
  { from_pokedex_number: 283, to_pokedex_number: 284, to_species_name: 'Masquerain', min_level: 22 },
  { from_pokedex_number: 285, to_pokedex_number: 286, to_species_name: 'Breloom', min_level: 23 },
  { from_pokedex_number: 290, to_pokedex_number: 291, to_species_name: 'Ninjask', min_level: 20 },
  { from_pokedex_number: 293, to_pokedex_number: 294, to_species_name: 'Loudred', min_level: 20 },
  { from_pokedex_number: 294, to_pokedex_number: 295, to_species_name: 'Exploud', min_level: 40 },
  { from_pokedex_number: 296, to_pokedex_number: 297, to_species_name: 'Hariyama', min_level: 24 },
  { from_pokedex_number: 320, to_pokedex_number: 321, to_species_name: 'Wailord', min_level: 40 },
  { from_pokedex_number: 322, to_pokedex_number: 323, to_species_name: 'Camerupt', min_level: 33 },
  { from_pokedex_number: 328, to_pokedex_number: 329, to_species_name: 'Vibrava', min_level: 35 },
  { from_pokedex_number: 329, to_pokedex_number: 330, to_species_name: 'Flygon', min_level: 45 },
  { from_pokedex_number: 331, to_pokedex_number: 332, to_species_name: 'Cacturne', min_level: 32 },
  { from_pokedex_number: 333, to_pokedex_number: 334, to_species_name: 'Altaria', min_level: 35 },
  { from_pokedex_number: 339, to_pokedex_number: 340, to_species_name: 'Whiscash', min_level: 30 },
  { from_pokedex_number: 341, to_pokedex_number: 342, to_species_name: 'Crawdaunt', min_level: 30 },
  { from_pokedex_number: 353, to_pokedex_number: 354, to_species_name: 'Banette', min_level: 37 },
  { from_pokedex_number: 355, to_pokedex_number: 356, to_species_name: 'Dusclops', min_level: 37 },
  { from_pokedex_number: 363, to_pokedex_number: 364, to_species_name: 'Sealeo', min_level: 32 },
  { from_pokedex_number: 364, to_pokedex_number: 365, to_species_name: 'Walrein', min_level: 44 },
];

/**
 * Fallback offline de base stats oficiais para todas as 54 evoluções dos iniciais (Gen 1–9)
 * e evoluções selvagens principais, garantindo recálculo exato de atributos mesmo sem internet.
 */
const EVOLUTION_SPECIES_FALLBACK_LIST: UpsertSpeciesInput[] = [
  // Gen 1
  makeSpeciesFallback(2, 'Ivysaur', 'Grass', 'Poison', [60, 62, 63, 80, 80, 60], 142),
  makeSpeciesFallback(3, 'Venusaur', 'Grass', 'Poison', [80, 82, 83, 100, 100, 80], 236),
  makeSpeciesFallback(5, 'Charmeleon', 'Fire', null, [58, 64, 58, 80, 65, 80], 142),
  makeSpeciesFallback(6, 'Charizard', 'Fire', 'Flying', [78, 84, 78, 109, 85, 100], 240),
  makeSpeciesFallback(8, 'Wartortle', 'Water', null, [59, 63, 80, 65, 80, 58], 142),
  makeSpeciesFallback(9, 'Blastoise', 'Water', null, [79, 83, 100, 85, 105, 78], 239),

  // Gen 2
  makeSpeciesFallback(153, 'Bayleef', 'Grass', null, [60, 62, 80, 63, 80, 60], 142),
  makeSpeciesFallback(154, 'Meganium', 'Grass', null, [80, 82, 100, 83, 100, 80], 236),
  makeSpeciesFallback(156, 'Quilava', 'Fire', null, [58, 64, 58, 80, 65, 80], 142),
  makeSpeciesFallback(157, 'Typhlosion', 'Fire', null, [78, 84, 78, 109, 85, 100], 240),
  makeSpeciesFallback(159, 'Croconaw', 'Water', null, [65, 80, 80, 59, 63, 58], 142),
  makeSpeciesFallback(160, 'Feraligatr', 'Water', null, [85, 105, 100, 79, 83, 78], 239),

  // Gen 3
  makeSpeciesFallback(253, 'Grovyle', 'Grass', null, [50, 65, 45, 85, 65, 95], 142),
  makeSpeciesFallback(254, 'Sceptile', 'Grass', null, [70, 85, 65, 105, 85, 120], 239),
  makeSpeciesFallback(256, 'Combusken', 'Fire', 'Fighting', [60, 85, 60, 85, 60, 55], 142),
  makeSpeciesFallback(257, 'Blaziken', 'Fire', 'Fighting', [80, 120, 70, 110, 70, 80], 239),
  makeSpeciesFallback(259, 'Marshtomp', 'Water', 'Ground', [70, 85, 70, 60, 70, 50], 142),
  makeSpeciesFallback(260, 'Swampert', 'Water', 'Ground', [100, 110, 90, 85, 90, 60], 241),

  // Gen 4
  makeSpeciesFallback(388, 'Grotle', 'Grass', null, [75, 89, 85, 55, 65, 36], 142),
  makeSpeciesFallback(389, 'Torterra', 'Grass', 'Ground', [95, 109, 105, 75, 85, 56], 236),
  makeSpeciesFallback(391, 'Monferno', 'Fire', 'Fighting', [64, 78, 52, 78, 52, 81], 142),
  makeSpeciesFallback(392, 'Infernape', 'Fire', 'Fighting', [76, 104, 71, 104, 71, 108], 240),
  makeSpeciesFallback(394, 'Prinplup', 'Water', null, [64, 66, 68, 81, 76, 50], 142),
  makeSpeciesFallback(395, 'Empoleon', 'Water', 'Steel', [84, 86, 88, 111, 101, 60], 239),

  // Gen 5
  makeSpeciesFallback(496, 'Servine', 'Grass', null, [60, 60, 75, 60, 75, 83], 145),
  makeSpeciesFallback(497, 'Serperior', 'Grass', null, [75, 75, 95, 75, 95, 113], 238),
  makeSpeciesFallback(499, 'Pignite', 'Fire', 'Fighting', [90, 93, 55, 70, 55, 55], 146),
  makeSpeciesFallback(500, 'Emboar', 'Fire', 'Fighting', [110, 123, 65, 100, 65, 65], 238),
  makeSpeciesFallback(502, 'Dewott', 'Water', null, [75, 75, 60, 83, 60, 60], 145),
  makeSpeciesFallback(503, 'Samurott', 'Water', null, [95, 100, 85, 108, 70, 70], 238),

  // Gen 6
  makeSpeciesFallback(651, 'Quilladin', 'Grass', null, [61, 78, 95, 56, 58, 57], 142),
  makeSpeciesFallback(652, 'Chesnaught', 'Grass', 'Fighting', [88, 107, 122, 74, 75, 64], 239),
  makeSpeciesFallback(654, 'Braixen', 'Fire', null, [59, 59, 58, 90, 70, 73], 143),
  makeSpeciesFallback(655, 'Delphox', 'Fire', 'Psychic', [75, 69, 72, 114, 100, 104], 240),
  makeSpeciesFallback(657, 'Frogadier', 'Water', null, [54, 63, 52, 83, 56, 97], 142),
  makeSpeciesFallback(658, 'Greninja', 'Water', 'Dark', [72, 95, 67, 103, 71, 122], 239),

  // Gen 7
  makeSpeciesFallback(723, 'Dartrix', 'Grass', 'Flying', [78, 75, 75, 70, 70, 52], 147),
  makeSpeciesFallback(724, 'Decidueye', 'Grass', 'Ghost', [78, 107, 75, 100, 100, 70], 239),
  makeSpeciesFallback(726, 'Torracat', 'Fire', null, [65, 85, 50, 80, 50, 90], 147),
  makeSpeciesFallback(727, 'Incineroar', 'Fire', 'Dark', [95, 115, 90, 80, 90, 60], 239),
  makeSpeciesFallback(729, 'Brionne', 'Water', null, [60, 69, 69, 91, 81, 50], 147),
  makeSpeciesFallback(730, 'Primarina', 'Water', 'Fairy', [80, 74, 74, 126, 116, 60], 239),

  // Gen 8
  makeSpeciesFallback(811, 'Thwackey', 'Grass', null, [70, 85, 70, 55, 60, 80], 147),
  makeSpeciesFallback(812, 'Rillaboom', 'Grass', null, [100, 125, 90, 60, 70, 85], 265),
  makeSpeciesFallback(814, 'Raboot', 'Fire', null, [65, 86, 60, 55, 60, 94], 147),
  makeSpeciesFallback(815, 'Cinderace', 'Fire', null, [80, 116, 75, 65, 75, 119], 265),
  makeSpeciesFallback(817, 'Drizzile', 'Water', null, [65, 60, 55, 95, 55, 90], 147),
  makeSpeciesFallback(818, 'Inteleon', 'Water', null, [70, 85, 65, 125, 65, 120], 265),

  // Gen 9
  makeSpeciesFallback(907, 'Floragato', 'Grass', null, [61, 80, 63, 60, 63, 83], 144),
  makeSpeciesFallback(908, 'Meowscarada', 'Grass', 'Dark', [76, 110, 70, 81, 70, 123], 265),
  makeSpeciesFallback(910, 'Crocalor', 'Fire', null, [81, 55, 78, 90, 58, 49], 144),
  makeSpeciesFallback(911, 'Skeledirge', 'Fire', 'Ghost', [104, 75, 100, 110, 75, 66], 265),
  makeSpeciesFallback(913, 'Quaxwell', 'Water', null, [70, 85, 65, 65, 60, 65], 144),
  makeSpeciesFallback(914, 'Quaquaval', 'Water', 'Fighting', [85, 120, 80, 85, 75, 85], 265),

  // Principais selvagens
  makeSpeciesFallback(11, 'Metapod', 'Bug', null, [50, 20, 55, 25, 25, 30], 72),
  makeSpeciesFallback(12, 'Butterfree', 'Bug', 'Flying', [60, 45, 50, 90, 80, 70], 178),
  makeSpeciesFallback(14, 'Kakuna', 'Bug', 'Poison', [45, 25, 50, 25, 25, 35], 72),
  makeSpeciesFallback(15, 'Beedrill', 'Bug', 'Poison', [65, 90, 40, 45, 80, 75], 178),
  makeSpeciesFallback(17, 'Pidgeotto', 'Normal', 'Flying', [63, 60, 55, 50, 50, 71], 122),
  makeSpeciesFallback(18, 'Pidgeot', 'Normal', 'Flying', [83, 80, 75, 70, 70, 101], 216),
  makeSpeciesFallback(130, 'Gyarados', 'Water', 'Flying', [95, 125, 79, 60, 100, 81], 189),
  makeSpeciesFallback(262, 'Mightyena', 'Dark', null, [70, 90, 70, 60, 60, 70], 147),
  makeSpeciesFallback(264, 'Linoone', 'Normal', null, [78, 70, 61, 50, 61, 100], 147),
  makeSpeciesFallback(266, 'Silcoon', 'Bug', null, [50, 35, 55, 25, 25, 15], 72),
  makeSpeciesFallback(267, 'Beautifly', 'Bug', 'Flying', [60, 70, 50, 100, 50, 65], 178),
  makeSpeciesFallback(268, 'Cascoon', 'Bug', null, [50, 35, 55, 25, 25, 15], 72),
  makeSpeciesFallback(269, 'Dustox', 'Bug', 'Poison', [60, 50, 70, 50, 90, 65], 173),
];

export const EVOLUTION_SPECIES_FALLBACK = new Map<number, UpsertSpeciesInput>(
  EVOLUTION_SPECIES_FALLBACK_LIST.map((sp) => [sp.pokedex_number, sp])
);
