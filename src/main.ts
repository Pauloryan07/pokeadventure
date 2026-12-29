import Phaser from 'phaser';
import { BattleArena } from './battle/engine/BattleArena';
import { PvpUiController } from './pvp/PvpLobbyModal';
import { pvpSocketService } from './pvp/pvpSocketService';
import type { PvpBattleStartPayload } from './pvp/pvpTypes';
import {
  ApiError,
  authApi,
  battleApi,
  multiplayerApi,
  housesApi,
  pookpeApi,
  pokegramApi,
  getAuthToken,
  type AccountProfile,
  type BankRecipient,
  type OnlineTrainer,
  type PokegramChallenge,
  type PokegramGroup,
  type PokegramInvite,
  type PokegramMember,
  type PokegramMessage,
  type PookpeKind,
  type PookpeListing,
  type House,
  type HouseInteriorStyle,
  type HouseListing,
  type HouseFurniture,
  type HouseFurnitureCatalogItem,
  type HouseBreedingStatus,
  type HouseChestItem,
  type HouseVisitor,
  type PokemonStorageState,
  type ShopProduct,
} from './battle/battleApi';
import { findMoveByTmName, getLearnsetForSpecies, getMoveById, getMoveCooldown, type MoveCategory as BattleMoveCategory } from './battle/movesData';
import {
  assignMoveToSlot,
  COMBAT_SLOTS,
  ensurePokemonMoves,
  MAX_ACTIVE_MOVES,
  type CombatSlotIndex,
} from './battle/movesStore';
import { getCachedOrPrimaryDisplaySprite } from './battle/spriteStandard';
import { formatPokemonTypePT, getTypePalette } from './battle/typeEffectiveness';
import { iniciarEncontro, setWildEncounterAudioMuted } from './battle/wildEncounterIntro';
import { playKaienIntro } from './battle/kaienIntro';
import type { BattleStatus, InventoryItem, PlayerPokemon } from './battle/types';
import {
  buildLabInterior,
  getLabInteractionTarget,
  isLabTileBlocked,
  LAB_EXIT_TILES,
  LAB_GRID,
  SLATEPORT_LAB_SCIENTIST_POSITIONS,
  type LabInteriorHandles,
} from './labInterior';
import {
  buildPokecenterInterior,
  drawPokemonPc,
  getPokecenterInteractionTarget,
  isPokecenterTileBlocked,
  POKECENTER_EXIT_TILES,
  POKECENTER_GRID,
  type PokecenterInteriorHandles,
} from './pokecenterInterior';
import {
  LITTLEROOT_LAB_DOOR,
  prepareStartingMap,
  STARTING_PORTALS,
} from './littlerootPlaza';
import { createLeafGymExterior, createRustboroCityProps, createRustboroCityTrees, drawOrganicTallGrassCell, stylizeHoennMap } from './overworldArt';
import {
  ALL_STARTER_OPTIONS,
  STARTER_GENERATIONS,
  TYPE_BADGE_COLORS,
  TYPE_PT_LABEL,
} from './starters';
import './style.css';
import './menu-inventory.css';
import './inventory-redesign.css';
import { createPokemonTypeBadges, renderInventoryScreen, type InventoryViewContext } from './inventoryScreens';
import {
  BADGES, CHARACTERS, drawCharacterPortrait, getCharacter, normalizeCharacterSheet,
  randomName, removeSpriteSheetBackdrop, resolveSprites, sanitizeName,
  type Trainer,
} from './trainer';

const SOURCE_TILE = 16;
const MAP_SCALE = 3;
const TILE = SOURCE_TILE * MAP_SCALE;
const VIEW_WIDTH = 960;
const VIEW_HEIGHT = 576;
const OVERWORLD_CAMERA_DISTANCE = 0.8;
const POKEMON_DISPLAY_SIZE = 62;
const POKECENTER_HEAL_COST = 100;
const GAME_DAY_CYCLE_MS = 20 * 60 * 1000;
const GAME_DAY_START_MINUTES = 6 * 60;
const GAME_DAY_STORAGE_KEY = 'pokeadventure:world-day-started-at';
const MAP_FADE_MS = 180;
const BACKGROUND_MUSIC_URL = new URL('../sounds/Chill & Relaxing Pokémon Music Mix.mp3', import.meta.url).href;
const BATTLE_MUSIC_URL = new URL('../sounds/batlle.mp3', import.meta.url).href;
const WIN_MUSIC_URL = new URL('../sounds/winmusic.mp3', import.meta.url).href;
const DEFEAT_MUSIC_URL = new URL('../sounds/defeatmusic.mp3', import.meta.url).href;
const HEALING_MUSIC_URL = new URL('../sounds/pokemon-healing.mp3', import.meta.url).href;
const BUTTON_CLICK_URL = new URL('../sounds/menubuttomclick.mp3', import.meta.url).href;
const GRASS_INDEX = 95; // Phaser preserves Tiled's global tile ID (GID).
type PookpePage = 'browse' | 'sell' | 'mine' | 'houses';
type GameTimePeriod = 'morning' | 'afternoon' | 'night';
const PROFILE_AVATARS = Array.from({ length: 6 }, (_, index) =>
  `/assets/profile-avatars/avatar-${String(index + 1).padStart(2, '0')}.png`
);
const animatedPokemonSpriteUrl = (pokedexNumber: number) =>
  `https://archives.bulbagarden.net/wiki/Special:FilePath/Ani${String(pokedexNumber).padStart(3, '0')}MS.png`;
const staticPokemonSpriteUrl = (pokedexNumber: number) =>
  `/assets/pokemon/${pokedexNumber}.png`;
const staticPokemonSpriteFallbackUrl = (pokedexNumber: number) =>
  `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/${pokedexNumber}.png`;
const TM_TYPE_SPRITES: Record<string, string> = {
  Inseto: 'bug', Sombrio: 'dark', Dragão: 'dragon', Elétrico: 'electric', Fada: 'fairy',
  Lutador: 'fighting', Fogo: 'fire', Voador: 'flying', Fantasma: 'ghost', Planta: 'grass',
  Terra: 'ground', Gelo: 'ice', Normal: 'normal', Venenoso: 'poison', Psíquico: 'psychic',
  Pedra: 'rock', Aço: 'steel', Água: 'water',
};
// Types for shop moves that may not yet be present in the battle move database.
const TM_SHOP_SPRITE_TYPES = [
  'fire', 'water', 'ground', 'psychic', 'electric', 'normal', 'fire', 'water', 'grass', 'ice',
  'ghost', 'dragon', 'fairy', 'poison', 'flying', 'grass', 'grass', 'water', 'fire', 'fighting',
  'electric', 'psychic', 'normal', 'normal', 'normal', 'normal', 'normal', 'normal', 'normal', 'rock',
  'rock', 'ground', 'ground', 'fighting', 'fighting', 'dark', 'poison', 'psychic', 'ice', 'dragon',
  'steel', 'steel', 'fairy', 'ground', 'normal', 'normal', 'normal', 'grass', 'grass', 'water',
];
const itemSpriteUrl = (name: string) => {
  const tm = /^TM\s*(\d+)\s*[-:–]\s*(.+)$/i.exec(name.trim());
  if (tm) {
    const moveType = findMoveByTmName(name)?.type;
    const sprite = (moveType && TM_TYPE_SPRITES[moveType]) || TM_SHOP_SPRITE_TYPES[Number(tm[1]) - 1];
    if (sprite) return `/assets/items/tm/${sprite}.png`;
  }
  const slug = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  if (slug === 'mascara-de-poluicao') return '/assets/items/pollution-mask.png';
  if (slug === 'nav-dex') return '/assets/items/nav-dex.png';
  if (slug === 'tm-case') return '/assets/items/tm-case.png';
  if (slug === 'exp-share') return '/assets/items/exp-share.png';
  if (slug === 'vale-da-cidade') return '/assets/items/city-pass.png';
  if (slug === 'box-normal') return '/assets/items/box-normal.png';
  if (slug === 'box-rara') return '/assets/items/box-rare.png';
  if (slug === 'box-epica') return '/assets/items/box-epic.png';
  if (slug.startsWith('mega-pedra-de-')) {
    const stoneByPokemon: Record<string, string> = {
      sceptile: 'sceptilite', blaziken: 'blazikenite', swampert: 'swampertite',
      gardevoir: 'gardevoirite', sableye: 'sablenite', mawile: 'mawilite', aggron: 'aggronite',
      medicham: 'medichamite', manectric: 'manectite', sharpedo: 'sharpedonite',
      camerupt: 'cameruptite', altaria: 'altarianite', banette: 'banettite', absol: 'absolite',
      glalie: 'glalitite', salamence: 'salamencite', metagross: 'metagrossite', latias: 'latiasite',
      latios: 'latiosite', lucario: 'lucarionite', gengar: 'gengarite', garchomp: 'garchompite',
      tyranitar: 'tyranitarite', charizard: 'charizardite-x', mewtwo: 'mewtwonite-x',
    };
    const stone = stoneByPokemon[slug.slice('mega-pedra-de-'.length)];
    return stone ? `/assets/items/mega-stones/${stone}.png` : '/assets/items/mega-stone.png';
  }
  if (slug === 'mega-pedra-chave') return '/assets/items/mega-key-stone.png';
  const machine = /^(tm|hm)-?\d/.exec(slug);
  if (machine) return `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/items/${machine[1]}-normal.png`;
  const aliases: Record<string, string> = {
    pocao: 'potion', 'super-pocao': 'super-potion', 'hiper-pocao': 'hyper-potion', 'pocao-maxima': 'max-potion',
    pokebola: 'poke-ball', 'grande-bola': 'great-ball', 'ultra-bola': 'ultra-ball',
    'bola-mestre': 'master-ball', 'bola-premier': 'premier-ball',
    antidoto: 'antidote', despertar: 'awakening', 'cura-total': 'full-heal',
    reviver: 'revive', repelente: 'repel', 'super-repelente': 'super-repel', 'max-repelente': 'max-repel',
    nugget: 'nugget', 'doce-raro': 'rare-candy', 'reviver-maximo': 'max-revive',
    'pedra-do-fogo': 'fire-stone', 'pedra-da-agua': 'water-stone', 'pedra-do-trovao': 'thunder-stone',
    'pedra-da-folha': 'leaf-stone', 'pedra-da-lua': 'moon-stone', 'pedra-do-sol': 'sun-stone',
    'pedra-do-brilho': 'shiny-stone', 'pedra-da-aurora': 'dawn-stone', 'pedra-do-crepusculo': 'dusk-stone',
    'cartao-de-montaria': 'mount-card', 'amuleto-de-agilidade': 'x-speed',
    itemfinder: 'dowsing-machine', 'item-detector': 'dowsing-machine', detector: 'dowsing-machine',
  };
  const localSprite = aliases[slug];
  if (['nugget', 'rare-candy', 'fire-stone', 'water-stone', 'thunder-stone', 'leaf-stone', 'moon-stone', 'sun-stone', 'shiny-stone', 'dawn-stone', 'dusk-stone', 'mount-card'].includes(localSprite ?? '')) {
    return `/assets/items/${localSprite}.png`;
  }
  return `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/items/${localSprite ?? slug}.png`;
};
const tmHmKind = (item: InventoryItem): 'TM' | 'HM' | null => {
  // The case is a key item, even though its name starts with TM.
  if (item.name.trim().toLowerCase() === 'tm case') return null;
  const category = String(item.category).toUpperCase();
  if (category === 'TM' || category === 'HM') return category;
  const match = `${category} ${item.name}`.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .match(/\b(TM|HM)\s*[-#_]?\s*\d*\b/i);
  return match ? (match[1].toUpperCase() as 'TM' | 'HM') : null;
};
const createInventoryItemCard = (item: InventoryItem) => {
  const row = document.createElement('article');
  row.className = 'inventory-item-row';
  const sprite = document.createElement('span');
  sprite.className = 'inventory-item-sprite';
  sprite.setAttribute('aria-hidden', 'true');
  const fallback = document.createElement('img');
  fallback.className = 'inventory-item-sprite-fallback';
  fallback.alt = '';
  fallback.hidden = true;
  fallback.src = itemSpriteUrl(item.category === 'POKEBALL' ? 'Pokébola' : item.category === 'POTION' ? 'Poção' : 'dowsing-machine');
  fallback.addEventListener('error', () => fallback.remove(), { once: true });
  const image = document.createElement('img');
  image.className = 'inventory-item-sprite-image';
  image.alt = '';
  image.loading = 'lazy';
  image.addEventListener('load', () => fallback.remove(), { once: true });
  image.addEventListener('error', () => { image.remove(); fallback.hidden = false; }, { once: true });
  image.src = itemSpriteUrl(item.name);
  sprite.append(fallback, image);

  const details = document.createElement('div');
  details.className = 'inventory-item-copy';
  const name = document.createElement('strong');
  name.textContent = item.name;
  const description = document.createElement('span');
  const legacyCaptureRate = item.category === 'POKEBALL' && /(?:chance|taxa|captura)[^.!?]*\d+(?:[.,]\d+)?\s*%/i.test(item.description || '');
  description.textContent = legacyCaptureRate
    ? 'Pokébola para capturar Pokémon selvagens.'
    : item.description || (item.effect_value ? `Efeito: ${item.effect_value}` : 'Guardado na mochila');
  details.append(name, description);

  const quantity = document.createElement('span');
  quantity.className = 'inventory-item-quantity';
  quantity.textContent = `× ${item.quantity}`;
  row.append(sprite, details, quantity);
  return row;
};
const createDexSprite = (pokedexNumber: number) => {
  const frame = document.createElement('div');
  frame.className = 'inventory-dex-sprite';
  const image = document.createElement('img');
  image.alt = '';
  image.draggable = false;
  image.src = staticPokemonSpriteUrl(pokedexNumber);
  image.addEventListener('error', () => {
    if (image.dataset.fallbackApplied) image.remove();
    else {
      image.dataset.fallbackApplied = 'true';
      image.src = staticPokemonSpriteFallbackUrl(pokedexNumber);
    }
  });
  frame.append(image);
  return frame;
};
const LITTLEROOT_REMOVED_PAD_TILES = new Set(['5,9', '14,9']);
const LITTLEROOT_REMOVED_STATIC_SPRITE_TILES = new Set(['5,9']);
const ROUTE103_DEAD_END_PATH_TILES = new Set([2490, 2714, 2715, 2716]);
const TREE_CANOPY_TILE_GIDS = new Set([99, 100, 212, 213, 216, 217, 218, 219]);
const TREE_TILE_GIDS = new Set([99, 100, 212, 213, 216, 217, 218, 219, 325, 326, 329, 330, 331, 438, 439, 551, 552]);
const TREE_TRUNK_TILE_GIDS = new Set([325, 326, 329, 330, 331, 438, 439, 551, 552]);
const WALKABLE_PATH_TILE_GIDS = new Set([
  2488, 2489, 2490, 2601, 2602, 2603, 2714, 2715, 2716,
  2491, 2492, 2493, 2604, 2605, 2606, 2717, 2718, 2719,
]);
const ROUTE104_WALKABLE_BRIDGE_TILE_GIDS = new Set([1463, 1464, 1576, 1689]);
const SLATEPORT_WALKABLE_PATH_TILE_GIDS = new Set([
  2500, 2501, 2502,
  2613, 2614, 2615,
  2726, 2727, 2728,
  // The eastern streets use the same paving family with the outside corner
  // and edge tiles from the adjacent atlas rows.
  2506, 2507, 2508,
  2619, 2620, 2621,
  2732, 2733, 2734,
]);
const SLATEPORT_WATER_SHORE_GIDS = new Set([4409, 4410, 4411, 4522, 4524, 4635, 4636, 4637]);
const SLATEPORT_WATER_TILE_GIDS = new Set([
  4061, 4184, 4865, 4866, 4977, 4978, 4979,
  4409, 4410, 4411, 4522, 4523, 4524, 4635, 4636, 4637,
]);
const RUSTBORO_WALKABLE_PATH_TILE_GIDS = new Set([
  2, 3, 115,
  2503, 2504, 2505,
  2616, 2617, 2618,
  2729, 2730, 2731,
  3288, 3289, 3290,
  3401, 3402, 3403,
  3514, 3515, 3516,
]);
const BLOCKING_OBJECT_OVERLAY_GIDS = new Set([202, 203, 205, 315, 316, 907]);
// Compact Hoenn-style station placed above Route 103's existing eastbound trail.
const STATION = {
  location: 'route103', x: 63, y: 6, width: 7, height: 3,
  doorX: 66, doorFrontY: 9, trackY: 10, trackStartX: 55, trackEndX: 78,
  signX: 74, signY: 9, benchX: 59, benchY: 9,
};
const INTERIOR = { width: 12, height: 10 };
const GYM_GRID = { width: 20, height: 11 };
const HOUSE_DOOR = { x: Math.floor(INTERIOR.width / 2), y: INTERIOR.height - 2 };
const CLARA_HOME_FURNITURE: HouseFurniture[] = [
  { id: 'clara-bed', property_id: 'petalburg-clara', item_key: 'single-bed-blue', grid_x: 1, grid_y: 1 },
  { id: 'clara-wardrobe', property_id: 'petalburg-clara', item_key: 'wardrobe', grid_x: 1, grid_y: 4 },
  { id: 'clara-desk', property_id: 'petalburg-clara', item_key: 'desk', grid_x: 3, grid_y: 5 },
  { id: 'clara-chair', property_id: 'petalburg-clara', item_key: 'chair', grid_x: 4, grid_y: 5 },
  { id: 'clara-rug', property_id: 'petalburg-clara', item_key: 'rug-red', grid_x: 5, grid_y: 5 },
  { id: 'clara-plant', property_id: 'petalburg-clara', item_key: 'plant', grid_x: 10, grid_y: 1 },
  { id: 'clara-bookcase', property_id: 'petalburg-clara', item_key: 'bookcase', grid_x: 10, grid_y: 4 },
  { id: 'clara-chest', property_id: 'petalburg-clara', item_key: 'small-chest', grid_x: 9, grid_y: 6 },
];
const CARLOS_GARDEN_FURNITURE: HouseFurniture[] = [
  { id: 'carlos-plant-west', property_id: 'rustboro-carlos', item_key: 'plant', grid_x: 1, grid_y: 1 },
  { id: 'carlos-plant-east', property_id: 'rustboro-carlos', item_key: 'plant', grid_x: 10, grid_y: 1 },
  { id: 'carlos-plant-southwest', property_id: 'rustboro-carlos', item_key: 'plant', grid_x: 1, grid_y: 6 },
  { id: 'carlos-plant-southeast', property_id: 'rustboro-carlos', item_key: 'plant', grid_x: 10, grid_y: 6 },
  { id: 'carlos-desk', property_id: 'rustboro-carlos', item_key: 'desk', grid_x: 3, grid_y: 5 },
  { id: 'carlos-chair', property_id: 'rustboro-carlos', item_key: 'chair', grid_x: 4, grid_y: 5 },
  { id: 'carlos-chest', property_id: 'rustboro-carlos', item_key: 'small-chest', grid_x: 9, grid_y: 6 },
];
const HOUSE_BLOCKED_TILES = new Set<string>();
const houseFurnitureWidth = (itemKey: string) => itemKey === 'poke-pc' ? 2 : 1;
const STARTING_MONEY = 3000;
const WATER_ROUTES = new Set(['route105', 'route106', 'route107', 'route108', 'route124', 'route125', 'route126', 'route127', 'route128', 'route129', 'route130', 'route131', 'route132', 'route133', 'route134']);

const LOCATIONS: Record<string, { file: string; title: string }> = {
  littleroot: { file: 'littleroot-town', title: 'Littleroot Town' },
  oldale: { file: 'oldale-town', title: 'Oldale Town' },
  petalburg: { file: 'petalburg-city', title: 'Petalburg City' },
  rustboro: { file: 'rustboro-city', title: 'Rustboro City' },
  slateport: { file: 'slateport-city', title: 'Slateport City' },
  mauville: { file: 'mauville-city', title: 'Mauville City' },
  verdanturf: { file: 'verdanturf-town', title: 'Verdanturf Town' },
  fallarbor: { file: 'fallarbor-town', title: 'Fallarbor Town' },
  lavaridge: { file: 'lavaridge-town', title: 'Lavaridge Town' },
  dewford: { file: 'dewford-town', title: 'Dewford Town' },
  everGrande: { file: 'ever-grande-city', title: 'Ever Grande City' },
  pacifidlog: { file: 'pacifidlog-town', title: 'Pacifidlog Town' },
  fortree: { file: 'fortree-city', title: 'Fortree City' },
  forestTrail: { file: 'forest-trail', title: 'Trilha da Floresta' },
  lilycove: { file: 'lilycove-city', title: 'Lilycove City' },
  mossdeep: { file: 'mossdeep-city', title: 'Mossdeep City' },
  ...Object.fromEntries(Array.from({ length: 34 }, (_, index) => {
    const number = index + 101;
    const id = `route${number}`;
    return [id, {
      file: `hoenn-route-${number}`,
      title: number === 102 ? 'Floresta Escura' : number === 107 ? 'Dewford Town' : `Rota ${number}`,
    }];
  })),
};

type LocationId = keyof typeof LOCATIONS & string;
type InventoryTab = 'profile' | 'team' | 'bag' | 'dex' | 'tmhm' | 'map' | 'settings';
type Side = 'north' | 'south' | 'east' | 'west';
type Exit = { location: LocationId; entry: Side };
const EXITS: Record<string, Partial<Record<Side, Exit>>> = {};
// These existing connections cross a Tiled edge with no opening in the collision layer.
const LEGACY_BORDER_EXITS: Partial<Record<LocationId, readonly Side[]>> = {
  route116: ['east'], pacifidlog: ['south'], route112: ['north', 'south'],
  lavaridge: ['south'], route111: ['north'], fallarbor: ['south'],
};

function connect(a: LocationId, sideA: Side, b: LocationId, sideB: Side) {
  EXITS[a] ??= {};
  EXITS[b] ??= {};
  EXITS[a][sideA] = { location: b, entry: sideB };
  EXITS[b][sideB] = { location: a, entry: sideA };
}

// Hoenn's walkable overworld routes. Later ocean routes use the same edge
// transitions as a simple surf connection in this prototype.
connect('littleroot', 'north', 'route101', 'south');
connect('route101', 'north', 'oldale', 'south');
connect('oldale', 'west', 'route102', 'east');
connect('route102', 'west', 'petalburg', 'east');
connect('petalburg', 'west', 'route104', 'east');
connect('route104', 'north', 'rustboro', 'south');
connect('rustboro', 'east', 'route116', 'west');
connect('route116', 'east', 'verdanturf', 'west');
connect('verdanturf', 'east', 'route117', 'west');
connect('route117', 'east', 'mauville', 'west');
connect('mauville', 'north', 'route111', 'south');
connect('mauville', 'south', 'route110', 'north');
connect('route110', 'south', 'slateport', 'north');
connect('slateport', 'south', 'route109', 'north');
connect('mauville', 'east', 'route118', 'west');
connect('route118', 'east', 'route119', 'west');
connect('route119', 'north', 'fortree', 'south');
// Atalho terrestre entre a cidade do ginásio de fogo e Fortree.
connect('lavaridge', 'east', 'forestTrail', 'west');
connect('forestTrail', 'east', 'fortree', 'west');
connect('fortree', 'east', 'route120', 'west');
connect('route120', 'east', 'route121', 'west');
connect('route121', 'east', 'lilycove', 'west');
connect('route121', 'south', 'route122', 'north');
connect('route122', 'east', 'route123', 'south');
connect('route123', 'east', 'route124', 'west');
connect('route124', 'north', 'route125', 'south');
connect('route124', 'east', 'mossdeep', 'west');
connect('route124', 'south', 'route126', 'north');
connect('route126', 'east', 'route127', 'west');
connect('route126', 'south', 'route128', 'west');
connect('mossdeep', 'south', 'route127', 'north');
connect('route127', 'south', 'route128', 'north');
connect('route128', 'east', 'everGrande', 'west');
connect('route128', 'south', 'route129', 'north');
connect('route129', 'east', 'route130', 'west');
connect('route130', 'east', 'route131', 'west');
connect('route131', 'east', 'route132', 'west');
connect('route132', 'east', 'route133', 'west');
connect('route133', 'east', 'route134', 'west');
connect('route134', 'north', 'pacifidlog', 'south');
connect('route114', 'west', 'fallarbor', 'east');
connect('route114', 'south', 'route115', 'north');
connect('route115', 'west', 'rustboro', 'north');
connect('route112', 'west', 'route114', 'east');
connect('route111', 'north', 'route112', 'south');
connect('route112', 'east', 'route113', 'west');
connect('route113', 'east', 'fallarbor', 'south');
connect('route105', 'east', 'route106', 'west');
connect('dewford', 'east', 'route107', 'west');
connect('route108', 'east', 'route109', 'west');

const LOCAL_POKEMON_SPRITES = new Set([
  72, 183, 261, 263, 264, 265, 270, 273, 276, 278, 279, 280, 283, 285, 290, 293,
  296, 300, 320, 322, 324, 327, 328, 331, 333, 335, 336, 339, 341, 349, 352, 353,
  355, 359, 363, 369, 370,
]);

const SPECIES: Record<number, string> = {
  // Gen 1
  10: 'Caterpie', 13: 'Weedle', 16: 'Pidgey', 19: 'Rattata', 21: 'Spearow',
  23: 'Ekans', 25: 'Pikachu', 27: 'Sandshrew', 29: 'Nidoran♀', 32: 'Nidoran♂',
  37: 'Vulpix', 41: 'Zubat', 43: 'Oddish', 52: 'Meowth', 54: 'Psyduck',
  58: 'Growlithe', 60: 'Poliwag', 63: 'Abra', 66: 'Machop', 69: 'Bellsprout',
  72: 'Tentacool', 74: 'Geodude', 77: 'Ponyta', 81: 'Magnemite', 92: 'Gastly',
  96: 'Drowzee', 104: 'Cubone', 111: 'Rhyhorn', 116: 'Horsea', 120: 'Staryu',
  129: 'Magikarp', 133: 'Eevee',
  // Gen 2
  161: 'Sentret', 163: 'Hoothoot', 165: 'Ledyba', 167: 'Spinarak', 170: 'Chinchou',
  179: 'Mareep', 183: 'Marill', 187: 'Hoppip', 193: 'Yanma', 194: 'Wooper',
  198: 'Murkrow', 200: 'Misdreavus', 204: 'Pineco', 207: 'Gligar', 209: 'Snubbull',
  214: 'Heracross', 215: 'Sneasel', 216: 'Teddiursa', 218: 'Slugma', 220: 'Swinub',
  227: 'Skarmory', 228: 'Houndour', 231: 'Phanpy',
  // Gen 3
  261: 'Poochyena', 263: 'Zigzagoon', 264: 'Linoone',
  265: 'Wurmple', 270: 'Lotad', 273: 'Seedot', 276: 'Taillow', 278: 'Wingull', 279: 'Pelipper',
  280: 'Ralts', 283: 'Surskit', 285: 'Shroomish', 290: 'Nincada', 293: 'Whismur',
  296: 'Makuhita', 300: 'Skitty', 320: 'Wailmer', 322: 'Numel', 324: 'Torkoal',
  327: 'Spinda', 328: 'Trapinch', 331: 'Cacnea', 333: 'Swablu', 335: 'Zangoose',
  336: 'Seviper', 339: 'Barboach', 341: 'Corphish', 349: 'Feebas', 352: 'Kecleon',
  353: 'Shuppet', 355: 'Duskull', 359: 'Absol', 363: 'Spheal', 369: 'Relicanth', 370: 'Luvdisc',
};

const WILD_BY_LOCATION: Record<string, number[]> = {
  forestTrail: [43, 69, 187, 193, 214, 265, 278, 333, 352],
  route101: [16, 19, 161, 163, 261, 263, 265],
  route102: [10, 13, 16, 19, 43, 92, 161, 163, 165, 167, 183, 198, 200, 215, 228, 261, 263, 265, 270, 276, 278, 280, 285, 290, 353, 355],
  route103: [16, 21, 52, 161, 183, 278, 279, 263],
  route104: [92, 198, 200, 215, 228, 261, 353, 355, 10, 13, 165, 167, 265, 290],
  route105: [54, 60, 72, 116, 129, 170, 278, 320],
  route106: [41, 66, 72, 74, 120, 296, 278],
  route107: [72, 116, 120, 129, 170, 278, 320],
  route108: [72, 116, 120, 129, 170, 278, 320],
  route109: [54, 60, 120, 183, 194, 278, 320],
  route110: [25, 81, 179, 187, 209, 276, 278, 283, 300],
  route111: [27, 74, 77, 104, 111, 207, 231, 328, 322, 335],
  route112: [37, 58, 77, 218, 228, 322, 324, 261],
  route113: [23, 27, 74, 215, 227, 327, 276, 278],
  route114: [43, 69, 193, 204, 214, 216, 285, 331, 336, 335],
  route115: [35, 39, 63, 96, 133, 200, 276, 280, 335].filter((id) => SPECIES[id]),
  route116: [19, 21, 63, 163, 204, 290, 293, 276],
  route117: [25, 43, 179, 187, 193, 263, 265, 270, 273],
  route118: [54, 81, 129, 194, 278, 339, 349],
  route119: [43, 69, 187, 193, 214, 278, 333, 352, 264],
  route120: [198, 200, 215, 228, 285, 280, 359, 335],
  route121: [92, 96, 198, 200, 228, 278, 263, 261],
  route122: [92, 198, 200, 353, 355, 278],
  route123: [43, 92, 198, 228, 335, 336, 331],
  route124: [72, 116, 120, 170, 278, 370],
  route125: [72, 120, 220, 278, 363],
  route126: [72, 116, 170, 278, 339, 369],
  route127: [72, 116, 120, 278, 370],
  route128: [72, 116, 129, 278, 320],
  route129: [72, 116, 170, 278, 320],
  route130: [72, 120, 170, 278, 320],
  route131: [72, 116, 120, 278, 370],
  route132: [72, 116, 170, 278, 370],
  route133: [72, 120, 170, 278, 370],
  route134: [72, 116, 120, 278, 370],
};

type Roamer = {
  speciesId: number;
  container: Phaser.GameObjects.Container;
  sprite: Phaser.GameObjects.Sprite;
  tiles: { x: number; y: number }[];
  nextMove?: Phaser.Time.TimerEvent;
};

type TrainerSpec = {
  id: string;
  name: string;
  character?: string;
  x: number;
  y: number;
  challengeText: string;
  tint: number;
};

type ActiveTrainer = TrainerSpec & {
  gridX: number;
  gridY: number;
  container: Phaser.GameObjects.Container;
};

type OnlineTrainerView = {
  container: Phaser.GameObjects.Container;
  sprite: Phaser.GameObjects.Sprite;
  nameTag: Phaser.GameObjects.Text;
  character: string;
  targetX: number;
  targetY: number;
};

type PendingEncounter =
  | { type: 'WILD'; speciesId: number; speciesName: string; level: number }
  | { type: 'TRAINER'; trainerKey: string; trainerName: string; trainerCharacter?: string };

const TRAINERS_BY_LOCATION: Partial<Record<LocationId, TrainerSpec[]>> = {
  littleroot: [
    {
      id: 'rival-littleroot',
      name: 'Rival May',
      character: 'may',
      x: 11,
      y: 9,
      challengeText: 'Ei! Antes de sair de Littleroot, vamos testar nossas equipes em uma batalha Pokémon!',
      tint: 0xffb4b4,
    },
  ],
  route101: [
    {
      id: 'youngster-101',
      name: 'Jovem Calvin',
      character: 'youngster',
      x: 10,
      y: 10,
      challengeText: 'Nossos olhares se cruzaram! Quando dois treinadores se encaram, é hora de batalhar!',
      tint: 0xb7d8ff,
    },
  ],
  route102: [
    {
      id: 'bugcatcher-102',
      name: 'Caçador Rick',
      character: 'youngster',
      x: 14,
      y: 10,
      challengeText: 'Meus Pokémon da Rota 102 estão prontos! Mostre do que você é capaz!',
      tint: 0xc9f2b3,
    },
  ],
  route103: [
    {
      id: 'lass-103',
      name: 'Treinadora Tiana',
      character: 'lass',
      x: 12,
      y: 11,
      challengeText: 'Treinei minha equipe a manhã inteira! Aceita um desafio de treinador?',
      tint: 0xf9c8ff,
    },
  ],
  route110: [
    {
      id: 'route110-passage-guard',
      name: 'Guarda da Passagem',
      character: 'route110-guard',
      x: 14,
      y: 70,
      challengeText: 'EI! O que você está fazendo aqui? Esta passagem é restrita. Não posso deixar você passar daqui...',
      tint: 0xffffff,
    },
  ],
};

class RouteScene extends Phaser.Scene {
  private battleOverlay!: BattleArena;
  private pvpUi?: PvpUiController;
  private player!: Phaser.GameObjects.Container;
  private playerSprite!: Phaser.GameObjects.Sprite;
  private playerLight?: Phaser.GameObjects.Image;
  private gridX = 10;
  private gridY = 11;
  private facingFrame = 0;
  private location: LocationId = 'littleroot';
  private slateportLabBasement = false;
  private mapWidth = 20;
  private mapHeight = 20;
  private cursors!: Phaser.Types.Input.Keyboard.CursorKeys;
  private keys!: Record<string, Phaser.Input.Keyboard.Key>;
  private runningToggle = false;
  private moving = false;
  private changingMap = false;
  private waitForMovementRelease = false;
  private gameStarted = false;
  private multiplayerPollTimer?: number;
  private multiplayerSyncBusy = false;
  private multiplayerPresenceHidden = false;
  private multiplayerErrorShown = false;
  private menuOpen = true;
  private gameDayStartedAt = 0;
  private gameClockTimer?: number;
  private nextPollutionDamageAt = 0;
  private pollutionDamagePending = false;
  private worldLightingTint = 0xffffff;
  private pokegramTab: 'global' | 'local' = 'global';
  private pokegramGroups: PokegramGroup[] = [];
  private pokegramInvites: PokegramInvite[] = [];
  private pokegramChallenges: PokegramChallenge[] = [];
  private pokegramSelectedGroupId: number | null = null;
  private pokegramMembers: PokegramMember[] = [];
  private pokegramMessages = new Map<string, PokegramMessage[]>();
  private pokegramInviteResults: BankRecipient[] = [];
  private pokegramPollTimer?: number;
  private pokegramPollBusy = false;
  private pokegramActionBusy = false;
  private pookpePage: PookpePage = 'browse';
  private pookpeKindFilter: PookpeKind | 'HOUSE' | 'ALL' = 'ALL';
  private pookpeListings: PookpeListing[] = [];
  private pookpeMine: PookpeListing[] = [];
  private pookpeHouseListings: HouseListing[] = [];
  private pookpeHouseMine: HouseListing[] = [];
  private ownedHouses: House[] = [];
  private pookpeSelection: { type: 'listing' | 'house-listing' | 'owned-house'; id: string; mine?: boolean } | null = null;
  private pookpeStoredPokemon: PlayerPokemon[] = [];
  private pookpeLoading = false;
  private pookpeActionBusy = false;
  private pokemartStore: 'pokemart' | 'boxstore' | 'tmshop' = 'pokemart';
  private pokemartProducts: ShopProduct[] = [];
  private pokemartCategory: 'ALL' | InventoryItem['category'] = 'ALL';
  private pokemartSelectedKey: string | null = null;
  private pokemartQuantity = 1;
  private pokemartBusy = false;
  private pokemartStatus = '';
  private repelStepsRemaining = 0;
  private inBuildingInterior = false;
  private currentInteriorTitle = '';
  private currentPropertyId: string | null = null;
  private currentInteriorStyle: HouseInteriorStyle = 'classic';
  private houseVisitPending = false;
  private houseCustomizationBusy = false;
  private pokeimoveisTab: 'houses' | 'customize' | 'shop' | 'access' = 'houses';
  private pokeimoveisSelectedHouseId: string | null = null;
  private pokeimoveisCatalog: HouseFurnitureCatalogItem[] = [];
  private pokeimoveisFurniture: HouseFurniture[] = [];
  private pokeimoveisVisitors: HouseVisitor[] = [];
  private pokeimoveisSelectedFurnitureId: string | null = null;
  private currentHouseFurniture: HouseFurniture[] = [];
  private pendingMessageConfirm?: () => void;
  private pendingMessageChoices?: Array<{ label: string; onSelect: () => void }>;
  private pendingMessageChoiceIndex = 0;
  private pendingMessageChoiceButtons?: Array<{
    container: Phaser.GameObjects.Container;
    background: Phaser.GameObjects.Graphics;
  }>;
  private interiorOrigin = { x: 0, y: 0 };
  private inventoryOpen = false;
  private navDexOverlay?: HTMLElement;
  private storageOpen = false;
  private storageTeam: PlayerPokemon[] = [];
  private storedPokemon: PlayerPokemon[] = [];
  private storageBoxNumber = 1;
  private selectedStoragePokemon: { pokemon: PlayerPokemon; source: 'team' | 'box' } | null = null;
  private storageBusy = false;
  private houseChestOpen = false;
  private houseChestFurnitureId: string | null = null;
  private houseChestBusy = false;
  private houseChestItems: HouseChestItem[] = [];
  private houseChestInventory: InventoryItem[] = [];
  private houseChestCapacity = 10;
  private houseBreedingOpen = false;
  private houseBreedingFurnitureId: string | null = null;
  private houseBreedingBusy = false;
  private houseBreedingPolling = false;
  private houseBreedingParents: PlayerPokemon[] = [];
  private houseBreedingStatus: HouseBreedingStatus = { active: false, progress: 0, spriteIndex: 0, ready: false, remainingMs: 0, parentIds: null, offspringSpeciesId: null, startedAtMs: null, completesAtMs: null };
  private houseBreedingPollTimer?: number;
  private nextBreedingVisualUpdateAt = 0;
  private storageDrag: { id: number; source: 'team' | 'box'; pointerId: number; x: number; y: number; active: boolean } | null = null;
  private suppressStorageClick = false;
  private inventoryTab: InventoryTab = 'profile';
  private teamSubTab: 'summary' | 'moves' | 'status' = 'summary';
  private selectedTeamPokemonId: number | null = null;
  private teamReorderMode = false;
  private teamReorderSelectionId: number | null = null;
  private returnToTitleAfterInventory = false;
  private fullscreenFallback = false;
  private inventoryScreen?: HTMLElement;
  private inventoryContent?: HTMLElement;
  private partyGrid?: HTMLElement;
  private partySwitchPending = false;
  private teamReorderPending = false;
  private teamReorderNotice = '';
  private playerTeam: PlayerPokemon[] = [];
  private inventoryItems: InventoryItem[] = [];
  private activeHudItemTimeout?: number;
  private hasChosenStarter = false;
  private starterPokemonName: string | null = null;
  private starterModalOpen = false;
  private starterSelectedGen = 1;
  private starterSelectedDex: number | null = null;
  private starterChoosing = false;
  private starterScreen?: HTMLElement;
  private labHandles?: LabInteriorHandles;
  private pokecenterHandles?: PokecenterInteriorHandles;
  private healConfirmBox?: Phaser.GameObjects.Container;
  private healConfirmChoice: 'YES' | 'NO' = 'YES';
  private healConfirmHouseMachine: { propertyId: string; furnitureId: string } | null = null;
  private pokecenterHealing = false;
  private labBeacon?: Phaser.GameObjects.Container;
  private lastNoStarterNotice = 0;
  private openingScreen?: HTMLElement;
  private trainer?: Trainer;
  private account?: AccountProfile;
  private accountReady = false;
  private introFinished = false;
  private authRegisterMode = false;
  private accountReturnScreen: 'title' | 'game' = 'title';
  private pendingProfileImage: string | null | undefined;
  private accountSaveTimer?: number;
  private money = STARTING_MONEY;
  private bgMusic?: HTMLAudioElement;
  private battleMusic?: HTMLAudioElement;
  private winMusic?: HTMLAudioElement;
  private defeatMusic?: HTMLAudioElement;
  private healingMusic?: HTMLAudioElement;
  private finishHealingMusicWait?: () => void;
  private healingSfx?: HTMLAudioElement;
  private buttonClickSound?: HTMLAudioElement;
  private activeMusic?: HTMLAudioElement;
  private hoverAudioContext?: AudioContext;
  private lastHoverSoundAt = 0;
  private musicMuted = false;
  private selectedCharacter = 'brendan';
  private selectedGender: 'M' | 'F' = 'M';
  private startAfterProfile = false;
  private discoveredPokemon = new Set<number>();
  private earnedBadges = new Set<string>();
  private savedOverworldPosition?: { x: number; y: number; width: number; height: number };
  private frontierInterior?: Phaser.GameObjects.Container;
  private stationArt?: Phaser.GameObjects.Container;
  private mapArt: (Phaser.GameObjects.Image | Phaser.GameObjects.Sprite)[] = [];
  private battleOpen = false;
  private pendingEncounter: PendingEncounter | null = null;
  private pendingBattleIntro: PendingEncounter | null = null;
  private trainerCooldownCheckPending = false;
  private wildEncounterCancel?: { cancelar: () => void };
  private messageBox?: Phaser.GameObjects.Container;
  private route110ReinforcementTiles: Array<{ x: number; y: number; direction: 'back' | 'side' | 'front' }> = [];
  private route110ReinforcementActors: Phaser.GameObjects.Container[] = [];
  private route110ArrivalActors: Phaser.GameObjects.Container[] = [];
  private route110ArrivalTiles: Array<{ x: number; y: number }> = [];
  private route110TravelActive = false;
  private route110CutsceneTimer?: Phaser.Time.TimerEvent;
  private route110CutsceneCleanup?: () => void;
  private route110Surrounded = false;
  private lastEncounter = 0;
  private lastWildId?: number;
  private mapLayers: Phaser.Tilemaps.TilemapLayer[] = [];
  private mapLayersByGroup: Record<string, Phaser.Tilemaps.TilemapLayer[]> = {};
  private slateportWaterTiles = new Set<string>();
  private collisionLayer!: Phaser.Tilemaps.TilemapLayer;
  private dewfordDecorationCollisionTiles = new Set<string>();
  private grassLayer?: Phaser.Tilemaps.TilemapLayer;
  private tallGrassTiles = new Set<string>();
  private wildPokemon: Roamer[] = [];
  private trainers: ActiveTrainer[] = [];
  private onlineTrainers = new Map<number, OnlineTrainerView>();
  private visitedLocations = new Set<LocationId>(['littleroot']);
  private locationLabel!: Phaser.GameObjects.Text;
  private locationSubtitleLabel?: Phaser.GameObjects.Text;
  private locationLabelCentered = false;
  private runStateLabel!: Phaser.GameObjects.Text;

  private lavaridgeAsh?: Phaser.GameObjects.Graphics;

  private updateLavaridgeAsh(time: number) {
    const active = this.location === 'lavaridge' && !this.inBuildingInterior && this.gameStarted;
    if (!active) {
      this.lavaridgeAsh?.setVisible(false);
      return;
    }
    if (!this.lavaridgeAsh?.active) {
      this.lavaridgeAsh = this.add.graphics().setScrollFactor(0).setDepth(19);
    }
    const ash = this.lavaridgeAsh.setVisible(true);
    ash.clear();
    const width = this.scale.width;
    const height = this.scale.height;
    for (let i = 0; i < 110; i++) {
      const speed = 0.025 + (i % 7) * 0.006;
      const y = (i * 83.17 + time * speed) % (height + 12) - 6;
      const x = ((i * 137.51 + time * 0.012 + Math.sin(time / 850 + i) * 12) % (width + 12)) - 6;
      ash.fillStyle(i % 3 === 0 ? 0xd2c9bb : 0xaaa399, 0.35 + (i % 4) * 0.12);
      ash.fillRect(Math.round(x), Math.round(y), i % 4 === 0 ? 3 : 2, 2);
    }
  }

  constructor() { super('route'); }

  preload() {
    this.load.image('hoenn-overworld', '/assets/gracidea/tileset.png');
    this.load.image('kaien-gym-exterior', '/assets/gyms/lavaridge-exterior.png');
    this.load.image('kaien-gym-interior', '/assets/gyms/lavaridge-interior.png');
    this.load.image('lavaridge-ash-overworld', '/assets/overworld-custom/lavaridge-ash-tileset.png');
    this.load.image('dewford-metal-floor', '/assets/gracidea/hoenn/dewford-metal-floor.png');
    this.load.image('dewford-road-plate', '/assets/gracidea/hoenn/dewford-road-plate.png');
    this.load.image('dewford-gym-exterior', '/assets/gyms/dewford-gym-exterior.png');
    this.load.image('dewford-gym-interior', '/assets/gyms/dewford-gym-interior.png');
    this.load.image('magnus-gym-leader', '/assets/characters/magnus-gym-leader.png');
    this.load.image('dewford-city-decorations', '/assets/overworld/dewford-city-decorations.png');
    this.load.image('authored-overworld-grass', '/assets/overworld-custom/grass.png');
    this.load.image('authored-overworld-dirt', '/assets/overworld-custom/path.png');
    this.load.image('authored-overworld-plaza', '/assets/overworld-custom/plaza-sample.png');
    this.load.image('authored-overworld-tree', '/assets/overworld-custom/tree.png');
    this.load.image('authored-overworld-tree-slim', '/assets/overworld-custom/tree-slim.png');
    for (let i = 0; i < 3; i++) this.load.image(`lavaridge-dead-tree-${i}`, `/assets/overworld-custom/lavaridge-dead-tree-${i}.png`);
    this.load.image('nurse-joy-source', '/assets/characters/nurse-joy-sheet.png');
    this.load.image('pokemart-floor-pokeball', itemSpriteUrl('Pokébola'));
    this.load.image('house-furniture-atlas', '/assets/housing/furniture-atlas.png');
    this.load.image('healing-machine-reference', '/assets/housing/healing-machine-reference.png');
    this.load.image('breeding-machine-reference', '/assets/housing/breeding-machine-reference.png');
    this.load.image('petalburg-gym-interior', '/assets/gyms/petalburg-gym-interior.jpg');
    this.load.image('rustboro-gym-interior', '/assets/gyms/rustboro-gym-interior.png');
    this.load.image('petalburg-gym-exterior', '/assets/gyms/petalburg-gym-exterior.png');
    this.load.image('lee-gym-leader', '/assets/characters/lee-gym-leader.png');
    this.load.image('flora-badge', '/assets/badges/flora-badge.png');
    this.load.image('metal-badge', '/assets/badges/metal-badge.png');
    this.load.image('rustboro-gym-exterior', '/assets/gyms/rustboro-gym-exterior.png');
    this.load.image('vines-sheet', '/assets/overworld/vines-sheet.png');
    this.load.image('route116-helicopter', '/assets/overworld/helicopter-side.png');
    this.load.image('slateport-ferryman', '/assets/characters/slateport-ferryman.png');
    this.load.image('slateport-scientist', '/assets/characters/slateport-scientist.png?v=2');
    this.load.image('slateport-chief-scientist', '/assets/characters/slateport-chief-scientist.png');
    this.load.image('slateport-tm-case-scientist', '/assets/characters/slateport-tm-case-scientist.png');
    this.load.image('slateport-boxstore-scientist', '/assets/characters/slateport-boxstore-scientist.png');
    this.load.image('slateport-elder-guard', '/assets/characters/slateport-elder-guard.png');
    this.load.image('route110-guard', '/assets/characters/route110-guard.png');
    this.load.image('route110-astra-guest', '/assets/characters/route110-astra-guest.png');
    this.load.spritesheet('route110-charizard', '/assets/montarias/charizard.png', { frameWidth: 64, frameHeight: 64 });
    for (const direction of ['back', 'side', 'front'] as const) {
      this.load.image(`route110-reinforcement-${direction}`, `/assets/characters/route110-reinforcement-${direction}.png`);
    }
    this.load.image('boxstore-vendor', '/assets/characters/boxstore-vendor.png?v=2');
    this.load.image('box-normal', '/assets/items/box-normal.png');
    this.load.image('box-rare', '/assets/items/box-rare.png');
    this.load.image('box-epic', '/assets/items/box-epic.png');
    this.load.image('clara-npc', '/assets/characters/clara.png');
    this.load.image('carlos-gardener-npc', '/assets/characters/carlos-gardener.png');
    this.load.image('route107-train', '/assets/overworld/route107-train.png');
    this.load.image('route107-station', '/assets/overworld/route107-station.png');
    this.load.image('route107-conductor', '/assets/characters/route107-conductor.png');
    this.load.image('rustboro-pokecenter-overgrown', '/assets/overworld/rustboro-pokecenter-overgrown.png');
    this.load.image('rustboro-pokemart-overgrown', '/assets/overworld/rustboro-pokemart-overgrown.png');
    this.load.image('yumi-gym-leader', '/assets/characters/yumi-gym-leader.jpg');
    this.load.image('yumi-vs-portrait', '/assets/characters/yumi-vs-portrait.jpg');
    this.load.image('professor-carlos-sheet', '/assets/characters/professor-carlos.png');
    this.load.image('karl-npc', '/assets/characters/karl.png');
    for (const [id, location] of Object.entries(LOCATIONS)) {
      this.load.tilemapTiledJSON(`map-${id}`, `/assets/gracidea/hoenn/${location.file}.json`);
    }
    for (const id of Object.keys(SPECIES).map(Number)) {
      if (LOCAL_POKEMON_SPRITES.has(id)) {
        this.load.image(`pokemon-${id}`, `/assets/pokemon/${id}.png`);
        this.load.spritesheet(`pokemon-walk-${id}`, `/assets/pokemon/animated/${id}.png`, { frameWidth: 96, frameHeight: 96 });
      } else {
        this.load.image(`pokemon-${id}`, `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/${id}.png`);
      }
    }
    this.load.spritesheet('player-brendan', '/assets/brendan-walking-alpha.png', { frameWidth: 16, frameHeight: 32 });
    this.load.spritesheet('player-brendan-running', '/assets/brendan-running-alpha.png', { frameWidth: 16, frameHeight: 32 });
    for (const character of CHARACTERS) {
      if (character.id === 'brendan') continue;
      if (character.sheet) {
        this.load.image(`character-art-${character.id}`, character.walkFile);
        continue;
      }
      this.load.spritesheet(`player-${character.id}`, character.walkFile, { frameWidth: 16, frameHeight: 32 });
      this.load.spritesheet(`player-${character.id}-running`, character.runFile, { frameWidth: 16, frameHeight: 32 });
    }
  }

  create() {
    this.registerHouseFurnitureFrames();
    this.registerHouseHealingMachineTexture();
    this.registerHouseBreedingMachineFrames();
    this.battleOverlay = new BattleArena('battle-root');
    this.pvpUi = new PvpUiController({
      getCurrentPlayerId: () => this.account?.trainerId ?? null,
      canStartPvpBattle: () => {
        if (!this.account) return { ok: false, reason: 'Entre na sua conta para jogar no PvP.' };
        if (!this.gameStarted) return { ok: false, reason: 'Entre no mundo do jogo antes de iniciar uma batalha PvP.' };
        if (!this.hasStarter()) return { ok: false, reason: 'Escolha seu Pokémon inicial no Laboratório antes de batalhar no PvP.' };
        if (this.battleOpen || this.battleOverlay.isOpen()) return { ok: false, reason: 'Você já está em uma batalha.' };
        if (this.changingMap || this.pokecenterHealing) return { ok: false, reason: 'Aguarde terminar a ação atual.' };
        return { ok: true };
      },
      onModalVisibilityChange: (open) => {
        if (open) this.stopPlayer();
      },
      onBattleStart: (payload) => {
        void this.startPvpBattle(payload);
      },
    });
    const pvpHudBtn = document.getElementById('pvp-hud-button') as HTMLButtonElement | null;
    const pvpHudBadge = document.getElementById('pvp-hud-online-badge');
    this.pvpUi.attachHudLauncher(pvpHudBtn, pvpHudBadge);
    pvpHudBtn?.addEventListener('click', () => {
      if (this.battleOpen || this.battleOverlay.isOpen()) return;
      this.pvpUi?.open();
    });
    this.cameras.main.setBackgroundColor('#3b8233');
    this.scale.on('resize', () => this.updateMapZoom());
    this.prepareCharacterSheets();
    this.createPlayerAnimations();
    this.createPokemonAnimations();
    this.createLocationMap('littleroot');
    this.locationLabel = this.add.text(18, 104, '', {
      fontFamily: 'Courier New, monospace', fontSize: '10px', color: '#e8d5a2',
      backgroundColor: '#10120a99', padding: { x: 6, y: 4 },
    }).setDepth(20).setScrollFactor(0);
    this.updateLocationLabel();
    this.runStateLabel = this.add.text(VIEW_WIDTH - 18, 18, 'CORRIDA OFF', {
      fontFamily: 'Courier New, monospace', fontSize: '9px', color: '#e8d5a2',
      backgroundColor: '#10120a99', padding: { x: 6, y: 4 },
    }).setOrigin(1, 0).setDepth(20).setScrollFactor(0).setVisible(false);
    this.positionHudLabels();
    this.createPlayer(13 * TILE + TILE / 2, 18 * TILE + TILE / 2);
    this.setupTitleMenu();
    this.initializeGameClock();

    if (this.input.keyboard) {
      this.cursors = this.input.keyboard.createCursorKeys();
      // Do not capture typing keys from the trainer profile form.
      this.keys = this.input.keyboard.addKeys('W,A,S,D,SPACE', false) as Record<string, Phaser.Input.Keyboard.Key>;
      this.input.keyboard.on('keyup', () => {
        if (this.waitForMovementRelease && !this.isMovementKeyDown()) this.waitForMovementRelease = false;
      });
      this.input.keyboard.on('keydown-SHIFT', (event: KeyboardEvent) => {
        if (document.querySelector('.bag-discard-overlay') || this.changingMap || event.repeat || this.battleOpen || this.battleOverlay.isOpen() || this.pvpUi?.isModalOpen() || this.isTextEntry(event.target)) return;
        this.runningToggle = !this.runningToggle;
        this.runStateLabel.setText(`CORRIDA ${this.runningToggle ? 'ON' : 'OFF'}`);
      });
      this.input.keyboard.on('keydown-SPACE', (event: KeyboardEvent) => {
        if (event.repeat || document.querySelector('.bag-discard-overlay') || this.houseBreedingOpen || this.houseChestOpen || this.isTextEntry(event.target)) return;
        this.interact();
      });
      for (const key of ['LEFT', 'RIGHT', 'A', 'D']) this.input.keyboard.on(`keydown-${key}`, (event: KeyboardEvent) => {
        if (this.pendingMessageChoices?.length && this.messageBox && !this.isTextEntry(event.target)) {
          event.preventDefault();
          const direction = key === 'LEFT' || key === 'A' ? -1 : 1;
          this.pendingMessageChoiceIndex = (this.pendingMessageChoiceIndex + direction + this.pendingMessageChoices.length)
            % this.pendingMessageChoices.length;
          this.updateMessageChoiceButtons();
          return;
        }
        if (!this.healConfirmBox || this.isTextEntry(event.target)) return;
        this.healConfirmChoice = key === 'LEFT' || key === 'A' ? 'YES' : 'NO';
        this.updateHealConfirmVisual();
      });
      this.input.keyboard.on('keydown-ENTER', (event: KeyboardEvent) => {
        if (event.repeat || this.isTextEntry(event.target) || this.houseChestOpen || this.houseBreedingOpen) return;
        if (this.healConfirmBox) { this.resolveHealConfirmChoice(); return; }
        if (this.inBuildingInterior && this.currentPropertyId) this.interact();
      });
      for (const key of ['LEFT', 'RIGHT']) this.input.keyboard.on(`keydown-${key}`, (event: KeyboardEvent) => {
        if (document.querySelector('.bag-discard-overlay') || !this.inventoryOpen || this.isTextEntry(event.target)) return;
        const tabs: InventoryTab[] = ['profile', 'team', 'bag', 'dex', 'tmhm', 'map', 'settings'];
        const step = key === 'LEFT' ? -1 : 1;
        this.inventoryTab = tabs[(tabs.indexOf(this.inventoryTab) + step + tabs.length) % tabs.length];
        this.renderInventoryTab();
      });
      this.input.keyboard.on('keydown-ESC', (event: KeyboardEvent) => {
        if (document.querySelector('.bag-discard-overlay')) { event.preventDefault(); return; }
        if (this.changingMap || this.battleOpen || this.battleOverlay.isOpen() || this.pokecenterHealing) return;
        if (this.navDexOverlay) { event.preventDefault(); this.closeNavDexScreen(); return; }
        if (this.pvpUi?.isModalOpen()) { event.preventDefault(); this.pvpUi.close(false); return; }
        const pookpeScreen = document.getElementById('pookpe-screen');
        if (pookpeScreen && !pookpeScreen.hidden) {
          event.preventDefault();
          document.getElementById('pookpe-back')?.click();
          return;
        }
        const pokeimoveisScreen = document.getElementById('pokeimoveis-screen');
        if (pokeimoveisScreen && !pokeimoveisScreen.hidden) { event.preventDefault(); this.closePokeimoveis(); return; }
        const pokemartScreen = document.getElementById('pokemart-screen');
        if (pokemartScreen && !pokemartScreen.hidden) { event.preventDefault(); this.closePokeMart(); return; }
        if (this.messageBox) {
          event.preventDefault();
          this.messageBox.destroy(true);
          this.messageBox = undefined;
          this.pendingMessageConfirm = undefined;
          this.pendingMessageChoices = undefined;
          this.pendingMessageChoiceButtons = undefined;
          document.getElementById('game')?.classList.remove('has-message');
          return;
        }
        if (this.storageOpen) { this.closePokemonStorage(); return; }
        if (this.houseBreedingOpen) { this.closeHouseBreeding(); return; }
        if (this.houseChestOpen) { this.closeHouseChest(); return; }
        if (this.healConfirmBox) { this.closeHealConfirmDialog(true); return; }
        if (this.starterModalOpen) { this.closeStarterModal(); return; }
        if (this.inventoryOpen) { this.closeInventory(); return; }
        if (document.getElementById('account-screen')?.hidden === false) { this.closeAccountScreen(); return; }
        if (!this.gameStarted) return;
        this.menuOpen = !this.menuOpen;
        this.titleScreen?.classList.toggle('is-hidden', !this.menuOpen);
        this.setStartButtonLabel('VOLTAR AO JOGO');
      });
    }
    this.setOverworldCameraBounds();
    if (this.location === 'route107') this.cameras.main.stopFollow();
    else this.cameras.main.startFollow(this.player, true, 0.12, 0.12);
    this.refreshWildPokemon();
    this.spawnTrainers();
    this.multiplayerPollTimer = window.setInterval(() => void this.syncMultiplayerPresence(), 500);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      if (this.multiplayerPollTimer !== undefined) window.clearInterval(this.multiplayerPollTimer);
      void multiplayerApi.leave().catch(() => undefined);
      this.clearOnlineTrainers();
      this.pvpUi?.destroy();
      pvpSocketService.disconnect();
    });
  }

  private titleScreen?: HTMLElement;
  private startButton?: HTMLButtonElement;

  private setupTitleMenu() {
    this.titleScreen = document.getElementById('title-screen') ?? undefined;
    this.openingScreen = document.getElementById('opening-screen') ?? undefined;
    const openingFrame = document.getElementById('opening-frame') as HTMLIFrameElement | null;
    window.addEventListener('message', (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (event.source === openingFrame?.contentWindow && event.data?.type === 'pokeadventure:intro-audio-unlock') {
        this.startIntroMusic();
      }
      if (event.source === openingFrame?.contentWindow && event.data?.type === 'pokeadventure:intro-finished') {
        openingFrame.src = 'about:blank';
        if (this.openingScreen) this.openingScreen.hidden = true;
        this.introFinished = true;
        this.menuOpen = true;
        this.startBackgroundMusic();
        if (this.accountReady) this.showAccountLanding();
        else {
          const authScreen = document.getElementById('auth-screen');
          const status = document.getElementById('auth-status');
          if (authScreen) authScreen.hidden = false;
          this.setAuthStatus('Verificando sua sessão...', 'info');
        }
      }
    });
    document.addEventListener('fullscreenchange', () => {
      if (!document.fullscreenElement) this.fullscreenFallback = false;
      this.syncFullscreenControls();
    });
    this.startButton = document.getElementById('start-button') as HTMLButtonElement | null ?? undefined;
    const helpButton = document.getElementById('help-button') as HTMLButtonElement | null;
    const helpPanel = document.getElementById('menu-help');
    this.inventoryScreen = document.getElementById('inventory-screen') ?? undefined;
    this.inventoryContent = document.getElementById('inventory-content') ?? undefined;
    document.getElementById('storage-close')?.addEventListener('click', () => this.closePokemonStorage());
    document.getElementById('storage-box-prev')?.addEventListener('click', () => {
      this.storageBoxNumber = Math.max(1, this.storageBoxNumber - 1);
      this.renderPokemonStorage();
    });
    document.getElementById('storage-box-next')?.addEventListener('click', () => {
      this.storageBoxNumber += 1;
      this.renderPokemonStorage();
    });
    document.getElementById('storage-team-list')?.addEventListener('click', (event) => {
      if (this.suppressStorageClick) { event.preventDefault(); this.suppressStorageClick = false; return; }
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-storage-team-id]');
      const pokemon = this.storageTeam.find((member) => member.id === Number(button?.dataset.storageTeamId));
      if (!pokemon) return;
      this.selectedStoragePokemon = { pokemon, source: 'team' };
      this.renderPokemonStorage();
    });
    document.getElementById('storage-box-grid')?.addEventListener('click', (event) => {
      if (this.suppressStorageClick) { event.preventDefault(); this.suppressStorageClick = false; return; }
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-storage-box-id]');
      const pokemon = this.storedPokemon.find((member) => member.id === Number(button?.dataset.storageBoxId));
      if (!pokemon) return;
      this.selectedStoragePokemon = { pokemon, source: 'box' };
      this.renderPokemonStorage();
    });
    const storageDragStart = (event: PointerEvent) => this.beginStorageDrag(event);
    document.getElementById('storage-team-list')?.addEventListener('pointerdown', storageDragStart);
    document.getElementById('storage-box-grid')?.addEventListener('pointerdown', storageDragStart);
    document.addEventListener('pointermove', (event) => this.updateStorageDrag(event));
    document.addEventListener('pointerup', (event) => void this.finishStorageDrag(event));
    document.addEventListener('pointercancel', () => this.cancelStorageDrag());
    document.getElementById('storage-action')?.addEventListener('click', () => void this.moveSelectedStoragePokemon());
    document.getElementById('house-chest-close')?.addEventListener('click', () => this.closeHouseChest());
    const houseChestScreen = document.getElementById('house-chest-screen');
    houseChestScreen?.addEventListener('click', (event) => {
      if (event.target === houseChestScreen) this.closeHouseChest();
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-chest-action]');
      if (!button) return;
      const quantity = Number(button.closest('.house-chest-row')?.querySelector<HTMLInputElement>('[data-chest-quantity]')?.value ?? 1);
      const count = Number.isSafeInteger(quantity) && quantity > 0 ? quantity : 1;
      if (button.dataset.chestAction === 'deposit') void this.transferChestItem('deposit', Number(button.dataset.inventoryItemId), count);
      if (button.dataset.chestAction === 'withdraw') void this.transferChestItem('withdraw', Number(button.dataset.chestItemId), count);
    });
    document.getElementById('house-breeding-close')?.addEventListener('click', () => this.closeHouseBreeding());
    document.getElementById('house-breeding-start')?.addEventListener('click', () => void this.startHouseBreeding());
    document.getElementById('house-breeding-collect')?.addEventListener('click', () => void this.collectHouseBreeding());
    const houseBreedingScreen = document.getElementById('house-breeding-screen');
    houseBreedingScreen?.addEventListener('click', (event) => {
      if (event.target === houseBreedingScreen) this.closeHouseBreeding();
    });
    document.getElementById('house-breeding-father')?.addEventListener('change', () => this.renderHouseBreeding());
    document.getElementById('house-breeding-mother')?.addEventListener('change', () => this.renderHouseBreeding());
    this.partyGrid = document.getElementById('party-grid') ?? undefined;
    const partyIndicator = document.getElementById('party-indicator');
    const partyIndicatorToggle = document.getElementById('party-indicator-toggle') as HTMLButtonElement | null;
    const partyIndicatorMinimized = localStorage.getItem('pokeadventure:party-indicator-minimized') === 'true';
    partyIndicator?.classList.toggle('is-minimized', partyIndicatorMinimized);
    if (partyIndicatorToggle) {
      partyIndicatorToggle.setAttribute('aria-expanded', String(!partyIndicatorMinimized));
      partyIndicatorToggle.setAttribute('aria-label', partyIndicatorMinimized ? 'Expandir time' : 'Minimizar time');
      partyIndicatorToggle.textContent = partyIndicatorMinimized ? '+' : '−';
      partyIndicatorToggle.addEventListener('click', () => {
        const minimized = partyIndicator?.classList.toggle('is-minimized') ?? false;
        localStorage.setItem('pokeadventure:party-indicator-minimized', String(minimized));
        partyIndicatorToggle.setAttribute('aria-expanded', String(!minimized));
        partyIndicatorToggle.setAttribute('aria-label', minimized ? 'Expandir time' : 'Minimizar time');
        partyIndicatorToggle.textContent = minimized ? '+' : '−';
      });
    }
    this.partyGrid?.addEventListener('click', (event) => {
      const slot = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-party-pokemon-id]');
      const pokemonId = Number(slot?.dataset.partyPokemonId);
      if (Number.isInteger(pokemonId) && pokemonId > 0) void this.setPartyPokemonActive(pokemonId);
    });
    this.partyGrid?.addEventListener('dblclick', (event) => {
      const slot = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-party-pokemon-id]');
      const pokemonId = Number(slot?.dataset.partyPokemonId);
      if (!Number.isInteger(pokemonId) || pokemonId <= 0) return;
      this.selectedTeamPokemonId = pokemonId;
      this.inventoryTab = 'team';
      this.openInventory();
    });
    this.setupAudio();
    const resumeGameMusic = () => {
      if (this.introFinished && !this.musicMuted) this.playMusic(this.activeMusic ?? this.bgMusic);
    };
    document.addEventListener('pointerdown', resumeGameMusic, true);
    document.addEventListener('keydown', resumeGameMusic, true);
    if (openingFrame) {
      const introUrl = new URL('/anims/Poke%20Adventure%20%E2%80%93%20Anima%C3%A7%C3%A3o%20de%20abertura.html', window.location.origin);
      openingFrame.src = introUrl.pathname + introUrl.search;
    }
    this.starterScreen = document.getElementById('starter-screen') ?? undefined;
    document.getElementById('starter-close')?.addEventListener('click', () => this.closeStarterModal());
    document.getElementById('starter-cancel')?.addEventListener('click', () => this.closeStarterModal());
    document.getElementById('starter-confirm')?.addEventListener('click', () => void this.confirmStarterSelection());
    this.selectedCharacter = this.trainer?.character ?? 'brendan';
    this.selectedGender = this.trainer?.gender ?? (getCharacter(this.selectedCharacter).gender === 'F' ? 'F' : 'M');
    this.updateTrainerDisplays();
    this.applyTrainerCharacter();
    document.getElementById('trainer-chip')?.addEventListener('click', () => this.openAccountScreen('title'));
    document.getElementById('game-profile-button')?.addEventListener('click', () => {
      if (this.changingMap || this.menuOpen || this.inventoryOpen || this.houseChestOpen || this.battleOpen || this.starterModalOpen) return;
      this.resetMovementKeys();
      this.stopPlayer();
      this.openAccountScreen('game');
    });
    document.getElementById('auth-login-form')?.addEventListener('submit', (event) => void this.submitAuth(event, false));
    document.getElementById('auth-register-form')?.addEventListener('submit', (event) => void this.submitAuth(event, true));
    document.querySelectorAll<HTMLButtonElement>('[data-toggle-pw]').forEach((toggle) => {
      toggle.addEventListener('click', () => {
        const targetId = toggle.dataset.togglePw;
        const passwordInput = targetId ? (document.getElementById(targetId) as HTMLInputElement | null) : null;
        if (!passwordInput) return;
        const showPassword = passwordInput.type === 'password';
        passwordInput.type = showPassword ? 'text' : 'password';
        toggle.setAttribute('aria-pressed', String(showPassword));
        toggle.setAttribute('aria-label', showPassword ? 'Ocultar senha' : 'Mostrar senha');
        toggle.title = showPassword ? 'Ocultar senha' : 'Mostrar senha';
      });
    });
    ['auth-login-email', 'auth-login-password', 'auth-register-email', 'auth-register-password', 'auth-register-confirm'].forEach((id) => {
      document.getElementById(id)?.addEventListener('input', () => {
        const status = document.getElementById('auth-status');
        if (status?.dataset.state === 'error') this.setAuthStatus('');
      });
    });
    document.getElementById('account-save')?.addEventListener('click', () => void this.saveAccountSettings());
    document.getElementById('profile-image-upload')?.addEventListener('click', () => {
      (document.getElementById('profile-image-file') as HTMLInputElement | null)?.click();
    });
    document.getElementById('profile-image-file')?.addEventListener('change', (event) => void this.uploadProfileImage(event));
    document.getElementById('account-logout')?.addEventListener('click', () => void this.signOut());
    document.getElementById('account-back')?.addEventListener('click', () => this.closeAccountScreen());
    document.getElementById('account-edit-trainer')?.addEventListener('click', () => this.editTrainerFromAccount());
    document.querySelectorAll<HTMLButtonElement>('[data-focus-account-email]').forEach((button) => {
      button.addEventListener('click', () => {
        this.setAccountTab('profile');
        (document.getElementById('account-new-email') as HTMLInputElement | null)?.focus();
      });
    });
    document.querySelectorAll<HTMLButtonElement>('[data-account-tab]').forEach((button) => {
      button.addEventListener('click', () => this.setAccountTab(button.dataset.accountTab === 'character' ? 'character' : 'profile'));
    });
    document.getElementById('account-character-name')?.addEventListener('input', () => this.updateAccountCharacterPreview());
    document.querySelectorAll<HTMLButtonElement>('[data-account-gender]').forEach((button) => {
      button.addEventListener('click', () => {
        const gender = button.dataset.accountGender;
        if (gender !== 'M' && gender !== 'F') return;
        this.selectedGender = gender;
        if (getCharacter(this.selectedCharacter).gender !== gender) {
          this.selectedCharacter = CHARACTERS.find((character) => character.gender === gender)?.id ?? this.selectedCharacter;
        }
        this.renderAccountGenderOptions();
        this.renderAccountCharacterGrid();
        this.updateAccountCharacterPreview();
      });
    });
    document.getElementById('account-character-random-name')?.addEventListener('click', () => {
      const input = document.getElementById('account-character-name') as HTMLInputElement | null;
      if (input) input.value = randomName();
      this.updateAccountCharacterPreview();
    });
    document.getElementById('account-character-save')?.addEventListener('click', () => void this.confirmAccountCharacter());
    const openSettings = () => {
      if (this.changingMap) return;
      this.inventoryTab = 'settings';
      this.returnToTitleAfterInventory = Boolean(this.titleScreen && !this.titleScreen.classList.contains('is-hidden'));
      this.titleScreen?.classList.add('is-hidden');
      this.openInventory();
    };
    document.getElementById('menu-settings-button')?.addEventListener('click', openSettings);
    document.getElementById('menu-personalization-button')?.addEventListener('click', () => this.openAccountScreen('title'));
    document.getElementById('menu-settings-gear')?.addEventListener('click', openSettings);
    document.getElementById('game-settings-button')?.addEventListener('click', openSettings);
    const gameQuickMenu = document.getElementById('game-quick-menu-dock');
    const gameQuickMenuButtons = document.getElementById('game-quick-menu-dock');
    const gameQuickMenuOverflow = document.getElementById('game-quick-menu-overflow');
    const gameQuickMenuToggle = document.getElementById('game-quick-menu-toggle') as HTMLButtonElement | null;
    const setQuickMenuMinimized = (minimized: boolean) => {
      gameQuickMenu?.classList.toggle('is-minimized', minimized);
      if (gameQuickMenuOverflow) gameQuickMenuOverflow.hidden = true;
      if (!gameQuickMenuToggle) return;
      const label = minimized ? 'Expandir' : 'Mais atalhos';
      gameQuickMenuToggle.setAttribute('aria-label', minimized ? 'Expandir menu' : label);
      gameQuickMenuToggle.setAttribute('aria-expanded', 'false');
      gameQuickMenuToggle.title = minimized ? `${label} · F2` : label;
      const icon = gameQuickMenuToggle.querySelector('.quick-menu-toggle-icon');
      if (icon) icon.textContent = minimized ? '+' : '☰';
    };
    const setQuickMenuOverflowOpen = (open: boolean) => {
      if (!gameQuickMenuOverflow || gameQuickMenu?.classList.contains('is-minimized')) return;
      gameQuickMenuOverflow.hidden = !open;
      gameQuickMenuToggle?.setAttribute('aria-expanded', String(open));
      const label = open ? 'Fechar atalhos' : 'Mais atalhos';
      gameQuickMenuToggle?.setAttribute('aria-label', label);
      if (gameQuickMenuToggle) gameQuickMenuToggle.title = label;
      const icon = gameQuickMenuToggle?.querySelector('.quick-menu-toggle-icon');
      if (icon) icon.textContent = open ? '×' : '☰';
    };
    gameQuickMenuToggle?.addEventListener('click', () => {
      if (gameQuickMenu?.classList.contains('is-minimized')) {
        setQuickMenuMinimized(false);
        return;
      }
      setQuickMenuOverflowOpen(Boolean(gameQuickMenuOverflow?.hidden));
    });
    document.getElementById('game-quick-menu-minimize')?.addEventListener('click', () => setQuickMenuMinimized(true));
    gameQuickMenuOverflow?.addEventListener('click', (event) => {
      if (!(event.target as HTMLElement).closest('button#game-quick-menu-minimize')) setQuickMenuOverflowOpen(false);
    });
    document.addEventListener('pointerdown', (event) => {
      if (gameQuickMenu?.contains(event.target as Node)) return;
      setQuickMenuOverflowOpen(false);
    }, true);
    document.addEventListener('keydown', (event) => {
      if (event.repeat || event.altKey || event.ctrlKey || event.metaKey || this.isTextEntry(event.target)) return;
      const blockedByGameState = !this.gameStarted || this.menuOpen || this.changingMap || this.inventoryOpen
        || this.storageOpen || this.houseChestOpen || this.houseBreedingOpen || this.pokecenterHealing
        || this.battleOpen || this.battleOverlay.isOpen() || this.pvpUi?.isModalOpen()
        || Boolean(this.messageBox)
        || document.getElementById('pookpe-screen')?.hidden === false
        || document.getElementById('pokeimoveis-screen')?.hidden === false
        || document.getElementById('pokemart-screen')?.hidden === false;
      if (event.key === 'F2') {
        if (blockedByGameState) return;
        event.preventDefault();
        setQuickMenuMinimized(!gameQuickMenu?.classList.contains('is-minimized'));
        return;
      }
      if (event.key.toLowerCase() === 'f') {
        if (blockedByGameState) return;
        const button = gameQuickMenuButtons?.querySelector<HTMLButtonElement>('[data-quick-shortcut="F"]');
        if (!button) return;
        event.preventDefault();
        button.click();
        return;
      }
      if (!/^[0-9]$/.test(event.key) || blockedByGameState) return;
      const button = gameQuickMenuButtons?.querySelector<HTMLButtonElement>(`[data-quick-shortcut="${event.key}"]`);
      if (!button) return;
      event.preventDefault();
      button.click();
    });
    const pokegramScreen = document.getElementById('pokegram-screen');
    const pokegramContent = document.getElementById('pokegram-content');
    const pookpeScreen = document.getElementById('pookpe-screen');
    const pookpeContent = document.getElementById('pookpe-content');
    const pokeimoveisScreen = document.getElementById('pokeimoveis-screen');
    const pokeimoveisContent = document.getElementById('pokeimoveis-content');
    const pokemartScreen = document.getElementById('pokemart-screen');
    const pokemartContent = document.getElementById('pokemart-content');
    const showPookpe = (open: boolean) => {
      if (!gameQuickMenu || !pookpeScreen || !pokeimoveisScreen) return;
      gameQuickMenu.hidden = open;
      pookpeScreen.hidden = !open;
      pokeimoveisScreen.hidden = true;
      if (!open) return;
      this.pookpePage = 'browse';
      this.pookpeKindFilter = 'ALL';
      this.renderPookpe();
      void this.refreshPookpe(true);
    };
    const initCornerChat = () => {
      if (!pokegramScreen) return;
      pokegramScreen.hidden = false;
      this.pokegramTab = 'global';
      this.pokegramInviteResults = [];
      this.renderPokegram();
      void this.refreshPokegram(true);
      this.stopPokegramPolling();
      this.pokegramPollTimer = window.setInterval(() => void this.refreshPokegram(false), 4500);
    };
    gameQuickMenu?.querySelector<HTMLButtonElement>('[data-pvp-open]')?.addEventListener('click', () => {
      this.pvpUi?.open();
    });
    gameQuickMenu?.querySelector<HTMLButtonElement>('[data-pookpe-open]')?.addEventListener('click', (event) => {
      event.stopPropagation();
      showPookpe(true);
    });
    gameQuickMenu?.querySelector<HTMLButtonElement>('[data-pokeimoveis-open]')?.addEventListener('click', (event) => {
      event.stopPropagation();
      this.openPokeimoveis();
    });
    document.getElementById('pokegram-back')?.addEventListener('click', () => {
      if (!pokegramScreen) return;
      const minimized = pokegramScreen.classList.toggle('is-minimized');
      const btn = document.getElementById('pokegram-back');
      if (btn) {
        btn.textContent = minimized ? '+' : '−';
        btn.title = minimized ? 'Expandir chat' : 'Minimizar chat';
        btn.setAttribute('aria-label', btn.title);
      }
      if (!minimized && !this.pokegramPollTimer) initCornerChat();
    });
    document.querySelectorAll<HTMLButtonElement>('[data-pokegram-tab]').forEach((button) => {
      button.addEventListener('click', () => {
        const tab = button.dataset.pokegramTab;
        if (tab !== 'global' && tab !== 'local') return;
        this.pokegramTab = tab;
        this.renderPokegram();
        void this.refreshPokegramMessages();
      });
    });
    pokegramContent?.addEventListener('submit', (event) => {
      const form = (event.target as HTMLElement).closest<HTMLFormElement>('form[data-pg-form]');
      if (!form) return;
      event.preventDefault();
      void this.handlePokegramSubmit(form);
    });
    pokegramContent?.addEventListener('click', (event) => {
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-pg-action]');
      if (!button) return;
      void this.handlePokegramAction(button);
    });
    document.getElementById('pookpe-back')?.addEventListener('click', () => {
      showPookpe(false);
      this.showGameQuickMenu();
    });
    document.getElementById('pokeimoveis-back')?.addEventListener('click', () => this.closePokeimoveis());
    pokeimoveisScreen?.addEventListener('click', (event) => {
      if (event.target === pokeimoveisScreen) this.closePokeimoveis();
    });
    pokeimoveisScreen?.addEventListener('click', (event) => {
      const target = event.target as HTMLElement;
      const tab = target.closest<HTMLButtonElement>('[data-pokeimoveis-tab]');
      if (tab) {
        const value = tab.dataset.pokeimoveisTab;
        if (value === 'houses' || value === 'customize' || value === 'shop' || value === 'access') {
          this.pokeimoveisTab = value;
          this.renderPokeimoveis();
        }
        return;
      }
      const house = target.closest<HTMLButtonElement>('[data-pokeimoveis-house]');
      if (house) { void this.selectPokeimoveisHouse(house.dataset.pokeimoveisHouse ?? null); return; }
      const furniture = target.closest<HTMLButtonElement>('[data-pokeimoveis-furniture]');
      if (furniture) {
        this.pokeimoveisSelectedFurnitureId = furniture.dataset.pokeimoveisFurniture ?? null;
        this.renderPokeimoveis();
        return;
      }
      const style = target.closest<HTMLButtonElement>('[data-house-style]')?.dataset.houseStyle;
      if (style === 'classic' || style === 'modern' || style === 'garden') { void this.changeHouseInteriorStyle(style); return; }
      const action = target.closest<HTMLButtonElement>('[data-pokeimoveis-action]');
      if (action) void this.handlePokeimoveisAction(action);
    });
    pokeimoveisContent?.addEventListener('submit', (event) => {
      const form = (event.target as HTMLElement).closest<HTMLFormElement>('[data-pokeimoveis-form]');
      if (!form) return;
      event.preventDefault();
      void this.handlePokeimoveisForm(form);
    });
    document.getElementById('pokemart-close')?.addEventListener('click', () => this.closePokeMart());
    pokemartScreen?.addEventListener('click', (event) => {
      if (event.target === pokemartScreen) { this.closePokeMart(); return; }
      const target = event.target as HTMLElement;
      const category = target.closest<HTMLButtonElement>('[data-pokemart-category]')?.dataset.pokemartCategory;
      if (category === 'ALL' || category === 'POKEBALL' || category === 'POTION' || category === 'STATUS') {
        this.pokemartCategory = category;
        this.renderPokeMart();
        return;
      }
      const product = target.closest<HTMLButtonElement>('[data-pokemart-product]');
      if (product) {
        this.pokemartSelectedKey = product.dataset.pokemartProduct ?? null;
        this.pokemartQuantity = 1;
        this.renderPokeMart();
        return;
      }
      if (target.closest<HTMLButtonElement>('[data-pokemart-sell-nuggets]')) {
        void this.sellNuggetsAtPokeMart();
        return;
      }
      if (target.closest<HTMLButtonElement>('[data-pokemart-buy]')) void this.purchasePokeMartItem();
    });
    pokemartScreen?.addEventListener('change', (event) => {
      const target = event.target as HTMLElement;
      if (target.matches('#pokemart-quantity')) {
        const input = target as HTMLInputElement;
        const quantity = Number(input.value);
        this.pokemartQuantity = Number.isInteger(quantity) ? Math.max(1, Math.min(99, quantity)) : 1;
        input.value = String(this.pokemartQuantity);
        this.updatePokeMartPurchaseTotal();
      }
    });
    pookpeScreen?.addEventListener('click', (event) => {
      if (event.target === pookpeScreen) {
        showPookpe(false);
        this.showGameQuickMenu();
      }
    });
    document.querySelectorAll<HTMLButtonElement>('[data-pookpe-page]').forEach((button) => {
      button.addEventListener('click', () => {
        const page = button.dataset.pookpePage;
        if (page !== 'browse' && page !== 'sell' && page !== 'mine' && page !== 'houses') return;
        this.pookpePage = page;
        this.pookpeSelection = null;
        this.renderPookpe();
        if (page !== 'sell') void this.refreshPookpe(true);
      });
    });
    pookpeContent?.addEventListener('submit', (event) => {
      const form = (event.target as HTMLElement).closest<HTMLFormElement>('form[data-pookpe-form]');
      if (!form) return;
      event.preventDefault();
      void this.handlePookpeSubmit(form);
    });
    pookpeContent?.addEventListener('change', (event) => {
      const target = event.target as HTMLElement;
      if (target.matches('[data-pookpe-filter]')) {
        const filter = (target as HTMLSelectElement).value;
        this.pookpeKindFilter = filter === 'ALL' || filter === 'ITEM' || filter === 'TM' || filter === 'HM' || filter === 'POKEMON' || filter === 'HOUSE' ? filter : 'ALL';
        void this.refreshPookpe(true);
      }
      if (target.matches('[data-pookpe-asset]')) this.updatePookpeQuantityControl(target as HTMLSelectElement);
    });
    pookpeContent?.addEventListener('click', (event) => {
      const tile = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-pookpe-select]');
      if (!tile) return;
      const type = tile.dataset.pookpeSelect;
      if (type !== 'listing' && type !== 'house-listing' && type !== 'owned-house') return;
      this.pookpeSelection = { type, id: tile.dataset.selectionId ?? '', mine: tile.dataset.mine === 'true' };
      this.renderPookpe();
    });
    pookpeScreen?.addEventListener('click', (event) => {
      const target = event.target as HTMLElement;
      const listingAction = target.closest<HTMLButtonElement>('[data-pookpe-action]');
      if (listingAction) {
        void this.handlePookpeAction(listingAction);
        return;
      }
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-house-action]');
      if (button) void this.handlePookpeHouseAction(button);
    });
    document.querySelectorAll<HTMLButtonElement>('[data-fullscreen-toggle]').forEach((button) => {
      button.addEventListener('click', () => void this.toggleFullscreen());
    });
    const quickMenuTooltip = document.getElementById('game-quick-menu-tooltip');
    document.querySelectorAll<HTMLButtonElement>('#game-quick-menu [data-tooltip]').forEach((button) => {
      const showTooltip = () => {
        if (!quickMenuTooltip) return;
        const gameBounds = document.getElementById('game')?.getBoundingClientRect();
        if (!gameBounds) return;
        const bounds = button.getBoundingClientRect();
        quickMenuTooltip.textContent = button.dataset.tooltip ?? button.getAttribute('aria-label') ?? '';
        quickMenuTooltip.hidden = false;
        const left = Math.max(8, bounds.left - gameBounds.left + bounds.width / 2 - quickMenuTooltip.offsetWidth / 2);
        const top = Math.max(8, bounds.top - gameBounds.top - quickMenuTooltip.offsetHeight - 6);
        quickMenuTooltip.style.left = `${left}px`;
        quickMenuTooltip.style.top = `${top}px`;
      };
      const hideTooltip = () => {
        if (quickMenuTooltip) quickMenuTooltip.hidden = true;
      };
      button.addEventListener('pointerenter', showTooltip);
      button.addEventListener('pointerleave', hideTooltip);
      button.addEventListener('focus', showTooltip);
      button.addEventListener('blur', hideTooltip);
    });
    this.syncFullscreenControls();
    document.querySelectorAll<HTMLButtonElement>('[data-hud-tab]').forEach((button) => {
      button.addEventListener('click', () => {
        const tab = button.dataset.hudTab as InventoryTab | undefined;
        if (!tab) return;
        document.querySelectorAll<HTMLButtonElement>('#game-quick-menu [data-hud-tab], #game-quick-menu-overflow [data-hud-tab]').forEach((entry) => {
          entry.setAttribute('aria-pressed', String(entry === button));
        });
        this.inventoryTab = tab;
        if (tab !== 'team') this.teamSubTab = 'summary';
        this.openInventory();
      });
    });
    document.getElementById('game-menu-button')?.addEventListener('click', () => {
      if (this.changingMap) return;
      this.menuOpen = true;
      this.titleScreen?.classList.remove('is-hidden');
      this.setStartButtonLabel('VOLTAR AO JOGO');
    });
    document.getElementById('inventory-close')?.addEventListener('click', () => this.closeInventory());
    this.updateAccountControls();
    void this.restoreAccount();
    if (!this.titleScreen || !this.startButton) return;

    this.startButton.addEventListener('click', () => {
      if (this.gameStarted) {
        this.startBackgroundMusic();
        this.menuOpen = false;
        this.titleScreen!.classList.add('is-hidden');
        return;
      }
      if (!this.trainer) { this.openTrainerProfile(true); return; }
      this.beginGame();
    });
    helpButton?.addEventListener('click', () => {
      if (!helpPanel) return;
      helpPanel.hidden = !helpPanel.hidden;
      helpButton.setAttribute('aria-expanded', String(!helpPanel.hidden));
    });
  }

  private setStartButtonLabel(label: string) {
    const text = this.startButton?.querySelector<HTMLElement>('.menu-text');
    if (text) text.textContent = label;
    else if (this.startButton) this.startButton.textContent = label;
  }

  private async restoreAccount() {
    const token = getAuthToken();
    if (!token) {
      this.accountReady = true;
      if (this.introFinished) this.showAccountLanding();
      return;
    }
    try {
      const { account } = await authApi.me();
      this.applyAccount(account);
      this.restoreWorldState(account.worldState);
      void this.refreshPartyIndicator();
      this.setAuthStatus('');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Não foi possível validar sua sessão.';
      if (err instanceof ApiError && err.status === 401) {
        authApi.clearSession();
        this.setAuthStatus('Sua sessão expirou. Entre novamente.', 'error');
      } else {
        console.error('[Auth] Não foi possível verificar a sessão salva.', err);
        this.setAuthStatus(`Não foi possível validar sua sessão salva. ${message}`, 'error');
      }
    } finally {
      this.accountReady = true;
      if (this.introFinished) this.showAccountLanding();
    }
  }

  private applyAccount(account: AccountProfile) {
    if (this.account && this.account.trainerId !== account.trainerId) this.resetPokegramState();
    this.account = account;
    this.money = account.money;
    this.discoveredPokemon = new Set(account.discoveredPokemon);
    this.loadEarnedBadges();
    this.trainer = account.trainer
      ? { ...account.trainer, id: String(account.trainerId).slice(-5) }
      : undefined;
    this.selectedCharacter = this.trainer?.character ?? 'brendan';
    this.selectedGender = this.trainer?.gender ?? (getCharacter(this.selectedCharacter).gender === 'F' ? 'F' : 'M');
    this.pendingProfileImage = undefined;
    this.updateAccountControls();
    this.loadMoney();
    this.updateTrainerDisplays();
    this.applyTrainerCharacter();
    this.renderAccountGenderOptions();
    this.renderAccountCharacterGrid();
    pvpSocketService.connect();
  }

  private restoreWorldState(worldState: AccountProfile['worldState']) {
    if (!this.player) return;
    const validSavedLocation = worldState && Object.prototype.hasOwnProperty.call(LOCATIONS, worldState.location);
    const location = validSavedLocation ? worldState.location as LocationId : 'littleroot';
    const savedX = validSavedLocation ? worldState.x : 10;
    const savedY = validSavedLocation ? worldState.y : 13;
    const wasInBuilding = this.inBuildingInterior;
    this.inBuildingInterior = false;
    this.currentInteriorTitle = '';
    this.frontierInterior?.destroy(true);
    this.frontierInterior = undefined;
    this.labHandles = undefined;
    if (location !== this.location || wasInBuilding) this.createLocationMap(location);

    const requested = {
      x: Phaser.Math.Clamp(Math.trunc(savedX), 0, this.mapWidth - 1),
      y: Phaser.Math.Clamp(Math.trunc(savedY), 0, this.mapHeight - 1),
    };
    let position = requested;
    if (this.isBlocked(position.x, position.y)) {
      let closest = Infinity;
      for (let y = 0; y < this.mapHeight; y++) {
        for (let x = 0; x < this.mapWidth; x++) {
          const distance = Math.abs(x - requested.x) + Math.abs(y - requested.y);
          if (distance >= closest || this.isBlocked(x, y)) continue;
          closest = distance;
          position = { x, y };
        }
      }
    }
    this.gridX = position.x;
    this.gridY = position.y;
    this.player.setScrollFactor(1).setPosition(
      this.gridX * TILE + TILE / 2,
      (this.gridY + 1) * TILE,
    ).setDepth(4 + this.gridY / Math.max(1, this.mapHeight));
      if (this.location === 'route107') this.cameras.main.stopFollow();
      else this.cameras.main.startFollow(this.player, true, 0.12, 0.12);
    this.lastEncounter = this.time.now;
    this.clearWildPokemon();
    this.clearTrainers();
    this.refreshWildPokemon();
    this.spawnTrainers();
  }

  private showAccountLanding() {
    if (!this.account) {
      this.menuOpen = true;
      this.titleScreen?.classList.add('is-hidden');
      const authScreen = document.getElementById('auth-screen');
      if (authScreen) authScreen.hidden = false;
      return;
    }
    const authScreen = document.getElementById('auth-screen');
    if (authScreen) authScreen.hidden = true;
    this.menuOpen = true;
    this.titleScreen?.classList.remove('is-hidden');
    if (!this.trainer) this.openTrainerProfile(true);
  }

  private setAuthStatus(message: string, state: 'info' | 'success' | 'error' = 'info') {
    const status = document.getElementById('auth-status');
    if (!status) return;
    status.textContent = message;
    if (message) status.dataset.state = state;
    else delete status.dataset.state;
  }

  private getAuthErrorMessage(error: unknown): string {
    if (error instanceof ApiError) {
      const message = error.message.replace(/\s+\(HTTP \d+ · [^)]+\)$/, '');
      if (error.status === 400) return 'Confira o formato do e-mail e se a senha tem pelo menos 8 caracteres.';
      if (error.status === 401 && !this.authRegisterMode) {
        return 'E-mail não encontrado ou senha incorreta. Confira os dados ou escolha Cadastrar.';
      }
      if (error.status === 409 && this.authRegisterMode) {
        return 'Este e-mail já possui uma conta. Escolha Entrar para acessá-la.';
      }
      if (error.status === 405) return 'O serviço de acesso está indisponível. Tente novamente em instantes.';
      if (error.status === 503 || error.status >= 500) return 'O servidor está temporariamente indisponível. Tente novamente em instantes.';
      return message || 'Não foi possível acessar sua conta. Confira os dados e tente novamente.';
    }
    if (error instanceof Error && error.message.includes('Não foi possível conectar ao servidor')) {
      return 'Não conseguimos conectar ao servidor. Confira sua conexão e tente novamente.';
    }
    return error instanceof Error ? error.message : 'Não foi possível acessar sua conta. Tente novamente.';
  }

  private async submitAuth(event: Event, registerMode?: boolean) {
    event.preventDefault();
    const isRegister = registerMode ?? this.authRegisterMode;
    this.authRegisterMode = isRegister;
    const emailId = isRegister ? 'auth-register-email' : 'auth-login-email';
    const passwordId = isRegister ? 'auth-register-password' : 'auth-login-password';
    const submitId = isRegister ? 'auth-register-submit' : 'auth-login-submit';
    const emailInput = document.getElementById(emailId) as HTMLInputElement | null;
    const passwordInput = document.getElementById(passwordId) as HTMLInputElement | null;
    const confirmInput = isRegister ? (document.getElementById('auth-register-confirm') as HTMLInputElement | null) : null;
    const button = document.getElementById(submitId) as HTMLButtonElement | null;
    const email = emailInput?.value.trim().toLowerCase() ?? '';
    const password = passwordInput?.value ?? '';
    if (!email) {
      this.setAuthStatus('Preencha o campo de e-mail para continuar.', 'error');
      emailInput?.focus();
      return;
    }
    if (!emailInput?.validity.valid) {
      this.setAuthStatus('Digite um e-mail válido, como voce@email.com.', 'error');
      emailInput?.focus();
      return;
    }
    if (!password) {
      this.setAuthStatus('Preencha o campo de senha para continuar.', 'error');
      passwordInput?.focus();
      return;
    }
    if (password.length < 8) {
      this.setAuthStatus('A senha precisa ter pelo menos 8 caracteres.', 'error');
      passwordInput?.focus();
      return;
    }
    if (isRegister && confirmInput && confirmInput.value !== password) {
      this.setAuthStatus('As senhas não coincidem.', 'error');
      confirmInput.focus();
      return;
    }
    if (button) button.disabled = true;
    this.setAuthStatus(isRegister ? 'Criando sua conta...' : 'Verificando e-mail e senha...', 'info');
    try {
      const result = isRegister
        ? await authApi.register(email, password)
        : await authApi.login(email, password);
      this.applyAccount(result.account);
      this.restoreWorldState(result.account.worldState);
      void this.refreshPartyIndicator();
      if (passwordInput) passwordInput.value = '';
      if (confirmInput) confirmInput.value = '';
      const authScreen = document.getElementById('auth-screen');
      if (authScreen) authScreen.hidden = true;
      this.showAccountLanding();
      this.setAuthStatus('');
    } catch (err) {
      this.setAuthStatus(this.getAuthErrorMessage(err), 'error');
    } finally {
      if (button) button.disabled = false;
    }
  }

  private setAuthMode(register: boolean) {
    this.authRegisterMode = register;
    const title = document.getElementById('auth-title');
    const submit = document.getElementById('auth-submit');
    const password = document.getElementById('auth-password') as HTMLInputElement | null;
    const hint = document.getElementById('auth-password-hint');
    const toggle = document.getElementById('auth-password-toggle') as HTMLButtonElement | null;
    if (title) title.textContent = register ? 'Crie sua conta' : 'Entre na sua conta';
    if (submit) submit.textContent = register ? 'CRIAR CONTA' : 'ENTRAR';
    if (password) {
      password.autocomplete = register ? 'new-password' : 'current-password';
      password.type = 'password';
    }
    if (toggle) {
      toggle.setAttribute('aria-pressed', 'false');
      toggle.setAttribute('aria-label', 'Mostrar senha');
      toggle.title = 'Mostrar senha';
    }
    if (hint) hint.hidden = !register;
    document.querySelectorAll<HTMLButtonElement>('[data-auth-mode]').forEach((button) => {
      const active = button.dataset.authMode === (register ? 'register' : 'login');
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    });
    this.setAuthStatus('');
  }

  private updateAccountControls() {
    const email = document.getElementById('account-email');
    if (email) email.textContent = this.account?.email ?? '—';
    const trainerName = this.trainer?.name ?? 'TREINADOR';
    const nameLabel = document.getElementById('account-trainer-name');
    const nameValue = document.getElementById('account-name-value');
    const classLabel = document.getElementById('account-trainer-class');
    const idLabel = document.getElementById('account-id-value');
    const teamCount = document.getElementById('account-team-count');
    const dexCount = document.getElementById('account-dex-count');
    const money = document.getElementById('account-money-value');
    const location = document.getElementById('account-location-value');
    if (nameLabel) nameLabel.textContent = trainerName.toUpperCase();
    if (nameValue) nameValue.textContent = trainerName;
    if (classLabel) classLabel.textContent = getCharacter(this.trainer?.character ?? this.selectedCharacter).tagline;
    if (idLabel) idLabel.textContent = `#${this.account?.trainerId.toString().slice(-5) ?? '—'}`;
    if (teamCount) teamCount.textContent = String(this.playerTeam.length);
    if (dexCount) dexCount.textContent = String(this.discoveredPokemon.size);
    if (money) money.textContent = new Intl.NumberFormat('pt-BR').format(this.money);
    if (location) location.textContent = LOCATIONS[this.location]?.title ?? 'Hoenn';

    const selectedAvatar = this.pendingProfileImage ?? this.account?.profileImage ?? PROFILE_AVATARS[0];
    const largeAvatar = document.getElementById('account-avatar-large') as HTMLImageElement | null;
    if (largeAvatar) largeAvatar.src = selectedAvatar;
    const grid = document.getElementById('profile-avatar-grid');
    if (grid) {
      grid.replaceChildren();
      if (selectedAvatar.startsWith('data:image/')) {
        const customButton = document.createElement('button');
        customButton.type = 'button';
        customButton.className = 'profile-avatar-option profile-avatar-uploaded is-selected';
        customButton.setAttribute('aria-label', 'Sua foto enviada');
        customButton.setAttribute('aria-pressed', 'true');
        const customImage = document.createElement('img');
        customImage.src = selectedAvatar;
        customImage.alt = '';
        customButton.append(customImage);
        customButton.addEventListener('click', () => {
          this.pendingProfileImage = selectedAvatar;
          const status = document.getElementById('account-status');
          if (status) status.textContent = 'Sua foto está selecionada. Salve para aplicar à sua conta.';
        });
        grid.append(customButton);
      }
      PROFILE_AVATARS.forEach((avatarPath, index) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'profile-avatar-option';
        button.classList.toggle('is-selected', selectedAvatar === avatarPath);
        button.setAttribute('aria-label', `Selecionar foto ${index + 1}`);
        button.setAttribute('aria-pressed', String(selectedAvatar === avatarPath));
        const image = document.createElement('img');
        image.src = avatarPath;
        image.alt = '';
        button.append(image);
        button.addEventListener('click', () => {
          this.pendingProfileImage = avatarPath;
          const status = document.getElementById('account-status');
          if (status) status.textContent = 'Foto selecionada. Salve para aplicar à sua conta.';
          this.updateAccountControls();
        });
        grid.append(button);
      });
    }
  }

  private async uploadProfileImage(event: Event) {
    const input = event.currentTarget as HTMLInputElement | null;
    const file = input?.files?.[0];
    const status = document.getElementById('account-status');
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      if (status) status.textContent = 'Escolha uma imagem PNG, JPG ou WebP.';
      input.value = '';
      return;
    }
    if (file.size > 12_000_000) {
      if (status) status.textContent = 'A imagem precisa ter menos de 12 MB.';
      input.value = '';
      return;
    }

    if (status) status.textContent = 'Preparando sua foto...';
    try {
      const image = await createImageBitmap(file);
      const size = 256;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Não foi possível processar a imagem.');
      const scale = Math.max(size / image.width, size / image.height);
      const sourceWidth = size / scale;
      const sourceHeight = size / scale;
      context.drawImage(
        image,
        (image.width - sourceWidth) / 2,
        (image.height - sourceHeight) / 2,
        sourceWidth,
        sourceHeight,
        0,
        0,
        size,
        size
      );
      image.close();

      let profileImage = canvas.toDataURL('image/webp', 0.82);
      if (!profileImage.startsWith('data:image/webp;')) profileImage = canvas.toDataURL('image/jpeg', 0.82);
      if (profileImage.length > 850_000) profileImage = canvas.toDataURL('image/jpeg', 0.64);
      if (profileImage.length > 900_000) throw new Error('A imagem ficou grande demais. Escolha uma foto mais simples.');

      this.pendingProfileImage = profileImage;
      this.updateAccountControls();
      if (status) status.textContent = 'Foto selecionada. Salve as alterações para usar no jogo.';
    } catch (err) {
      if (status) status.textContent = err instanceof Error ? err.message : 'Não foi possível abrir essa imagem.';
    } finally {
      if (input) input.value = '';
    }
  }

  private openAccountScreen(returnTo: 'title' | 'game') {
    if (!this.account) return;
    this.accountReturnScreen = returnTo;
    this.titleScreen?.classList.add('is-hidden');
    const screen = document.getElementById('account-screen');
    if (screen) screen.hidden = false;
    this.updateAccountControls();
    this.syncAccountCharacterEditor();
    this.setAccountTab('profile');
    this.menuOpen = true;
  }

  private closeAccountScreen() {
    const screen = document.getElementById('account-screen');
    if (screen) screen.hidden = true;
    this.startAfterProfile = false;
    if (this.accountReturnScreen === 'game') {
      this.resetMovementKeys();
      this.menuOpen = false;
      document.getElementById('game-profile-button')?.focus();
    } else {
      this.titleScreen?.classList.remove('is-hidden');
    }
  }

  private setAccountTab(tab: 'profile' | 'character') {
    document.querySelectorAll<HTMLButtonElement>('[data-account-tab]').forEach((button) => {
      const active = button.dataset.accountTab === tab;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-selected', String(active));
    });
    document.querySelectorAll<HTMLElement>('[data-account-page]').forEach((page) => {
      page.hidden = page.dataset.accountPage !== tab;
    });
    const title = document.getElementById('account-header-title');
    const subtitle = document.getElementById('account-header-subtitle');
    const saveButton = document.getElementById('account-save') as HTMLButtonElement | null;
    if (title) title.textContent = tab === 'profile' ? 'PERFIL' : 'PERSONAGEM';
    if (subtitle) subtitle.textContent = tab === 'profile'
      ? 'Gerencie suas configurações de conta'
      : 'Escolha o treinador da sua aventura';
    if (saveButton) saveButton.hidden = tab !== 'profile';
    if (tab === 'character') this.updateAccountCharacterPreview();
  }

  private editTrainerFromAccount() {
    this.setAccountTab('character');
  }

  private openTrainerProfile(startAfter: boolean) {
    if (!this.account) return;
    this.startAfterProfile = startAfter;
    this.openAccountScreen('title');
    this.setAccountTab(this.trainer ? 'profile' : 'character');
    const saveCharacter = document.getElementById('account-character-save') as HTMLButtonElement | null;
    if (saveCharacter) saveCharacter.textContent = !this.trainer && startAfter
      ? 'CRIAR TREINADOR E COMEÇAR'
      : 'SALVAR PERSONAGEM';
    if (!this.trainer) (document.getElementById('account-character-name') as HTMLInputElement | null)?.focus();
  }

  private syncAccountCharacterEditor() {
    const nameInput = document.getElementById('account-character-name') as HTMLInputElement | null;
    if (nameInput) nameInput.value = this.trainer?.name ?? randomName();
    this.selectedCharacter = this.trainer?.character ?? this.selectedCharacter;
    this.selectedGender = this.trainer?.gender ?? (getCharacter(this.selectedCharacter).gender === 'F' ? 'F' : 'M');
    this.renderAccountGenderOptions();
    this.renderAccountCharacterGrid();
    this.updateAccountCharacterPreview();
  }

  private updateAccountCharacterPreview() {
    const input = document.getElementById('account-character-name') as HTMLInputElement | null;
    const name = sanitizeName(input?.value ?? this.trainer?.name ?? '');
    const character = getCharacter(this.selectedCharacter);
    const nameLabel = document.getElementById('account-character-preview-name');
    const classLabel = document.getElementById('account-character-preview-class');
    const preview = document.getElementById('account-trainer-preview') as HTMLCanvasElement | null;
    if (nameLabel) nameLabel.textContent = name.toUpperCase() || 'TREINADOR';
    if (classLabel) classLabel.textContent = character.tagline;
    if (preview) this.drawCharacter(preview, character.id);
  }

  private async confirmAccountCharacter() {
    if (!this.account) return;
    const input = document.getElementById('account-character-name') as HTMLInputElement | null;
    const name = sanitizeName(input?.value ?? '');
    const status = document.getElementById('account-status');
    if (!name) {
      if (status) status.textContent = 'Digite um nome de treinador com até 10 caracteres.';
      input?.focus();
      return;
    }
    const button = document.getElementById('account-character-save') as HTMLButtonElement | null;
    if (button) button.disabled = true;
    if (status) status.textContent = 'Salvando personagem...';
    try {
      const { account } = await authApi.updateProfile({
        trainer: {
          name,
          character: getCharacter(this.selectedCharacter).id,
          gender: this.selectedGender,
        },
        discoveredPokemon: [...this.discoveredPokemon],
      });
      this.applyAccount(account);
      pvpSocketService.reconnectWithFreshToken();
      this.applyTrainerCharacter();
      this.updateTrainerDisplays();
      this.updateAccountControls();
      if (status) status.textContent = 'Personagem salvo com sucesso.';
    } catch (err) {
      if (status) status.textContent = err instanceof Error ? err.message : 'Não foi possível salvar o personagem.';
    } finally {
      if (button) button.disabled = false;
    }
    if (this.startAfterProfile) {
      this.closeAccountScreen();
      this.startBackgroundMusic();
      this.beginGame();
    }
  }

  private async saveAccountSettings() {
    if (!this.account) return;
    const currentPassword = (document.getElementById('account-current-password') as HTMLInputElement | null)?.value ?? '';
    const requestedEmail = (document.getElementById('account-new-email') as HTMLInputElement | null)?.value.trim().toLowerCase() ?? '';
    const newPassword = (document.getElementById('account-new-password') as HTMLInputElement | null)?.value ?? '';
    const status = document.getElementById('account-status');
    const payload: Parameters<typeof authApi.updateProfile>[0] = {};
    if (requestedEmail && requestedEmail !== this.account.email) payload.email = requestedEmail;
    if (newPassword) payload.newPassword = newPassword;
    if (payload.email || payload.newPassword) payload.currentPassword = currentPassword;
    if (this.pendingProfileImage !== undefined) payload.profileImage = this.pendingProfileImage;
    if (Object.keys(payload).length === 0) {
      if (status) status.textContent = 'Escolha uma alteração antes de salvar.';
      return;
    }
    const saveButton = document.getElementById('account-save') as HTMLButtonElement | null;
    if (saveButton) saveButton.disabled = true;
    if (status) status.textContent = 'Salvando alterações...';
    try {
      const { account } = await authApi.updateProfile(payload);
      this.applyAccount(account);
      this.pendingProfileImage = undefined;
      for (const id of ['account-current-password', 'account-new-email', 'account-new-password']) {
        const input = document.getElementById(id) as HTMLInputElement | null;
        if (input) input.value = '';
      }
      if (status) status.textContent = 'Conta atualizada com sucesso.';
    } catch (err) {
      if (status) status.textContent = err instanceof Error ? err.message : 'Não foi possível salvar as alterações.';
    } finally {
      if (saveButton) saveButton.disabled = false;
    }
  }

  private async signOut() {
    this.pvpUi?.resetSession();
    pvpSocketService.disconnect();
    this.resetPokegramState();
    if (this.accountSaveTimer !== undefined) window.clearTimeout(this.accountSaveTimer);
    this.accountSaveTimer = undefined;
    await authApi.logout().catch(() => undefined);
    this.account = undefined;
    this.trainer = undefined;
    this.pendingProfileImage = undefined;
    this.playerTeam = [];
    this.inventoryItems = [];
    this.hasChosenStarter = false;
    this.starterPokemonName = null;
    this.discoveredPokemon.clear();
    this.earnedBadges.clear();
    this.money = STARTING_MONEY;
    this.updateAccountControls();
    this.updateTrainerDisplays();
    this.loadMoney();
    const accountScreen = document.getElementById('account-screen');
    if (accountScreen) accountScreen.hidden = true;
    this.titleScreen?.classList.add('is-hidden');
    const authScreen = document.getElementById('auth-screen');
    if (authScreen) authScreen.hidden = false;
    this.setAuthStatus('Você saiu da conta. Entre para carregar sua aventura.', 'info');
    const accountStatus = document.getElementById('account-status');
    if (accountStatus) accountStatus.textContent = '';
    this.menuOpen = true;
  }

  private async toggleFullscreen() {
    if (document.fullscreenElement) {
      try { await document.exitFullscreen(); } catch { /* O modo visual continua disponível. */ }
      this.fullscreenFallback = false;
    } else if (this.fullscreenFallback) {
      this.fullscreenFallback = false;
    } else {
      try {
        const gameLayout = document.querySelector<HTMLElement>('.game-layout');
        if (!gameLayout?.requestFullscreen) throw new Error('Fullscreen indisponível');
        await gameLayout.requestFullscreen();
      } catch {
        this.fullscreenFallback = true;
      }
    }
    this.syncFullscreenControls();
  }

  private syncFullscreenControls() {
    const active = Boolean(document.fullscreenElement) || this.fullscreenFallback;
    document.body.classList.toggle('fullscreen-layout', active);
    document.querySelectorAll<HTMLButtonElement>('[data-fullscreen-toggle]').forEach((button) => {
      const label = active ? 'Sair da tela cheia' : 'Entrar em tela cheia';
      button.setAttribute('aria-pressed', String(active));
      button.setAttribute('aria-label', label);
      button.title = button.hasAttribute('data-quick-shortcut') ? `${label} · F` : label;
      if (button.hasAttribute('data-tooltip')) button.dataset.tooltip = `${label} · F`;
      const text = button.querySelector<HTMLElement>('.fullscreen-label');
      if (text) text.textContent = 'Tela cheia';
    });
  }

  private setupAudio() {
    this.bgMusic = new Audio(BACKGROUND_MUSIC_URL);
    this.bgMusic.loop = true;
    this.bgMusic.preload = 'auto';
    this.bgMusic.volume = 0.32;
    this.battleMusic = new Audio(BATTLE_MUSIC_URL);
    this.battleMusic.loop = true;
    this.battleMusic.volume = 0.16;
    this.winMusic = new Audio(WIN_MUSIC_URL);
    this.winMusic.loop = false;
    this.winMusic.volume = 0.42;
    this.defeatMusic = new Audio(DEFEAT_MUSIC_URL);
    this.defeatMusic.loop = false;
    this.defeatMusic.volume = 0.42;
    this.healingMusic = new Audio(HEALING_MUSIC_URL);
    this.healingMusic.loop = false;
    this.healingMusic.preload = 'auto';
    this.healingMusic.volume = 0.46;
    this.healingSfx = new Audio(HEALING_MUSIC_URL);
    this.healingSfx.loop = false;
    this.healingSfx.preload = 'auto';
    this.healingSfx.volume = 0.62;
    try { this.musicMuted = localStorage.getItem('pokeadventure:music-muted') === 'true'; } catch { this.musicMuted = false; }
    this.bgMusic.muted = this.musicMuted;
    this.battleMusic.muted = this.musicMuted;
    this.winMusic.muted = this.musicMuted;
    this.defeatMusic.muted = this.musicMuted;
    this.healingMusic.muted = this.musicMuted;
    this.healingSfx.muted = this.musicMuted;
    this.buttonClickSound = new Audio(BUTTON_CLICK_URL);
    this.buttonClickSound.volume = 0.45;
    this.buttonClickSound.muted = this.musicMuted;
    this.battleOverlay.setAudioMuted(this.musicMuted);
    setWildEncounterAudioMuted(this.musicMuted);
    for (const [name, track] of [
      ['background', this.bgMusic], ['battle', this.battleMusic], ['victory', this.winMusic], ['defeat', this.defeatMusic], ['healing', this.healingMusic],
    ] as const) {
      track.addEventListener('error', () => console.error(`[Audio] Falha ao carregar a faixa ${name}:`, track.error));
    }
    document.addEventListener('click', (event) => {
      if (event.target instanceof Element && event.target.closest('button')) this.playButtonClick();
    }, true);
    document.addEventListener('pointerover', (event) => {
      if (!(event.target instanceof Element)) return;
      const button = event.target.closest('button');
      if (!button || (event.relatedTarget instanceof Node && button.contains(event.relatedTarget))) return;
      this.playButtonHover();
    }, true);
  }

  private startBackgroundMusic() {
    this.stopOutcomeMusic();
    this.playMusic(this.bgMusic);
  }

  private startIntroMusic() {
    if (this.musicMuted || this.introFinished) return;
    this.playMusic(this.bgMusic);
  }

  private startBattleMusic() {
    if (this.battleMusic) this.battleMusic.currentTime = 0;
    this.playMusic(this.battleMusic);
  }

  private pauseActiveMusic() {
    this.activeMusic?.pause();
    this.activeMusic = undefined;
  }

  private startHealingMusic(): Promise<void> {
    this.pauseActiveMusic();
    const track = this.healingMusic;
    if (!track) return Promise.resolve();
    track.loop = false;
    track.currentTime = 0;
    track.muted = this.musicMuted;
    if (this.musicMuted) {
      this.activeMusic = undefined;
      return Promise.resolve();
    }
    this.activeMusic = track;
    return new Promise<void>((resolve) => {
      const finish = () => {
        track.removeEventListener('ended', finish);
        track.removeEventListener('error', finish);
        track.removeEventListener('pause', finishIfMuted);
        if (this.finishHealingMusicWait === finish) this.finishHealingMusicWait = undefined;
        resolve();
      };
      const finishIfMuted = () => { if (this.musicMuted) finish(); };
      this.finishHealingMusicWait = finish;
      track.addEventListener('ended', finish, { once: true });
      track.addEventListener('error', finish, { once: true });
      track.addEventListener('pause', finishIfMuted);
      void track.play().catch((error: unknown) => {
        console.warn('[Audio] Não foi possível iniciar a música de cura.', error);
        finish();
      });
    });
  }

  private stopHealingMusic() {
    this.finishHealingMusicWait?.();
    this.finishHealingMusicWait = undefined;
    if (!this.healingMusic) return;
    this.healingMusic.pause();
    this.healingMusic.currentTime = 0;
    this.healingMusic.loop = false;
    if (this.activeMusic === this.healingMusic) this.activeMusic = undefined;
  }

  private playPotionHealingSound() {
    const sound = this.healingSfx;
    if (!sound || this.musicMuted) return;
    sound.pause();
    sound.currentTime = 0;
    sound.muted = false;
    void sound.play().catch((error: unknown) => {
      console.warn('[Audio] Não foi possível tocar o som de recuperação:', error);
    });
  }

  private stopBattleMusic() {
    if (this.battleMusic) {
      this.battleMusic.pause();
      this.battleMusic.currentTime = 0;
    }
    if (this.activeMusic === this.battleMusic) this.activeMusic = undefined;
  }

  private stopOutcomeMusic() {
    for (const track of [this.winMusic, this.defeatMusic]) {
      if (!track) continue;
      track.pause();
      track.currentTime = 0;
      if (this.activeMusic === track) this.activeMusic = undefined;
    }
  }

  private playBattleOutcomeMusic(status: BattleStatus) {
    this.stopBattleMusic();
    this.stopOutcomeMusic();
    const track = status === 'PLAYER_WON' ? this.winMusic : status === 'OPPONENT_WON' ? this.defeatMusic : undefined;
    if (!track) return;
    this.playMusic(track);
  }

  private playMusic(track?: HTMLAudioElement) {
    if (!track) return;
    if (this.activeMusic !== track) {
      this.activeMusic?.pause();
      this.activeMusic = track;
    }
    track.muted = this.musicMuted;
    if (this.musicMuted || !track.paused) return;
    void track.play().catch((error: unknown) => {
      console.warn('[Audio] Não foi possível iniciar a música. Ela será tentada novamente na próxima interação.', error);
    });
  }

  private playButtonClick() {
    if (!this.buttonClickSound || this.musicMuted) return;
    this.buttonClickSound.currentTime = 0;
    void this.buttonClickSound.play().catch(() => { /* Mantém a interface utilizável se o áudio falhar. */ });
  }

  private playButtonHover() {
    if (this.musicMuted) return;
    const AudioContextClass = window.AudioContext;
    if (!AudioContextClass || performance.now() - this.lastHoverSoundAt < 70) return;
    this.lastHoverSoundAt = performance.now();
    this.hoverAudioContext ??= new AudioContextClass();
    const context = this.hoverAudioContext;
    if (context.state === 'suspended') void context.resume();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const now = context.currentTime;
    oscillator.type = 'square';
    oscillator.frequency.setValueAtTime(880, now);
    oscillator.frequency.exponentialRampToValueAtTime(660, now + 0.045);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.025, now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start(now);
    oscillator.stop(now + 0.06);
  }

  private toggleBackgroundMusic() {
    this.musicMuted = !this.musicMuted;
    if (this.bgMusic) this.bgMusic.muted = this.musicMuted;
    if (this.battleMusic) this.battleMusic.muted = this.musicMuted;
    if (this.winMusic) this.winMusic.muted = this.musicMuted;
    if (this.defeatMusic) this.defeatMusic.muted = this.musicMuted;
    if (this.healingMusic) this.healingMusic.muted = this.musicMuted;
    if (this.healingSfx) {
      this.healingSfx.muted = this.musicMuted;
      if (this.musicMuted) this.healingSfx.pause();
    }
    if (this.buttonClickSound) this.buttonClickSound.muted = this.musicMuted;
    if (this.musicMuted) void this.hoverAudioContext?.suspend();
    else if (this.hoverAudioContext?.state === 'suspended') void this.hoverAudioContext.resume();
    this.battleOverlay.setAudioMuted(this.musicMuted);
    setWildEncounterAudioMuted(this.musicMuted);
    try { localStorage.setItem('pokeadventure:music-muted', String(this.musicMuted)); } catch { /* preferência temporária */ }
    if (this.musicMuted) {
      this.activeMusic?.pause();
      if (this.pokecenterHealing && this.activeMusic === this.healingMusic) this.activeMusic = undefined;
    }
    else if (this.gameStarted) this.playMusic(this.activeMusic ?? this.bgMusic);
    this.renderInventoryTab();
  }

  private beginGame() {
    this.gameStarted = true;
    const gameHud = document.getElementById('game-hud');
    if (gameHud) gameHud.hidden = false;
    const pokegramScreen = document.getElementById('pokegram-screen');
    if (pokegramScreen && this.account) {
      pokegramScreen.hidden = false;
      this.renderPokegram();
      void this.refreshPokegram(true);
      this.stopPokegramPolling();
      this.pokegramPollTimer = window.setInterval(() => void this.refreshPokegram(false), 4500);
    }
    this.menuOpen = false;
    this.setStartButtonLabel('VOLTAR AO JOGO');
    this.titleScreen?.classList.add('is-hidden');
  }

  private isTextEntry(target: EventTarget | null) {
    return target instanceof HTMLElement && (target.matches('input, textarea, select') || target.isContentEditable);
  }

  private renderAccountCharacterGrid() {
    this.renderCharacterOptions('account-character-grid');
  }

  private renderCharacterOptions(gridId: string) {
    const grid = document.getElementById(gridId);
    if (!grid) return;
    grid.replaceChildren();
    for (const character of CHARACTERS.filter((option) => option.gender === this.selectedGender)) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'character-option';
      button.setAttribute('role', 'radio');
      button.setAttribute('aria-checked', String(character.id === this.selectedCharacter));
      const canvas = document.createElement('canvas');
      canvas.className = 'pixel-canvas character-portrait';
      canvas.width = 16; canvas.height = 32;
      const label = document.createElement('strong');
      label.textContent = character.name;
      const tagline = document.createElement('span');
      tagline.textContent = character.tagline;
      button.append(canvas, label, tagline);
      button.addEventListener('click', () => {
        this.selectedCharacter = character.id;
        this.selectedGender = character.gender === 'F' ? 'F' : 'M';
        this.renderAccountGenderOptions();
        this.renderAccountCharacterGrid();
        this.updateAccountCharacterPreview();
      });
      grid.append(button);
      this.drawCharacter(canvas, character.id);
    }
  }

  private drawCharacter(canvas: HTMLCanvasElement, characterId: string) {
    const character = getCharacter(characterId);
    const image = new Image();
    const draw = (source: HTMLImageElement) => drawCharacterPortrait(canvas, source, character);
    image.onload = () => draw(image);
    image.onerror = () => {
      const fallback = new Image();
      fallback.onload = () => draw(fallback);
      fallback.src = '/assets/brendan-walking-alpha.png';
    };
    image.src = character.walkFile;
  }

  private renderAccountGenderOptions() {
    document.querySelectorAll<HTMLButtonElement>('[data-account-gender]').forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.accountGender === this.selectedGender));
    });
  }

  /** Removes keyed green backdrops while keeping clean 16×32 character frames. */
  private prepareCharacterSheets() {
    for (const character of CHARACTERS) {
      if (!character.sheet) {
        if (character.id === 'brendan') continue;
        for (const suffix of ['', '-running']) {
          const key = `player-${character.id}${suffix}`;
          if (!this.textures.exists(key)) continue;
          const sourceTexture = this.textures.get(key);
          const source = sourceTexture.getSourceImage() as HTMLImageElement;
          const normalized = removeSpriteSheetBackdrop(source, character.id === 'lass');
          if (!normalized) continue;
          this.textures.remove(key);
          const texture = this.textures.addCanvas(key, normalized);
          if (!texture) continue;
          const context = texture.getContext();
          context.imageSmoothingEnabled = false;
          context.drawImage(normalized, 0, 0);
          const columns = Math.floor(normalized.width / 16);
          const rows = Math.floor(normalized.height / 32);
          for (let frame = 0; frame < columns * rows; frame++) {
            const column = frame % columns;
            const row = Math.floor(frame / columns);
            texture.add(frame, 0, column * 16, row * 32, 16, 32);
          }
          texture.refresh();
        }
        continue;
      }
      const sourceTexture = this.textures.get(`character-art-${character.id}`);
      const source = sourceTexture.getSourceImage() as HTMLImageElement;
      const normalized = normalizeCharacterSheet(character, source);
      if (!normalized) continue;
      for (const suffix of ['', '-running']) {
        const key = `player-${character.id}${suffix}`;
        if (this.textures.exists(key)) this.textures.remove(key);
        const texture = this.textures.addCanvas(key, normalized);
        if (!texture) continue;
        const context = texture.getContext();
        context.imageSmoothingEnabled = false;
        context.drawImage(normalized, 0, 0);
        for (let frame = 0; frame < character.sheet.columns * character.sheet.rows; frame++) {
          const column = frame % character.sheet.columns;
          const row = Math.floor(frame / character.sheet.columns);
          texture.add(frame, 0, column * 16, row * 32, 16, 32);
        }
        texture.refresh();
      }
    }
  }

  private applyTrainerCharacter() {
    const character = getCharacter(this.trainer?.character ?? this.selectedCharacter);
    this.selectedCharacter = character.id;
    if (!this.playerSprite) return;
    const sprites = resolveSprites(this.textures, character);
    const idleFrame = this.facingFrame === 1 ? character.frames.up[0]
      : this.facingFrame === 2 ? character.frames.side[0] : character.frames.down[0];
    this.playerSprite.setTexture(sprites.walk, idleFrame);
    sprites.tint === undefined ? this.playerSprite.clearTint() : this.playerSprite.setTint(sprites.tint);
  }

  private updateTrainerDisplays() {
    const name = this.trainer?.name ?? '—';
    const label = document.getElementById('chip-name');
    if (label) label.textContent = name.toUpperCase();
    const hudName = document.getElementById('hud-trainer-name');
    if (hudName) hudName.textContent = this.trainer?.name ?? 'Jogador';
    this.updateTrainerLevelDisplays();
    const canvas = document.getElementById('chip-sprite') as HTMLCanvasElement | null;
    const chipAvatar = document.getElementById('chip-avatar') as HTMLImageElement | null;
    if (canvas) {
      canvas.hidden = Boolean(this.account?.profileImage);
      if (!canvas.hidden) this.drawCharacter(canvas, this.trainer?.character ?? this.selectedCharacter);
    }
    if (chipAvatar) {
      chipAvatar.hidden = !this.account?.profileImage;
      if (this.account?.profileImage) chipAvatar.src = this.account.profileImage;
    }
    const hudCanvas = document.getElementById('hud-trainer-sprite') as HTMLCanvasElement | null;
    const hudAvatar = document.getElementById('hud-trainer-avatar') as HTMLImageElement | null;
    if (hudCanvas) {
      hudCanvas.hidden = Boolean(this.account?.profileImage);
      if (!hudCanvas.hidden) this.drawCharacter(hudCanvas, this.trainer?.character ?? this.selectedCharacter);
    }
    if (hudAvatar) {
      hudAvatar.hidden = !this.account?.profileImage;
      if (this.account?.profileImage) hudAvatar.src = this.account.profileImage;
    }
  }

  private hasStarter(): boolean {
    return this.hasChosenStarter || this.playerTeam.length > 0;
  }

  private updateTrainerLevelDisplays() {
    const levels = this.playerTeam
      .slice(0, 6)
      .map((pokemon) => Number(pokemon.level))
      .filter((level) => Number.isFinite(level) && level > 0);
    const averageLevel = levels.length
      ? Math.round(levels.reduce((total, level) => total + level, 0) / levels.length)
      : 1;
    const label = `Nível ${averageLevel}`;
    const hudLevel = document.getElementById('hud-trainer-level');
    const chipLevel = document.getElementById('chip-level');
    if (hudLevel) hudLevel.textContent = label;
    if (chipLevel) chipLevel.textContent = label;
  }

  private async refreshPartyIndicator() {
    try {
      const [team, starterStatus, inventory] = await Promise.all([
        battleApi.getTeam(),
        battleApi.getStarterStatus().catch(() => null),
        battleApi.getInventory().catch(() => []),
      ]);
      if (team.length === 0 && this.playerTeam.length > 0) {
        throw new Error('O servidor retornou o time vazio; mantendo o último time carregado.');
      }
      this.playerTeam = team.sort((a, b) => a.slot_position - b.slot_position).slice(0, 6);
      this.playerTeam.forEach((pokemon) => ensurePokemonMoves(pokemon));
      if (
        this.selectedTeamPokemonId !== null &&
        !this.playerTeam.some((pokemon) => pokemon.id === this.selectedTeamPokemonId)
      ) {
        this.selectedTeamPokemonId = null;
      }
      this.inventoryItems = inventory;
      if (starterStatus) {
        this.hasChosenStarter = starterStatus.hasChosenStarter || this.playerTeam.length > 0;
        this.starterPokemonName =
          starterStatus.starterPokemon?.nickname ?? this.playerTeam[0]?.nickname ?? null;
      } else {
        this.hasChosenStarter = this.playerTeam.length > 0;
        this.starterPokemonName = this.playerTeam[0]?.nickname ?? null;
      }
    } catch (error) {
      // Se a API falhar no retorno da batalha, mantém os Pokémon que já estavam na HUD
      // para não apagar a equipe local após uma captura ou reconexão momentânea.
      console.warn('[HUD] Não foi possível atualizar o time; mantendo os dados atuais.', error);
    }
    this.updateLabBeaconVisual();
    this.labHandles?.updateStarterTakenVisual(this.hasStarter());
    this.renderPartyIndicator();
  }

  private renderPartyIndicator() {
    this.updateTrainerLevelDisplays();
    if (!this.partyGrid) return;
    const partyIndicator = document.getElementById('party-indicator');
    partyIndicator?.classList.toggle('is-empty', this.playerTeam.length === 0);
    this.partyGrid.replaceChildren();
    for (const pokemon of this.playerTeam) {
      const slot = document.createElement('button');
      slot.type = 'button';
      slot.className = `party-slot${pokemon.is_active ? ' is-active' : ''}`;
      slot.dataset.partyPokemonId = String(pokemon.id);
      slot.setAttribute('role', 'listitem');
      slot.setAttribute('aria-disabled', String(pokemon.current_hp <= 0 || pokemon.is_active));
      slot.setAttribute('aria-label', `${pokemon.nickname} (HP ${pokemon.current_hp}/${pokemon.max_hp})${pokemon.is_active ? ', Pokémon ativo' : ''}`);
      slot.title = `${pokemon.nickname} · Nv. ${pokemon.level} · HP ${pokemon.current_hp}/${pokemon.max_hp}`;

      const leftCol = document.createElement('div');
      leftCol.className = 'party-card-left';
      const ballWrap = document.createElement('div');
      ballWrap.className = 'party-ball-wrap';
      const sprite = document.createElement('img');
      sprite.className = 'party-sprite';
      sprite.src = pokemon.species.sprite_icon_url || pokemon.species.sprite_front_url;
      sprite.alt = pokemon.nickname;
      sprite.onerror = () => sprite.remove();
      ballWrap.append(sprite);
      const lvLabel = document.createElement('span');
      lvLabel.className = 'party-lv';
      lvLabel.textContent = `Lv ${pokemon.level}`;
      leftCol.append(ballWrap, lvLabel);

      const rightCol = document.createElement('div');
      rightCol.className = 'party-card-right';
      const nameLabel = document.createElement('strong');
      nameLabel.className = 'party-name';
      nameLabel.textContent = pokemon.nickname;

      const maxHp = Math.max(1, pokemon.max_hp);
      const hpPercent = Math.round(Math.max(0, Math.min(maxHp, pokemon.current_hp)) / maxHp * 100);
      const hpRow = document.createElement('div');
      hpRow.className = 'party-bar-row';
      const hpTag = document.createElement('span');
      hpTag.className = 'party-bar-tag is-hp';
      hpTag.textContent = 'HP';
      const hpTrack = document.createElement('span');
      hpTrack.className = `party-hp-track${hpPercent <= 20 ? ' is-low' : hpPercent <= 50 ? ' is-mid' : ''}`;
      hpTrack.setAttribute('aria-hidden', 'true');
      const hpFill = document.createElement('span');
      hpFill.style.width = `${hpPercent}%`;
      hpTrack.append(hpFill);
      hpRow.append(hpTag, hpTrack);

      const curLevelExp = Math.pow(pokemon.level, 3);
      const nextLevelExp = Math.pow(pokemon.level + 1, 3);
      const expSpan = Math.max(1, nextLevelExp - curLevelExp);
      const expPct = Math.max(0, Math.min(100, Math.round((((pokemon.exp ?? curLevelExp) - curLevelExp) / expSpan) * 100)));
      const expRow = document.createElement('div');
      expRow.className = 'party-bar-row';
      const expTag = document.createElement('span');
      expTag.className = 'party-bar-tag is-exp';
      expTag.textContent = 'EXP';
      const expTrack = document.createElement('span');
      expTrack.className = 'party-exp-track';
      const expFill = document.createElement('span');
      expFill.style.width = `${expPct}%`;
      expTrack.append(expFill);
      expRow.append(expTag, expTrack);

      rightCol.append(nameLabel, hpRow, expRow);
      slot.append(leftCol, rightCol);

      this.partyGrid.append(slot);
      const style = window.getComputedStyle(slot);
      const bgMatch = style.backgroundColor.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
      if (style.backgroundImage === 'none' && bgMatch) {
        const alpha = bgMatch[4] === undefined ? 1 : Number(bgMatch[4]);
        const lum = 0.299 * Number(bgMatch[1]) + 0.587 * Number(bgMatch[2]) + 0.114 * Number(bgMatch[3]);
        slot.dataset.contrast = alpha > 0.1 && lum < 140 ? 'dark' : 'light';
      } else {
        slot.dataset.contrast = 'light';
      }
    }
    if (this.inventoryOpen && this.inventoryTab === 'team') this.renderInventoryTab();
  }

  private async moveTeamPokemon(sourceId: number, targetId: number) {
    if (this.teamReorderPending) return;
    const sourceIndex = this.playerTeam.findIndex((pokemon) => pokemon.id === sourceId);
    const targetIndex = this.playerTeam.findIndex((pokemon) => pokemon.id === targetId);
    if (sourceIndex < 0 || targetIndex < 0 || sourceIndex === targetIndex) return;

    const previousTeam = this.playerTeam;
    const reordered = [...previousTeam];
    [reordered[sourceIndex], reordered[targetIndex]] = [reordered[targetIndex], reordered[sourceIndex]];
    this.playerTeam = reordered.map((pokemon, index) => ({ ...pokemon, slot_position: index + 1 }));
    this.teamReorderPending = true;
    this.teamReorderNotice = 'Salvando a nova ordem do time…';
    this.renderPartyIndicator();

    try {
      this.playerTeam = (await battleApi.reorderTeam(this.playerTeam.map((pokemon) => pokemon.id)))
        .sort((a, b) => a.slot_position - b.slot_position)
        .slice(0, 6);
      this.playerTeam.forEach((pokemon) => ensurePokemonMoves(pokemon));
      this.teamReorderNotice = 'Ordem do time salva.';
    } catch (error) {
      this.playerTeam = previousTeam;
      this.teamReorderNotice = error instanceof Error
        ? `Não foi possível salvar a ordem: ${error.message}`
        : 'Não foi possível salvar a nova ordem do time.';
      console.error('[Team] Falha ao reorganizar Pokémon:', error);
    } finally {
      this.teamReorderPending = false;
      this.renderPartyIndicator();
    }
  }

  private async setPartyPokemonActive(pokemonId: number) {
    if (this.partySwitchPending || this.battleOpen || this.changingMap || this.starterModalOpen) return;
    const pokemon = this.playerTeam.find((member) => member.id === pokemonId);
    if (!pokemon || pokemon.current_hp <= 0 || pokemon.is_active) return;
    const previousTeam = this.playerTeam;
    this.partySwitchPending = true;
    this.playerTeam = previousTeam.map((member) => ({ ...member, is_active: member.id === pokemonId }));
    this.renderPartyIndicator();
    try {
      this.playerTeam = (await battleApi.setActivePokemon(pokemonId))
        .sort((a, b) => a.slot_position - b.slot_position)
        .slice(0, 6);
      this.playerTeam.forEach((member) => ensurePokemonMoves(member));
      this.renderPartyIndicator();
    } catch (error) {
      this.playerTeam = previousTeam;
      this.renderPartyIndicator();
      console.error('[Party] Não foi possível trocar o Pokémon ativo:', error);
    } finally {
      this.partySwitchPending = false;
    }
  }

  private createLocationMap(locationId: LocationId) {
    this.route110CutsceneTimer?.remove();
    this.route110CutsceneTimer = undefined;
    this.route110CutsceneCleanup?.();
    for (const actor of this.route110ArrivalActors) actor.destroy(true);
    this.route110ArrivalActors = [];
    this.route110ArrivalTiles = [];
    for (const actor of this.route110ReinforcementActors) actor.destroy(true);
    this.route110ReinforcementActors = [];
    this.route110ReinforcementTiles = [];
    this.route110Surrounded = false;
    if (locationId !== this.location) this.nextPollutionDamageAt = 0;
    this.dewfordDecorationCollisionTiles.clear();
    this.clearOnlineTrainers();
    for (const object of this.mapArt) object.destroy();
    this.mapArt = [];
    this.stationArt?.destroy(true);
    this.stationArt = undefined;
    if (this.labBeacon) {
      this.tweens.killTweensOf(this.labBeacon.list);
      this.labBeacon.destroy(true);
    }
    this.labBeacon = undefined;
    for (const layer of this.mapLayers) layer.destroy();
    this.mapLayers = [];
    this.mapLayersByGroup = {};
    this.slateportWaterTiles.clear();
    this.grassLayer = undefined;
    this.tallGrassTiles.clear();
    this.clearWildPokemon();
    this.clearTrainers();
    this.location = locationId;
    this.playerLight?.setVisible(locationId === 'dewford' || locationId === 'route107');
    this.visitedLocations.add(locationId);

    const tilemap = this.make.tilemap({ key: `map-${locationId}` });
    const tileset = tilemap.addTilesetImage(
      'overworld', locationId === 'lavaridge' ? 'lavaridge-ash-overworld' : 'hoenn-overworld',
      SOURCE_TILE, SOURCE_TILE, 2, 2,
    );
    if (!tileset) throw new Error(`Tileset não carregado em ${locationId}.`);

    const layerDepths: Record<string, number> = { '1': 0, '2': 1, '3': 3, '4': 6 };
    const layerOffsets: Record<string, number> = {};
    // Render only numbered ground/object layers; static "people" objects are omitted.
    for (const dataLayer of tilemap.layers) {
      const name = dataLayer.name;
      if (name === 'collision' || !dataLayer.data?.length) continue;
      const layerGroup = /^[1-4]/.exec(name)?.[0];
      if (!layerGroup) continue;
      const layer = tilemap.createLayer(name, tileset, 0, 0);
      if (!layer) continue;
      const offset = layerOffsets[layerGroup] ?? 0;
      layerOffsets[layerGroup] = offset + 0.01;
      const dewfordLayerDepths: Record<string, number> = { '1': 4.1, '2': 4.2, '3': 4.3, '4': 6 };
      const depth = locationId === 'dewford' ? dewfordLayerDepths[layerGroup] : layerDepths[layerGroup];
      layer.setScale(MAP_SCALE).setDepth(depth + offset);
      this.mapLayers.push(layer);
      (this.mapLayersByGroup[layerGroup] ??= []).push(layer);
      if (layerGroup === '2' && !this.grassLayer
        && dataLayer.data.some((row) => row.some((tile) => tile.index === GRASS_INDEX))) this.grassLayer = layer;
    }
    const collision = tilemap.createLayer('collision', tileset, 0, 0);
    if (!collision) throw new Error(`Camada de colisão ausente em ${locationId}.`);
    this.collisionLayer = collision.setScale(MAP_SCALE).setVisible(false);
    this.collisionLayer.setCollision(1, true, true);
    this.mapLayers.push(this.collisionLayer);
    this.mapWidth = tilemap.width;
    this.mapHeight = tilemap.height;
    if (locationId === 'slateport') this.raiseSlateportHouseRoofAboveTrees(tilemap, tileset);
    if (locationId === 'route102' || locationId === 'petalburg') {
      const treeLayers = this.mapLayersByGroup['3'] ?? [];
      for (let y = 0; y < this.mapHeight; y++) for (let x = 0; x < this.mapWidth; x++) {
        const isTreeCanopy = treeLayers.some((layer) => TREE_CANOPY_TILE_GIDS.has(layer.getTileAt(x, y)?.index ?? 0));
        if (isTreeCanopy && this.collisionLayer.getTileAt(x, y)?.index === 1) {
          this.collisionLayer.removeTileAt(x, y, true, false);
        }
      }
    }
    if (locationId !== 'littleroot' && locationId !== 'route101') {
      const roadLayers = this.mapLayersByGroup['2'] ?? [];
      const obstacleLayers = [...(this.mapLayersByGroup['3'] ?? []), ...(this.mapLayersByGroup['4'] ?? [])];
      for (let y = 0; y < this.mapHeight; y++) for (let x = 0; x < this.mapWidth; x++) {
        const road = roadLayers.some((layer) => {
          const gid = layer.getTileAt(x, y)?.index ?? 0;
          return WALKABLE_PATH_TILE_GIDS.has(gid)
            || (locationId === 'route104' && ROUTE104_WALKABLE_BRIDGE_TILE_GIDS.has(gid))
            || (locationId === 'slateport' && SLATEPORT_WALKABLE_PATH_TILE_GIDS.has(gid))
            || (locationId === 'rustboro' && RUSTBORO_WALKABLE_PATH_TILE_GIDS.has(gid));
        });
        const objectGids = obstacleLayers.map((layer) => layer.getTileAt(x, y)?.index ?? 0);
        const solidObject = objectGids.some((gid) => gid > 0 && !TREE_TILE_GIDS.has(gid));
        const treeTrunk = objectGids.some((gid) => TREE_TRUNK_TILE_GIDS.has(gid));
        const treeCanopy = objectGids.some((gid) => TREE_CANOPY_TILE_GIDS.has(gid));
        const overlayBlocks = roadLayers.some((layer) => BLOCKING_OBJECT_OVERLAY_GIDS.has(layer.getTileAt(x, y)?.index ?? 0));
        if (solidObject || treeTrunk || overlayBlocks) {
          this.collisionLayer.putTileAt(1, x, y, false);
          continue;
        }
        if (treeCanopy && !solidObject && !treeTrunk && this.collisionLayer.getTileAt(x, y)?.index === 1) {
          this.collisionLayer.removeTileAt(x, y, true, false);
        }
        if (road) this.collisionLayer.removeTileAt(x, y, true, false);
      }
    }
    if (locationId === 'slateport') {
      // Keep the approach to the hangar doorway clear for the interaction trigger.
      for (const x of [28, 29]) this.collisionLayer.removeTileAt(x, 13, true, false);
    }
    if (locationId === 'oldale') {
      const treeLayer = this.mapLayersByGroup['3']?.[0];
      if (treeLayer) {
        // Two broadleaf trees close the old northbound opening into Route 103.
        for (const x of [8, 10]) {
          treeLayer.putTileAt(212, x, 0, false);
          treeLayer.putTileAt(213, x + 1, 0, false);
          treeLayer.putTileAt(438, x, 1, false);
          treeLayer.putTileAt(439, x + 1, 1, false);
          this.collisionLayer.putTileAt(1, x, 1, false);
          this.collisionLayer.putTileAt(1, x + 1, 1, false);
        }
      }
    }
    if (locationId === 'route102') {
      // Add a small shoreline grove in empty northeast cells, with solid trunks.
      const treeLayer = this.mapLayersByGroup['3']?.[0];
      if (treeLayer) {
        for (const x of [36, 39]) {
          treeLayer.putTileAt(212, x, 7, false);
          treeLayer.putTileAt(213, x + 1, 7, false);
          treeLayer.putTileAt(438, x, 8, false);
          treeLayer.putTileAt(439, x + 1, 8, false);
          this.collisionLayer.putTileAt(1, x, 8, false);
          this.collisionLayer.putTileAt(1, x + 1, 8, false);
        }
      }
    }
    if (locationId === 'petalburg') {
      // Small flowerbeds and square fixtures enrich the open town plaza.
      const detailLayer = this.mapLayersByGroup['2']?.[0];
      if (detailLayer) {
        for (const [x, y] of [[9, 14], [18, 14]] as const) {
          if (!detailLayer.getTileAt(x, y)?.index) detailLayer.putTileAt(659, x, y, false);
        }
      }
      for (const [x, y] of [[11, 15], [12, 15], [17, 15], [18, 15], [14, 16], [15, 16], [14, 17], [15, 17]] as const) {
        this.collisionLayer.putTileAt(1, x, y, false);
      }
    }
    if (locationId === 'route103') {
      for (const layer of this.mapLayersByGroup['2'] ?? []) {
        for (let y = 0; y < this.mapHeight; y++) for (let x = 0; x < this.mapWidth; x++) {
          if (ROUTE103_DEAD_END_PATH_TILES.has(layer.getTileAt(x, y)?.index ?? 0)) layer.removeTileAt(x, y);
        }
      }
    }
    if (locationId === STATION.location) this.createStation();
    if (locationId === 'littleroot' || locationId === 'route101') {
      const { art, grassLayer, tallGrassCells } = prepareStartingMap(
        locationId, this, TILE, this.mapWidth, this.mapHeight, this.mapLayers, this.collisionLayer, GRASS_INDEX,
      );
      this.mapArt = art;
      this.grassLayer = grassLayer;
      this.tallGrassTiles = tallGrassCells;
    } else {
      const { art, tallGrassCells } = stylizeHoennMap({
        locationId,
        scene: this,
        tileSize: TILE,
        mapWidth: this.mapWidth,
        mapHeight: this.mapHeight,
        layersByGroup: this.mapLayersByGroup,
        collisionLayer: this.collisionLayer,
        grassIndex: GRASS_INDEX,
        skipOrganicBaseGround: locationId === 'dewford',
        hideNaturalDecorations: locationId === 'dewford',
        authoredGrass: this.textures.get('authored-overworld-grass').getSourceImage() as CanvasImageSource,
        authoredDirt: this.textures.get('authored-overworld-dirt').getSourceImage() as CanvasImageSource,
        authoredTree: this.textures.get('authored-overworld-tree').getSourceImage() as CanvasImageSource,
        authoredTreeSlim: this.textures.get('authored-overworld-tree-slim').getSourceImage() as CanvasImageSource,
        deadTrees: locationId === 'lavaridge'
          ? [0, 1, 2].map(i => this.textures.get(`lavaridge-dead-tree-${i}`).getSourceImage() as CanvasImageSource)
          : undefined,
        extraDirtRects: locationId === 'oldale'
          ? [{ x: 8, y: this.mapHeight - 2, w: 3, h: 2 }]
          : locationId === 'route102'
            ? [{ x: 38, y: 9, w: 1, h: 3 }, { x: 0, y: 6, w: 4, h: 3 }]
            : locationId === 'route104'
              ? [{ x: 10, y: 28, w: 2, h: 3 }, { x: 10, y: 38, w: 2, h: 3 }]
              : locationId === 'petalburg'
                ? [{ x: 12, y: 14, w: 5, h: 2 }, { x: 27, y: 16, w: 3, h: 3 }]
                : undefined,
      });
      // Keep partially built city art owned by the scene before custom Dewford
      // decorations are added, so a failed map transition can clean it up.
      this.mapArt = art;
      this.addServiceBuildingTags(art);
      if (locationId === 'lavaridge') {
        // The original gym is southwest of the hot springs. Leave the
        // Pokémon Center and Poké Mart to the north untouched.
        for (const layer of [...(this.mapLayersByGroup['1'] ?? []).slice(1),
          ...(this.mapLayersByGroup['2'] ?? []), ...(this.mapLayersByGroup['3'] ?? []),
          ...(this.mapLayersByGroup['4'] ?? [])]) {
          for (let y = 11; y <= 15; y++) for (let x = 2; x <= 7; x++) layer.removeTileAt(x, y, true, false);
        }
        art.push(this.add.image(5 * TILE, 16 * TILE, 'kaien-gym-exterior')
          .setOrigin(.5, 1).setDisplaySize(8.4 * TILE, 8.4 * TILE * 2 / 3).setDepth(4.4));
        for (let y = 11; y <= 15; y++) for (let x = 2; x <= 7; x++) {
          if (y === 15 && (x === 4 || x === 5)) this.collisionLayer.removeTileAt(x, y, true, false);
          else this.collisionLayer.putTileAt(1, x, y, false);
        }
      }
      if (locationId === 'petalburg') {
        for (const group of ['3', '4']) {
          for (const layer of this.mapLayersByGroup[group] ?? []) {
            for (let gy = 4; gy <= 8; gy++) {
              for (let gx = 12; gx <= 17; gx++) layer.removeTileAt(gx, gy, true, false);
            }
          }
        }
        art.push(createLeafGymExterior(this, TILE, 12, 4, 7.5));
        for (const x of [11, 12]) for (const y of [7, 8, 9]) {
          this.collisionLayer.putTileAt(1, x, y, false);
        }
        const mistKey = 'ow-dark-petalburg-purple-mist';
        if (!this.textures.exists(mistKey)) {
          const mistTexture = this.textures.createCanvas(mistKey, this.mapWidth * TILE, this.mapHeight * TILE);
          if (mistTexture) {
            const mist = mistTexture.getContext();
            const width = this.mapWidth * TILE;
            const height = this.mapHeight * TILE;
            const fogBanks: Array<[number, number, number, number]> = [];
            for (let row = 0; row < 5; row++) for (let column = 0; column < 5; column++) {
              const seed = row * 7 + column * 13;
              const jitterX = (Math.sin(seed * 12.7) + 1) * 0.5;
              const jitterY = (Math.sin(seed * 8.3 + 4) + 1) * 0.5;
              fogBanks.push([
                (column + 0.15 + jitterX * 0.7) / 5,
                (row + 0.12 + jitterY * 0.7) / 5,
                0.18 + jitterX * 0.13,
                0.48 + jitterY * 0.14,
              ]);
            }
            for (const [centerX, centerY, radius, opacity] of fogBanks) {
              const cx = centerX * width;
              const cy = centerY * height;
              const rx = radius * width;
              const ry = radius * height * 0.24;
              const gradient = mist.createRadialGradient(cx, cy, 0, cx, cy, rx);
              gradient.addColorStop(0, `rgba(151, 58, 190, ${opacity})`);
              gradient.addColorStop(0.58, `rgba(115, 39, 157, ${opacity * 0.72})`);
              gradient.addColorStop(1, 'rgba(55, 19, 79, 0)');
              mist.fillStyle = gradient;
              mist.beginPath();
              mist.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
              mist.fill();
            }
            mistTexture.refresh();
          }
        }
        const mapWidthPx = this.mapWidth * TILE;
        const mapHeightPx = this.mapHeight * TILE;
        const purpleMist = this.add.image(0, 0, mistKey)
          .setOrigin(0, 0)
          .setPosition(-mapWidthPx * 0.2, -mapHeightPx * 0.2)
          .setDisplaySize(mapWidthPx * 1.45, mapHeightPx * 1.45)
          .setDepth(7.5).setAlpha(0.94);
        art.push(purpleMist);
        this.tweens.add({
          targets: purpleMist,
          x: -mapWidthPx * 0.06,
          y: -mapHeightPx * 0.08,
          duration: 18000,
          yoyo: true,
          repeat: -1,
          ease: 'Sine.inOut',
        });
        this.tweens.add({
          targets: purpleMist,
          alpha: { from: 0.76, to: 0.96 },
          duration: 6200,
          yoyo: true,
          repeat: -1,
          ease: 'Sine.inOut',
        });
      }
      if (locationId === 'route102') {
        const forestVeilKey = `ow-dark-forest-veil-${locationId}`;
        if (!this.textures.exists(forestVeilKey)) {
          const tex = this.textures.createCanvas(forestVeilKey, this.mapWidth * TILE, this.mapHeight * TILE);
          if (tex) {
            const vctx = tex.getContext();
            vctx.fillStyle = 'rgba(8, 5, 18, 0.36)';
            vctx.fillRect(0, 0, this.mapWidth * TILE, this.mapHeight * TILE);
            tex.refresh();
          }
        }
        art.push(this.add.image(0, 0, forestVeilKey).setOrigin(0, 0).setDepth(7.5));
      }
      if (locationId === 'route116') this.addRoute116Helicopter(art);
      if (locationId === 'route116' || locationId === 'mauville' || locationId === 'slateport') {
        this.addFerryNpc(art, locationId);
      }
      if (locationId === 'slateport') {
        this.addSlateportLaboratoryTag(art);
        this.addSlateportScientist(art);
        this.addBoxStoreScientist(art);
        this.addSlateportGatekeeper(art);
        this.addSlateportBoxStoreTag(art);
        this.addSlateportTmShopTag(art);
      }
      if (locationId === 'route104') this.addOvergrownVines(art);
      if (locationId === 'forestTrail') this.addForestTrailBridge(art);
      if (locationId === 'route110') this.addDestroyedRoute110Bridge(art);
      if (locationId === 'rustboro') {
        // Replace Rustboro's gym facade while leaving the larger house to its west untouched.
        for (const group of ['3', '4']) {
          for (const layer of this.mapLayersByGroup[group] ?? []) {
            for (let gy = 13; gy <= 20; gy++) {
              for (let gx = 23; gx <= 30; gx++) layer.removeTileAt(gx, gy, true, false);
            }
          }
        }
        for (let gy = 13; gy <= 19; gy++) {
          for (let gx = 24; gx <= 29; gx++) {
            this.collisionLayer.putTileAt(1, gx, gy, false);
          }
        }
        art.push(createLeafGymExterior(this, TILE, 24, 14, 7.5, 'rustboro-gym-exterior', 1444, 1089, 6.5));
        this.addRustboroOvergrowth(tilemap, tileset, art);
        this.addRustboroPokemonCenter(art);
        this.addRustboroPokemart(art);
      }
      if (locationId === 'dewford') {
        // Optional city dressing must never cancel the route transition. Keep
        // the Tiled town playable if a generated decoration texture fails.
        for (const addDecoration of [
          () => this.addDewfordMetalGround(art),
          () => this.addDewfordGymExterior(art),
          () => this.addDewfordRoads(art),
          () => this.addDewfordIndustrialDecorations(art),
          () => this.addKarlNpc(art),
          () => this.addDewfordSmog(art),
        ]) {
          try {
            addDecoration();
          } catch (error) {
            console.error('Falha ao carregar decoração de Dewford.', error);
          }
        }
      }
      if (locationId === 'route107') {
        try {
          // Remove stylized route water and beach overlays before laying the city floor.
          for (const object of art) object.destroy();
          art.length = 0;
          this.addDewfordExtension(art);
          this.addDewfordSmog(art, this.mapWidth, this.mapHeight);
        } catch (error) {
          console.error('Falha ao carregar a extensão urbana de Dewford.', error);
        }
      }
      this.mapArt = art;
      this.tallGrassTiles = tallGrassCells;
    }
    if (locationId === 'littleroot') this.createLabBeacon();
    this.setOverworldCameraBounds();
    this.updateMapZoom();
    this.applyWorldTimeTint();
    this.updateLocationLabel();
    this.applyWorldTimeTint();
  }

  private addDewfordMetalGround(art: Phaser.GameObjects.GameObject[]) {
    if (this.textures.exists('dewford-metal-floor')) {
      const camera = this.cameras.main;
      const standardZoom = Math.max(0.6, camera.width / VIEW_WIDTH * OVERWORLD_CAMERA_DISTANCE);
      const worldWidth = this.mapWidth * TILE;
      const sidePadding = Math.max(TILE, (camera.width / standardZoom - worldWidth) / 2 + TILE);
      art.push(
        this.add.tileSprite(
          -sidePadding,
          0,
          worldWidth + sidePadding * 2,
          this.mapHeight * TILE,
          'dewford-metal-floor',
        ).setOrigin(0, 0).setTileScale(0.5).setDepth(-1),
      );
    }

    for (const layer of this.mapLayers) {
      for (let y = 0; y < this.mapHeight; y++) {
        for (let x = 0; x < this.mapWidth; x++) {
          const gid = layer.getTileAt(x, y)?.index ?? 0;
          if (gid === 4978 || gid === 4979) layer.removeTileAt(x, y, true, false);
        }
      }
    }

    const naturalAndBridgeGids = new Set<number>([
      99, 100, 115, 212, 213, 216, 217, 218, 219, 220, 221,
      228, 229, 315, 316, 325, 326, 329, 330, 331, 333,
      342, 438, 439, 551, 552, 907, 1577, 1690, 1691,
      4864, 4865, 5203, 5204,
      144, 145, 146, 147, 148, 149, 257, 258, 259, 260, 261, 262,
      370, 371, 372, 373, 374, 375, 483, 484, 485, 486, 487, 488, 489,
    ]);
    const removedCells = new Set<string>();
    for (const group of ['1', '2', '3', '4']) {
      for (const layer of this.mapLayersByGroup[group] ?? []) {
        for (let y = 0; y < this.mapHeight; y++) {
          for (let x = 0; x < this.mapWidth; x++) {
            const gid = layer.getTileAt(x, y)?.index ?? 0;
            if (!naturalAndBridgeGids.has(gid)) continue;
            layer.removeTileAt(x, y, true, false);
            removedCells.add(`${x},${y}`);
          }
        }
      }
    }
    for (const cell of removedCells) {
      const [x, y] = cell.split(',').map(Number);
      this.collisionLayer.removeTileAt(x, y, true, false);
    }
    // The old wooden bridge occupied this 7-by-4 footprint, including blank bridge tiles.
    for (let y = 14; y <= 17; y++) {
      for (let x = 5; x <= 11; x++) this.collisionLayer.removeTileAt(x, y, true, false);
    }

    // Dewford's north edge is closed; the east connection to Route 107 stays open.
    for (let x = 0; x < this.mapWidth; x++) this.collisionLayer.putTileAt(1, x, 0, false);

  }

  private addDewfordGymExterior(art: Phaser.GameObjects.GameObject[]) {
    const left = 5;
    const top = 13;
    const right = 10;
    const bottom = 17;
    for (const group of ['1', '2', '3', '4']) {
      for (const layer of this.mapLayersByGroup[group] ?? []) {
        for (let y = top; y <= bottom; y++) {
          for (let x = left; x <= right; x++) layer.removeTileAt(x, y, true, false);
        }
      }
    }

    if (!this.textures.exists('dewford-gym-exterior')) return;
    const widthTiles = 8;
    const heightTiles = widthTiles * 1024 / 1536;
    const imageX = (8 - widthTiles * 0.503) * TILE;
    const imageY = (15.23 - heightTiles * 0.485) * TILE;
    const imageWidth = widthTiles * TILE;
    const imageHeight = heightTiles * TILE;
    const image = this.add.image(0, 0, 'dewford-gym-exterior')
      .setOrigin(0)
      .setDisplaySize(imageWidth, imageHeight)
      .setPosition(imageX, imageY)
      .setDepth(4 + (top + 4.5) / Math.max(1, this.mapHeight));
    art.push(image);

    // Remove the previous broad rectangle, then block only tiles touched by
    // opaque pixels in the new sprite so the surrounding plaza stays walkable.
    for (let y = 12; y <= 18; y++) {
      for (let x = 4; x <= 12; x++) this.collisionLayer.removeTileAt(x, y, true, false);
    }
    const source = this.textures.get('dewford-gym-exterior').getSourceImage() as HTMLImageElement;
    const alphaCanvas = document.createElement('canvas');
    alphaCanvas.width = source.naturalWidth;
    alphaCanvas.height = source.naturalHeight;
    const context = alphaCanvas.getContext('2d', { willReadFrequently: true });
    if (!context) return;
    context.drawImage(source, 0, 0);
    const alpha = context.getImageData(0, 0, alphaCanvas.width, alphaCanvas.height).data;
    const firstX = Math.max(0, Math.floor(imageX / TILE));
    const lastX = Math.min(this.mapWidth - 1, Math.ceil((imageX + imageWidth) / TILE) - 1);
    const firstY = Math.max(0, Math.floor(imageY / TILE));
    const lastY = Math.min(this.mapHeight - 1, Math.ceil((imageY + imageHeight) / TILE) - 1);
    for (let y = firstY; y <= lastY; y++) {
      for (let x = firstX; x <= lastX; x++) {
        const sourceLeft = Math.max(0, Math.floor((x * TILE - imageX) / imageWidth * source.naturalWidth));
        const sourceRight = Math.min(source.naturalWidth, Math.ceil(((x + 1) * TILE - imageX) / imageWidth * source.naturalWidth));
        const sourceTop = Math.max(0, Math.floor((y * TILE - imageY) / imageHeight * source.naturalHeight));
        const sourceBottom = Math.min(source.naturalHeight, Math.ceil(((y + 1) * TILE - imageY) / imageHeight * source.naturalHeight));
        let touchesSprite = false;
        for (let py = sourceTop; py < sourceBottom && !touchesSprite; py += 4) {
          for (let px = sourceLeft; px < sourceRight; px += 4) {
            if (alpha[(py * source.naturalWidth + px) * 4 + 3] >= 160) {
              touchesSprite = true;
              break;
            }
          }
        }
        if (touchesSprite) this.collisionLayer.putTileAt(1, x, y, false);
      }
    }
  }

  private addDewfordRoads(art: Phaser.GameObjects.GameObject[]) {
    if (!this.textures.exists('dewford-road-plate')) return;
    // Every plate is exactly 2x2 map tiles and snapped to the same grid so
    // joins stay continuous at corners and branches.
    for (let y = -2; y < this.mapHeight + 2; y += 2) {
      for (let x = -4; x < this.mapWidth + 4; x += 2) {
      art.push(
        this.add.image(x * TILE, y * TILE, 'dewford-road-plate')
          .setOrigin(0, 0)
          .setDisplaySize(TILE * 2, TILE * 2)
          .setDepth(3.6),
      );
      }
    }
  }

  private addDewfordExtension(art: Phaser.GameObjects.GameObject[]) {
    for (const layer of this.mapLayers) {
      for (let y = 0; y < this.mapHeight; y++) for (let x = 0; x < this.mapWidth; x++) {
        layer.removeTileAt(x, y, true, false);
      }
    }
    for (let y = 0; y < this.mapHeight; y++) for (let x = 0; x < this.mapWidth; x++) {
      this.collisionLayer.removeTileAt(x, y, true, false);
    }
    if (this.textures.exists('dewford-metal-floor')) {
      art.push(this.add.tileSprite(0, 0, this.scale.width, this.scale.height, 'dewford-metal-floor')
        .setOrigin(0, 0).setTileScale(0.5).setScrollFactor(0).setDepth(-2));
      art.push(this.add.tileSprite(0, 0, this.mapWidth * TILE, this.mapHeight * TILE, 'dewford-metal-floor')
        .setOrigin(0, 0).setTileScale(0.5).setDepth(-1));
    }
    this.addDewfordRoads(art);

    const stationWidth = 18;
    const stationHeight = stationWidth * 887 / 1774;
    const stationCenterX = 14;
    const stationTopY = 0.35;
    if (this.textures.exists('route107-station')) {
      art.push(this.add.image(stationCenterX * TILE, stationTopY * TILE, 'route107-station')
        .setOrigin(0.5, 0).setDisplaySize(stationWidth * TILE, stationHeight * TILE)
        .setDepth(3.8));
      const stationSource = this.textures.get('route107-station').getSourceImage() as HTMLImageElement;
      const maskCanvas = document.createElement('canvas');
      maskCanvas.width = stationSource.naturalWidth || stationSource.width;
      maskCanvas.height = stationSource.naturalHeight || stationSource.height;
      const maskContext = maskCanvas.getContext('2d', { willReadFrequently: true });
      maskContext?.drawImage(stationSource, 0, 0);
      const stationAlpha = maskContext?.getImageData(0, 0, maskCanvas.width, maskCanvas.height).data;
      const stationLeft = Math.floor(stationCenterX - stationWidth / 2);
      const stationRight = Math.ceil(stationCenterX + stationWidth / 2) - 1;
      const stationBottom = Math.ceil(stationTopY + stationHeight) - 1;
      if (stationAlpha) {
        const samplePoints = [0.2, 0.5, 0.8];
        for (let y = 0; y <= stationBottom; y++) {
          for (let x = stationLeft; x <= stationRight; x++) {
            let opaqueSamples = 0;
            for (const sampleY of samplePoints) for (const sampleX of samplePoints) {
              const imageX = Math.floor((x + sampleX - (stationCenterX - stationWidth / 2)) / stationWidth * maskCanvas.width);
              const imageY = Math.floor((y + sampleY - stationTopY) / stationHeight * maskCanvas.height);
              if (imageX < 0 || imageX >= maskCanvas.width || imageY < 0 || imageY >= maskCanvas.height) continue;
              if (stationAlpha[(imageY * maskCanvas.width + imageX) * 4 + 3] >= 64) opaqueSamples++;
            }
            if (opaqueSamples >= 3) this.collisionLayer.putTileAt(1, x, y, false);
          }
        }
      }
    }

    const trainCenterX = this.mapWidth / 2;
    const trainOffsetX = -18;
    const trainWidth = 22;
    const trainTexture = this.textures.get('route107-train')?.getSourceImage() as HTMLImageElement | undefined;
    const trainHeight = trainTexture ? trainWidth * trainTexture.height / trainTexture.width : trainWidth / 5.6;
    const trainBottomY = this.mapHeight - 2.0;
    if (this.textures.exists('route107-train')) {
      art.push(this.add.image((trainCenterX + trainOffsetX) * TILE, trainBottomY * TILE, 'route107-train')
        .setOrigin(0.5, 1).setDisplaySize(trainWidth * TILE, trainHeight * TILE)
        .setDepth(4.8));
      for (let y = Math.floor(trainBottomY - trainHeight) + 2; y <= this.mapHeight - 3; y++) {
        for (let x = Math.floor(trainCenterX + trainOffsetX - trainWidth / 2) + 1; x < Math.ceil(trainCenterX + trainOffsetX + trainWidth / 2); x++) {
          if (x >= 45 && y >= this.mapHeight - 5) continue;
          this.collisionLayer.putTileAt(1, x, y, false);
        }
      }
    }
    const conductorX = 21;
    const conductorY = this.mapHeight - 7;
    if (this.textures.exists('route107-conductor')) {
      const footX = (conductorX + 0.5) * TILE;
      const footY = (conductorY + 1) * TILE;
      const depth = 6.2;
      art.push(this.add.image((conductorX + 0.5) * TILE, (conductorY + 1) * TILE, 'route107-conductor')
        .setOrigin(0.5, 1).setDisplaySize(TILE * 0.75, TILE * 1.2)
        .setDepth(depth));
      art.push(this.createNpcNameTag('Condutor', footX, footY, 1.2, depth));
      this.collisionLayer.putTileAt(1, conductorX, conductorY, false);
    }

    const lampAssets = {
      lampPost: { x: 174, y: 360, width: 78, height: 205 },
      lampArm: { x: 282, y: 315, width: 104, height: 250 },
      lampTriple: { x: 622, y: 310, width: 145, height: 260 },
    } as const;
    for (const [key, crop] of Object.entries(lampAssets)) {
      this.createDewfordDecorationTexture(`dewford-decoration-${key}`, crop);
    }
    this.createDewfordLampGlowTexture();
    this.createDewfordDecorationTexture('dewford-extension-barrier', {
      x: 666, y: 93, width: 282, height: 174,
    });
    const northBarrierY = 1;
    const southBarrierY = this.mapHeight - 2;
    const eastBarrierX = this.mapWidth - 2;
    for (let x = 0; x < this.mapWidth; x += 2) {
      for (const y of [northBarrierY, southBarrierY]) {
        art.push(this.add.image(x * TILE, (y + 0.5) * TILE, 'dewford-extension-barrier')
          .setOrigin(0, 0.5).setDisplaySize(TILE * 2, TILE * 0.9).setDepth(5));
        this.collisionLayer.putTileAt(1, x, y, false);
        this.collisionLayer.putTileAt(1, Math.min(x + 1, this.mapWidth - 1), y, false);
      }
    }
    for (let y = northBarrierY; y <= southBarrierY; y += 2) {
      art.push(this.add.image((eastBarrierX + 0.5) * TILE, y * TILE, 'dewford-extension-barrier')
        .setOrigin(0.5, 0).setDisplaySize(TILE * 0.9, TILE * 2).setDepth(5));
      this.collisionLayer.putTileAt(1, eastBarrierX, y, false);
      this.collisionLayer.putTileAt(1, eastBarrierX, Math.min(y + 1, southBarrierY), false);
    }
    const lampXs = [6, 15, 24, 33, 42, 51];
    for (const [index, x] of lampXs.entries()) {
      const y = index % 2 === 0 ? 4 : this.mapHeight - 5;
      const lampKey = index % 2 === 0 ? 'lampTriple' : 'lampArm';
      const cx = (x + 0.5) * TILE;
      const footY = (y + 1) * TILE;
      const lampHeight = 1.6 * TILE;
      art.push(
        this.add.image(cx, footY - lampHeight * 0.68, 'dewford-lamp-glow')
          .setDisplaySize(3.4 * TILE, 3.4 * TILE).setAlpha(0.76)
          .setBlendMode(Phaser.BlendModes.ADD).setDepth(2.2),
        this.add.image(cx, footY, `dewford-decoration-${lampKey}`)
          .setOrigin(0.5, 1).setDisplaySize(0.72 * TILE, lampHeight)
          .setDepth(4 + y / this.mapHeight),
      );
      this.collisionLayer.putTileAt(1, x, y, false);
    }
  }

  private addDewfordIndustrialDecorations(art: Phaser.GameObjects.GameObject[]) {
    const assets = {
      fenceRail: { x: 55, y: 92, width: 280, height: 175 },
      fenceMesh: { x: 666, y: 93, width: 282, height: 174 },
      fenceHazard: { x: 952, y: 93, width: 246, height: 174 },
      lampPost: { x: 174, y: 360, width: 78, height: 205 },
      lampArm: { x: 282, y: 315, width: 104, height: 250 },
      lampTriple: { x: 622, y: 310, width: 145, height: 260 },
      shrub: { x: 48, y: 707, width: 166, height: 192 },
      treeGreen: { x: 644, y: 590, width: 181, height: 306 },
      treePink: { x: 879, y: 628, width: 201, height: 275 },
      treeGold: { x: 1092, y: 628, width: 205, height: 275 },
      treePine: { x: 1307, y: 602, width: 184, height: 301 },
    } as const;
    for (const [key, crop] of Object.entries(assets)) {
      this.createDewfordDecorationTexture(`dewford-decoration-${key}`, crop);
    }

    const fences = [
      { key: 'fenceRail', x: 0.25, y: 4.4, width: 2.05, height: 1.28, blocks: [[0, 5], [1, 5]] },
      { key: 'fenceMesh', x: 16.45, y: 18.1, width: 2.05, height: 1.27, blocks: [[16, 18], [17, 18]] },
      { key: 'fenceHazard', x: 0.2, y: 16.75, width: 1.85, height: 1.3, blocks: [[0, 17], [1, 17]] },
      { key: 'fenceMesh', x: 4.1, y: 3.8, width: 2.05, height: 1.27, blocks: [[4, 4], [5, 4]] },
      { key: 'fenceRail', x: 13.6, y: 18.1, width: 2.05, height: 1.28, blocks: [[13, 19], [14, 19]] },
    ];
    for (const fence of fences) {
      art.push(
        this.add.image(fence.x * TILE, fence.y * TILE, `dewford-decoration-${fence.key}`)
          .setOrigin(0)
          .setDisplaySize(fence.width * TILE, fence.height * TILE)
          .setDepth(3.2 + fence.y / this.mapHeight),
      );
      for (const [x, y] of fence.blocks) this.addDewfordDecorationCollision(x, y);
    }

    const trees = [
      { key: 'treePink', x: 0.55, y: 2.6, width: 1.3, height: 2.05, block: [0, 3] },
      { key: 'treePine', x: 18.1, y: 7.5, width: 2.05, height: 3.35, block: [18, 7] },
      { key: 'treePink', x: 1.3, y: 18.7, width: 2.25, height: 3.08, block: [1, 18] },
      { key: 'treeGold', x: 18.15, y: 3.1, width: 1.62, height: 2.18, block: [18, 4] },
      { key: 'treeGold', x: 18.2, y: 18.5, width: 1.8, height: 2.35, block: [18, 18] },
      { key: 'treePine', x: 14.7, y: 12.0, width: 1.7, height: 2.8, block: [15, 13] },
      { key: 'treePink', x: 15.0, y: 3.4, width: 1.55, height: 2.25, block: [15, 5] },
    ];
    for (const tree of trees) {
      art.push(
        this.add.image((tree.x + 0.5) * TILE, (tree.y + 1) * TILE, `dewford-decoration-${tree.key}`)
          .setOrigin(0.5, 1)
          .setDisplaySize(tree.width * TILE, tree.height * TILE)
          .setDepth(4 + tree.y / this.mapHeight),
      );
      this.addDewfordDecorationCollision(tree.block[0], tree.block[1]);
    }

    const lamps = [
      { key: 'lampPost', x: 3.35, y: 10, width: 0.58, height: 1.55, radius: 3.5 },
      { key: 'lampTriple', x: 13.8, y: 10, width: 0.88, height: 1.62, radius: 4.0 },
      { key: 'lampArm', x: 18.25, y: 10, width: 0.72, height: 1.58, radius: 3.8 },
      { key: 'lampPost', x: 3.2, y: 17, width: 0.58, height: 1.55, radius: 3.5 },
      { key: 'lampTriple', x: 6.2, y: 8.4, width: 0.88, height: 1.62, radius: 4.0 },
      { key: 'lampArm', x: 11.0, y: 11.0, width: 0.72, height: 1.58, radius: 3.8 },
      { key: 'lampPost', x: 16.2, y: 14.0, width: 0.58, height: 1.55, radius: 3.5 },
      { key: 'lampTriple', x: 2.2, y: 12.0, width: 0.88, height: 1.62, radius: 4.0 },
    ];
    this.createDewfordLampGlowTexture();
    for (const lamp of lamps) {
      const centerX = (lamp.x + 0.5) * TILE;
      const footY = (lamp.y + 1) * TILE;
      const bulbY = footY - lamp.height * TILE * 0.68;
      art.push(
        this.add.image(centerX, bulbY, 'dewford-lamp-glow')
          .setDisplaySize(lamp.radius * TILE, lamp.radius * TILE)
          .setAlpha(0.82)
          .setBlendMode(Phaser.BlendModes.ADD)
          .setDepth(2.2),
        this.add.image(centerX, footY, `dewford-decoration-${lamp.key}`)
          .setOrigin(0.5, 1)
          .setDisplaySize(lamp.width * TILE, lamp.height * TILE)
          .setDepth(4 + lamp.y / this.mapHeight),
      );
      this.addDewfordDecorationCollision(Math.floor(lamp.x), lamp.y);
    }

    const shrubs = [
      { x: 4.3, y: 7.7, width: 1.8, height: 1.45 },
      { x: 14.2, y: 11.0, width: 1.9, height: 1.5 },
      { x: 2.0, y: 3.1, width: 0.85, height: 0.78 },
      { x: 16.8, y: 4.3, width: 1.22, height: 1.05 },
      { x: 2.15, y: 14.4, width: 1.3, height: 1.1 },
      { x: 6.0, y: 3.1, width: 1.15, height: 0.95 },
      { x: 12.2, y: 5.0, width: 1.35, height: 1.05 },
      { x: 16.4, y: 10.5, width: 1.4, height: 1.1 },
      { x: 5.0, y: 18.3, width: 1.25, height: 1.0 },
      { x: 13.0, y: 8.2, width: 1.3, height: 1.05 },
    ];
    for (const shrub of shrubs) {
      art.push(
        this.add.image(shrub.x * TILE, (shrub.y + 1) * TILE, 'dewford-decoration-shrub')
          .setOrigin(0, 1)
          .setDisplaySize(shrub.width * TILE, shrub.height * TILE)
          .setDepth(4 + shrub.y / this.mapHeight),
      );
      this.addDewfordDecorationCollision(Math.floor(shrub.x), shrub.y);
    }

    // Soft spill light makes nearby houses, the gym and tree canopies catch
    // the warm glow without washing out the darker metal town palette.
    const ambientLights = [
      { x: 4.2, y: 2.9, radius: 4.2, alpha: 0.38 },
      { x: 9.0, y: 8.2, radius: 4.2, alpha: 0.38 },
      { x: 16.2, y: 14.8, radius: 4.2, alpha: 0.4 },
      { x: 8.0, y: 16.3, radius: 4.7, alpha: 0.4 },
      { x: 1.2, y: 8.0, radius: 3.3, alpha: 0.32 },
      { x: 18.3, y: 8.3, radius: 3.3, alpha: 0.32 },
      { x: 1.0, y: 19.0, radius: 3.2, alpha: 0.32 },
      { x: 18.4, y: 19.0, radius: 3.2, alpha: 0.32 },
    ];
    for (const light of ambientLights) {
      art.push(
        this.add.image(light.x * TILE, light.y * TILE, 'dewford-lamp-glow')
          .setDisplaySize(light.radius * TILE, light.radius * TILE)
          .setAlpha(light.alpha)
          .setBlendMode(Phaser.BlendModes.ADD)
          .setDepth(5.15),
      );
    }
  }

  private addKarlNpc(art: Phaser.GameObjects.GameObject[]) {
    const textureKey = 'karl-npc';
    if (!this.textures.exists(textureKey)) return;
    const spot = { x: 5, y: 10 };
    const footX = (spot.x + 0.5) * TILE;
    const footY = (spot.y + 1) * TILE;
    const depth = 4 + spot.y / this.mapHeight;
    art.push(this.add.image((spot.x + 0.5) * TILE, (spot.y + 1) * TILE, 'karl-npc')
      .setOrigin(0.5, 1).setDisplaySize(TILE * 0.9, TILE * 1.35)
      .setDepth(depth));
    art.push(this.createNpcNameTag('Karl', footX, footY, 1.35, depth));
    this.collisionLayer.putTileAt(1, spot.x, spot.y, false);
  }

  private addDewfordDecorationCollision(x: number, y: number) {
    this.collisionLayer.putTileAt(1, x, y, false);
    this.dewfordDecorationCollisionTiles.add(`${x},${y}`);
  }

  private addDewfordSmog(art: Phaser.GameObjects.GameObject[], gridWidth = 20, gridHeight = 20) {
    const textureKey = 'dewford-smog-cloud-v2';
    if (!this.textures.exists(textureKey)) {
      const texture = this.textures.createCanvas(textureKey, 256, 144);
      if (!texture) return;
      const context = texture.getContext();
      context.beginPath();
      context.moveTo(27, 112);
      context.bezierCurveTo(12, 108, 10, 91, 20, 81);
      context.bezierCurveTo(26, 73, 36, 71, 46, 73);
      context.bezierCurveTo(42, 54, 57, 38, 77, 40);
      context.bezierCurveTo(87, 17, 119, 14, 137, 31);
      context.bezierCurveTo(148, 7, 184, 7, 196, 34);
      context.bezierCurveTo(220, 29, 240, 47, 237, 69);
      context.bezierCurveTo(260, 76, 261, 104, 241, 113);
      context.bezierCurveTo(224, 121, 57, 122, 27, 112);
      context.closePath();
      context.fillStyle = 'rgba(103, 108, 114, 0.94)';
      context.strokeStyle = 'rgba(16, 19, 23, 0.96)';
      context.lineWidth = 9;
      context.lineJoin = 'round';
      context.shadowColor = 'rgba(0, 0, 0, 0.55)';
      context.shadowBlur = 8;
      context.fill();
      context.stroke();
      context.shadowBlur = 0;
      context.beginPath();
      context.moveTo(47, 91);
      context.bezierCurveTo(83, 79, 115, 86, 144, 73);
      context.bezierCurveTo(170, 62, 197, 70, 222, 61);
      context.strokeStyle = 'rgba(157, 161, 165, 0.48)';
      context.lineWidth = 6;
      context.lineCap = 'round';
      context.stroke();
      texture.refresh();
    }

    const wisps = [
      { x: 0.7, y: 1.1, width: 3.1, height: 1.7, alpha: 0.78, drift: 0.7, duration: 10500 },
      { x: 5.0, y: 2.2, width: 3.4, height: 1.8, alpha: 0.72, drift: -0.6, duration: 13000 },
      { x: 10.0, y: 1.0, width: 3.5, height: 1.9, alpha: 0.76, drift: 0.6, duration: 11800 },
      { x: 15.7, y: 1.8, width: 3.4, height: 1.8, alpha: 0.74, drift: -0.7, duration: 14200 },
      { x: 17.0, y: 5.0, width: 3.0, height: 1.7, alpha: 0.78, drift: -0.6, duration: 11200 },
      { x: 12.6, y: 6.3, width: 3.3, height: 1.8, alpha: 0.72, drift: 0.7, duration: 13700 },
      { x: 7.0, y: 5.0, width: 3.1, height: 1.7, alpha: 0.76, drift: -0.6, duration: 12500 },
      { x: 1.5, y: 6.0, width: 3.2, height: 1.8, alpha: 0.72, drift: 0.7, duration: 14900 },
      { x: 0.8, y: 10.1, width: 3.0, height: 1.7, alpha: 0.78, drift: 0.6, duration: 12100 },
      { x: 5.0, y: 9.0, width: 3.4, height: 1.9, alpha: 0.72, drift: -0.7, duration: 11600 },
      { x: 10.3, y: 10.4, width: 3.1, height: 1.7, alpha: 0.76, drift: 0.6, duration: 13400 },
      { x: 16.0, y: 9.0, width: 3.4, height: 1.8, alpha: 0.74, drift: -0.6, duration: 12800 },
      { x: 17.1, y: 14.2, width: 3.0, height: 1.7, alpha: 0.78, drift: -0.7, duration: 10900 },
      { x: 12.0, y: 15.1, width: 3.3, height: 1.8, alpha: 0.72, drift: 0.6, duration: 14500 },
      { x: 6.0, y: 14.0, width: 3.2, height: 1.8, alpha: 0.76, drift: -0.6, duration: 12200 },
      { x: 0.7, y: 17.3, width: 3.0, height: 1.7, alpha: 0.72, drift: 0.7, duration: 13900 },
      { x: 5.2, y: 18.1, width: 3.4, height: 1.8, alpha: 0.76, drift: -0.6, duration: 13100 },
      { x: 10.4, y: 17.4, width: 3.2, height: 1.7, alpha: 0.74, drift: 0.7, duration: 12600 },
      { x: 16.1, y: 18.0, width: 3.1, height: 1.7, alpha: 0.78, drift: -0.6, duration: 14300 },
      { x: 3.0, y: 3.7, width: 5.1, height: 2.8, alpha: 0.68, drift: 0.8, duration: 15600 },
      { x: 12.8, y: 8.0, width: 5.4, height: 2.9, alpha: 0.66, drift: -0.8, duration: 16200 },
      { x: 6.8, y: 11.8, width: 5.2, height: 2.8, alpha: 0.68, drift: 0.7, duration: 15100 },
      { x: 14.0, y: 15.7, width: 5.3, height: 2.9, alpha: 0.66, drift: -0.7, duration: 15900 },
    ];
    const scaleY = gridHeight / 20;
    const expandedWisps = gridWidth > 20
      ? Array.from({ length: Math.ceil(gridWidth / 20) }, (_, section) => wisps.map((wisp) => ({ ...wisp, x: wisp.x + section * 20 }))).flat()
      : wisps;
    for (const wisp of expandedWisps) {
      if (wisp.x > gridWidth - 1) continue;
      const cloud = this.add.image(wisp.x * TILE, wisp.y * scaleY * TILE, textureKey)
        .setDisplaySize(wisp.width * TILE, wisp.height * scaleY * TILE)
        .setAlpha(wisp.alpha)
        .setDepth(5.25);
      art.push(cloud);
      this.tweens.add({
        targets: cloud,
        x: cloud.x + wisp.drift * TILE,
        y: cloud.y - 0.35 * TILE,
        alpha: wisp.alpha * 0.72,
        duration: wisp.duration,
        ease: 'Sine.InOut',
        yoyo: true,
        repeat: -1,
      });
    }
  }

  private createDewfordDecorationTexture(
    key: string,
    crop: { x: number; y: number; width: number; height: number },
  ) {
    if (this.textures.exists(key)) return;
    const source = this.textures.get('dewford-city-decorations').getSourceImage() as HTMLImageElement;
    const texture = this.textures.createCanvas(key, crop.width, crop.height);
    if (!texture) return;
    const context = texture.getContext();
    context.drawImage(source, crop.x, crop.y, crop.width, crop.height, 0, 0, crop.width, crop.height);
    const pixels = context.getImageData(0, 0, crop.width, crop.height);
    const { data } = pixels;
    const foreground = new Uint8Array(crop.width * crop.height);
    for (let i = 0; i < foreground.length; i++) {
      const offset = i * 4;
      const red = data[offset], green = data[offset + 1], blue = data[offset + 2];
      const high = Math.max(red, green, blue);
      const low = Math.min(red, green, blue);
      if (data[offset + 3] > 90 && (high >= 82 || (high >= 55 && high - low >= 36))) foreground[i] = 1;
    }
    const horizontal = new Uint8Array(foreground.length);
    const expanded = new Uint8Array(foreground.length);
    const radius = 4;
    for (let y = 0; y < crop.height; y++) {
      for (let x = 0; x < crop.width; x++) {
        let keep = false;
        for (let dx = -radius; dx <= radius && !keep; dx++) {
          const sampleX = x + dx;
          if (sampleX >= 0 && sampleX < crop.width && foreground[y * crop.width + sampleX]) keep = true;
        }
        if (keep) horizontal[y * crop.width + x] = 1;
      }
    }
    for (let y = 0; y < crop.height; y++) {
      for (let x = 0; x < crop.width; x++) {
        let keep = false;
        for (let dy = -radius; dy <= radius && !keep; dy++) {
          const sampleY = y + dy;
          if (sampleY >= 0 && sampleY < crop.height && horizontal[sampleY * crop.width + x]) keep = true;
        }
        if (keep) expanded[y * crop.width + x] = 1;
        else data[(y * crop.width + x) * 4 + 3] = 0;
      }
    }
    context.putImageData(pixels, 0, 0);
    texture.refresh();
  }

  private createDewfordLampGlowTexture() {
    if (this.textures.exists('dewford-lamp-glow')) return;
    const texture = this.textures.createCanvas('dewford-lamp-glow', 128, 128);
    if (!texture) return;
    const context = texture.getContext();
    const glow = context.createRadialGradient(64, 64, 3, 64, 64, 64);
    glow.addColorStop(0, 'rgba(255, 238, 176, 0.95)');
    glow.addColorStop(0.2, 'rgba(255, 211, 116, 0.72)');
    glow.addColorStop(0.55, 'rgba(255, 178, 74, 0.28)');
    glow.addColorStop(1, 'rgba(255, 156, 55, 0)');
    context.fillStyle = glow;
    context.fillRect(0, 0, 128, 128);
    texture.refresh();
  }

  private addRoute116Helicopter(art: Phaser.GameObjects.GameObject[]) {
    // Fill the narrow cave mouth with matching cliff rock and keep those exact tiles solid.
    for (const layer of this.mapLayersByGroup['2'] ?? []) {
      for (const [x, y] of [[47, 7], [47, 8]] as const) {
        const tile = layer.getTileAt(x, y);
        if (tile?.index === 456 || tile?.index === 569) layer.putTileAt(229, x, y, false);
      }
    }
    this.collisionLayer.putTileAt(1, 47, 7, false);
    this.collisionLayer.putTileAt(1, 47, 8, false);

    const centerTileX = 46;
    const centerTileY = 12.5;
    const helicopterWidthTiles = 6.2;
    const helicopterHeightTiles = 3.3;
    const fuselageCollisionWidthTiles = 3.8;
    const fuselageCollisionHeightTiles = 2;
    const centerX = centerTileX * TILE;
    const centerY = centerTileY * TILE;
    if (this.textures.exists('route116-helicopter')) {
      art.push(
        this.add.image(centerX, centerY - 2, 'route116-helicopter')
          .setOrigin(0.5)
          .setDisplaySize(helicopterWidthTiles * TILE, helicopterHeightTiles * TILE)
          // The fuselage is blocked below; higher depth keeps walkable rotor and
          // tail overhangs in front of the player while they pass underneath.
          .setDepth(4 + (centerTileY + 3) / Math.max(1, this.mapHeight)),
      );
      // Block the fuselage only. Rotor blades and tail tip stay walkable.
      const left = Math.ceil(centerTileX - fuselageCollisionWidthTiles / 2);
      const right = Math.ceil(centerTileX + fuselageCollisionWidthTiles / 2) - 1;
      const top = Math.ceil(centerTileY - fuselageCollisionHeightTiles / 2);
      const bottom = Math.ceil(centerTileY + fuselageCollisionHeightTiles / 2) - 1;
      for (let y = top; y <= bottom; y++) {
        for (let x = left; x <= right; x++) this.collisionLayer.putTileAt(1, x, y, false);
      }
    }
  }

  private ferryNpcSpot(location: LocationId = this.location) {
    if (location === 'route116') return { manX: 51, manY: 12 };
    if (location === 'mauville') return { manX: 15, manY: 14 };
    return undefined;
  }

  private addFerryNpc(art: Phaser.GameObjects.GameObject[], location: LocationId) {
    const spot = this.ferryNpcSpot(location);
    if (!spot || !this.textures.exists('slateport-ferryman')) return;
    const manX = (spot.manX + 0.5) * TILE;
    const manY = (spot.manY + 1) * TILE;
    const depth = 4 + spot.manY / Math.max(1, this.mapHeight);
    art.push(
      this.add.image(manX, manY, 'slateport-ferryman')
        .setOrigin(0.5, 1)
        .setDisplaySize(TILE * 0.8, TILE * 1.25)
        .setDepth(depth),
      this.createNpcNameTag('Piloto', manX, manY, 1.25, depth),
    );
    // Keep collision only on the ferryman's feet tile.
    this.collisionLayer.putTileAt(1, spot.manX, spot.manY, false);
  }

  private addSlateportScientist(art: Phaser.GameObjects.GameObject[]) {
    const spot = { x: 26, y: 16 };
    if (!this.textures.exists('slateport-scientist')) return;
    const footX = (spot.x + 0.5) * TILE;
    const footY = (spot.y + 1) * TILE;
    const spriteFootY = footY + TILE * 0.1;
    const depth = 4 + spot.y / Math.max(1, this.mapHeight);
    art.push(
      this.add.image(footX, spriteFootY, 'slateport-scientist')
        .setOrigin(0.5, 1)
        .setDisplaySize(TILE * 2.1, TILE * 2.15)
        .setDepth(depth),
      this.createNpcNameTag('Cientista', footX, spriteFootY, 2.15, depth),
    );
    this.collisionLayer.putTileAt(1, spot.x, spot.y, false);
  }

  private isFacingSlateportScientist() {
    if (this.location !== 'slateport') return false;
    const frontX = this.gridX + (this.facingFrame === 2 ? (this.playerSprite.flipX ? 1 : -1) : 0);
    const frontY = this.gridY + (this.facingFrame === 0 ? 1 : this.facingFrame === 1 ? -1 : 0);
    return frontX === 26 && frontY === 16;
  }

  private speakWithSlateportScientist() {
    this.showMessage(
      'CIENTISTA',
      'Olha, mais um viajante! Olá, garoto, aproveite bem essa cidade. Por algum motivo, ela não foi afetada pelos lendários.'
    );
  }

  private isFacingSlateportLabTmCaseScientist() {
    if (this.location !== 'slateport' || !this.inBuildingInterior || this.currentInteriorTitle !== 'LABORATÓRIO') return false;
    const spot = SLATEPORT_LAB_SCIENTIST_POSITIONS[1];
    const frontX = this.gridX + (this.facingFrame === 2 ? (this.playerSprite.flipX ? 1 : -1) : 0);
    const frontY = this.gridY + (this.facingFrame === 0 ? 1 : this.facingFrame === 1 ? -1 : 0);
    return frontX === spot.x && frontY === spot.y;
  }

  private async speakWithSlateportTmCaseScientist() {
    if (!this.account) {
      this.showMessage('CIENTISTA', 'Desenvolvi um projeto para organizar os discos de técnicas dos treinadores. Entre na sua conta para receber meu presente.');
      return;
    }
    try {
      const reward = await battleApi.receiveTmCase();
      const item = reward.item;
      const currentIndex = this.inventoryItems.findIndex((owned) => owned.name === item.name);
      if (currentIndex >= 0) this.inventoryItems[currentIndex] = item;
      else this.inventoryItems.push(item);
      this.renderInventoryTab();
      this.showMessage('CIENTISTA', reward.alreadyOwned
        ? 'Meu projeto da TM Case já está com você! Espero que ele ajude na sua jornada.'
        : 'Estou pesquisando formas de armazenar técnicas Pokémon. Acabei de desenvolver um projeto chamado TM Case! Vou dar uma de presente para você guardar suas TMs. Boa jornada!');
    } catch {
      this.showMessage('CIENTISTA', 'Meu projeto da TM Case ainda não pôde ser entregue. Fale comigo novamente para tentar receber o presente.');
    }
  }

  private addSlateportGatekeeper(art: Phaser.GameObjects.GameObject[]) {
    const spot = { x: 18, y: 10 };
    if (this.hasDefeatedDrZero()) return;
    if (!this.textures.exists('slateport-elder-guard')) return;
    const footX = (spot.x + 0.5) * TILE;
    const footY = (spot.y + 1) * TILE;
    const depth = 4 + spot.y / Math.max(1, this.mapHeight);
    art.push(
      this.add.image(footX, footY, 'slateport-elder-guard')
        .setOrigin(0.5, 1)
        .setDisplaySize(TILE * 2.55, TILE * 2.2)
        .setDepth(depth)
        .setName('slateport-gatekeeper'),
      this.createNpcNameTag('Idoso', footX, footY, 1.9, depth).setName('slateport-gatekeeper'),
    );
    this.collisionLayer.putTileAt(1, spot.x, spot.y, false);
  }

  private removeSlateportGatekeeper() {
    if (this.location !== 'slateport') return;
    const gatekeeperArt = this.mapArt.filter((art) => art.name === 'slateport-gatekeeper');
    this.mapArt = this.mapArt.filter((art) => art.name !== 'slateport-gatekeeper');
    for (const object of gatekeeperArt) object.destroy();
    this.collisionLayer.removeTileAt(18, 10, true, false);
  }

  private addSlateportLaboratoryTag(art: Phaser.GameObjects.GameObject[]) {
    // O Laboratório fica no segundo prédio ao sul do antigo ponto marcado.
    const x = 27.5 * TILE;
    const feetY = 33.5 * TILE;
    art.push(this.createNpcNameTag('Laboratório', x, feetY, 0.2, 9));
  }

  private addServiceBuildingTags(art: Phaser.GameObjects.GameObject[]) {
    const martTiles = new Set([140, 141, 142, 143, 253, 254, 255, 256, 362, 363, 368, 369]);
    const centerTiles = new Set([23, 24, 25, 26, 136, 137, 138, 139, 249, 250, 251, 252, 362, 363, 364, 365]);
    const layers = this.mapLayersByGroup['3'] ?? [];
    if (!layers.length) return;
    const candidates: Array<{ x: number; y: number; kind: 'PokéCenter' | 'PokéMart' }> = [];
    const seen = new Set<string>();
    for (const layer of layers) for (let y = 0; y < this.mapHeight; y++) for (let x = 0; x < this.mapWidth; x++) {
      const gid = layer.getTileAt(x, y)?.index ?? 0;
      if (!martTiles.has(gid) && !centerTiles.has(gid)) continue;
      const key = `${x},${y}`;
      if (seen.has(key)) continue;
      const stack = [[x, y]];
      const cluster: Array<[number, number]> = [];
      seen.add(key);
      while (stack.length) {
        const [cx, cy] = stack.pop()!;
        cluster.push([cx, cy]);
        for (let ny = Math.max(0, cy - 1); ny <= Math.min(this.mapHeight - 1, cy + 1); ny++) {
          for (let nx = Math.max(0, cx - 1); nx <= Math.min(this.mapWidth - 1, cx + 1); nx++) {
            const nextKey = `${nx},${ny}`;
            const nextGid = layer.getTileAt(nx, ny)?.index ?? 0;
            if (!seen.has(nextKey) && (martTiles.has(nextGid) || centerTiles.has(nextGid))) {
              seen.add(nextKey);
              stack.push([nx, ny]);
            }
          }
        }
      }
      if (cluster.length < 6) continue;
      let martCount = 0;
      let centerCount = 0;
      for (const [cx, cy] of cluster) {
        const tileIndex = layer.getTileAt(cx, cy)?.index ?? 0;
        if (martTiles.has(tileIndex)) martCount++;
        if (centerTiles.has(tileIndex)) centerCount++;
      }
      if (Math.max(martCount, centerCount) < 6) continue;
      const minY = Math.min(...cluster.map((cell) => cell[1]));
      const maxY = Math.max(...cluster.map((cell) => cell[1]));
      const minX = Math.min(...cluster.map((cell) => cell[0]));
      const maxX = Math.max(...cluster.map((cell) => cell[0]));
      candidates.push({
        x: (minX + maxX + 1) / 2,
        y: minY,
        kind: centerCount >= martCount ? 'PokéCenter' : 'PokéMart',
      });
    }
    for (const building of candidates) {
      const depth = 7.5;
      art.push(this.createNpcNameTag(building.kind, building.x * TILE, building.y * TILE, 0.2, depth));
    }
  }

  private raiseSlateportHouseRoofAboveTrees(tilemap: Phaser.Tilemaps.Tilemap, tileset: Phaser.Tilemaps.Tileset) {
    const source = this.mapLayersByGroup['3']?.[0];
    const roof = tilemap.createBlankLayer('slateport-house-roof-overlay', tileset, 0, 0);
    if (!source || !roof) return;
    for (let y = 7; y <= 12; y++) for (let x = 25; x <= 31; x++) {
      const tile = source.getTileAt(x, y);
      if (tile && tile.index >= 0) roof.putTileAt(tile.index, x, y, false);
    }
    roof.setScale(MAP_SCALE).setDepth(8);
    this.mapLayers.push(roof);
  }

  private isSlateportGatekeeperTile(x: number, y: number) {
    return this.location === 'slateport' && !this.hasDefeatedDrZero() && y === 9 && x >= 17 && x <= 19;
  }

  private isFacingSlateportGatekeeper() {
    const frontX = this.gridX + (this.facingFrame === 2 ? (this.playerSprite.flipX ? 1 : -1) : 0);
    const frontY = this.gridY + (this.facingFrame === 0 ? 1 : this.facingFrame === 1 ? -1 : 0);
    return this.isSlateportGatekeeperTile(frontX, frontY);
  }

  private speakWithSlateportGatekeeper() {
    if (this.hasSlateportCityPass()) {
      if (this.hasDefeatedDrZero()) {
        this.showMessage('DR. ZERO', 'Você venceu. Pode prosseguir.');
        return;
      }
      if (!this.hasStarter()) {
        this.showMessage('IDOSO', 'Você precisa de um Pokémon parceiro antes de prosseguir.');
        return;
      }
      const next = (message: string, onConfirm: () => void) => this.showMessage('IDOSO', message, {
        prompt: 'ESPAÇO · CONTINUAR ›', onConfirm,
      });
      next('Você de novo? O QUÊ! Aquele idiota deu isso para você?', () =>
        next('Olha, garoto, não é melhor você prosseguir... A Equipe Aqua ou a Magma podem pegar você.', () =>
          next('Você é insistente, hein? Então não tenho outra escolha. Equipe Magma e Aqua uma ova! Há muito tempo elas se juntaram e formaram um novo time. O time que vai trazer a paz para este mundo.', () =>
            next('Para seu azar, eu sou dessa equipe. Vou ter que lhe calar agoraaaaa!', () => this.playDrZeroIntro()))));
      return;
    }
    this.showMessage(
      'IDOSO',
      'EI, GAROTO, PARE! Ninguém pode sair da cidade. São ordens do cientista-chefe. Se está achando ruim, vá ao laboratório e fale com ele.'
    );
  }

  private hasSlateportCityPass() {
    return this.inventoryItems.some((item) => item.name === 'Vale da Cidade' && item.quantity > 0);
  }

  private drZeroVictoryKey() {
    return `pokeadventure:dr-zero-defeated:${this.account?.trainerId ?? 'guest'}`;
  }

  private hasDefeatedDrZero() {
    try { return localStorage.getItem(this.drZeroVictoryKey()) === 'true'; } catch { return false; }
  }

  private playDrZeroIntro() {
    const frame = document.createElement('iframe');
    frame.title = 'Entrada de Dr. Zero';
    frame.src = `/astra-intro.html${this.musicMuted ? '?muted=1' : ''}`;
    frame.allow = 'autoplay';
    Object.assign(frame.style, { position: 'fixed', inset: '0', width: '100%', height: '100%', border: '0', zIndex: '10000', background: '#000' });
    let finished = false;
    let releaseIntro: () => void = () => {};
    const introFinished = new Promise<void>((resolve) => { releaseIntro = resolve; });
    const finish = () => {
      if (finished) return;
      finished = true;
      window.clearTimeout(timeout);
      window.removeEventListener('message', onMessage);
      frame.remove();
      releaseIntro();
    };
    const onMessage = (event: MessageEvent) => {
      if (event.origin === window.location.origin && event.source === frame.contentWindow && event.data?.type === 'astra-intro-end') finish();
    };
    const timeout = window.setTimeout(finish, 20000);
    window.addEventListener('message', onMessage);
    frame.addEventListener('error', finish, { once: true });
    document.body.append(frame);
    // Prepare the battle while the cinematic plays so the arena is ready at its end.
    void this.startBattleIntro({ type: 'TRAINER', trainerKey: 'dr-zero-slateport', trainerName: 'Dr. Zero', trainerCharacter: 'dr-zero' }, true, introFinished);
  }

  private speakWithSlateportLabChief() {
    if (this.hasSlateportCityPass()) {
      this.showMessage('CIENTISTA-CHEFE', 'Tchof tchof... Ah, é você! Já entreguei seu vale da cidade. Mostre-o ao senhor na entrada para prosseguir.');
      return;
    }
    this.showMessage('CIENTISTA-CHEFE', 'Tchof tchof... Hm? Um garoto? O que você está fazendo aqui?', {
      prompt: 'ESPAÇO · CONTINUAR ›',
      onConfirm: () => this.showMessage('CIENTISTA-CHEFE', 'Já sei! Quer avançar, né? Bom, desculpe, mas interditamos esta cidade para pesquisas.', {
        prompt: 'ESPAÇO · CONTINUAR ›',
        onConfirm: () => this.showMessage('CIENTISTA-CHEFE', 'Se você reparou, ela foi a única cidade que não foi afetada pelos lendários. O motivo? Ainda não sabemos. De um dia para o outro, esses Pokémon lendários se revoltaram contra a humanidade e destruíram nossas cidades.', {
          prompt: 'ESPAÇO · CONTINUAR ›',
          onConfirm: () => this.showMessage('CIENTISTA-CHEFE', 'Alguns acreditam que é castigo; outros, que houve interferência humana. Bom... ainda não sabemos. Ah, desculpe-me, falo demais, hehehehe!', {
            prompt: 'ESPAÇO · CONTINUAR ›',
            onConfirm: () => { void this.giveSlateportCityPass(); },
          }),
        }),
      }),
    });
  }

  private async giveSlateportCityPass() {
    let item: InventoryItem;
    try {
      item = this.account
        ? (await battleApi.receiveSlateportCityPass()).item
        : {
            id: -Date.now(),
            trainer_id: 0,
            name: 'Vale da Cidade',
            category: 'STATUS',
            effect_value: 0,
            quantity: 1,
            description: 'Vale entregue pelo cientista-chefe de Slateport. Mostre-o ao guarda na entrada da cidade.',
          };
    } catch (error) {
      const reason = error instanceof ApiError && error.status === 404
        ? 'O servidor ainda não reconhece a entrega do vale.'
        : error instanceof ApiError && error.status === 401
          ? 'Sua sessão expirou. Entre na conta novamente.'
          : 'O servidor não conseguiu salvar o vale.';
      this.showMessage('CIENTISTA-CHEFE', `${reason} ${error instanceof ApiError && error.status === 401 ? '' : 'Tente novamente em instantes.'}`.trim());
      return;
    }
    const currentIndex = this.inventoryItems.findIndex((owned) => owned.name === item.name);
    if (currentIndex >= 0) this.inventoryItems[currentIndex] = item;
    else this.inventoryItems.push(item);
    this.showMessage('CIENTISTA-CHEFE', 'Para prosseguir, entregue isto ao senhor na entrada. É o vale da cidade. Ele foi adicionado à aba Itens da mochila.');
    this.renderInventoryTab();
  }

  private isFacingSlateportLabStairs() {
    const frontX = this.gridX + (this.facingFrame === 2 ? (this.playerSprite.flipX ? 1 : -1) : 0);
    const frontY = this.gridY + (this.facingFrame === 0 ? 1 : this.facingFrame === 1 ? -1 : 0);
    return frontX === 6 && frontY === 8;
  }

  private isSlateportLabDoorTile(x: number, y: number) {
    return this.location === 'slateport' && x >= 26 && x <= 27 && y === 38;
  }

  private isSlateportTmShopDoorTile(x: number, y: number) {
    return this.location === 'slateport' && x >= 4 && x <= 5 && y >= 26 && y <= 27;
  }

  private isSlateportTmShopBuildingTile(x: number, y: number) {
    return this.location === 'slateport' && x >= 0 && x <= 8 && y >= 21 && y <= 30;
  }

  private switchSlateportLabFloor(toBasement: boolean) {
    this.frontierInterior?.destroy(true);
    this.frontierInterior = undefined;
    this.labHandles = undefined;
    this.slateportLabBasement = toBasement;
    if (toBasement) {
      const room = this.add.container(0, 0).setDepth(6).setScrollFactor(0);
      this.drawSlateportLabBasement(room);
      this.frontierInterior = room;
      this.showLocationLabel('LABORATÓRIO DE SLATEPORT  ·  SUBTERRÂNEO');
    } else {
      this.labHandles = buildLabInterior(this, this.interiorOrigin.x, this.interiorOrigin.y, TILE, this.hasStarter(), 'slateport');
      this.drawSlateportLabStairs(this.labHandles.room, false);
      this.frontierInterior = this.labHandles.room;
      this.showLocationLabel('LABORATÓRIO DE SLATEPORT  ·  TÉRREO');
    }
    this.gridX = 6;
    this.gridY = 9;
    this.facingFrame = 1;
    this.playerSprite.setFlipX(false).setFrame(1);
    this.player.setPosition(
      this.interiorOrigin.x + this.gridX * TILE + TILE / 2,
      this.interiorOrigin.y + (this.gridY + 1) * TILE,
    ).setDepth(8);
  }

  private drawSlateportLabStairs(room: Phaser.GameObjects.Container, up: boolean) {
    const left = this.interiorOrigin.x + 6 * TILE;
    const top = this.interiorOrigin.y + 8 * TILE;
    const g = this.add.graphics();
    g.fillStyle(0x382d38).fillRoundedRect(left + 3, top + 3, TILE - 6, TILE - 6, 3);
    g.fillStyle(0x8f6b4b).fillRect(left + 7, top + 5, TILE - 14, TILE - 10);
    for (let i = 0; i < 4; i++) {
      g.lineStyle(2, 0xead5a7, 0.9).lineBetween(left + 8, top + 9 + i * 5, left + TILE - 8, top + 9 + i * 5);
    }
    g.fillStyle(0xf4e4b8).fillTriangle(left + TILE / 2 - 4, top + (up ? 7 : TILE - 7), left + TILE / 2 + 4, top + (up ? 7 : TILE - 7), left + TILE / 2, top + (up ? 2 : TILE - 2));
    room.add(g.setDepth(6.8));
  }

  private drawSlateportLabBasement(room: Phaser.GameObjects.Container) {
    const x = this.interiorOrigin.x;
    const y = this.interiorOrigin.y;
    const width = LAB_GRID.width * TILE;
    const height = LAB_GRID.height * TILE;
    const g = this.add.graphics();
    g.fillStyle(0x101923).fillRect(0, 0, this.scale.width, this.scale.height);
    g.fillStyle(0x293847).fillRect(x - 8, y - 8, width + 16, height + 16);
    g.fillStyle(0x182a37).fillRect(x, y, width, height);
    g.fillStyle(0x51697a).fillRect(x + 5, y + 5, width - 10, TILE * 2.2);
    g.fillStyle(0x314755).fillRect(x + 5, y + TILE * 2.2, width - 10, height - TILE * 2.2 - 5);
    for (let row = 3; row < LAB_GRID.height; row++) for (let col = 1; col < LAB_GRID.width - 1; col++) {
      g.fillStyle((row + col) % 2 ? 0x293b49 : 0x304452).fillRect(x + col * TILE, y + row * TILE, TILE, TILE);
      g.lineStyle(1, 0x71818a, 0.25).strokeRect(x + col * TILE, y + row * TILE, TILE, TILE);
    }
    g.fillStyle(0x526d79).fillRect(x + TILE, y + TILE * 3, TILE * 2, TILE * 2);
    g.fillStyle(0x74d9e8).fillRect(x + TILE + 5, y + TILE * 3 + 5, TILE * 2 - 10, TILE * 2 - 10);
    g.fillStyle(0x667b8b).fillRect(x + TILE * 8, y + TILE * 3, TILE * 3, TILE * 2);
    g.fillStyle(0x91a8b0).fillRect(x + TILE * 8 + 5, y + TILE * 3 + 5, TILE * 3 - 10, TILE * 2 - 10);
    g.fillStyle(0x202b32).fillRoundedRect(x + TILE * 4, y + TILE * 5, TILE * 4, TILE * 2, 5);
    g.fillStyle(0x5292a6).fillRoundedRect(x + TILE * 4 + 5, y + TILE * 5 + 5, TILE * 4 - 10, TILE * 2 - 10, 4);
    room.add(g);
    this.drawSlateportLabStairs(room, true);
    room.add(this.add.text(x + width / 2, y + TILE * 0.9, 'LABORATÓRIO · SUBSOLO', {
      fontFamily: 'monospace', fontSize: '13px', fontStyle: 'bold', color: '#eaf6ff',
      backgroundColor: '#20333e', padding: { x: 8, y: 5 },
    }).setOrigin(0.5).setDepth(7));
  }

  private addBoxStoreScientist(art: Phaser.GameObjects.GameObject[]) {
    const spot = { x: 12, y: 13 };
    if (!this.textures.exists('slateport-boxstore-scientist')) return;
    const footX = (spot.x + 0.5) * TILE;
    const footY = (spot.y + 1) * TILE;
    const spriteFootY = footY + TILE * 0.1;
    const depth = 4 + spot.y / Math.max(1, this.mapHeight);
    art.push(
      this.add.image(footX, spriteFootY, 'slateport-boxstore-scientist')
        .setOrigin(0.5, 1)
        .setDisplaySize(TILE * 2.1, TILE * 2.15)
        .setDepth(depth),
      this.createNpcNameTag('Cientista', footX, spriteFootY, 2.15, depth),
    );
    this.collisionLayer.putTileAt(1, spot.x, spot.y, false);
  }

  private isBoxStoreScientistTile(x: number, y: number) {
    return this.location === 'slateport' && x === 12 && y === 13;
  }

  private isFacingBoxStoreScientist() {
    const frontX = this.gridX + (this.facingFrame === 2 ? (this.playerSprite.flipX ? 1 : -1) : 0);
    const frontY = this.gridY + (this.facingFrame === 0 ? 1 : this.facingFrame === 1 ? -1 : 0);
    return this.isBoxStoreScientistTile(frontX, frontY);
  }

  private speakWithBoxStoreScientist() {
    this.showMessage(
      'CIENTISTA',
      'Isso aqui atrás de mim é a BoxStore. Lá dentro você pode comprar itens bem raros... Depois dá uma passada lá, menino.'
    );
  }

  private addSlateportBoxStoreTag(art: Phaser.GameObjects.GameObject[]) {
    const x = 10.5 * TILE;
    const feetY = 12 * TILE;
    const depth = 4 + 12 / Math.max(1, this.mapHeight);
    art.push(this.createNpcNameTag('BoxStore', x, feetY, 3.8, depth));
  }

  private addSlateportTmShopTag(art: Phaser.GameObjects.GameObject[]) {
    const x = 4.5 * TILE;
    const feetY = 26 * TILE;
    const depth = 4 + 25 / Math.max(1, this.mapHeight);
    art.push(this.createNpcNameTag('Loja de TMs', x, feetY, 3.5, depth));
  }

  private isFacingFerryNpc() {
    const spot = this.ferryNpcSpot();
    if (!spot) return false;
    const frontX = this.gridX + (this.facingFrame === 2 ? (this.playerSprite.flipX ? 1 : -1) : 0);
    const frontY = this.gridY + (this.facingFrame === 0 ? 1 : this.facingFrame === 1 ? -1 : 0);
    return frontX === spot.manX && frontY === spot.manY;
  }

  private isFacingSlateportHangarDoor() {
    if (this.location !== 'slateport') return false;
    const frontX = this.gridX + (this.facingFrame === 2 ? (this.playerSprite.flipX ? 1 : -1) : 0);
    const frontY = this.gridY + (this.facingFrame === 0 ? 1 : this.facingFrame === 1 ? -1 : 0);
    return frontY === 12 && (frontX === 28 || frontX === 29);
  }

  private isFacingRoute107Conductor() {
    if (this.location !== 'route107') return false;
    const frontX = this.gridX + (this.facingFrame === 2 ? (this.playerSprite.flipX ? 1 : -1) : 0);
    const frontY = this.gridY + (this.facingFrame === 0 ? 1 : this.facingFrame === 1 ? -1 : 0);
    return frontX === 21 && frontY === this.mapHeight - 7;
  }

  private speakWithRoute107Conductor() {
    if (!this.earnedBadges.has('Engrenagem')) {
      this.showMessage('MAQUINISTA', 'Derrote Magnus no Ginásio de Dewford primeiro. Depois, posso levar você para Slateport City.');
      return;
    }
    this.showMessage('MAQUINISTA', 'Muito bem, garoto! Você derrotou Magnus. Se quiser prosseguir, basta pagar ₽ 500 pela passagem.', {
      prompt: 'ESPAÇO · PAGAR ₽ 500 E IR PARA SLATEPORT CITY ›',
      titleColor: '#f2d18a',
      borderColor: 0xf2d18a,
      onConfirm: () => { void this.takeRoute107Train(); },
    });
  }

  private async takeRoute107Train() {
    if (this.changingMap) return;
    if (!this.account && this.money < 500) {
      this.showMessage('PASSAGEM DE TREM', 'Você precisa de ₽ 500 para pagar a passagem.');
      return;
    }
    this.changingMap = true;
    const hud = document.getElementById('game-hud');
    if (hud) hud.inert = true;
    this.stopPlayer();
    try {
      if (this.account) {
        const result = await authApi.payTravelFare(500);
        this.money = result.money;
        this.account = { ...this.account, money: result.money };
        this.loadMoney();
        this.updateAccountControls();
      } else {
        this.money -= 500;
        this.loadMoney();
      }
    } catch (error) {
      this.changingMap = false;
      if (hud) hud.inert = false;
      this.showMessage('VIAGEM NÃO REALIZADA', error instanceof Error ? error.message : 'Não foi possível pagar a passagem.');
      return;
    }
    await this.playTrainTravelLoading('SLATEPORT CITY');
    this.changingMap = false;
    if (hud) hud.inert = false;
    this.changeLocation('slateport', 'south', 16, 40, { x: 28, y: 16 });
  }

  private isFacingKarl() {
    if (this.location !== 'dewford') return false;
    const frontX = this.gridX + (this.facingFrame === 2 ? (this.playerSprite.flipX ? 1 : -1) : 0);
    const frontY = this.gridY + (this.facingFrame === 0 ? 1 : this.facingFrame === 1 ? -1 : 0);
    return frontX === 5 && frontY === 10;
  }

  private speakWithClara() {
    if (this.inventoryItems.some((item) => item.name === 'Nav Dex' && item.quantity > 0)) {
      this.showMessage('CLARA', 'Você ainda tem o Nav Dex que eu te dei. Ele mostra quais Pokémon podem ser encontrados em cada rota.');
      return;
    }
    this.showMessage('CLARA', '*som de choro* Aqui era uma cidade feliz... mas um dia um monstro chegou e instaurou a escuridão.', {
      prompt: 'ESPAÇO · CONTINUAR ›',
      onConfirm: () => this.showMessage('CLARA', '*snif...* Escute, garoto: o que está acontecendo com este mundo ainda é um mistério.', {
        prompt: 'ESPAÇO · CONTINUAR ›',
        onConfirm: () => this.showMessage('CLARA', 'Mas, jovem, eu tenho um presente para você: um Nav Dex. Ele informa quais Pokémon estão disponíveis em cada rota.', {
          prompt: 'ESPAÇO · CONTINUAR ›',
          onConfirm: () => this.showMessage('CLARA', 'Assim como você, minha filha também saiu para uma aventura. Espero que o Nav Dex ajude você pelo caminho.', {
            prompt: 'ESPAÇO · RECEBER NAV DEX ›',
            onConfirm: () => { void this.giveNavDexFromClara(); },
          }),
        }),
      }),
    });
  }

  private async giveNavDexFromClara() {
    try {
      const item: InventoryItem = this.account
        ? await battleApi.receiveNavDex()
        : {
            id: -Date.now(),
            trainer_id: 0,
            name: 'Nav Dex',
            category: 'STATUS',
            effect_value: 0,
            quantity: 1,
            description: 'Aparelho que informa quais Pokémon estão disponíveis em cada rota.',
          };
      const existing = this.inventoryItems.findIndex((entry) => entry.name === item.name);
      if (existing >= 0) this.inventoryItems[existing] = item;
      else this.inventoryItems.push(item);
      this.renderInventoryTab();
      this.showMessage('CLARA · PRESENTE', 'O Nav Dex foi adicionado à aba ITENS da sua mochila.');
    } catch (error) {
      this.showMessage('CLARA', error instanceof Error ? error.message : 'Não consegui entregar o Nav Dex. Tente falar comigo de novo.');
    }
  }

  private speakWithCarlos() {
    const alreadyHasExpShare = this.inventoryItems.some((item) => item.name === 'Exp. Share' && item.quantity > 0)
      || this.playerTeam.some((pokemon) => pokemon.held_item?.toLowerCase() === 'exp. share');
    if (alreadyHasExpShare) {
      this.showMessage('CARLOS · JARDINEIRO', 'Hahahahaha! Celebi realizou meu desejo! Já te dei um Exp Share: entregue-o a um Pokémon para ele também receber parte da experiência das batalhas.');
      return;
    }
    this.showMessage('CARLOS · JARDINEIRO', 'Hahahahahaha! Celebi realizou meu desejo! Hahahah, a cidade virou uma floresta para eu cuidar!', {
      prompt: 'ESPAÇO · CONTINUAR ›',
      onConfirm: () => this.showMessage('CARLOS · JARDINEIRO', 'Ei, garoto, comprei umas coisas no Poké Mart, mas vieram brindes. Pegue este para você; talvez use alguma hora.', {
        prompt: 'ESPAÇO · CONTINUAR ›',
        onConfirm: () => this.showMessage('CARLOS · JARDINEIRO', 'É um Exp Share. Se você entregar para um Pokémon, ele também receberá parte da experiência que seu time ganhar nas batalhas.', {
          prompt: 'ESPAÇO · RECEBER EXP SHARE ›',
          onConfirm: () => { void this.giveExpShareFromCarlos(); },
        }),
      }),
    });
  }

  private async giveExpShareFromCarlos() {
    try {
      const item: InventoryItem = this.account
        ? await battleApi.receiveExpShare()
        : {
            id: -Date.now(),
            trainer_id: 0,
            name: 'Exp. Share',
            category: 'STATUS',
            effect_value: 0,
            quantity: 1,
            description: 'Quando segurado por um Pokémon, ele recebe metade da experiência ganha pelo Pokémon que participou da batalha.',
          };
      const existing = this.inventoryItems.findIndex((entry) => entry.name === item.name);
      if (existing >= 0) this.inventoryItems[existing] = item;
      else this.inventoryItems.push(item);
      this.renderInventoryTab();
      this.showMessage('CARLOS · BRINDE', 'O Exp Share foi adicionado à aba ITENS da sua mochila. Entregue-o a um Pokémon para compartilhar experiência.');
    } catch (error) {
      this.showMessage('CARLOS · JARDINEIRO', error instanceof Error ? error.message : 'Não consegui entregar o Exp Share. Tente falar comigo de novo.');
    }
  }

  private async speakWithKarl() {
    const hasMask = this.inventoryItems.some((item) => item.name === 'Máscara de Poluição' && item.quantity > 0);
    if (hasMask) {
      this.showMessage('KARL', 'Opa, você já está com sua máscara. Use-a sempre que andar por Dewford!');
      return;
    }
    this.showMessage('KARL', 'O que você está fazendo aqui sem máscara?! Dewford antes era uma cidade praiana, mas, graças a Registeel, a cidade inteira ficou feita de aço e poluição. Ande, tome esta máscara. Você e seus Pokémon vão ficar fracos se ficarem expostos a isso!', {
      onConfirm: () => {
        void battleApi.receivePollutionMask().then((item) => {
          const existing = this.inventoryItems.findIndex((entry) => entry.name === item.name);
          if (existing >= 0) this.inventoryItems[existing] = item;
          else this.inventoryItems.push(item);
          this.showMessage('KARL', 'Pronto! A Máscara de Poluição foi adicionada à sua mochila.');
          this.renderInventoryTab();
        }).catch((error) => this.showMessage('KARL', error instanceof Error ? error.message : 'Não consegui entregar a máscara. Tente falar comigo de novo.'));
      },
    });
  }

  private speakWithFerryPilot() {
    if (this.location === 'route116' && !this.earnedBadges.has('Flora')) {
      this.showMessage('VELHO DO HELICÓPTERO', 'Meu filho é o Líder Lee, no Ginásio de Rustboro. Vença-o primeiro e depois eu levo você para Dewford Town.');
      return;
    }
    const outbound = this.location === 'route116';
    const destination: LocationId = outbound ? 'dewford' : 'rustboro';
    const destinationName = LOCATIONS[destination].title;
    const destinationArrival = destination === 'dewford'
      ? { x: 1, y: 12 }
      : { x: 35, y: 30 };
    this.showMessage(
      'VELHO DO HELICÓPTERO',
      outbound
        ? 'Olá, jovem! Você conseguiu derrotar meu filho? Muito bem! Se quiser prosseguir, por ₽ 350 eu levo você para Dewford Town.'
        : 'Olá, jovem! Quer voltar para Rustboro? Por ₽ 350, eu levo você de volta no helicóptero.',
      {
        prompt: `ESPAÇO · PAGAR ₽ 350 E IR PARA ${destinationName.toUpperCase()} ›`,
        titleColor: '#f2d18a',
        borderColor: 0xf2d18a,
        onConfirm: () => { void this.takeFerry(destination, destinationArrival.x, destinationArrival.y); },
      },
    );
  }

  private openSlateportFlightMenu() {
    const destinations: Array<{ location: LocationId; x: number; y: number }> = [
      { location: 'petalburg', x: 1, y: 12 },
      { location: 'rustboro', x: 35, y: 30 },
      { location: 'dewford', x: 1, y: 12 },
    ];
    this.showMessage('HANGAR DE SLATEPORT', 'Cada voo custa ₽ 350. Clique na cidade desejada ou use ←/→ e Espaço.', {
      choices: destinations.map(({ location, x, y }) => ({
        label: LOCATIONS[location].title.toUpperCase(),
        onSelect: () => { void this.takeFerry(location, x, y); },
      })),
      titleColor: '#f2d18a',
      borderColor: 0xf2d18a,
    });
  }

  private async takeFerry(destination: LocationId, arrivalX: number, arrivalY: number) {
    if (this.changingMap) return;
    if (!this.account && this.money < 350) {
      this.showMessage('VIAGEM DE HELICÓPTERO', 'Você precisa de ₽ 350 para pagar a viagem.');
      return;
    }
    this.changingMap = true;
    const hud = document.getElementById('game-hud');
    if (hud) hud.inert = true;
    this.stopPlayer();
    try {
      if (this.account) {
        const result = await authApi.payTravelFare();
        this.money = result.money;
        this.account = { ...this.account, money: result.money };
        this.loadMoney();
        this.updateAccountControls();
      } else {
        this.money -= 350;
        this.loadMoney();
      }
    } catch (error) {
      this.changingMap = false;
      if (hud) hud.inert = false;
      this.showMessage('VIAGEM NÃO REALIZADA', error instanceof Error ? error.message : 'Não foi possível pagar a viagem.');
      return;
    }

    const destinationLabel = LOCATIONS[destination].title.toUpperCase();
    await this.playFerryLoading(destinationLabel);
    this.changingMap = false;
    if (hud) hud.inert = false;
    this.changeLocation(destination, 'west', arrivalY, 1, { x: arrivalX, y: arrivalY });
  }

  private playTrainTravelLoading(destination: string) {
    const overlay = document.createElement('section');
    overlay.className = 'train-travel';
    overlay.setAttribute('role', 'status');
    overlay.setAttribute('aria-live', 'polite');
    overlay.innerHTML = `
      <canvas class="train-travel__canvas" aria-hidden="true"></canvas>
      <div class="train-travel__train-wrap" aria-hidden="true">
        <img class="train-travel__train" src="/assets/overworld/route107-train.png" alt="" />
      </div>
      <div class="train-travel__bar train-travel__top">
        <small>PRÓXIMA PARADA</small><strong></strong>
      </div>
      <div class="train-travel__bar train-travel__bottom">
        <div class="train-travel__meter"><span></span></div>
        <div class="train-travel__status"><span>O trem está saindo da estação...</span><b>0%</b></div>
      </div>
      <div class="train-travel__fade" aria-hidden="true"></div>
    `;
    const heading = overlay.querySelector<HTMLElement>('.train-travel__top strong')!;
    heading.textContent = destination;
    document.body.append(overlay);

    const canvas = overlay.querySelector<HTMLCanvasElement>('.train-travel__canvas')!;
    canvas.width = 320;
    canvas.height = 180;
    const context = canvas.getContext('2d');
    const fill = overlay.querySelector<HTMLElement>('.train-travel__meter span')!;
    const percent = overlay.querySelector<HTMLElement>('.train-travel__status b')!;
    const status = overlay.querySelector<HTMLElement>('.train-travel__status span')!;
    const train = overlay.querySelector<HTMLElement>('.train-travel__train-wrap')!;
    void overlay.offsetWidth;
    overlay.classList.add('train-travel--run');

    const start = performance.now();
    const duration = 6000;
    let last = start;
    let scroll = 0;
    let speed = 0;
    let departed = false;
    const hash = (n: number) => {
      const value = Math.sin(n * 127.1) * 43758.5453;
      return value - Math.floor(value);
    };
    const ridge = (x: number, seed: number) => Math.sin(x * 0.021 + seed) * 0.5
      + Math.sin(x * 0.047 + seed * 2.3) * 0.3 + Math.sin(x * 0.11 + seed * 0.7) * 0.2;
    const mix = (from: number[], to: number[], amount: number) => from.map((value, index) => value + (to[index] - value) * amount);
    const rgb = (values: number[]) => `rgb(${values.map(Math.round).join(',')})`;

    const draw = (progress: number, seconds: number) => {
      if (!context) return;
      const sky = mix([38, 45, 86], [102, 177, 222], progress);
      const horizon = mix([244, 151, 113], [221, 238, 231], progress);
      const gradient = context.createLinearGradient(0, 0, 0, 125);
      gradient.addColorStop(0, rgb(sky));
      gradient.addColorStop(1, rgb(horizon));
      context.fillStyle = gradient;
      context.fillRect(0, 0, 320, 180);

      if (progress < 0.45) {
        for (let i = 0; i < 32; i++) {
          context.fillStyle = `rgba(255,245,210,${0.7 - progress})`;
          context.fillRect(hash(i) * 320 | 0, hash(i + 80) * 82 | 0, 1, 1);
        }
      }
      const sunX = 259 - progress * 24;
      context.fillStyle = '#ffe1a1';
      context.beginPath();
      context.arc(sunX, 49, 9, 0, Math.PI * 2);
      context.fill();

      const drawLand = (parallax: number, base: number, amplitude: number, color: string, topColor: string, seed: number, trees = false) => {
        for (let x = 0; x < 320; x++) {
          const worldX = x + scroll * parallax;
          const y = base - (ridge(worldX, seed) * 0.5 + 0.5) * amplitude;
          context.fillStyle = color;
          context.fillRect(x, y, 1, 180 - y);
          context.fillStyle = topColor;
          context.fillRect(x, y, 1, 2);
          if (trees) {
            const tree = Math.floor(worldX / 8);
            const distance = worldX - (tree * 8 + 4);
            if (hash(tree + seed) > 0.38 && Math.abs(distance) < 3) {
              const height = (5 + hash(tree * 2) * 9) * (1 - Math.abs(distance) / 3.4) | 0;
              context.fillStyle = '#28543e';
              context.fillRect(x, y - height, 1, height);
            }
          }
        }
      };
      drawLand(0.12, 111, 28, '#536f82', '#8093a0', 1);
      drawLand(0.34, 132, 24, '#427a55', '#72a967', 5, true);
      drawLand(0.82, 150, 20, '#28563b', '#4f8a4b', 9, true);

      // Track sleepers slide faster than the distant hills to sell the train's speed.
      context.fillStyle = '#403d48';
      context.fillRect(0, 150, 320, 30);
      context.fillStyle = '#9a8e9b';
      context.fillRect(0, 151, 320, 3);
      context.fillStyle = '#66616e';
      context.fillRect(0, 160, 320, 4);
      context.fillRect(0, 174, 320, 4);
      context.fillStyle = '#282832';
      for (let x = -16; x < 336; x += 18) {
        const sleeperX = ((x - scroll * 2.8) % 18 + 18) % 18;
        context.fillRect(sleeperX, 155, 8, 20);
      }

      // Fast light streaks and small dust pixels make the moving landscape read clearly.
      context.fillStyle = 'rgba(255,232,170,.75)';
      for (let i = 0; i < 8; i++) {
        const x = ((hash(i + 30) * 360 - scroll * (1.5 + hash(i) * 0.8)) % 360 + 360) % 360;
        context.fillRect(x | 0, 70 + hash(i + 20) * 67 | 0, 20 + hash(i) * 24 | 0, 1);
      }
      context.fillStyle = 'rgba(255,255,255,.24)';
      for (let i = 0; i < 7; i++) {
        const x = ((hash(i + 90) * 320 - scroll * 3.2) % 320 + 320) % 320;
        context.fillRect(x | 0, 115 + hash(i + 20) * 28 | 0, 12, 1);
      }
      void seconds;
    };

    return new Promise<void>((resolve) => {
      const finish = () => {
        overlay.remove();
        resolve();
      };
      const tick = (now: number) => {
        if (!overlay.isConnected) { resolve(); return; }
        const delta = Math.min(0.05, (now - last) / 1000 || 0);
        const elapsed = now - start;
        const progress = Math.min(1, elapsed / duration);
        last = now;
        speed += ((progress > 0.78 ? 430 : 115) - speed) * Math.min(1, delta * 1.8);
        scroll += speed * delta;
        draw(progress, elapsed / 1000);
        fill.style.width = `${Math.floor(progress * 100)}%`;
        percent.textContent = `${Math.floor(progress * 100)}%`;
        status.textContent = progress < 0.2
          ? 'O trem está saindo da estação...'
          : progress < 0.78 ? 'Viajando pelos trilhos de Hoenn...'
            : `Chegando a ${destination}...`;
        if (progress > 0.78 && !departed) {
          departed = true;
          train.classList.add('train-travel__train-wrap--depart');
        }
        if (progress < 1) {
          requestAnimationFrame(tick);
          return;
        }
        overlay.classList.add('train-travel--arriving');
        window.setTimeout(finish, 500);
      };
      requestAnimationFrame(tick);
    });
  }

  private playFerryLoading(destination: string) {
    const overlay = document.createElement('section');
    overlay.className = 'ferry-flight';
    overlay.setAttribute('role', 'status');
    overlay.setAttribute('aria-live', 'polite');
    overlay.innerHTML = `
      <canvas class="ferry-flight__canvas" aria-hidden="true"></canvas>
      <div class="ferry-flight__heli" aria-hidden="true"><div class="ferry-flight__fly">
        <img src="/assets/overworld/helicopter-side.png" alt="" />
        <i class="ferry-flight__rotor"></i><i class="ferry-flight__tail"></i>
      </div></div>
      <div class="ferry-flight__bar ferry-flight__top"><small>VOANDO PARA</small><strong>${destination}</strong></div>
      <button class="ferry-flight__sound" type="button" aria-pressed="false">Som: ligado</button>
      <div class="ferry-flight__bar ferry-flight__bottom">
        <div class="ferry-flight__meter"><span></span></div>
        <div class="ferry-flight__status"><span>Dica: salve o jogo antes de viajar.</span><b>0%</b></div>
      </div>
      <div class="ferry-flight__fade"></div>
    `;
    document.body.append(overlay);
    const canvas = overlay.querySelector<HTMLCanvasElement>('.ferry-flight__canvas')!;
    canvas.width = 320;
    canvas.height = 180;
    const ctx = canvas.getContext('2d');
    const fill = overlay.querySelector<HTMLElement>('.ferry-flight__meter span')!;
    const percent = overlay.querySelector<HTMLElement>('.ferry-flight__status b')!;
    const tip = overlay.querySelector<HTMLElement>('.ferry-flight__status span')!;
    const heli = overlay.querySelector<HTMLElement>('.ferry-flight__heli')!;
    heli.classList.add('ferry-flight__heli--takeoff');
    void overlay.offsetWidth;
    overlay.classList.add('ferry-flight--run');
    const tips = [
      'Dica: salve o jogo antes de viajar.',
      'Dica: Pokémon de tipos diferentes cobrem fraquezas.',
      'Dica: visite o Centro Pokémon para curar a equipe.',
      'Dica: converse com todos os treinadores da rota.',
    ];
    const rotor = this.startFerryRotorSound();
    const soundButton = overlay.querySelector<HTMLButtonElement>('.ferry-flight__sound')!;
    soundButton.addEventListener('click', () => {
      const muted = rotor.toggle();
      soundButton.textContent = muted ? 'Som: mudo' : 'Som: ligado';
      soundButton.setAttribute('aria-pressed', String(muted));
    });
    return new Promise<void>((resolve) => {
      const start = performance.now();
      const duration = 7000;
      let scroll = 0;
      let speed = 0;
      let last = start;
      let lastTip = -1;
      const hash = (n: number) => { const value = Math.sin(n * 127.1) * 43758.5453; return value - Math.floor(value); };
      const ridge = (x: number, seed: number) => Math.sin(x * 0.021 + seed) * 0.5 + Math.sin(x * 0.047 + seed * 2.3) * 0.3 + Math.sin(x * 0.11 + seed * 0.7) * 0.2;
      const layer = (parallax: number, base: number, amplitude: number, color: string, highlight: string, seed: number, trees = false) => {
        if (!ctx) return;
        for (let x = 0; x < 320; x++) {
          const worldX = x + scroll * parallax;
          const height = base - (ridge(worldX, seed) * 0.5 + 0.5) * amplitude;
          ctx.fillStyle = color;
          ctx.fillRect(x, height, 1, 180 - height);
          ctx.fillStyle = highlight;
          ctx.fillRect(x, height, 1, 2);
          if (trees) {
            const tree = Math.floor(worldX / 6);
            const distance = worldX - (tree * 6 + 3);
            if (hash(tree + seed) > 0.45 && Math.abs(distance) < 3) {
              const treeHeight = (4 + hash(tree) * 5) * (1 - Math.abs(distance) / 3.4) | 0;
              ctx.fillStyle = '#1f5530';
              ctx.fillRect(x, height - treeHeight, 1, treeHeight);
            }
          }
        }
      };
      const draw = (progress: number, seconds: number) => {
        if (!ctx) return;
        const fromTop = [43, 45, 94];
        const fromBottom = [255, 158, 122];
        const toTop = [59, 143, 224];
        const toBottom = [196, 236, 255];
        const mix = (a: number[], b: number[], amount: number) => a.map((value, index) => value + (b[index] - value) * amount);
        const rgb = (values: number[]) => `rgb(${values.map(Math.round).join(',')})`;
        const skyTop = mix(fromTop, toTop, progress);
        const skyBottom = mix(fromBottom, toBottom, progress);
        const gradient = ctx.createLinearGradient(0, 0, 0, 180);
        gradient.addColorStop(0, rgb(skyTop));
        gradient.addColorStop(1, rgb(skyBottom));
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, 320, 180);
        const luminosity = (skyTop[0] + skyTop[1] + skyTop[2]) / 3;
        if (luminosity < 90) {
          for (let i = 0; i < 45; i++) {
            ctx.fillStyle = `rgba(255,255,255,${(90 - luminosity) / 90 * (Math.sin(seconds * 3 + i) > 0 ? 1 : 0.5)})`;
            ctx.fillRect(hash(i) * 320 | 0, hash(i + 50) * 90 | 0, 1, 1);
          }
        }
        const sunX = 250;
        const sunY = 62 - progress * 8;
        ctx.fillStyle = luminosity < 60 ? '#e8eefc' : '#fff3b0';
        for (let dy = -7; dy <= 7; dy++) {
          const width = Math.sqrt(49 - dy * dy) | 0;
          ctx.fillRect(sunX - width, sunY + dy, width * 2, 1);
        }
        layer(0.12, 122, 36, '#526d80', '#738da0', 1);
        ctx.fillStyle = 'rgba(245,248,255,.6)';
        for (let i = 0; i < 9; i++) {
          const span = 512;
          const x = (((hash(i + 3) * span - scroll * (0.1 + hash(i) * 0.2)) % span) + span) % span - 40;
          const y = 14 + hash(i + 7) * 70;
          const width = 26 + hash(i + 11) * 30;
          ctx.fillRect(x | 0, y | 0, width | 0, 5);
          ctx.fillRect(x + 6 | 0, y - 3 | 0, width * 0.55 | 0, 4);
          ctx.fillRect(x + width * 0.3 | 0, y + 5 | 0, width * 0.5 | 0, 2);
        }
        layer(0.35, 142, 30, '#3f8a4a', '#6bbf5a', 5, true);
        layer(0.9, 162, 22, '#2c6b3a', '#4f9c4f', 9, true);
        ctx.fillStyle = 'rgba(255,255,255,.22)';
        for (let i = 0; i < 7; i++) {
          const x = (((hash(i + 30) * 320 - scroll * 3) % 320) + 320) % 320;
          ctx.fillRect(x | 0, 18 + hash(i + 20) * 110 | 0, 24 + hash(i) * 34 | 0, 1);
        }
      };
      const tick = (now: number) => {
        const progress = Math.min(1, (now - start) / duration);
        const delta = Math.min(0.05, (now - last) / 1000 || 0);
        const elapsed = (now - start) / 1000;
        last = now;
        speed += (140 - speed) * Math.min(1, delta * 1.8);
        scroll += speed * delta;
        draw(progress, elapsed);
        fill.style.width = `${Math.floor(progress * 100)}%`;
        percent.textContent = `${Math.floor(progress * 100)}%`;
        const tipIndex = Math.floor(elapsed / 2.4) % tips.length;
        if (tipIndex !== lastTip) {
          lastTip = tipIndex;
          tip.style.opacity = '0';
          window.setTimeout(() => {
            if (overlay.isConnected) {
              tip.textContent = tips[tipIndex];
              tip.style.opacity = '0.8';
            }
          }, 300);
        }
        if (progress < 1) requestAnimationFrame(tick);
        else {
          heli.classList.remove('ferry-flight__heli--takeoff');
          heli.classList.add('ferry-flight__heli--leave');
          window.setTimeout(() => overlay.querySelector('.ferry-flight__fade')?.classList.add('ferry-flight__fade--in'), 700);
          overlay.classList.add('ferry-flight--landing');
          window.setTimeout(() => {
            overlay.remove();
            void rotor.close();
            resolve();
          }, 450);
        }
      };
      requestAnimationFrame(tick);
    });
  }

  private startFerryRotorSound() {
    let context: AudioContext | undefined;
    let master: GainNode | undefined;
    let nodes: AudioScheduledSourceNode[] = [];
    let muted = false;
    try {
      context = new AudioContext();
      void context.resume().catch(() => undefined);
      master = context.createGain();
      master.gain.value = 0;
      master.gain.linearRampToValueAtTime(0.5, context.currentTime + 1);
      master.connect(context.destination);
      const noise = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
      const samples = noise.getChannelData(0);
      for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
      const rotorNoise = context.createBufferSource();
      const rotorFilter = context.createBiquadFilter();
      const rotorAmp = context.createGain();
      const rotorLfo = context.createOscillator();
      const rotorLfoGain = context.createGain();
      rotorNoise.buffer = noise;
      rotorNoise.loop = true;
      rotorFilter.type = 'bandpass';
      rotorFilter.frequency.value = 520;
      rotorFilter.Q.value = 0.9;
      rotorAmp.gain.value = 0.35;
      rotorLfo.type = 'sawtooth';
      rotorLfo.frequency.value = 11;
      rotorLfoGain.gain.value = 0.3;
      rotorLfo.connect(rotorLfoGain).connect(rotorAmp.gain);
      rotorNoise.connect(rotorFilter).connect(rotorAmp).connect(master);
      const lowRotor = context.createOscillator();
      const lowGain = context.createGain();
      lowRotor.type = 'triangle';
      lowRotor.frequency.value = 52;
      lowGain.gain.value = 0.14;
      lowRotor.connect(lowGain).connect(master);
      const wind = context.createBufferSource();
      const windFilter = context.createBiquadFilter();
      const windGain = context.createGain();
      wind.buffer = noise;
      wind.loop = true;
      windFilter.type = 'highpass';
      windFilter.frequency.value = 1500;
      windGain.gain.value = 0.04;
      wind.connect(windFilter).connect(windGain).connect(master);
      nodes = [rotorNoise, rotorLfo, lowRotor, wind];
      nodes.forEach((node) => node.start());
    } catch {
      context = undefined;
      master = undefined;
    }
    return {
      toggle: () => {
        muted = !muted;
        if (context?.state === 'suspended' && !muted) void context.resume().catch(() => undefined);
        if (master && context) master.gain.setTargetAtTime(muted ? 0 : 0.5, context.currentTime, 0.04);
        return muted;
      },
      close: async () => {
        if (!context || context.state === 'closed') return;
        const activeContext = context;
        const activeNodes = nodes;
        master?.gain.setTargetAtTime(0, activeContext.currentTime, 0.25);
        await new Promise<void>((done) => window.setTimeout(done, 350));
        activeNodes.forEach((node) => { try { node.stop(); } catch { /* already stopped */ } });
        await activeContext.close();
      },
    };
  }

  private addForestTrailBridge(art: Phaser.GameObjects.GameObject[]) {
    // Pixel-art wooden footbridge, aligned with the walkable center row.
    const bridge = this.add.graphics({ x: 11 * TILE, y: 29 * TILE });
    bridge.setScale(MAP_SCALE).setDepth(2.8);
    const length = 9 * SOURCE_TILE;
    bridge.fillStyle(0x254c51, 0.65).fillRect(0, 5, length, 42);
    bridge.fillStyle(0x513323).fillRect(0, 9, length, 32);
    for (let x = 0; x < length; x += 8) {
      bridge.fillStyle((x / 8) % 2 ? 0xb77d43 : 0xc48d51).fillRect(x + 1, 10, 7, 28);
      bridge.fillStyle(0xe0aa69).fillRect(x + 2, 12, 1, 22);
      bridge.fillStyle(0x79502e).fillRect(x + 5, 17, 2, 1);
      bridge.fillStyle(0x573923).fillRect(x + 3, 13, 2, 2);
      bridge.fillRect(x + 3, 34, 2, 2);
    }
    for (const y of [3, 39]) {
      bridge.fillStyle(0x513323).fillRect(0, y, length, 5);
      bridge.fillStyle(0xb87b3f).fillRect(0, y, length, 3);
      bridge.fillStyle(0xe3ab65).fillRect(0, y, length, 1);
      for (let x = 2; x < length - 2; x += 24) {
        bridge.fillStyle(0x583721).fillRect(x, y - 2, 5, 9);
        bridge.fillStyle(0xc38a49).fillRect(x + 1, y - 2, 3, 6);
      }
    }
    art.push(bridge);
  }

  private addDestroyedRoute110Bridge(art: Phaser.GameObjects.GameObject[]) {
    // A collapsed section of the cycling bridge, across its full width.
    const left = 10;
    const top = 40;
    for (let y = top; y <= 43; y++) {
      for (let x = left; x <= 14; x++) {
        for (const group of ['3', '4', '5']) {
          for (const layer of this.mapLayersByGroup[group] ?? []) layer.removeTileAt(x, y, true, false);
        }
        this.collisionLayer.putTileAt(1, x, y, false);
      }
    }
    const key = 'route110-collapsed-bridge';
    if (!this.textures.exists(key)) {
      const g = this.make.graphics({ x: 0, y: 0 });
      g.fillStyle(0x287eaa).fillRect(0, 0, 80, 64);
      for (let y = 4; y < 64; y += 8) {
        for (let x = (y % 3) * 3; x < 76; x += 15) {
          g.fillStyle(0x409abd).fillRect(x, y, 7, 2);
          g.fillStyle(0x63b1c7).fillRect(x + 2, y, 3, 1);
        }
      }
      const edge = [0, 5, 3, 8, 4, 10, 6, 3, 8, 5, 9, 2, 0];
      for (let x = 0; x < 80; x += 4) {
        const a = edge[(x / 4) % edge.length];
        const b = edge[(x / 4 + 5) % edge.length];
        g.fillStyle(0x39495a).fillRect(x, 0, 4, a + 4);
        g.fillStyle(0x8997a3).fillRect(x, 0, 4, a + 1);
        g.fillStyle(0xb2bec4).fillRect(x, 0, 4, 2);
        g.fillStyle(0x39495a).fillRect(x, 60 - b, 4, b + 4);
        g.fillStyle(0x8997a3).fillRect(x, 63 - b, 4, b + 1);
      }
      for (const [x, y] of [[14, 22], [35, 39], [58, 24], [70, 44]]) {
        g.fillStyle(0x445567).fillRect(x, y, 5, 4);
        g.fillStyle(0x9daab0).fillRect(x, y, 4, 2);
      }
      g.generateTexture(key, 80, 64);
      g.destroy();
    }
    art.push(this.add.image(left * TILE, top * TILE, key).setOrigin(0)
      .setDisplaySize(5 * TILE, 4 * TILE).setDepth(3.9));
  }

  private addOvergrownVines(art: Phaser.GameObjects.GameObject[]) {
    if (!this.textures.exists('vines-sheet')) return;

    const crops = {
      vert: { x: 10, y: 0, w: 260, h: 1024 },
      vertFlower: { x: 300, y: 0, w: 220, h: 1024 },
      horiz: { x: 1005, y: 15, w: 525, h: 200 },
      hanging: { x: 825, y: 220, w: 705, h: 330 },
      arch: { x: 500, y: 460, w: 620, h: 560 },
      patch: { x: 1155, y: 555, w: 365, h: 295 },
      bush: { x: 1135, y: 870, w: 190, h: 145 },
      flower: { x: 1340, y: 870, w: 185, h: 145 },
    } as const;

    const place = (
      kind: keyof typeof crops,
      gx: number,
      gy: number,
      wTiles: number,
      hTiles: number,
      depth: number,
      alpha = 0.94,
      flipX = false
    ) => {
      const c = crops[kind];
      const img = this.add.image(gx * TILE, gy * TILE, 'vines-sheet')
        .setCrop(c.x, c.y, c.w, c.h)
        .setOrigin(0.5, 0.5)
        .setDisplaySize(wTiles * TILE, hTiles * TILE)
        .setDepth(depth)
        .setAlpha(alpha)
        .setFlipX(flipX);
      art.push(img);
    };

    // Vegetação e vinhas tomando conta da ponte de madeira.
    const bridgeSpots: Array<[keyof typeof crops, number, number, number, number, number]> = [
      ['patch', 25.0, 10.2, 1.8, 1.5, 2.6],
      ['flower', 24.4, 11.8, 1.1, 0.9, 2.6],
      ['bush', 25.6, 13.4, 1.2, 0.9, 2.6],
      ['horiz', 25.0, 12.2, 2.2, 0.9, 2.65],
      ['patch', 27.5, 16.0, 2.0, 1.6, 2.6],
      ['bush', 29.4, 15.6, 1.2, 0.9, 2.6],
      ['flower', 26.0, 16.3, 1.1, 0.9, 2.6],
      ['horiz', 28.0, 16.1, 2.4, 0.9, 2.65],
      ['patch', 31.0, 18.2, 1.8, 1.5, 2.6],
      ['flower', 30.5, 19.8, 1.1, 0.9, 2.6],
      ['bush', 31.5, 20.8, 1.2, 0.9, 2.6],
      ['hanging', 25.0, 9.4, 2.6, 1.5, 6.2],
      ['hanging', 31.0, 17.4, 2.4, 1.4, 6.2],
      ['arch', 25.0, 14.8, 2.8, 2.5, 6.2],
    ];
    for (const [kind, gx, gy, w, h, d] of bridgeSpots) {
      place(kind, gx, gy, w, h, d);
    }
  }

  private addRustboroOvergrowth(
    tilemap: Phaser.Tilemaps.Tilemap,
    tileset: Phaser.Tilemaps.Tileset,
    art: Phaser.GameObjects.GameObject[]
  ) {
    const ground = tilemap.createBlankLayer('rustboro-overgrowth-ground', tileset, 0, 0);
    if (!ground) return;
    ground.setScale(MAP_SCALE).setDepth(2.5);
    this.mapLayers.push(ground);

    // Expose the organic world ground beneath the paving and restore dense city vegetation.
    const tallGrassCells = new Set<string>();
    const grassPatches: Array<[number, number, number, number]> = [
      [7, 8, 4, 3], [14, 9, 3, 4], [23, 8, 4, 3], [31, 10, 4, 3],
      [8, 15, 3, 4], [16, 17, 4, 3], [25, 16, 4, 4], [33, 19, 3, 3],
      [6, 23, 4, 3], [13, 25, 3, 4], [22, 23, 4, 3], [30, 26, 4, 3],
      [8, 32, 4, 3], [17, 33, 3, 4], [25, 32, 4, 3], [33, 35, 3, 4],
      [7, 41, 4, 3], [15, 42, 4, 3], [24, 40, 3, 4], [31, 44, 4, 3],
      [9, 50, 4, 3], [19, 50, 3, 4], [27, 51, 4, 3], [34, 52, 3, 3],
      [11, 11, 4, 4], [19, 12, 4, 3], [27, 12, 4, 3], [5, 17, 4, 4],
      [21, 18, 4, 4], [31, 23, 4, 3], [9, 22, 4, 3], [18, 27, 4, 3],
      [26, 29, 4, 3], [5, 29, 4, 3], [11, 36, 4, 4], [21, 37, 4, 4],
      [29, 39, 4, 3], [6, 45, 4, 4], [17, 46, 4, 3], [24, 45, 4, 3],
      [34, 47, 3, 3], [12, 54, 4, 3], [24, 55, 4, 3],
    ];
    for (const [left, top, width, height] of grassPatches) {
      for (let y = top; y < top + height; y++) {
        for (let x = left; x < left + width; x++) {
          if (this.collisionLayer.getTileAt(x, y)?.index) continue;
          const variation = (x * 17 + y * 31 + x * y * 3) % 9;
          ground.putTileAt(variation === 0 ? 659 : 95, x, y, false);
          tallGrassCells.add(`${x},${y}`);
        }
      }
    }
    // Fill extra open floor between the larger patches so the greenery reaches every district.
    for (let y = 6; y < this.mapHeight - 2; y++) {
      for (let x = 2; x < this.mapWidth - 2; x++) {
        if (this.collisionLayer.getTileAt(x, y)?.index || ground.getTileAt(x, y)?.index) continue;
        if (!(this.mapLayersByGroup['2'] ?? []).some((layer) => layer.getTileAt(x, y)?.index)) continue;
        if (['3', '4'].some((group) => (this.mapLayersByGroup[group] ?? [])
          .some((layer) => Boolean(layer.getTileAt(x, y)?.index)))) continue;
        const density = (x * 29 + y * 43 + x * y * 7) % 100;
        if (density < 75) {
          ground.putTileAt(density % 9 === 0 ? 659 : 95, x, y, false);
          tallGrassCells.add(`${x},${y}`);
        }
      }
    }

    // Remove walkable paving so the richer organic world ground below becomes visible.
    const concreteTiles = new Set([2616, 2617, 2618]);
    for (let y = 0; y < this.mapHeight; y++) {
      for (let x = 0; x < this.mapWidth; x++) {
        if (this.collisionLayer.getTileAt(x, y)?.index) continue;
        if (['3', '4'].some((group) => (this.mapLayersByGroup[group] ?? [])
          .some((layer) => Boolean(layer.getTileAt(x, y)?.index)))) continue;
        const surfaceTiles = (this.mapLayersByGroup['2'] ?? []).map((layer) => layer.getTileAt(x, y)?.index ?? 0);
        if (!surfaceTiles.some((index) => concreteTiles.has(index))) continue;
        for (const layer of this.mapLayersByGroup['2'] ?? []) {
          if (concreteTiles.has(layer.getTileAt(x, y)?.index ?? 0)) {
            layer.removeTileAt(x, y, true, false);
          }
        }
      }
    }

    const tallGrassTextureKey = 'ow-rustboro-city-tall-grass';
    if (!this.textures.exists(tallGrassTextureKey)) {
      const texture = this.textures.createCanvas(
        tallGrassTextureKey, this.mapWidth * SOURCE_TILE, this.mapHeight * SOURCE_TILE,
      );
      if (texture) {
        const context = texture.getContext();
        for (const cell of tallGrassCells) {
          const [x, y] = cell.split(',').map(Number);
          drawOrganicTallGrassCell(context, x, y, 104);
        }
        texture.refresh();
      }
    }
    if (this.textures.exists(tallGrassTextureKey)) {
      art.push(this.add.image(0, 0, tallGrassTextureKey)
        .setOrigin(0, 0)
        .setScale(MAP_SCALE)
        .setDepth(2.6));
    }

    // Only plant trees in open 2x2 footprints, away from buildings and existing objects.
    const treeCandidates: Array<{ x: number; y: number; rank: number }> = [];
    for (let y = 6; y < this.mapHeight - 2; y++) {
      for (let x = 2; x < this.mapWidth - 2; x++) {
        // Reserve the sprite's transparent margins too, so added trees cannot cover its sign or roof.
        const overlapsGymSprite = x <= 17 && x + 1 >= 5 && y <= 15 && y + 1 >= 6;
        // Large tree canopies extend well past their 2x2 trunk tiles. Reserve
        // the full roof and a small margin so trees and props stay behind and
        // to the sides of both replacement building sprites.
        const overlapsPokemonCenterSprite = x <= 21 && x + 1 >= 12 && y <= 42 && y + 1 >= 31;
        const overlapsPokemartSprite = x <= 21 && x + 1 >= 12 && y <= 48 && y + 1 >= 39;
        if (overlapsGymSprite || overlapsPokemonCenterSprite || overlapsPokemartSprite) continue;
        let occupied = false;
        for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
          if (this.collisionLayer.getTileAt(x + dx, y + dy)?.index) occupied = true;
          if ((this.mapLayersByGroup['2'] ?? []).some((layer) =>
            RUSTBORO_WALKABLE_PATH_TILE_GIDS.has(layer.getTileAt(x + dx, y + dy)?.index ?? 0))) occupied = true;
          if (['3', '4'].some((group) => (this.mapLayersByGroup[group] ?? [])
            .some((layer) => Boolean(layer.getTileAt(x + dx, y + dy)?.index)))) occupied = true;
        }
        if (!occupied) treeCandidates.push({ x, y, rank: (x * 37 + y * 61 + x * y * 13) % 101 });
      }
    }
    treeCandidates.sort((a, b) => a.rank - b.rank || a.y - b.y || a.x - b.x);
    const treeSpots: Array<[number, number]> = [];
    for (const spot of treeCandidates) {
      if (treeSpots.some(([x, y]) => Math.abs(x - spot.x) < 4 && Math.abs(y - spot.y) < 4)) continue;
      treeSpots.push([spot.x, spot.y]);
      if (treeSpots.length === 40) break;
    }
    // Dense tree row across the northern trail, with gaps reserved for rocks and logs below.
    const northBarrierTrees: Array<[number, number]> = [2, 6, 10, 14, 18, 22, 26, 30, 34]
      .map((x) => [x, 3] as [number, number]);
    treeSpots.push(...northBarrierTrees);

    // Use the larger overworld tree sprites instead of repeating one tiny tileset tree.
    for (const [x, y] of treeSpots) {
      this.collisionLayer.putTileAt(1, x, y + 1, false);
      this.collisionLayer.putTileAt(1, x + 1, y + 1, false);
    }
    art.push(...createRustboroCityTrees(this, TILE, this.mapWidth, this.mapHeight, treeSpots));

    const cityProps: Array<{ x: number; y: number; kind: 'bush' | 'rock' | 'log'; seed: number }> = [];
    const propCandidates = [...treeCandidates].sort((a, b) => {
      const aInClearing = a.x >= 8 && a.x <= 32 && a.y >= 4 && a.y <= 27 ? 0 : 1;
      const bInClearing = b.x >= 8 && b.x <= 32 && b.y >= 4 && b.y <= 27 ? 0 : 1;
      return aInClearing - bInClearing || a.rank - b.rank || a.y - b.y || a.x - b.x;
    });
    for (const spot of propCandidates) {
      if (cityProps.length >= 88) break;
      if (treeSpots.some(([x, y]) => Math.abs(x - spot.x) < 3 && Math.abs(y - spot.y) < 3)) continue;
      if (cityProps.some((prop) => Math.abs(prop.x - spot.x) < 2 && Math.abs(prop.y - spot.y) < 2)) continue;
      const seed = (spot.x * 31 + spot.y * 17) % 997;
      const roll = (spot.x * 11 + spot.y * 7) % 10;
      cityProps.push({
        x: spot.x,
        y: spot.y,
        kind: roll < 4 ? 'bush' : roll < 7 ? 'rock' : 'log',
        seed,
      });
    }
    // Fill every two-tile gap in the northern tree row with rocks and logs.
    for (let x = 4; x <= 36; x += 4) {
      cityProps.push({ x, y: 4, kind: 'rock', seed: x * 3 });
      cityProps.push({ x: x + 1, y: 4, kind: 'log', seed: x * 5 });
      cityProps.push({ x, y: 5, kind: 'bush', seed: x * 7 });
    }
    // Remove the walkable path flag directly under the barrier's central tree.
    for (const layer of this.mapLayersByGroup['2'] ?? []) {
      if (layer.getTileAt(10, 4)?.index === 115) layer.putTileAt(114, 10, 4, false);
    }
    // Block only the exact tile occupied by each rock or log; never add a surrounding ring.
    for (const prop of cityProps) {
      if (prop.kind === 'rock' || prop.kind === 'log') {
        this.collisionLayer.putTileAt(1, prop.x, prop.y, false);
      }
    }
    art.push(createRustboroCityProps(this, TILE, this.mapWidth, this.mapHeight, cityProps));
  }

  private addRustboroPokemonCenter(art: Phaser.GameObjects.GameObject[]) {
    // Remove the two map-layer planters that were drawn over the Center roof.
    const objectLayers = [...(this.mapLayersByGroup['3'] ?? []), ...(this.mapLayersByGroup['4'] ?? [])];
    for (const layer of objectLayers) {
      for (const x of [19, 22, 23, 26]) {
        for (const y of [35, 36, 37, 38]) layer.removeTileAt(x, y, true, false);
      }
    }
    for (const x of [19, 22, 23, 26]) {
      for (const y of [36, 38]) this.collisionLayer.removeTileAt(x, y, true, false);
    }

    // Clear the old facade and nearby object tiles hidden by the replacement art.
    for (const layer of objectLayers) {
      for (let y = 35; y <= 38; y++) {
        for (let x = 15; x <= 19; x++) layer.removeTileAt(x, y, true, false);
      }
    }
    for (let y = 35; y <= 38; y++) {
      for (let x = 15; x <= 18; x++) this.collisionLayer.putTileAt(1, x, y, false);
    }
    // Leave a two-tile clear approach and return spot directly in front of the door.
    for (const x of [16, 17]) for (const y of [39, 40]) {
      this.collisionLayer.removeTileAt(x, y, true, false);
    }

    if (!this.textures.exists('rustboro-pokecenter-overgrown')) return;
    const center = this.add.image(17 * TILE, 37 * TILE, 'rustboro-pokecenter-overgrown')
      .setOrigin(0.5, 0.5)
      .setDisplaySize(4.8 * TILE, 4.2 * TILE)
      .setDepth(3.5);
    art.push(center);
  }

  private addRustboroPokemart(art: Phaser.GameObjects.GameObject[]) {
    // Clear the original shop facade before drawing its replacement sprite.
    for (const layer of [...(this.mapLayersByGroup['3'] ?? []), ...(this.mapLayersByGroup['4'] ?? [])]) {
      for (let y = 42; y <= 45; y++) {
        for (let x = 15; x <= 18; x++) layer.removeTileAt(x, y, true, false);
      }
    }
    for (let y = 42; y <= 45; y++) {
      for (let x = 15; x <= 18; x++) this.collisionLayer.putTileAt(1, x, y, false);
    }

    if (!this.textures.exists('rustboro-pokemart-overgrown')) return;
    const pokemart = this.add.image(17 * TILE, 44 * TILE, 'rustboro-pokemart-overgrown')
      .setOrigin(0.5, 0.5)
      .setDisplaySize(5 * TILE, 4 * TILE)
      .setDepth(3.5);
    art.push(pokemart);
  }

  private initializeGameClock() {
    const now = Date.now();
    try {
      const storedStart = Number(window.localStorage.getItem(GAME_DAY_STORAGE_KEY));
      this.gameDayStartedAt = Number.isFinite(storedStart) && storedStart > 0 && storedStart <= now
        ? storedStart
        : now;
      if (this.gameDayStartedAt === now) window.localStorage.setItem(GAME_DAY_STORAGE_KEY, String(now));
    } catch {
      this.gameDayStartedAt = now;
    }
    this.updateGameClock();
    this.gameClockTimer = window.setInterval(() => this.updateGameClock(), 1000);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      if (this.gameClockTimer !== undefined) window.clearInterval(this.gameClockTimer);
      this.gameClockTimer = undefined;
    });
  }

  private updateGameClock() {
    const elapsed = Math.max(0, Date.now() - this.gameDayStartedAt);
    const cycleElapsed = elapsed % GAME_DAY_CYCLE_MS;
    const dayNumber = Math.floor(elapsed / GAME_DAY_CYCLE_MS) + 1;
    const minutes = (GAME_DAY_START_MINUTES + Math.floor(cycleElapsed * 1440 / GAME_DAY_CYCLE_MS)) % 1440;
    const hour = Math.floor(minutes / 60);
    const minute = minutes % 60;
    const time = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
    const period: GameTimePeriod = hour >= 6 && hour < 12
      ? 'morning'
      : hour >= 12 && hour < 18 ? 'afternoon' : 'night';
    const periodLabels: Record<GameTimePeriod, string> = {
      morning: 'MANHÃ', afternoon: 'TARDE', night: 'NOITE',
    };
    const icons: Record<GameTimePeriod, string> = { morning: '☀', afternoon: '☼', night: '☾' };
    const clock = document.getElementById('game-world-time');
    const day = document.getElementById('game-clock-day');
    const label = document.getElementById('game-clock-period');
    const icon = document.getElementById('game-clock-icon');
    if (clock) {
      clock.textContent = time;
      clock.setAttribute('datetime', time);
    }
    if (day) day.textContent = `DIA ${String(dayNumber).padStart(3, '0')}`;
    if (label) label.textContent = periodLabels[period];
    if (icon) icon.textContent = icons[period];
    this.worldLightingTint = this.getWorldLightingTint(minutes);
    this.applyWorldTimeTint();
  }

  private getWorldLightingTint(minutes: number) {
    const lightingStops = [
      { minute: 0, tint: 0x66759f },
      { minute: 240, tint: 0x8999b6 },
      { minute: 360, tint: 0xfff8e8 },
      { minute: 600, tint: 0xfffdf3 },
      { minute: 720, tint: 0xfffaed },
      { minute: 840, tint: 0xffedcf },
      { minute: 960, tint: 0xffcf98 },
      { minute: 1080, tint: 0xe8a477 },
      { minute: 1200, tint: 0x8292c4 },
      { minute: 1320, tint: 0x66759f },
      { minute: 1440, tint: 0x66759f },
    ];
    const nextIndex = lightingStops.findIndex((stop) => stop.minute >= minutes);
    const start = lightingStops[Math.max(0, nextIndex - 1)];
    const end = lightingStops[Math.max(1, nextIndex)];
    const blend = Phaser.Math.Clamp((minutes - start.minute) / Math.max(1, end.minute - start.minute), 0, 1);
    const mixChannel = (shift: number) => {
      const from = (start.tint >> shift) & 0xff;
      const to = (end.tint >> shift) & 0xff;
      return Math.round(from + (to - from) * blend);
    };
    return (mixChannel(16) << 16) | (mixChannel(8) << 8) | mixChannel(0);
  }

  private applyWorldTimeTint() {
    const activeTint = this.inBuildingInterior
      ? 0xffffff
      : this.location === 'rustboro' || this.location === 'route116'
        ? this.getWorldLightingTint(17 * 60)
        : this.location === 'dewford' || this.location === 'route107'
          ? 0x424b61
        : this.location === 'petalburg' || this.location === 'route102'
          ? 0x524675
          : this.worldLightingTint;
    for (const layer of this.mapLayers) {
      if (layer !== this.collisionLayer) layer.setTint(activeTint);
    }
    const tintSprite = (object: Phaser.GameObjects.GameObject) => {
      if (object instanceof Phaser.GameObjects.Sprite || object instanceof Phaser.GameObjects.Image) {
        object.setTint(activeTint);
      }
    };
    for (const object of this.mapArt) {
      const textureKey = object.texture?.key ?? '';
      if (textureKey.startsWith('ow-dark-forest-veil')
        || textureKey.startsWith('ow-dark-petalburg-purple-mist')
        || textureKey === 'dewford-lamp-glow'
        || textureKey.startsWith('dewford-decoration-lamp')) continue;
      tintSprite(object);
    }
    if (this.playerSprite) tintSprite(this.playerSprite);
    for (const pokemon of this.wildPokemon) tintSprite(pokemon.sprite);
    for (const trainer of this.trainers) trainer.container.each(tintSprite);
    this.stationArt?.each(tintSprite);
  }

  private setOverworldCameraBounds() {
    this.cameras.main.setBounds(0, 0, this.mapWidth * TILE, this.mapHeight * TILE);
  }

  private updateMapZoom() {
    if (this.inBuildingInterior || !this.mapWidth || !this.scale.width) return;
    const camera = this.cameras.main;
    const worldWidth = this.mapWidth * TILE;
    const worldHeight = this.mapHeight * TILE;
    const standardZoom = Math.max(0.6, camera.width / VIEW_WIDTH * OVERWORLD_CAMERA_DISTANCE);
    const mapFit = Math.max(camera.width / worldWidth, camera.height / worldHeight);
    if (this.location === 'route107') {
      const fixedZoom = standardZoom;
      camera.stopFollow().setZoom(fixedZoom);
      if (this.player) camera.centerOn(this.player.x, this.player.y);
      else camera.centerOn(worldWidth / 2, worldHeight / 2);
      camera.setBounds(0, 0, worldWidth, worldHeight);
      this.positionHudLabels();
      return;
    }
    const zoom = this.location === 'dewford' || this.location === 'route107'
      ? standardZoom
      : Math.max(0.6, mapFit, standardZoom);
    camera.setZoom(zoom);
    if (this.location === 'dewford' || this.location === 'route107') {
      const viewWidth = camera.width / zoom;
      const viewHeight = camera.height / zoom;
      camera.setBounds(
        Math.min(0, (worldWidth - viewWidth) / 2),
        Math.min(0, (worldHeight - viewHeight) / 2),
        Math.max(worldWidth, viewWidth),
        Math.max(worldHeight, viewHeight),
      );
    } else {
      camera.setBounds(0, 0, worldWidth, worldHeight);
    }
    camera.setScroll(camera.clampX(camera.scrollX), camera.clampY(camera.scrollY));
    this.positionHudLabels();
  }

  /** Keep corner labels pinned to the visible canvas while the map camera zooms. */
  private positionHudLabels() {
    const zoom = Math.max(0.01, this.cameras.main.zoom);
    const centerX = this.scale.width / 2, centerY = this.scale.height / 2;
    const point = (screenX: number, screenY: number) => ({
      x: centerX + (screenX - centerX) / zoom,
      y: centerY + (screenY - centerY) / zoom,
    });
    if (this.locationLabel) {
      const compact = this.scale.width <= 600;
      const p = point(
        this.locationLabelCentered ? this.scale.width / 2 : compact ? 14 : 270,
        this.locationLabelCentered ? 72 : compact ? 62 : 28,
      );
      this.locationLabel.setPosition(p.x, p.y);
      if (this.locationLabelCentered && this.locationSubtitleLabel) {
        const subtitlePoint = point(this.scale.width / 2, 136);
        this.locationSubtitleLabel.setPosition(subtitlePoint.x, subtitlePoint.y);
      }
    }
    if (this.runStateLabel) {
      const compact = this.scale.width <= 600;
      const p = point(this.scale.width - 18, compact ? 56 : 66);
      this.runStateLabel.setPosition(p.x, p.y);
    }
  }

  private loadMoney() {
    const value = new Intl.NumberFormat('pt-BR').format(this.money);
    const label = document.getElementById('money-value');
    if (label) label.textContent = value;
    const hudValue = document.getElementById('game-world-money-value');
    if (hudValue) hudValue.textContent = value;
  }

  private async refreshMoneyAfterTrainerBattle() {
    const trainerId = this.account?.trainerId;
    if (!trainerId) return;
    try {
      const { account } = await authApi.me();
      if (this.account?.trainerId !== trainerId) return;
      this.account = account;
      this.money = account.money;
      this.loadMoney();
      this.updateAccountControls();
    } catch (error) {
      console.warn('[Recompensa] Não foi possível atualizar o saldo após a batalha:', error);
    }
  }

  private stopPokegramPolling() {
    if (this.pokegramPollTimer !== undefined) {
      window.clearInterval(this.pokegramPollTimer);
      this.pokegramPollTimer = undefined;
    }
  }

  private resetPokegramState() {
    this.stopPokegramPolling();
    this.pokegramGroups = [];
    this.pokegramInvites = [];
    this.pokegramChallenges = [];
    this.pokegramSelectedGroupId = null;
    this.pokegramMembers = [];
    this.pokegramMessages.clear();
    this.pokegramInviteResults = [];
    this.pokegramActionBusy = false;
    const screen = document.getElementById('pokegram-screen');
    if (screen) screen.hidden = true;
    document.getElementById('pokegram-content')?.replaceChildren();
  }

  private setPokegramStatus(message: string, kind: 'success' | 'error' | null = null) {
    const status = document.getElementById('pokegram-status');
    if (!status) return;
    status.textContent = message;
    status.classList.toggle('is-success', kind === 'success');
    status.classList.toggle('is-error', kind === 'error');
  }

  private async refreshPokegram(forceRender: boolean) {
    if (!this.account || this.pokegramPollBusy) return;
    this.pokegramPollBusy = true;
    try {
      if (forceRender) this.renderPokegram();
      await this.refreshPokegramMessages();
    } catch (error) {
      this.setPokegramStatus(error instanceof Error ? error.message : 'Não foi possível atualizar o chat.', 'error');
    } finally {
      this.pokegramPollBusy = false;
    }
  }

  private async refreshPokegramMessages() {
    if (!this.account) return;
    const isLocal = this.pokegramTab === 'local';
    const key = isLocal ? 'local' : 'global';
    const cached = this.pokegramMessages.get(key) ?? [];
    const lastId = cached[cached.length - 1]?.id ?? 0;
    try {
      const { messages } = isLocal
        ? await pokegramApi.localMessages(
            lastId,
            this.location,
            this.player ? this.player.x / TILE - 0.5 : 0,
            this.player ? this.player.y / TILE - 1 : 0
          )
        : await pokegramApi.messages('global', lastId);
      if (!messages.length) return;
      const merged = [...cached, ...messages.filter((message) => !cached.some((item) => item.id === message.id))].slice(-60);
      this.pokegramMessages.set(key, merged);
      this.renderPokegramMessages(key);
    } catch (error) {
      this.setPokegramStatus(error instanceof Error ? error.message : 'Não foi possível carregar as mensagens.', 'error');
    }
  }

  private renderPokegramMessages(key: string) {
    const feed = document.querySelector<HTMLElement>(`#pokegram-messages[data-pg-feed="${key}"]`);
    if (!feed) return;
    const messages = this.pokegramMessages.get(key) ?? [];
    const ownId = this.account?.trainerId;
    feed.innerHTML = messages.length
      ? messages.map((message) => {
          const mine = message.senderTrainerId === ownId;
          const time = new Date(message.createdAt);
          const timeLabel = Number.isNaN(time.getTime()) ? '' : time.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
          return `<article class="pokegram-message${mine ? ' is-mine' : ''}"><div><strong>${this.escapePokegramHtml(message.senderName || 'Treinador')}</strong><time>${timeLabel}</time></div><p>${this.escapePokegramHtml(message.message)}</p></article>`;
        }).join('')
      : '<p class="pokegram-empty">Ainda não há mensagens. Comece a conversa!</p>';
    feed.scrollTop = feed.scrollHeight;
  }

  private escapePokegramHtml(value: string) {
    const entities: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    return value.replace(/[&<>"']/g, (char) => entities[char] ?? char);
  }

  private renderPokegram() {
    const content = document.getElementById('pokegram-content');
    if (!content) return;
    document.querySelectorAll<HTMLButtonElement>('[data-pokegram-tab]').forEach((button) => {
      const active = button.dataset.pokegramTab === this.pokegramTab;
      button.setAttribute('aria-pressed', String(active));
    });
    if (!this.account) {
      content.innerHTML = '<div class="pokegram-empty-state"><strong>Entre na sua conta</strong><span>Converse no chat Global ou Local.</span></div>';
      this.setPokegramStatus('Entre na sua conta para usar o chat.', 'error');
      return;
    }
    if (this.pokegramTab === 'local') {
      content.innerHTML = `<div class="pokegram-channel"><header><strong>CHAT LOCAL</strong><small>Visível apenas para treinadores próximos</small></header><div id="pokegram-messages" class="pokegram-messages" data-pg-feed="local"></div><form data-pg-form="send-message" data-pg-channel="local"><input name="message" maxlength="400" autocomplete="off" placeholder="Falar com quem está perto..." aria-label="Mensagem do chat local" required /><button type="submit" aria-label="Enviar mensagem">➤</button></form></div>`;
      this.renderPokegramMessages('local');
      return;
    }
    content.innerHTML = `<div class="pokegram-channel"><header><strong>CHAT GLOBAL</strong><small>Converse com treinadores de todo o jogo</small></header><div id="pokegram-messages" class="pokegram-messages" data-pg-feed="global"></div><form data-pg-form="send-message" data-pg-channel="global"><input name="message" maxlength="400" autocomplete="off" placeholder="Escreva uma mensagem..." aria-label="Mensagem do chat global" required /><button type="submit" aria-label="Enviar mensagem">➤</button></form></div>`;
    this.renderPokegramMessages('global');
  }

  private renderPokegramGroups(content: HTMLElement) {
    const selectedGroup = this.pokegramGroups.find((group) => group.id === this.pokegramSelectedGroupId);
    if (selectedGroup) {
      const members = this.pokegramMembers.map((member) => {
        const self = member.trainerId === this.account?.trainerId;
        return `<div class="pokegram-member-row"><span class="pokegram-member-avatar" aria-hidden="true">${this.escapePokegramHtml((member.trainerName || 'T').slice(0, 1).toUpperCase())}</span><span class="pokegram-member-copy"><strong>${this.escapePokegramHtml(member.trainerName || 'Treinador')}${self ? ' · você' : ''}</strong><small>${member.role === 'OWNER' ? 'LÍDER' : 'MEMBRO'}</small></span>${self ? '' : `<button type="button" class="pokegram-challenge-button" data-pg-action="challenge" data-trainer-id="${member.trainerId}" data-group-id="${selectedGroup.id}">DESAFIAR</button>`}</div>`;
      }).join('');
      const invitePanel = selectedGroup.role === 'OWNER'
        ? `<section class="pokegram-detail-panel"><header><span class="pokegram-panel-icon" aria-hidden="true">＋</span><div><strong>CONVIDAR TREINADOR</strong><small>Busque pelo nome ou ID</small></div></header><form data-pg-form="search-invite" class="pokegram-invite-form"><input name="query" maxlength="32" placeholder="Nome ou ID do treinador" aria-label="Buscar treinador para convidar" required /><button type="submit">BUSCAR</button></form><div class="pokegram-invite-results">${this.pokegramInviteResults.map((player) => `<div><span>${this.escapePokegramHtml(player.trainerName)} · #${String(player.trainerId).slice(-5)}</span><button type="button" data-pg-action="invite" data-trainer-id="${player.trainerId}" data-group-id="${selectedGroup.id}">CONVIDAR</button></div>`).join('')}</div></section>`
        : '';
      content.innerHTML = `<div class="pokegram-group-page"><header class="pokegram-group-page-header"><button type="button" class="pokegram-back-groups" data-pg-action="back-groups"><span aria-hidden="true">‹</span> GRUPOS</button><div class="pokegram-group-title"><span class="pokegram-group-emblem" aria-hidden="true">◈</span><span><strong>${this.escapePokegramHtml(selectedGroup.name)}</strong><small>${selectedGroup.memberCount} membro(s)</small></span></div>${selectedGroup.role === 'OWNER' ? `<button type="button" class="pokegram-delete-group" data-pg-action="delete-group" data-group-id="${selectedGroup.id}">EXCLUIR</button>` : ''}</header><section class="pokegram-detail-panel pokegram-member-panel"><header><span class="pokegram-panel-icon" aria-hidden="true">♟</span><div><strong>MEMBROS</strong><small>${this.pokegramMembers.length} treinador(es) no grupo</small></div></header><div class="pokegram-members">${members || '<p class="pokegram-empty">Carregando membros...</p>'}</div></section>${invitePanel}<section class="pokegram-detail-panel pokegram-group-chat-panel"><header><span class="pokegram-panel-icon" aria-hidden="true">▤</span><div><strong>CHAT DO GRUPO</strong><small>Converse com sua guilda</small></div></header><div class="pokegram-channel pokegram-group-chat"><div id="pokegram-messages" class="pokegram-messages" data-pg-feed="group:${selectedGroup.id}"></div><form data-pg-form="send-message" data-pg-channel="groups" data-pg-group-id="${selectedGroup.id}"><input name="message" maxlength="400" autocomplete="off" placeholder="Escreva para o grupo..." aria-label="Mensagem do grupo ${this.escapePokegramHtml(selectedGroup.name)}" required /><button type="submit" aria-label="Enviar mensagem">➤</button></form></div></section></div>`;
      this.renderPokegramMessages(`group:${selectedGroup.id}`);
      return;
    }

    const groupCards = this.pokegramGroups.length
      ? this.pokegramGroups.map((group) => `<button type="button" class="pokegram-group-card" data-pg-action="select-group" data-group-id="${group.id}"><span class="pokegram-group-emblem" aria-hidden="true">◈</span><span class="pokegram-group-card-copy"><strong>${this.escapePokegramHtml(group.name)}</strong><small>${group.memberCount} membro(s) · ${group.role === 'OWNER' ? 'LÍDER' : 'MEMBRO'}</small></span><span class="pokegram-group-arrow" aria-hidden="true">›</span></button>`).join('')
      : '<div class="pokegram-no-groups"><span aria-hidden="true">◈</span><strong>Nenhum grupo ainda</strong><small>Crie um grupo ou aceite um convite para começar.</small></div>';
    content.innerHTML = `<div class="pokegram-group-browser"><section class="pokegram-create-card"><header><span class="pokegram-panel-icon" aria-hidden="true">＋</span><div><strong>CRIAR GRUPO</strong><small>Reúna sua guilda em um só lugar</small></div></header><form data-pg-form="create-group" class="pokegram-create-group"><input id="pokegram-group-name" name="name" maxlength="32" placeholder="Nome do grupo" aria-label="Nome do grupo" required /><button type="submit">CRIAR</button></form></section><section class="pokegram-group-directory"><header><div><strong>SEUS GRUPOS</strong><small>Escolha um grupo para abrir</small></div><span>${this.pokegramGroups.length}</span></header><div class="pokegram-group-list">${groupCards}</div></section></div>`;
  }

  private renderPokegramInbox(content: HTMLElement) {
    const invites = this.pokegramInvites.map((invite) => `<article class="pokegram-inbox-card"><div><strong>Convite para ${this.escapePokegramHtml(invite.groupName)}</strong><small>${this.escapePokegramHtml(invite.inviterName)} chamou você para o grupo</small></div><footer><button type="button" data-pg-action="respond-invite" data-invite-id="${invite.id}" data-accept="false">RECUSAR</button><button type="button" data-pg-action="respond-invite" data-invite-id="${invite.id}" data-accept="true">ACEITAR</button></footer></article>`).join('');
    const challenges = this.pokegramChallenges.map((challenge) => {
      const incoming = challenge.challengedTrainerId === this.account?.trainerId;
      const otherName = incoming ? challenge.challengerName : challenge.challengedName;
      const label = challenge.status === 'ACCEPTED' ? 'DESAFIO ACEITO' : incoming ? 'DESAFIO RECEBIDO' : 'DESAFIO ENVIADO';
      const actions = incoming && challenge.status === 'PENDING'
        ? `<footer><button type="button" data-pg-action="respond-challenge" data-challenge-id="${challenge.id}" data-accept="false">RECUSAR</button><button type="button" data-pg-action="respond-challenge" data-challenge-id="${challenge.id}" data-accept="true">ACEITAR</button></footer>`
        : '';
      return `<article class="pokegram-inbox-card"><div><strong>${label} · ${this.escapePokegramHtml(challenge.groupName)}</strong><small>${incoming ? 'Desafiado por' : 'Desafio para'} ${this.escapePokegramHtml(otherName)}</small></div>${actions}</article>`;
    }).join('');
    content.innerHTML = `<section class="pokegram-inbox-section"><header><strong>CONVITES DE GRUPO</strong><small>${this.pokegramInvites.length}</small></header>${invites || '<p class="pokegram-empty">Nenhum convite pendente.</p>'}</section><section class="pokegram-inbox-section"><header><strong>DESAFIOS</strong><small>${this.pokegramChallenges.filter((item) => item.status === 'PENDING').length} pendente(s)</small></header>${challenges || '<p class="pokegram-empty">Nenhum desafio por enquanto.</p>'}<p class="pokegram-note">Aceitar registra o desafio; vocês podem combinar a batalha dentro do jogo.</p></section>`;
  }

  private async handlePokegramSubmit(form: HTMLFormElement) {
    if (!this.account || this.pokegramActionBusy) return;
    const kind = form.dataset.pgForm;
    const data = new FormData(form);
    try {
      if (kind === 'send-message') {
        const input = form.elements.namedItem('message') as HTMLInputElement | null;
        const message = String(data.get('message') ?? '').trim();
        const isLocal = form.dataset.pgChannel === 'local';
        if (!message) return;
        this.pokegramActionBusy = true;
        const px = this.player ? this.player.x / TILE - 0.5 : 0;
        const py = this.player ? this.player.y / TILE - 1 : 0;
        const { id } = isLocal
          ? await pokegramApi.sendLocalMessage(message, this.location, px, py)
          : await pokegramApi.sendMessage('global', message);
        const key = isLocal ? 'local' : 'global';
        const cached = this.pokegramMessages.get(key) ?? [];
        cached.push({
          id,
          channelType: isLocal ? 'LOCAL' : 'GLOBAL',
          groupId: null,
          senderTrainerId: this.account.trainerId,
          senderName: this.trainer?.name ?? 'Você',
          message,
          createdAt: new Date().toISOString(),
        });
        this.pokegramMessages.set(key, cached.slice(-60));
        if (input) input.value = '';
        this.renderPokegramMessages(key);
        this.setPokegramStatus('Mensagem enviada.', 'success');
        void this.refreshPokegramMessages();
        return;
      }
      if (kind === 'search-invite') {
        const query = String(data.get('query') ?? '').trim();
        if (query.length < 2) {
          this.setPokegramStatus('Digite pelo menos 2 caracteres para buscar.', 'error');
          return;
        }
        this.pokegramActionBusy = true;
        const { players } = await authApi.searchPlayers(query);
        this.pokegramInviteResults = players.filter((player) => player.trainerId !== this.account?.trainerId);
        this.renderPokegram();
        this.setPokegramStatus(this.pokegramInviteResults.length ? 'Escolha um treinador para convidar.' : 'Nenhum treinador encontrado.');
      }
    } catch (error) {
      this.setPokegramStatus(error instanceof Error ? error.message : 'Não foi possível concluir a ação.', 'error');
    } finally {
      this.pokegramActionBusy = false;
    }
  }

  private async handlePokegramAction(button: HTMLButtonElement) {
    if (!this.account || this.pokegramActionBusy) return;
    const action = button.dataset.pgAction;
    try {
      if (action === 'back-groups') {
        this.pokegramSelectedGroupId = null;
        this.pokegramMembers = [];
        this.pokegramInviteResults = [];
        this.renderPokegram();
        return;
      }
      if (action === 'select-group') {
        const groupId = Number(button.dataset.groupId);
        if (!Number.isSafeInteger(groupId) || groupId <= 0) return;
        this.pokegramSelectedGroupId = groupId;
        this.pokegramInviteResults = [];
        const [{ members }] = await Promise.all([pokegramApi.members(groupId)]);
        this.pokegramMembers = members;
        this.renderPokegram();
        void this.refreshPokegramMessages();
        return;
      }
      if (action === 'delete-group') {
        const groupId = Number(button.dataset.groupId);
        const group = this.pokegramGroups.find((item) => item.id === groupId);
        if (!group || group.role !== 'OWNER') return;
        if (!await this.confirmPokegramGroupDeletion(group.name)) return;
        this.pokegramActionBusy = true;
        await pokegramApi.deleteGroup(groupId);
        this.pokegramMessages.delete(`group:${groupId}`);
        this.pokegramSelectedGroupId = null;
        this.pokegramMembers = [];
        this.pokegramInviteResults = [];
        await this.refreshPokegram(true);
        this.setPokegramStatus(`Grupo ${group.name} excluído.`, 'success');
        return;
      }
      this.pokegramActionBusy = true;
      if (action === 'invite') {
        const groupId = Number(button.dataset.groupId);
        const trainerId = Number(button.dataset.trainerId);
        await pokegramApi.invite(groupId, trainerId);
        this.pokegramInviteResults = [];
        this.renderPokegram();
        this.setPokegramStatus('Convite enviado.', 'success');
      } else if (action === 'challenge') {
        await pokegramApi.challenge(Number(button.dataset.groupId), Number(button.dataset.trainerId));
        this.setPokegramStatus('Desafio enviado ao membro.', 'success');
        void this.refreshPokegram(true);
      } else if (action === 'respond-invite') {
        const result = await pokegramApi.respondInvite(Number(button.dataset.inviteId), button.dataset.accept === 'true');
        if (result.status === 'ACCEPTED') this.pokegramSelectedGroupId = result.groupId;
        this.setPokegramStatus(result.status === 'ACCEPTED' ? 'Você entrou no grupo.' : 'Convite recusado.', 'success');
        void this.refreshPokegram(true);
      } else if (action === 'respond-challenge') {
        const result = await pokegramApi.respondChallenge(Number(button.dataset.challengeId), button.dataset.accept === 'true');
        this.setPokegramStatus(result.status === 'ACCEPTED' ? 'Desafio aceito.' : 'Desafio recusado.', 'success');
        void this.refreshPokegram(true);
      }
    } catch (error) {
      this.setPokegramStatus(error instanceof Error ? error.message : 'Não foi possível concluir a ação.', 'error');
    } finally {
      this.pokegramActionBusy = false;
    }
  }

  private async refreshPookpe(showStatus: boolean) {
    if (!this.account || this.pookpeLoading) return;
    this.pookpeLoading = true;
    try {
      const [market, mine, houseMarket, houseMine, ownedHouses, account, storage, inventory] = await Promise.all([
        pookpeApi.listings(this.pookpeKindFilter === 'ALL' || this.pookpeKindFilter === 'HOUSE' ? undefined : this.pookpeKindFilter),
        pookpeApi.mine(),
        housesApi.listings(),
        housesApi.mine(),
        housesApi.owned(),
        authApi.me(),
        battleApi.getPokemonStorage(),
        battleApi.getInventory(),
      ]);
      if (this.account?.trainerId !== account.account.trainerId) return;
      this.pookpeListings = market.listings;
      this.pookpeMine = mine.listings;
      this.pookpeHouseListings = houseMarket.listings;
      this.pookpeHouseMine = houseMine.listings;
      this.ownedHouses = ownedHouses.houses;
      this.account = account.account;
      this.money = account.account.money;
      this.playerTeam = storage.team.sort((a, b) => a.slot_position - b.slot_position);
      this.pookpeStoredPokemon = storage.stored;
      this.playerTeam.forEach((pokemon) => ensurePokemonMoves(pokemon));
      this.inventoryItems = inventory;
      this.loadMoney();
      this.updateAccountControls();
      this.renderPartyIndicator();
      this.renderPookpe();
      if (showStatus) this.setPookpeStatus('Feira atualizada.');
    } catch (error) {
      this.setPookpeStatus(error instanceof Error ? error.message : 'Não foi possível carregar a feira.', 'error');
    } finally {
      this.pookpeLoading = false;
    }
  }

  private setPookpeStatus(message: string, kind: 'success' | 'error' | null = null) {
    const status = document.getElementById('pookpe-status');
    if (!status) return;
    status.textContent = message;
    status.classList.toggle('is-success', kind === 'success');
    status.classList.toggle('is-error', kind === 'error');
  }

  private renderPookpe() {
    const content = document.getElementById('pookpe-content');
    if (!content) return;
    const tabs: Array<{ page: PookpePage; label: string; sprite: string; count: number }> = [
      { page: 'browse', label: 'FEIRA', sprite: 'Pokébola', count: this.pookpeListings.length + this.pookpeHouseListings.length },
      { page: 'sell', label: 'VENDER', sprite: 'dowsing-machine', count: this.inventoryItems.filter((item) => item.quantity > 0).length + this.playerTeam.filter((pokemon) => !pokemon.is_active).length + this.pookpeStoredPokemon.length },
      { page: 'mine', label: 'MINHAS OFERTAS', sprite: 'great-ball', count: this.pookpeMine.length + this.pookpeHouseMine.length },
      { page: 'houses', label: 'MINHAS CASAS', sprite: 'town-map', count: this.ownedHouses.length },
    ];
    document.querySelectorAll<HTMLButtonElement>('[data-pookpe-page]').forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.pookpePage === this.pookpePage));
      const tab = tabs.find((entry) => entry.page === button.dataset.pookpePage);
      if (!tab) return;
      const icon = button.querySelector<HTMLElement>('.pookpe-tab-icon');
      if (icon && icon.dataset.sprite !== tab.sprite) {
        const image = document.createElement('img');
        image.alt = '';
        image.draggable = false;
        image.src = itemSpriteUrl(tab.sprite);
        icon.replaceChildren(image);
        icon.dataset.sprite = tab.sprite;
      }
      const label = button.querySelector<HTMLElement>('[data-pookpe-tab-label]');
      if (label) label.textContent = tab.label;
      const count = button.querySelector<HTMLElement>('em');
      if (count) count.textContent = String(tab.count);
    });
    const balance = document.getElementById('pookpe-money-value');
    if (balance) balance.textContent = `₽ ${new Intl.NumberFormat('pt-BR').format(this.money)}`;
    if (!this.account) {
      content.innerHTML = '<div class="pookpe-empty-state"><strong>Entre na sua conta</strong><span>Compre e anuncie produtos na feira de treinadores.</span></div>';
      this.setPookpeStatus('Entre na sua conta para usar a Loja.', 'error');
      this.renderPookpeDetail();
      return;
    }
    if (this.pookpePage === 'sell') this.renderPookpeSell(content);
    else if (this.pookpePage === 'houses') this.renderPookpeHouses(content);
    else if (this.pookpePage === 'mine') this.renderPookpeListings(content, this.pookpeMine, this.pookpeHouseMine);
    else if (this.pookpeKindFilter === 'HOUSE') this.renderPookpeHouseListings(content, this.pookpeHouseListings);
    else this.renderPookpeListings(content, this.pookpeListings, this.pookpeKindFilter === 'ALL' ? this.pookpeHouseListings : []);
    this.renderPookpeDetail();
  }

  private renderPookpeListings(content: HTMLElement, listings: PookpeListing[], houseListings: HouseListing[]) {
    const mine = this.pookpePage === 'mine';
    const filters = ['ALL', 'ITEM', 'TM', 'HM', 'POKEMON', 'HOUSE'] as const;
    const filterNames: Record<typeof filters[number], string> = {
      ALL: 'TUDO', ITEM: 'ITENS', TM: 'TMs', HM: 'HMs', POKEMON: 'POKÉMON', HOUSE: 'CASAS',
    };
    const filterBar = mine ? '' : `<label class="pookpe-filter-label" for="pookpe-filter">CATEGORIA</label><select id="pookpe-filter" data-pookpe-filter>${filters.map((kind) => `<option value="${kind}"${this.pookpeKindFilter === kind ? ' selected' : ''}>${filterNames[kind]}</option>`).join('')}</select>`;
    const cards = listings.map((listing) => {
      const isPokemon = listing.kind === 'POKEMON' && listing.pokemon;
      const title = isPokemon ? listing.pokemon!.name : listing.item?.name ?? 'Item';
      const sprite = isPokemon ? listing.pokemon!.sprite : itemSpriteUrl(title);
      const subtitle = isPokemon
        ? `Nv. ${listing.pokemon!.level} · HP ${listing.pokemon!.hp}/${listing.pokemon!.maxHp}`
        : `Quantidade: ${listing.item?.quantity ?? 1}`;
      const typeLabel = listing.kind === 'POKEMON' ? 'POKÉMON' : listing.kind === 'TM' || listing.kind === 'HM' ? listing.kind : 'ITEM';
      const mine = this.pookpePage === 'mine';
      const selected = this.pookpeSelection?.type === 'listing' && this.pookpeSelection.id === String(listing.id) && this.pookpeSelection.mine === mine;
      return `<button type="button" class="bag-item pookpe-item${selected ? ' is-selected' : ''}" data-pookpe-select="listing" data-selection-id="${listing.id}" data-mine="${mine}" aria-pressed="${selected}"><span class="item-art pookpe-product-art">${sprite ? `<img src="${this.escapePokegramHtml(sprite)}" alt="" loading="lazy" />` : '<span aria-hidden="true">◇</span>'}</span><span class="pookpe-kind">${typeLabel}</span><strong>${this.escapePokegramHtml(title)}</strong><small>${subtitle}</small><span class="bag-qty">₽ ${new Intl.NumberFormat('pt-BR').format(listing.price)}</span></button>`;
    }).join('') + houseListings.map((listing) => this.renderHouseListingCard(listing, mine)).join('');
    const emptyText = mine ? 'Você ainda não tem ofertas ativas.' : 'Não encontramos ofertas nessa categoria.';
    content.innerHTML = `<div class="pookpe-market-page">${mine ? '<header class="pookpe-section-heading"><strong>SUAS OFERTAS</strong><small>Produtos reservados na feira</small></header>' : `<header class="pookpe-section-heading"><strong>FEIRA DE TREINADORES</strong><small>Ofertas publicadas por outros jogadores</small></header>${filterBar}`}<div class="pookpe-listing-list">${cards || `<div class="pookpe-empty-state"><strong>${emptyText}</strong><span>${mine ? 'Anuncie um item ou Pokémon pela aba Vender.' : 'Tente outra categoria ou volte mais tarde.'}</span></div>`}</div></div>`;
  }

  private renderHouseListingCard(listing: HouseListing, mine: boolean) {
    const selected = this.pookpeSelection?.type === 'house-listing' && this.pookpeSelection.id === String(listing.id) && this.pookpeSelection.mine === mine;
    return `<button type="button" class="bag-item pookpe-item pookpe-house-item${selected ? ' is-selected' : ''}" data-pookpe-select="house-listing" data-selection-id="${listing.id}" data-mine="${mine}" aria-pressed="${selected}"><span class="item-art pookpe-product-art"><img src="${itemSpriteUrl('town-map')}" alt="" loading="lazy" /></span><span class="pookpe-kind">CASA · ${this.escapePokegramHtml(listing.location)}</span><strong>${this.escapePokegramHtml(listing.title)}</strong><small>Interior ${this.houseStyleLabel(listing.interiorStyle).toLowerCase()}</small><span class="bag-qty">₽ ${new Intl.NumberFormat('pt-BR').format(listing.price)}</span></button>`;
  }

  private renderPookpeHouseListings(content: HTMLElement, listings: HouseListing[]) {
    const cards = listings.map((listing) => this.renderHouseListingCard(listing, false)).join('');
    content.innerHTML = `<div class="pookpe-market-page"><header class="pookpe-section-heading"><strong>CASAS À VENDA</strong><small>Encontre uma casa anunciada por outro treinador</small></header><div class="pookpe-listing-list">${cards || '<div class="pookpe-empty-state"><strong>Nenhuma casa anunciada</strong><span>Volte mais tarde para conferir a feira.</span></div>'}</div></div>`;
  }

  private renderPookpeHouses(content: HTMLElement) {
    const cards = this.ownedHouses.map((house) => {
      const selected = this.pookpeSelection?.type === 'owned-house' && this.pookpeSelection.id === house.propertyId;
      return `<button type="button" class="bag-item pookpe-item pookpe-house-item${selected ? ' is-selected' : ''}" data-pookpe-select="owned-house" data-selection-id="${this.escapePokegramHtml(house.propertyId)}" aria-pressed="${selected}"><span class="item-art pookpe-product-art"><img src="${itemSpriteUrl('town-map')}" alt="" loading="lazy" /></span><span class="pookpe-kind">${this.escapePokegramHtml(house.location)}</span><strong>${this.escapePokegramHtml(house.title)}</strong><small>Interior ${this.houseStyleLabel(house.interiorStyle).toLowerCase()}</small><span class="bag-qty">${house.listingPrice === null ? 'CASA' : `₽ ${new Intl.NumberFormat('pt-BR').format(house.listingPrice)}`}</span></button>`;
    }).join('');
    content.innerHTML = `<div class="pookpe-market-page"><header class="pookpe-section-heading"><strong>MINHAS CASAS</strong><small>Administre e personalize suas propriedades</small></header><div class="pookpe-listing-list">${cards || '<div class="pookpe-empty-state"><strong>Você ainda não tem uma casa</strong><span>Compre uma casa no mapa ou encontre uma oferta no Pookpe.</span></div>'}</div></div>`;
  }

  private renderPookpeDetail() {
    const detail = document.getElementById('pookpe-detail');
    if (!detail) return;
    const selection = this.pookpeSelection;
    if (!selection) {
      detail.innerHTML = `<strong>${this.pookpePage === 'sell' ? 'Anunciar na feira' : 'Feira de treinadores'}</strong><p>${this.pookpePage === 'sell' ? 'Escolha um item, Pokémon ou casa para publicar uma oferta.' : 'Selecione uma oferta para ver os detalhes e concluir a compra.'}</p>`;
      return;
    }
    if (selection.type === 'listing') {
      const listing = (selection.mine ? this.pookpeMine : this.pookpeListings).find((entry) => String(entry.id) === selection.id);
      if (!listing) { this.pookpeSelection = null; this.renderPookpeDetail(); return; }
      const isPokemon = listing.kind === 'POKEMON' && listing.pokemon;
      const name = isPokemon ? listing.pokemon!.name : listing.item?.name ?? 'Item';
      const sprite = isPokemon ? listing.pokemon!.sprite : itemSpriteUrl(name);
      const description = isPokemon
        ? `Nv. ${listing.pokemon!.level} · HP ${listing.pokemon!.hp}/${listing.pokemon!.maxHp}`
        : `${listing.item?.description ?? 'Item anunciado na feira.'} · Quantidade: ${listing.item?.quantity ?? 1}`;
      const buttonLabel = selection.mine ? 'RETIRAR OFERTA' : 'COMPRAR';
      const action = selection.mine ? 'cancel' : 'buy';
      detail.innerHTML = `<div class="pookpe-detail-art"><img src="${this.escapePokegramHtml(sprite ?? '')}" alt="" /></div><span class="pookpe-detail-kind">${listing.kind === 'POKEMON' ? 'POKÉMON' : listing.kind}</span><strong>${this.escapePokegramHtml(name)}</strong><p>${this.escapePokegramHtml(description)}</p><p>Por ${this.escapePokegramHtml(listing.sellerName)}</p><div class="pookpe-detail-price">₽ ${new Intl.NumberFormat('pt-BR').format(listing.price)}</div><button class="bag-action-button is-primary" type="button" data-pookpe-action="${action}" data-listing-id="${listing.id}">${buttonLabel}</button>`;
      return;
    }
    if (selection.type === 'house-listing') {
      const listing = (selection.mine ? this.pookpeHouseMine : this.pookpeHouseListings).find((entry) => String(entry.id) === selection.id);
      if (!listing) { this.pookpeSelection = null; this.renderPookpeDetail(); return; }
      const action = selection.mine ? 'cancel' : 'buy';
      detail.innerHTML = `<div class="pookpe-detail-art pookpe-house-art"><img src="${itemSpriteUrl('town-map')}" alt="" /></div><span class="pookpe-detail-kind">CASA · ${this.escapePokegramHtml(listing.location)}</span><strong>${this.escapePokegramHtml(listing.title)}</strong><p>Interior ${this.houseStyleLabel(listing.interiorStyle).toLowerCase()} · Por ${this.escapePokegramHtml(listing.sellerName)}</p><div class="pookpe-detail-price">₽ ${new Intl.NumberFormat('pt-BR').format(listing.price)}</div><button class="bag-action-button is-primary" type="button" data-house-action="${action}" data-listing-id="${listing.id}">${selection.mine ? 'RETIRAR OFERTA' : 'COMPRAR CASA'}</button>`;
      return;
    }
    const house = this.ownedHouses.find((entry) => entry.propertyId === selection.id);
    if (!house) { this.pookpeSelection = null; this.renderPookpeDetail(); return; }
    detail.innerHTML = `<div class="pookpe-detail-art pookpe-house-art"><img src="${itemSpriteUrl('town-map')}" alt="" /></div><span class="pookpe-detail-kind">${this.escapePokegramHtml(house.location)}</span><strong>${this.escapePokegramHtml(house.title)}</strong><p>Interior ${this.houseStyleLabel(house.interiorStyle).toLowerCase()}.</p><p>${house.listingPrice === null ? 'Esta casa não está anunciada.' : `Anunciada por ₽ ${new Intl.NumberFormat('pt-BR').format(house.listingPrice)}.`}</p><button class="bag-action-button is-primary" type="button" data-house-action="customize" data-property-id="${this.escapePokegramHtml(house.propertyId)}">ABRIR POKEIMÓVEIS</button>`;
  }

  private renderPookpeSell(content: HTMLElement) {
    const inventory = this.inventoryItems.filter((item) => item.quantity > 0);
    const pokemon = [
      ...this.playerTeam.filter((member) => !member.is_active),
      ...this.pookpeStoredPokemon,
    ];
    const itemOptions = inventory.map((item) => {
      const kind = tmHmKind(item);
      const prefix = kind ? `${kind} · ` : 'ITEM · ';
      return `<option value="item:${item.id}" data-quantity="${item.quantity}">${prefix}${this.escapePokegramHtml(item.name)} · x${item.quantity}</option>`;
    }).join('');
    const pokemonOptions = pokemon.map((member) => `<option value="pokemon:${member.id}">POKÉMON · ${this.escapePokegramHtml(member.nickname)} · Nv. ${member.level}${member.is_in_box ? ' · NO PC' : ''}</option>`).join('');
    const houseOptions = this.ownedHouses.filter((house) => house.listingPrice === null).map((house) => `<option value="house:${this.escapePokegramHtml(house.propertyId)}">CASA · ${this.escapePokegramHtml(house.title)} · ${this.escapePokegramHtml(house.location)}</option>`).join('');
    const hasAssets = inventory.length > 0 || pokemon.length > 0 || houseOptions.length > 0;
    content.innerHTML = `<div class="pookpe-sell-page"><header class="pookpe-section-heading"><strong>ANUNCIAR NA FEIRA</strong><small>O produto fica reservado até vender ou você retirar a oferta.</small></header><form data-pookpe-form="create-listing" class="pookpe-sell-form"><label for="pookpe-asset">O QUE VOCÊ VAI VENDER?</label><select id="pookpe-asset" name="asset" data-pookpe-asset required><option value="">Escolha um item, Pokémon ou casa</option>${itemOptions ? `<optgroup label="Itens, TMs e HMs">${itemOptions}</optgroup>` : ''}${pokemonOptions ? `<optgroup label="Pokémon disponíveis">${pokemonOptions}</optgroup>` : ''}${houseOptions ? `<optgroup label="Casas próprias">${houseOptions}</optgroup>` : ''}</select><div class="pookpe-form-row" data-pookpe-quantity-wrap><label for="pookpe-quantity">QUANTIDADE</label><input id="pookpe-quantity" name="quantity" type="number" min="1" max="999" value="1" required /></div><label for="pookpe-price">PREÇO TOTAL</label><div class="pookpe-price-field"><span>₽</span><input id="pookpe-price" name="price" type="number" min="1" max="2000000000" step="1" placeholder="0" required /></div><button type="submit" ${!hasAssets ? 'disabled' : ''}>PUBLICAR OFERTA</button><p>O preço é pelo lote anunciado. A transferência é feita automaticamente quando outro jogador compra.</p></form>${!hasAssets ? '<div class="pookpe-empty-state"><strong>Nada disponível para anunciar</strong><span>Seus itens, TMs, HMs, Pokémon e casas aparecerão aqui.</span></div>' : ''}</div>`;
    const asset = content.querySelector<HTMLSelectElement>('[data-pookpe-asset]');
    if (asset) this.updatePookpeQuantityControl(asset);
  }

  private updatePookpeQuantityControl(asset: HTMLSelectElement) {
    const wrapper = document.querySelector<HTMLElement>('#pookpe-content [data-pookpe-quantity-wrap]');
    const quantity = document.getElementById('pookpe-quantity') as HTMLInputElement | null;
    if (!wrapper || !quantity) return;
    const option = asset.selectedOptions[0];
    const selectedPokemon = asset.value.startsWith('pokemon:');
    wrapper.hidden = selectedPokemon || asset.value.startsWith('house:') || !asset.value.startsWith('item:');
    if (!wrapper.hidden) {
      const max = Number(option?.dataset.quantity) || 1;
      quantity.max = String(max);
      if (Number(quantity.value) > max || Number(quantity.value) < 1) quantity.value = '1';
    }
  }

  private async handlePookpeSubmit(form: HTMLFormElement) {
    if (!this.account || this.pookpeActionBusy) return;
    const data = new FormData(form);
    const selection = String(data.get('asset') ?? '');
    const [assetType, assetIdText] = selection.split(':');
    const assetId = Number(assetIdText);
    const price = Number(data.get('price'));
    const quantity = Number(data.get('quantity') ?? 1);
    if (assetType === 'house') {
      const propertyId = selection.slice('house:'.length);
      if (!propertyId || !Number.isSafeInteger(price) || price < 1) {
        this.setPookpeStatus('Escolha uma casa e informe um preço inteiro maior que zero.', 'error');
        return;
      }
      this.pookpeActionBusy = true;
      this.setPookpeStatus('Anunciando casa...');
      try {
        const result = await housesApi.createListing(propertyId, price);
        this.pookpePage = 'houses';
        await this.refreshPookpe(true);
        this.setPookpeStatus(result.message, 'success');
      } catch (error) {
        this.setPookpeStatus(error instanceof Error ? error.message : 'Não foi possível anunciar a casa.', 'error');
      } finally {
        this.pookpeActionBusy = false;
      }
      return;
    }
    if (!Number.isSafeInteger(assetId) || assetId <= 0 || (assetType !== 'item' && assetType !== 'pokemon')) {
      this.setPookpeStatus('Escolha um item ou Pokémon para anunciar.', 'error');
      return;
    }
    if (!Number.isSafeInteger(price) || price < 1) {
      this.setPookpeStatus('Informe um preço inteiro maior que zero.', 'error');
      return;
    }
    this.pookpeActionBusy = true;
    this.setPookpeStatus('Publicando oferta...');
    try {
      const result = await pookpeApi.createListing({
        ...(assetType === 'item' ? { itemId: assetId, quantity } : { pokemonId: assetId }),
        price,
      });
      this.pookpePage = 'mine';
      await this.refreshPookpe(true);
      this.setPookpeStatus(result.message, 'success');
    } catch (error) {
      this.setPookpeStatus(error instanceof Error ? error.message : 'Não foi possível publicar a oferta.', 'error');
    } finally {
      this.pookpeActionBusy = false;
    }
  }

  private async handlePookpeAction(button: HTMLButtonElement) {
    if (!this.account || this.pookpeActionBusy) return;
    const listingId = Number(button.dataset.listingId);
    if (!Number.isSafeInteger(listingId) || listingId <= 0) return;
    this.pookpeActionBusy = true;
    try {
      if (button.dataset.pookpeAction === 'buy') {
        this.setPookpeStatus('Concluindo compra...');
        const result = await pookpeApi.buy(listingId);
        await this.refreshPookpe(true);
        this.setPookpeStatus(`${result.message} Total: ₽ ${new Intl.NumberFormat('pt-BR').format(result.price)}.`, 'success');
      } else if (button.dataset.pookpeAction === 'cancel') {
        const result = await pookpeApi.cancel(listingId);
        await this.refreshPookpe(true);
        this.setPookpeStatus(result.message, 'success');
      }
    } catch (error) {
      this.setPookpeStatus(error instanceof Error ? error.message : 'Não foi possível concluir essa ação.', 'error');
    } finally {
      this.pookpeActionBusy = false;
    }
  }

  private async handlePookpeHouseAction(button: HTMLButtonElement) {
    if (!this.account || this.pookpeActionBusy) return;
    this.pookpeActionBusy = true;
    try {
      const action = button.dataset.houseAction;
      if (action === 'customize') {
        const propertyId = button.dataset.propertyId;
        const house = this.ownedHouses.find((candidate) => candidate.propertyId === propertyId);
        if (!house) throw new Error('Não foi possível encontrar essa casa.');
        this.openPokeimoveis(house.propertyId);
        return;
      }
      const listingId = Number(button.dataset.listingId);
      if (!Number.isSafeInteger(listingId) || listingId <= 0) return;
      if (action === 'buy') {
        const result = await housesApi.buyListing(listingId);
        this.setPookpeStatus(`${result.message} Total: ₽ ${new Intl.NumberFormat('pt-BR').format(result.price)}.`, 'success');
      } else if (action === 'cancel') {
        const result = await housesApi.cancelListing(listingId);
        this.setPookpeStatus(result.message, 'success');
      }
      await this.refreshPookpe(false);
    } catch (error) {
      this.setPookpeStatus(error instanceof Error ? error.message : 'Não foi possível concluir essa ação.', 'error');
    } finally {
      this.pookpeActionBusy = false;
    }
  }

  private async openHouseChest(chest: HouseFurniture) {
    if (!this.currentPropertyId || this.houseChestBusy) return;
    const screen = document.getElementById('house-chest-screen');
    if (!screen) return;
    this.stopPlayer();
    this.resetMovementKeys();
    this.houseChestFurnitureId = chest.id;
    this.houseChestOpen = true;
    this.houseChestCapacity = chest.item_key === 'large-chest' ? 30 : 10;
    screen.hidden = false;
    const title = document.getElementById('house-chest-title');
    if (title) title.textContent = chest.item_key === 'large-chest' ? 'BAÚ REFORÇADO' : 'BAÚ PEQUENO';
    this.setHouseChestStatus('Abrindo o baú…');
    try {
      const contents = await housesApi.chest(this.currentPropertyId, chest.id);
      this.houseChestItems = contents.items;
      this.houseChestInventory = contents.inventory;
      this.houseChestCapacity = contents.capacity;
      this.renderHouseChest();
      this.setHouseChestStatus('Escolha quantos itens quer guardar ou retirar.');
    } catch (error) {
      this.houseChestItems = [];
      this.houseChestInventory = [];
      this.renderHouseChest();
      this.setHouseChestStatus(error instanceof Error ? error.message : 'Não foi possível abrir o baú.', true);
    }
  }

  private async openHouseBreeding(machine: HouseFurniture) {
    if (!this.currentPropertyId || this.houseBreedingBusy) return;
    const screen = document.getElementById('house-breeding-screen');
    if (!screen) return;
    this.stopPlayer();
    this.resetMovementKeys();
    this.houseBreedingFurnitureId = machine.id;
    this.houseBreedingOpen = true;
    this.houseBreedingStatus = { active: false, progress: 0, spriteIndex: 0, ready: false, remainingMs: 0, parentIds: null, offspringSpeciesId: null, startedAtMs: null, completesAtMs: null };
    screen.hidden = false;
    const [storage] = await Promise.all([
      battleApi.getPokemonStorage().catch(() => ({ team: [...this.playerTeam], stored: [] })),
      this.refreshHouseBreedingStatus(),
    ]);
    if (!this.houseBreedingOpen || this.houseBreedingFurnitureId !== machine.id) return;
    this.houseBreedingParents = [...storage.team, ...storage.stored];
    this.renderHouseBreeding();
    this.houseBreedingPollTimer = window.setInterval(() => void this.refreshHouseBreedingStatus(), 1000);
    if (this.houseBreedingStatus.active) this.setHouseBreedingStatus(this.houseBreedingStatus.ready ? 'O filhote está pronto para sair do ovo.' : `Ovo chocando · ${Math.ceil(this.houseBreedingStatus.remainingMs / 1000)}s restantes.`);
    else this.setHouseBreedingStatus('Escolha um macho e uma fêmea para cruzar.');
  }

  private closeHouseBreeding() {
    const screen = document.getElementById('house-breeding-screen');
    if (!this.houseBreedingOpen || !screen) return;
    screen.hidden = true;
    this.houseBreedingOpen = false;
    this.houseBreedingFurnitureId = null;
    this.houseBreedingBusy = false;
    this.houseBreedingParents = [];
    if (this.houseBreedingPollTimer !== undefined) window.clearInterval(this.houseBreedingPollTimer);
    this.houseBreedingPollTimer = undefined;
    this.resetMovementKeys();
  }

  private setHouseBreedingStatus(message: string, isError = false) {
    const status = document.getElementById('house-breeding-status');
    if (!status) return;
    status.textContent = message;
    status.classList.toggle('is-error', isError);
  }

  private async refreshHouseBreedingStatus() {
    const propertyId = this.currentPropertyId;
    const furnitureId = this.houseBreedingFurnitureId;
    if (!propertyId || !furnitureId || this.houseBreedingPolling) return;
    this.houseBreedingPolling = true;
    try {
      const status = await housesApi.breedingStatus(propertyId, furnitureId);
      this.houseBreedingStatus = status;
      this.currentHouseFurniture = this.currentHouseFurniture.map((item) => item.id === furnitureId
        ? { ...item, breeding_started_at_ms: status.startedAtMs, breeding_completes_at_ms: status.completesAtMs }
        : item);
      this.updateBreedingMachineImage(furnitureId, status.spriteIndex);
      if (this.houseBreedingOpen) {
        this.renderHouseBreeding();
        if (status.active && !this.houseBreedingBusy) this.setHouseBreedingStatus(status.ready ? 'O filhote está pronto para sair do ovo.' : `Ovo chocando · ${Math.ceil(status.remainingMs / 1000)}s restantes.`);
      }
    } catch (error) {
      if (this.houseBreedingOpen) this.setHouseBreedingStatus(error instanceof Error ? error.message : 'Não foi possível consultar o ovo.', true);
    } finally {
      this.houseBreedingPolling = false;
    }
  }

  private renderHouseBreeding() {
    const father = document.getElementById('house-breeding-father') as HTMLSelectElement | null;
    const mother = document.getElementById('house-breeding-mother') as HTMLSelectElement | null;
    const start = document.getElementById('house-breeding-start') as HTMLButtonElement | null;
    const collect = document.getElementById('house-breeding-collect') as HTMLButtonElement | null;
    if (!father || !mother || !start || !collect) return;
    const selectedFather = father.value;
    const selectedMother = mother.value;
    const optionHtml = (pokemon: PlayerPokemon) => {
      const ivs = ['hp', 'attack', 'defense', 'sp_attack', 'sp_defense', 'speed'].map((key) => pokemon[`iv_${key}` as keyof PlayerPokemon] ?? 0).join('/');
      const evs = ['hp', 'attack', 'defense', 'sp_attack', 'sp_defense', 'speed'].map((key) => pokemon[`ev_${key}` as keyof PlayerPokemon] ?? 0).join('/');
      return `<option value="${pokemon.id}">${this.escapePokegramHtml(pokemon.nickname || pokemon.species.name)} · Nv. ${pokemon.level} · IV ${ivs} · EV ${evs}</option>`;
    };
    const males = this.houseBreedingParents.filter((pokemon) => pokemon.gender === 'M');
    const females = this.houseBreedingParents.filter((pokemon) => pokemon.gender === 'F');
    father.innerHTML = `<option value="">${males.length ? 'Escolha o pai' : 'Nenhum macho disponível'}</option>${males.map(optionHtml).join('')}`;
    mother.innerHTML = `<option value="">${females.length ? 'Escolha a mãe' : 'Nenhuma fêmea disponível'}</option>${females.map(optionHtml).join('')}`;
    if ([...father.options].some((option) => option.value === selectedFather)) father.value = selectedFather;
    if ([...mother.options].some((option) => option.value === selectedMother)) mother.value = selectedMother;

    const status = this.houseBreedingStatus;
    if (status.active && status.parentIds) {
      father.value = String(status.parentIds[0]);
      mother.value = String(status.parentIds[1]);
    }
    const active = status.active;
    const ready = active && status.ready;
    father.disabled = active || this.houseBreedingBusy;
    mother.disabled = active || this.houseBreedingBusy;
    start.disabled = this.houseBreedingBusy || active || !father.value || !mother.value || father.value === mother.value;
    collect.hidden = !ready;
    collect.disabled = this.houseBreedingBusy;
    const sprite = document.querySelector<HTMLElement>('#house-breeding-machine-art .house-breeding-machine-sprite');
    if (sprite) sprite.dataset.spriteIndex = String(status.spriteIndex);
    const progressLabel = document.getElementById('house-breeding-progress-label');
    const progressBar = document.getElementById('house-breeding-progress-bar') as HTMLElement | null;
    const progressCopy = document.getElementById('house-breeding-progress-copy');
    if (progressLabel) progressLabel.textContent = !active ? 'SEM OVO' : ready ? 'OVO PRONTO · 100%' : `OVO EM FORMAÇÃO · ${status.progress}%`;
    if (progressBar) progressBar.style.width = `${active ? status.progress : 0}%`;
    if (progressCopy) progressCopy.textContent = !active
      ? 'Selecione um macho e uma fêmea para começar.'
      : ready ? 'O filhote já pode sair do ovo.' : `Ovo chocando · ${Math.ceil(status.remainingMs / 1000)}s restantes.`;
  }

  private async startHouseBreeding() {
    const propertyId = this.currentPropertyId;
    const furnitureId = this.houseBreedingFurnitureId;
    const fatherId = Number((document.getElementById('house-breeding-father') as HTMLSelectElement | null)?.value);
    const motherId = Number((document.getElementById('house-breeding-mother') as HTMLSelectElement | null)?.value);
    if (!propertyId || !furnitureId || !fatherId || !motherId || fatherId === motherId || this.houseBreedingBusy) return;
    this.houseBreedingBusy = true;
    this.renderHouseBreeding();
    this.setHouseBreedingStatus('Iniciando o cruzamento…');
    try {
      const result = await housesApi.startBreeding(propertyId, furnitureId, fatherId, motherId);
      this.houseBreedingStatus = result;
      this.setHouseBreedingStatus(result.message);
      await this.refreshHouseBreedingStatus();
    } catch (error) {
      this.setHouseBreedingStatus(error instanceof Error ? error.message : 'Não foi possível iniciar o cruzamento.', true);
    } finally {
      this.houseBreedingBusy = false;
      this.renderHouseBreeding();
    }
  }

  private async collectHouseBreeding() {
    const propertyId = this.currentPropertyId;
    const furnitureId = this.houseBreedingFurnitureId;
    if (!propertyId || !furnitureId || !this.houseBreedingStatus.ready || this.houseBreedingBusy) return;
    this.houseBreedingBusy = true;
    this.renderHouseBreeding();
    this.setHouseBreedingStatus('Retirando o filhote…');
    try {
      const result = await housesApi.collectBreeding(propertyId, furnitureId);
      await this.refreshPartyIndicator();
      this.houseBreedingParents = [...this.houseBreedingParents.filter((pokemon) => pokemon.id !== result.pokemon.id), result.pokemon];
      const genes = ['hp', 'attack', 'defense', 'sp_attack', 'sp_defense', 'speed'];
      const ivs = genes.map((key) => result.pokemon[`iv_${key}` as keyof PlayerPokemon] ?? 0).join('/');
      this.setHouseBreedingStatus(`${result.message} · IV ${ivs} · EV 0/0/0/0/0/0`);
      await this.refreshHouseBreedingStatus();
    } catch (error) {
      this.setHouseBreedingStatus(error instanceof Error ? error.message : 'Não foi possível retirar o filhote.', true);
    } finally {
      this.houseBreedingBusy = false;
      this.renderHouseBreeding();
    }
  }

  private closeHouseChest() {
    const screen = document.getElementById('house-chest-screen');
    if (!this.houseChestOpen || !screen) return;
    screen.hidden = true;
    this.houseChestOpen = false;
    this.houseChestFurnitureId = null;
    this.houseChestBusy = false;
    this.resetMovementKeys();
  }

  private setHouseChestStatus(message: string, isError = false) {
    const status = document.getElementById('house-chest-status');
    if (!status) return;
    status.textContent = message;
    status.classList.toggle('is-error', isError);
  }

  private renderHouseChest() {
    const inventory = document.getElementById('house-chest-inventory');
    const stored = document.getElementById('house-chest-items');
    if (!inventory || !stored) return;
    const storedQuantity = this.houseChestItems.reduce((total, item) => total + item.quantity, 0);
    const availableCapacity = Math.max(0, this.houseChestCapacity - storedQuantity);
    const capacityLabel = document.getElementById('house-chest-capacity');
    if (capacityLabel) capacityLabel.textContent = `${storedQuantity} / ${this.houseChestCapacity} itens`;
    inventory.innerHTML = this.houseChestInventory.filter((item) => item.quantity > 0).map((item) => {
      const sprite = itemSpriteUrl(item.name);
      const maxDeposit = Math.min(item.quantity, availableCapacity);
      return `<article class="house-chest-row"><span>${sprite ? `<img src="${this.escapePokegramHtml(sprite)}" alt="" />` : ''}<strong>${this.escapePokegramHtml(item.name)} ×${item.quantity}</strong><small>${this.escapePokegramHtml(item.category)}</small></span><input data-chest-quantity type="number" min="1" max="${maxDeposit}" value="1" aria-label="Quantidade de ${this.escapePokegramHtml(item.name)}" /><button type="button" data-chest-action="deposit" data-inventory-item-id="${item.id}" ${this.houseChestBusy || availableCapacity === 0 ? 'disabled' : ''}>GUARDAR</button></article>`;
    }).join('') || '<p class="house-chest-empty">Sua mochila não tem itens para guardar.</p>';
    stored.innerHTML = this.houseChestItems.map((item) => {
      const sprite = itemSpriteUrl(item.name);
      return `<article class="house-chest-row"><span>${sprite ? `<img src="${this.escapePokegramHtml(sprite)}" alt="" />` : ''}<strong>${this.escapePokegramHtml(item.name)} ×${item.quantity}</strong><small>${this.escapePokegramHtml(item.category)}</small></span><input data-chest-quantity type="number" min="1" max="${item.quantity}" value="1" aria-label="Quantidade de ${this.escapePokegramHtml(item.name)}" /><button type="button" data-chest-action="withdraw" data-chest-item-id="${item.id}" ${this.houseChestBusy ? 'disabled' : ''}>RETIRAR</button></article>`;
    }).join('') || '<p class="house-chest-empty">O baú está vazio.</p>';
  }

  private async transferChestItem(direction: 'deposit' | 'withdraw', itemId: number, quantity: number) {
    const propertyId = this.currentPropertyId;
    const furnitureId = this.houseChestFurnitureId;
    if (!propertyId || !furnitureId || this.houseChestBusy || !Number.isSafeInteger(itemId) || itemId <= 0) return;
    this.houseChestBusy = true;
    this.renderHouseChest();
    this.setHouseChestStatus(direction === 'deposit' ? 'Guardando itens…' : 'Retirando itens…');
    try {
      const contents = direction === 'deposit'
        ? await housesApi.depositChestItem(propertyId, furnitureId, itemId, quantity)
        : await housesApi.withdrawChestItem(propertyId, furnitureId, itemId, quantity);
      this.houseChestItems = contents.items;
      this.houseChestInventory = contents.inventory;
      this.houseChestCapacity = contents.capacity;
      this.inventoryItems = contents.inventory;
      this.renderHouseChest();
      this.setHouseChestStatus(direction === 'deposit' ? 'Itens guardados no baú.' : 'Itens retirados e enviados à mochila.');
    } catch (error) {
      this.setHouseChestStatus(error instanceof Error ? error.message : 'Não foi possível mover os itens.', true);
    } finally {
      this.houseChestBusy = false;
      this.renderHouseChest();
    }
  }

  private houseStyleLabel(style: HouseInteriorStyle) {
    return style === 'modern' ? 'Moderno' : style === 'garden' ? 'Jardim' : 'Clássico';
  }

  private hasTmCase() {
    return this.inventoryItems.some((item) => item.name.trim().toLowerCase() === 'tm case' && item.quantity > 0);
  }

  private async openPokeMart(store: 'pokemart' | 'boxstore' | 'tmshop' = 'pokemart') {
    const storeTitle = store === 'boxstore' ? 'BOX STORE' : store === 'tmshop' ? 'LOJA DE TMs' : 'POKÉ MART';
    if (!this.account) {
      this.showMessage(storeTitle, 'Entre na sua conta para comprar itens e salvar sua mochila.');
      return;
    }
    const screen = document.getElementById('pokemart-screen');
    if (!screen || this.pokemartBusy) return;
    this.resetMovementKeys();
    this.stopPlayer();
    this.pokemartStore = store;
    this.pokemartCategory = 'ALL';
    this.pokemartQuantity = 1;
    this.pokemartStatus = 'Carregando o catálogo...';
    this.pokemartProducts = [];
    this.pokemartSelectedKey = null;
    this.pokemartBusy = true;
    screen.hidden = false;
    this.renderPokeMart();
    try {
      const [catalog, accountState, inventory] = await Promise.all([
        battleApi.getShopCatalog(store),
        authApi.me(),
        battleApi.getInventory(),
      ]);
      if (this.account?.trainerId !== accountState.account.trainerId) return;
      this.pokemartProducts = catalog.products;
      this.account = accountState.account;
      this.money = accountState.account.money;
      this.inventoryItems = inventory;
      this.pokemartSelectedKey = catalog.products[0]?.key ?? null;
      this.pokemartStatus = store === 'boxstore'
        ? 'Bem-vindo à Box Store! Escolha sua Box Normal, Rara ou Épica.'
        : store === 'tmshop'
          ? 'Bem-vindo à Loja de TMs! É necessário ter a TM Case para comprar.'
          : 'Bem-vindo ao PokéMart. Escolha seus itens e leve-os para a aventura.';
      this.loadMoney();
      this.updateAccountControls();
    } catch (error) {
      this.pokemartStatus = error instanceof Error ? error.message : 'Não foi possível carregar a loja.';
    } finally {
      this.pokemartBusy = false;
      this.renderPokeMart();
    }
  }

  private closePokeMart() {
    const screen = document.getElementById('pokemart-screen');
    if (screen) screen.hidden = true;
    this.resetMovementKeys();
  }

  private renderPokeMart() {
    const content = document.getElementById('pokemart-content');
    const detail = document.getElementById('pokemart-detail');
    const balance = document.getElementById('pokemart-money-value');
    const status = document.getElementById('pokemart-status');
    if (!content || !detail) return;
    if (balance) balance.textContent = `₽ ${new Intl.NumberFormat('pt-BR').format(this.money)}`;
    if (status) {
      const isError = this.pokemartStatus.startsWith('Não')
        || this.pokemartStatus.startsWith('Erro')
        || this.pokemartStatus.includes('insuficiente');
      const isSuccess = this.pokemartStatus.includes('comprada') || this.pokemartStatus.includes('vendido');
      status.textContent = this.pokemartStatus;
      status.classList.toggle('is-error', isError);
      status.classList.toggle('is-success', isSuccess);
    }
    const isBoxStore = this.pokemartStore === 'boxstore';
    const isTmShop = this.pokemartStore === 'tmshop';
    const tabsNav = document.querySelector<HTMLElement>('#pokemart-screen .pookpe-tabs');
    if (tabsNav) tabsNav.hidden = isBoxStore || isTmShop;
    document.querySelectorAll<HTMLButtonElement>('[data-pokemart-category]').forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.pokemartCategory === this.pokemartCategory));
    });

    const products = this.pokemartCategory === 'ALL'
      ? this.pokemartProducts
      : this.pokemartProducts.filter((product) => product.category === this.pokemartCategory);
    const selected = products.find((product) => product.key === this.pokemartSelectedKey) ?? products[0] ?? null;
    if (selected) this.pokemartSelectedKey = selected.key;
    content.innerHTML = products.length
      ? products.map((product) => {
        const sprite = itemSpriteUrl(product.name);
        const categoryName = isBoxStore
          ? 'BOX DE ITENS'
          : isTmShop ? 'TÉCNICA'
            : product.category === 'POKEBALL' ? 'POKÉ BOLA' : product.category === 'POTION' ? 'MEDICINA' : 'CAMPO';
        return `<button type="button" class="pokemart-product${product.key === selected?.key ? ' is-selected' : ''}" data-pokemart-product="${this.escapePokegramHtml(product.key)}" aria-pressed="${product.key === selected?.key}"><img src="${this.escapePokegramHtml(sprite)}" alt="" loading="lazy" /><small>${categoryName}</small><strong>${this.escapePokegramHtml(product.name)}</strong><em>₽ ${new Intl.NumberFormat('pt-BR').format(product.price)}</em></button>`;
      }).join('')
      : `<p class="pokemart-empty">${this.pokemartBusy ? 'Carregando produtos...' : 'Nenhum produto nesta categoria.'}</p>`;

    if (!selected) {
      detail.innerHTML = isBoxStore
        ? '<strong>Bem-vindo à Box Store</strong><p>Selecione uma Box para ver os detalhes e comprar.</p>'
        : isTmShop ? '<strong>Bem-vindo à Loja de TMs</strong><p>Selecione uma técnica para ver os detalhes e comprar.</p>'
          : '<strong>Bem-vindo ao PokéMart</strong><p>Escolha uma categoria e selecione um produto para ver os detalhes.</p>';
      return;
    }
    const sprite = itemSpriteUrl(selected.name);
    const ownedQuantity = this.inventoryItems.find((item) => item.name === selected.name)?.quantity ?? 0;
    const total = selected.price * this.pokemartQuantity;
    const detailKind = isBoxStore
      ? 'BOX DE ITENS'
      : isTmShop ? 'TÉCNICA POKÉMON'
        : selected.category === 'POKEBALL' ? 'POKÉ BOLA' : selected.category === 'POTION' ? 'MEDICINA' : 'CAMPO';
    const missingTmCase = isTmShop && !this.hasTmCase();
    detail.innerHTML = `<div class="pokemart-detail-art"><img src="${this.escapePokegramHtml(sprite)}" alt="" /></div><span class="pookpe-detail-kind">${detailKind}</span><strong>${this.escapePokegramHtml(selected.name)}</strong><p>${this.escapePokegramHtml(selected.description)}</p><p class="pokemart-hint">Na sua mochila: ×${ownedQuantity}</p>${missingTmCase ? '<p class="pokemart-hint">Você precisa da TM Case para comprar TMs.</p>' : ''}<div class="pokemart-price">₽ ${new Intl.NumberFormat('pt-BR').format(selected.price)} cada</div><label class="pokemart-quantity" for="pokemart-quantity">QUANTIDADE<input id="pokemart-quantity" type="number" min="1" max="99" step="1" value="${this.pokemartQuantity}" ${this.pokemartBusy ? 'disabled' : ''} /></label><div id="pokemart-purchase-total" class="pokemart-price">TOTAL · ₽ ${new Intl.NumberFormat('pt-BR').format(total)}</div><button class="pokemart-buy" type="button" data-pokemart-buy ${this.pokemartBusy || total > this.money || missingTmCase ? 'disabled' : ''}>${this.pokemartBusy ? 'PROCESSANDO...' : 'COMPRAR'}</button>`;
    const nugget = this.inventoryItems.find((item) => item.name === 'Nugget' && item.quantity > 0);
    if (!isBoxStore && nugget) {
      const nuggetTotal = nugget.quantity * 5_000;
      detail.insertAdjacentHTML('beforeend', `<section class="pokemart-nugget-sale"><strong>VENDER NUGGETS · ×${nugget.quantity}</strong><span>₽ 5.000 cada</span><button class="pokemart-buy" type="button" data-pokemart-sell-nuggets ${this.pokemartBusy ? 'disabled' : ''}>${this.pokemartBusy ? 'PROCESSANDO...' : `VENDER TODOS · ₽ ${new Intl.NumberFormat('pt-BR').format(nuggetTotal)}`}</button></section>`);
    }
  }

  private updatePokeMartPurchaseTotal() {
    const product = this.pokemartProducts.find((item) => item.key === this.pokemartSelectedKey);
    if (!product) return;
    const total = product.price * this.pokemartQuantity;
    const totalLabel = document.getElementById('pokemart-purchase-total');
    if (totalLabel) totalLabel.textContent = `TOTAL · ₽ ${new Intl.NumberFormat('pt-BR').format(total)}`;
    const button = document.querySelector<HTMLButtonElement>('[data-pokemart-buy]');
    if (button) button.disabled = this.pokemartBusy || total > this.money || (this.pokemartStore === 'tmshop' && !this.hasTmCase());
  }

  private async purchasePokeMartItem() {
    const product = this.pokemartProducts.find((item) => item.key === this.pokemartSelectedKey);
    if (!product || !this.account || this.pokemartBusy) return;
    if (this.pokemartStore === 'tmshop' && !this.hasTmCase()) {
      this.pokemartStatus = 'Você precisa ter a TM Case para comprar TMs.';
      this.renderPokeMart();
      return;
    }
    if (!Number.isSafeInteger(this.pokemartQuantity) || this.pokemartQuantity < 1 || this.pokemartQuantity > 99) {
      this.pokemartStatus = 'Escolha uma quantidade entre 1 e 99.';
      this.renderPokeMart();
      return;
    }
    this.pokemartBusy = true;
    this.pokemartStatus = 'Concluindo compra...';
    this.renderPokeMart();
    try {
      const result = await battleApi.purchaseShopItem(product.key, this.pokemartQuantity);
      this.money = result.money;
      this.account = { ...this.account, money: result.money };
      const currentIndex = this.inventoryItems.findIndex((item) => item.name === result.item.name);
      if (currentIndex >= 0) this.inventoryItems[currentIndex] = result.item;
      else this.inventoryItems.push(result.item);
      this.loadMoney();
      this.updateAccountControls();
      this.pokemartStatus = result.message;
      this.pokemartQuantity = 1;
    } catch (error) {
      this.pokemartStatus = error instanceof Error ? error.message : 'Não foi possível concluir a compra.';
    } finally {
      this.pokemartBusy = false;
      this.renderPokeMart();
    }
  }

  private async sellNuggetsAtPokeMart() {
    const nugget = this.inventoryItems.find((item) => item.name === 'Nugget' && item.quantity > 0);
    if (!nugget || !this.account || this.pokemartBusy || this.pokemartStore !== 'pokemart') return;
    this.pokemartBusy = true;
    this.pokemartStatus = 'Vendendo Nuggets...';
    this.renderPokeMart();
    try {
      const result = await battleApi.sellNuggets(nugget.id);
      this.money = result.money;
      this.account = { ...this.account, money: result.money };
      this.inventoryItems = await battleApi.getInventory();
      this.loadMoney();
      this.updateAccountControls();
      this.pokemartStatus = result.message;
    } catch (error) {
      this.pokemartStatus = error instanceof Error ? error.message : 'Não foi possível vender os Nuggets.';
    } finally {
      this.pokemartBusy = false;
      this.renderPokeMart();
    }
  }

  private async openPokeimoveis(propertyId?: string) {
    if (!this.account) { this.showMessage('POKEIMÓVEIS', 'Entre na sua conta para administrar suas casas.'); return; }
    const screen = document.getElementById('pokeimoveis-screen');
    const home = document.getElementById('game-quick-menu-dock');
    if (!screen || !home) return;
    this.stopPokegramPolling();
    home.hidden = true;
    for (const id of ['pokegram-screen', 'pookpe-screen']) {
      const other = document.getElementById(id);
      if (other) other.hidden = true;
    }
    screen.hidden = false;
    this.pokeimoveisTab = propertyId ? 'customize' : 'houses';
    try {
      const [owned, catalog, account] = await Promise.all([housesApi.owned(), housesApi.catalog(), authApi.me()]);
      this.ownedHouses = owned.houses;
      this.pokeimoveisCatalog = catalog.items;
      this.account = account.account;
      this.money = account.account.money;
      this.loadMoney();
      this.pokeimoveisSelectedHouseId = propertyId && owned.houses.some((house) => house.propertyId === propertyId)
        ? propertyId : this.pokeimoveisSelectedHouseId && owned.houses.some((house) => house.propertyId === this.pokeimoveisSelectedHouseId)
          ? this.pokeimoveisSelectedHouseId : owned.houses[0]?.propertyId ?? null;
      if (this.pokeimoveisSelectedHouseId) {
        const selectedHouse = owned.houses.find((house) => house.propertyId === this.pokeimoveisSelectedHouseId)!;
        this.currentPropertyId = selectedHouse.propertyId;
        this.currentInteriorStyle = selectedHouse.interiorStyle;
      }
      await this.refreshPokeimoveisHouseData();
      this.renderPokeimoveis();
      this.setPokeimoveisStatus(owned.houses.length ? '' : 'Compre sua primeira casa no Pookpe para começar a personalizar.');
    } catch (error) {
      this.renderPokeimoveis();
      this.setPokeimoveisStatus(error instanceof Error ? error.message : 'Não foi possível carregar os imóveis.', true);
    }
  }

  private closePokeimoveis() {
    const screen = document.getElementById('pokeimoveis-screen');
    if (screen) screen.hidden = true;
    this.showGameQuickMenu();
  }

  private setPokeimoveisStatus(message: string, isError = false, prominent = false) {
    const status = document.getElementById('pokeimoveis-status');
    if (!status) return;
    status.textContent = message;
    status.classList.toggle('is-error', isError);
    status.classList.toggle('is-success', Boolean(message) && !isError);
    status.classList.toggle('is-prominent', Boolean(message) || prominent);
  }

  private async refreshPokeimoveisHouseData() {
    const propertyId = this.pokeimoveisSelectedHouseId;
    if (!propertyId) { this.pokeimoveisFurniture = []; this.pokeimoveisVisitors = []; return; }
    try {
      const [furniture, visitors] = await Promise.all([housesApi.furniture(propertyId), housesApi.visitors(propertyId)]);
      this.pokeimoveisFurniture = furniture.furniture;
      this.pokeimoveisVisitors = visitors.visitors;
    } catch { this.pokeimoveisFurniture = []; this.pokeimoveisVisitors = []; }
  }

  private async selectPokeimoveisHouse(propertyId: string | null) {
    this.pokeimoveisSelectedHouseId = propertyId;
    const house = this.ownedHouses.find((entry) => entry.propertyId === propertyId);
    if (house) { this.currentPropertyId = house.propertyId; this.currentInteriorStyle = house.interiorStyle; }
    await this.refreshPokeimoveisHouseData();
    this.renderPokeimoveis();
  }

  private renderPokeimoveis() {
    const content = document.getElementById('pokeimoveis-content');
    const detail = document.getElementById('pokeimoveis-detail');
    if (!content || !detail) return;
    const house = this.ownedHouses.find((entry) => entry.propertyId === this.pokeimoveisSelectedHouseId);
    const balance = document.getElementById('pokeimoveis-money');
    const count = document.getElementById('pokeimoveis-house-count');
    if (balance) balance.textContent = `₽ ${new Intl.NumberFormat('pt-BR').format(this.money)}`;
    if (count) count.textContent = String(this.ownedHouses.length);
    document.querySelectorAll<HTMLButtonElement>('[data-pokeimoveis-tab]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.pokeimoveisTab === this.pokeimoveisTab)));
    if (!house) {
      content.innerHTML = `<div class="pokeimoveis-empty"><strong>VOCÊ AINDA NÃO TEM UMA CASA</strong><p>Visite o Pookpe para comprar uma propriedade. Depois ela aparecerá aqui para personalização.</p><button type="button" data-pokeimoveis-action="open-market">ABRIR POOKPE</button></div>`;
      detail.innerHTML = `<div class="pookpe-detail-art pookpe-house-art"><img src="${itemSpriteUrl('town-map')}" alt="" /></div><strong>Seu espaço</strong><p>Escolha uma casa para mudar o interior, comprar móveis e controlar visitas.</p>`;
      return;
    }
    if (this.pokeimoveisTab === 'houses') {
      content.innerHTML = `<div class="pokeimoveis-house-grid">${this.ownedHouses.map((entry) => `<button type="button" data-pokeimoveis-house="${this.escapePokegramHtml(entry.propertyId)}" class="pokeimoveis-house-card${entry.propertyId === house.propertyId ? ' is-selected' : ''}"><img src="${itemSpriteUrl('town-map')}" alt="" /><small>${this.escapePokegramHtml(entry.location)}</small><strong>${this.escapePokegramHtml(entry.title)}</strong><span>Interior ${this.houseStyleLabel(entry.interiorStyle)}</span></button>`).join('')}</div>`;
    } else if (this.pokeimoveisTab === 'customize') {
      content.innerHTML = `<section class="pokeimoveis-section"><header><strong>PERSONALIZAR · ${this.escapePokegramHtml(house.title)}</strong><span>Interior e nome da casa</span></header><form class="pokeimoveis-rename" data-pokeimoveis-form="rename"><label for="pokeimoveis-house-name">NOME DA CASA</label><div><input id="pokeimoveis-house-name" name="title" maxlength="32" minlength="2" value="${this.escapePokegramHtml(house.title)}" required /><button type="submit">SALVAR NOME</button></div></form><h3>ESTILO DO INTERIOR</h3><div class="house-style-options"><button type="button" data-house-style="classic" aria-pressed="${house.interiorStyle === 'classic'}"><i class="house-style-swatch classic"></i><strong>CLÁSSICO</strong><small>Madeira e tons quentes</small></button><button type="button" data-house-style="modern" aria-pressed="${house.interiorStyle === 'modern'}"><i class="house-style-swatch modern"></i><strong>MODERNO</strong><small>Linhas claras e azul</small></button><button type="button" data-house-style="garden" aria-pressed="${house.interiorStyle === 'garden'}"><i class="house-style-swatch garden"></i><strong>JARDIM</strong><small>Verde e aconchego</small></button></div><h3>COLOQUE SEUS MÓVEIS</h3>${this.renderFurniturePlacementGrid()}</section>`;
    } else if (this.pokeimoveisTab === 'shop') {
      content.innerHTML = `<section class="pokeimoveis-section"><header><strong>LOJA DE MÓVEIS</strong><span>Compre e depois escolha um espaço no interior</span></header><div class="pokeimoveis-shop-grid">${this.pokeimoveisCatalog.map((item) => `<article class="pokeimoveis-product">${this.renderHouseFurniturePreview(item)}<strong>${this.escapePokegramHtml(item.name)}</strong><p>${this.escapePokegramHtml(item.description)}</p><span>${item.future ? 'EM BREVE' : `₽ ${new Intl.NumberFormat('pt-BR').format(item.price)}`}</span><button type="button" data-pokeimoveis-action="buy" data-item-key="${item.key}" ${item.future ? 'disabled' : ''}>${item.future ? 'EM BREVE' : 'COMPRAR'}</button></article>`).join('')}</div><h3>SEUS MÓVEIS · ${this.pokeimoveisFurniture.length}</h3>${this.renderFurniturePlacementGrid()}</section>`;
    } else {
      content.innerHTML = `<section class="pokeimoveis-section"><header><strong>ACESSO À CASA</strong><span>Autorize outro treinador pelo ID para visitar seu interior.</span></header><form class="pokeimoveis-rename" data-pokeimoveis-form="visitor"><label for="pokeimoveis-visitor-id">ID DO TREINADOR</label><div><input id="pokeimoveis-visitor-id" name="guestTrainerId" type="number" min="1" step="1" placeholder="Ex.: 12345" required /><button type="submit">LIBERAR ACESSO</button></div></form><div class="pokeimoveis-visitors">${this.pokeimoveisVisitors.length ? this.pokeimoveisVisitors.map((visitor) => `<article><span><strong>${this.escapePokegramHtml(visitor.trainer_name)}</strong><small>Treinador #${visitor.guest_trainer_id}</small></span><button type="button" data-pokeimoveis-action="remove-visitor" data-visitor-id="${visitor.guest_trainer_id}">REMOVER</button></article>`).join('') : '<p>Nenhum visitante autorizado ainda.</p>'}</div></section>`;
    }
    const sellHouseAction = this.pokeimoveisTab === 'houses'
      ? '<p class="pokeimoveis-sale-note">Os móveis ficam com a casa; itens guardados nos baús voltam à mochila.</p><button class="pokeimoveis-sell-house" type="button" data-pokeimoveis-action="sell">VENDER CASA · ₽ 20.000</button>'
      : '';
    detail.innerHTML = `<div class="pookpe-detail-art pookpe-house-art"><img src="${itemSpriteUrl('town-map')}" alt="" /></div><span class="pookpe-detail-kind">${this.escapePokegramHtml(house.location)}</span><strong>${this.escapePokegramHtml(house.title)}</strong><p>Interior ${this.houseStyleLabel(house.interiorStyle).toLowerCase()} · ${this.pokeimoveisFurniture.length} móveis colocados.</p><p>Proprietário: você.</p><button class="bag-action-button is-primary" type="button" data-pokeimoveis-action="visit">ENTRAR NA CASA</button>${sellHouseAction}`;
  }

  private renderFurniturePlacementGrid() {
    if (!this.pokeimoveisFurniture.length) return '<p class="pokeimoveis-hint">Compre móveis na aba COMPRAR. Eles ficam disponíveis aqui para posicionar.</p>';
    const selected = this.pokeimoveisFurniture.find((item) => item.id === this.pokeimoveisSelectedFurnitureId) ?? this.pokeimoveisFurniture.find((item) => item.grid_x === null) ?? this.pokeimoveisFurniture[0];
    const cells: string[] = [];
    for (let y = 1; y <= 8; y++) {
      for (let x = 1; x <= 10; x++) {
        const placed = this.pokeimoveisFurniture.find((item) => item.grid_x !== null && item.grid_y === y
          && x >= item.grid_x && x < item.grid_x + houseFurnitureWidth(item.item_key));
        if (placed && placed.grid_x !== x) continue;
        const span = placed ? houseFurnitureWidth(placed.item_key) : 1;
        const wideCandidate = !placed && selected?.item_key === 'poke-pc' && x < 10;
        const cannotFitWideItem = selected?.item_key === 'poke-pc' && x + 1 > 10;
        const disabled = !selected || cannotFitWideItem || Boolean(placed && placed.id !== selected.id);
        const classes = [
          'pokeimoveis-placement-cell',
          placed ? 'is-occupied' : '',
          placed?.item_key === 'poke-pc' ? 'is-wide' : '',
          wideCandidate ? 'can-place-wide' : '',
          placed?.id === selected?.id ? 'is-selected' : '',
        ].filter(Boolean).join(' ');
        const title = placed?.item_key === 'poke-pc'
          ? `PC Pokémon · ocupa ${x} e ${x + 1}, linha ${y}`
          : wideCandidate ? `Posicionar o PC nos quadrados ${x} e ${x + 1}, linha ${y}` : `Posição ${x}, ${y}`;
        const content = placed ? this.renderHouseFurnitureIcon(placed.item_key) : '+';
        cells.push(`<button type="button" class="${classes}" style="grid-column:${x} / span ${span};grid-row:${y}" data-pokeimoveis-action="place" data-furniture-id="${this.escapePokegramHtml(selected?.id ?? '')}" data-x="${x}" data-y="${y}" ${disabled ? 'disabled' : ''} aria-label="${title}" title="${title}">${content}</button>`);
      }
    }
    const pcNote = selected?.item_key === 'poke-pc' ? ' O PC ocupa dois quadrados horizontais.' : '';
    return `<div class="pokeimoveis-furniture-placement"><strong class="pokeimoveis-furniture-prompt">SELECIONE UM MÓVEL · ${selected?.grid_x === null ? 'PRONTO PARA POSICIONAR' : 'CLIQUE PARA SELECIONAR OUTRO'}${pcNote}</strong><div class="pokeimoveis-furniture-list">${this.pokeimoveisFurniture.map((item) => `<button type="button" class="pokeimoveis-furniture-choice${item.id === selected?.id ? ' is-selected' : ''}${item.grid_x === null ? ' is-unplaced' : ''}" data-pokeimoveis-furniture="${this.escapePokegramHtml(item.id)}" aria-pressed="${item.id === selected?.id}" title="${this.escapePokegramHtml(this.pokeimoveisCatalog.find((catalog) => catalog.key === item.item_key)?.name ?? item.item_key)}"><span>${this.renderHouseFurnitureIcon(item.item_key)}</span><small>${item.grid_x === null ? 'NÃO COLOCADO' : 'COLOCADO'}</small></button>`).join('')}</div><p>Clique em um espaço livre para posicionar o móvel selecionado.${pcNote}</p><div class="pokeimoveis-placement-grid">${cells.join('')}</div></div>`;
  }

  private renderHouseFurnitureIcon(itemKey: string) {
    if (itemKey === 'poke-pc') return '<span class="house-pc-icon" aria-hidden="true"><i></i><b></b><em></em></span>';
    if (itemKey === 'healing-machine') return '<span class="house-healing-machine-sprite" aria-hidden="true"></span>';
    if (itemKey === 'breeding-machine') return '<span class="house-breeding-machine-sprite" data-sprite-index="0" aria-hidden="true"></span>';
    const positions: Record<string, string> = {
      'small-chest': '-21px -44px', 'large-chest': '-165px -28px',
      'single-bed-green': '-27px -127px', 'single-bed-blue': '-181px -127px',
      'rug-red': '-20px -246px', desk: '-9px -326px', plant: '-146px -408px',
      wardrobe: '-514px -13px', bookcase: '-12px -405px', chair: '-450px -325px',
      fireplace: '-528px -407px', painting: '-684px -408px',
    };
    return `<span class="pokeimoveis-furniture-sprite" style="--furniture-position:${positions[itemKey] ?? '-21px -44px'}" aria-hidden="true"></span>`;
  }

  private renderHouseFurniturePreview(item: HouseFurnitureCatalogItem) {
    if (item.key === 'poke-pc') return '<div class="pokeimoveis-product-art is-house-pc"><span class="house-pc-icon" aria-hidden="true"><i></i><b></b><em></em></span></div>';
    if (item.key === 'healing-machine') return '<div class="pokeimoveis-product-art is-healing-machine"><span class="house-healing-machine-sprite" aria-hidden="true"></span></div>';
    if (item.key === 'breeding-machine') return '<div class="pokeimoveis-product-art is-breeding-machine"><span class="house-breeding-machine-sprite" data-sprite-index="0" aria-hidden="true"></span></div>';
    const positions: Record<string, string> = {
      'small-chest': '-25px -35px', 'large-chest': '-168px -35px',
      'single-bed-green': '-30px -128px', 'single-bed-blue': '-183px -128px',
      'rug-red': '-22px -248px', desk: '-22px -330px', plant: '-150px -425px',
      wardrobe: '-520px -16px', bookcase: '-18px -415px', chair: '-412px -330px',
      fireplace: '-540px -415px', painting: '-690px -330px',
    };
    return `<div class="pokeimoveis-product-art is-atlas" style="--furniture-position:${positions[item.key] ?? '-13px -17px'}" aria-hidden="true"></div>`;
  }

  private async handlePokeimoveisAction(button: HTMLButtonElement) {
    const action = button.dataset.pokeimoveisAction;
    const propertyId = this.pokeimoveisSelectedHouseId;
    if (action === 'open-market') { this.closePokeimoveis(); document.querySelector<HTMLButtonElement>('[data-pookpe-open]')?.click(); return; }
    if (!propertyId) return;
    try {
      if (action === 'buy') {
        const key = button.dataset.itemKey;
        if (!key) return;
        const result = await housesApi.buyFurniture(propertyId, key);
        const me = await authApi.me(); this.account = me.account; this.money = me.account.money; this.loadMoney();
        await this.refreshPokeimoveisHouseData();
        this.pokeimoveisSelectedFurnitureId = [...this.pokeimoveisFurniture].reverse().find((item) => item.item_key === key && item.grid_x === null)?.id ?? this.pokeimoveisSelectedFurnitureId;
        this.setPokeimoveisStatus(result.message, false, true);
      } else if (action === 'place') {
        const id = button.dataset.furnitureId;
        const x = Number(button.dataset.x), y = Number(button.dataset.y);
        if (!id) return;
        const result = await housesApi.placeFurniture(propertyId, id, x, y);
        this.pokeimoveisSelectedFurnitureId = id;
        this.setPokeimoveisStatus(result.message);
        await this.refreshPokeimoveisHouseData();
        this.redrawCurrentHouseInterior();
      } else if (action === 'remove-visitor') {
        const id = Number(button.dataset.visitorId);
        if (!Number.isSafeInteger(id) || id <= 0) return;
        const result = await housesApi.removeVisitor(propertyId, id);
        this.setPokeimoveisStatus(result.message);
        await this.refreshPokeimoveisHouseData();
      } else if (action === 'visit') {
        const house = this.ownedHouses.find((entry) => entry.propertyId === propertyId);
        if (house) {
          this.closePokeimoveis();
          const { furniture } = await housesApi.furniture(propertyId);
          this.enterBuilding(house.title, house.propertyId, house.interiorStyle, furniture);
        }
      } else if (action === 'sell') {
        button.disabled = true;
        button.textContent = 'VENDENDO...';
        const result = await housesApi.sell(propertyId);
        if (this.inBuildingInterior && this.currentPropertyId === propertyId) this.exitBuilding();
        this.money = result.money;
        if (this.account) this.account = { ...this.account, money: result.money };
        this.loadMoney();
        this.updateAccountControls();
        this.ownedHouses = this.ownedHouses.filter((house) => house.propertyId !== propertyId);
        this.pokeimoveisSelectedHouseId = this.ownedHouses[0]?.propertyId ?? null;
        this.pokeimoveisSelectedFurnitureId = null;
        const nextHouse = this.ownedHouses[0];
        this.currentPropertyId = nextHouse?.propertyId ?? null;
        if (nextHouse) this.currentInteriorStyle = nextHouse.interiorStyle;
        this.currentHouseFurniture = [];
        await this.refreshPokeimoveisHouseData();
        this.pokeimoveisTab = 'houses';
        this.setPokeimoveisStatus(result.message, false, true);
      }
      this.renderPokeimoveis();
    } catch (error) {
      button.disabled = false;
      this.setPokeimoveisStatus(error instanceof Error ? error.message : 'Não foi possível concluir esta ação.', true);
    }
  }

  private async handlePokeimoveisForm(form: HTMLFormElement) {
    const propertyId = this.pokeimoveisSelectedHouseId;
    if (!propertyId) return;
    const values = new FormData(form);
    try {
      if (form.dataset.pokeimoveisForm === 'rename') {
        const title = String(values.get('title') ?? '');
        const result = await housesApi.rename(propertyId, title);
        this.ownedHouses = this.ownedHouses.map((house) => house.propertyId === propertyId ? { ...house, title: result.title } : house);
        this.renderPookpe();
        this.setPokeimoveisStatus(result.message);
      } else if (form.dataset.pokeimoveisForm === 'visitor') {
        const trainerId = Number(values.get('guestTrainerId'));
        if (!Number.isSafeInteger(trainerId) || trainerId < 1) throw new Error('Informe um ID de treinador válido.');
        const result = await housesApi.addVisitor(propertyId, trainerId);
        this.setPokeimoveisStatus(result.message);
        await this.refreshPokeimoveisHouseData();
      }
      this.renderPokeimoveis();
    } catch (error) { this.setPokeimoveisStatus(error instanceof Error ? error.message : 'Não foi possível salvar.', true); }
  }

  private redrawCurrentHouseInterior() {
    if (!this.inBuildingInterior || this.currentPropertyId !== this.pokeimoveisSelectedHouseId) return;
    this.currentHouseFurniture = this.pokeimoveisFurniture;
    this.frontierInterior?.destroy(true);
    const room = this.add.container(0, 0).setDepth(6).setScrollFactor(0);
    this.drawHouseInterior(room, this.add.graphics(), this.currentInteriorStyle, this.currentHouseFurniture);
    this.frontierInterior = room;
  }

  private async changeHouseInteriorStyle(style: HouseInteriorStyle) {
    const house = this.ownedHouses.find((candidate) => candidate.propertyId === this.pokeimoveisSelectedHouseId);
    if (house) { this.currentPropertyId = house.propertyId; this.currentInteriorStyle = house.interiorStyle; }
    if (this.houseCustomizationBusy || !this.currentPropertyId) return;
    if (style === this.currentInteriorStyle) {
      this.setPokeimoveisStatus(`Esta casa já está no estilo ${this.houseStyleLabel(style)}.`);
      return;
    }
    this.houseCustomizationBusy = true;
    this.setPokeimoveisStatus('Salvando a reforma...');
    try {
      const result = await housesApi.customize(this.currentPropertyId, style);
      this.currentInteriorStyle = result.interiorStyle;
      this.ownedHouses = this.ownedHouses.map((house) => house.propertyId === this.currentPropertyId
        ? { ...house, interiorStyle: result.interiorStyle }
        : house);
      if (this.inBuildingInterior && this.currentPropertyId) {
        this.frontierInterior?.destroy(true);
        const room = this.add.container(0, 0).setDepth(6).setScrollFactor(0);
        this.drawHouseInterior(room, this.add.graphics(), result.interiorStyle, this.currentHouseFurniture);
        this.frontierInterior = room;
      }
      this.renderPookpe();
      this.ownedHouses = this.ownedHouses.map((house) => house.propertyId === this.currentPropertyId ? { ...house, interiorStyle: result.interiorStyle } : house);
      this.renderPokeimoveis();
      this.setPokeimoveisStatus(result.message);
    } catch (error) {
      this.setPokeimoveisStatus(error instanceof Error ? error.message : 'Não foi possível salvar a reforma.', true);
    } finally {
      this.houseCustomizationBusy = false;
    }
  }

  private confirmPokegramGroupDeletion(groupName: string): Promise<boolean> {
    return new Promise((resolve) => {
      const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      const overlay = document.createElement('div');
      overlay.className = 'pokegram-confirm-overlay';
      overlay.setAttribute('role', 'presentation');
      const dialog = document.createElement('section');
      dialog.className = 'pokegram-confirm-dialog';
      dialog.setAttribute('role', 'dialog');
      dialog.setAttribute('aria-modal', 'true');
      dialog.setAttribute('aria-labelledby', 'pokegram-confirm-title');
      dialog.tabIndex = -1;

      const header = document.createElement('header');
      const icon = document.createElement('span');
      icon.className = 'pokegram-confirm-icon';
      icon.setAttribute('aria-hidden', 'true');
      icon.textContent = '!';
      const heading = document.createElement('div');
      const title = document.createElement('strong');
      title.id = 'pokegram-confirm-title';
      title.textContent = 'EXCLUIR GRUPO?';
      const subtitle = document.createElement('small');
      subtitle.textContent = 'Esta ação não pode ser desfeita.';
      heading.append(title, subtitle);
      header.append(icon, heading);

      const message = document.createElement('p');
      message.append('Deseja excluir o grupo ');
      const name = document.createElement('strong');
      name.textContent = `“${groupName}”`;
      message.append(name, ' e apagar suas mensagens, convites e desafios?');

      const actions = document.createElement('footer');
      const cancel = document.createElement('button');
      cancel.type = 'button';
      cancel.className = 'pokegram-confirm-cancel';
      cancel.textContent = 'CANCELAR';
      const confirm = document.createElement('button');
      confirm.type = 'button';
      confirm.className = 'pokegram-confirm-delete';
      confirm.textContent = 'EXCLUIR GRUPO';
      actions.append(cancel, confirm);
      dialog.append(header, message, actions);
      overlay.append(dialog);

      let settled = false;
      const finish = (accepted: boolean) => {
        if (settled) return;
        settled = true;
        document.removeEventListener('keydown', onKeyDown, true);
        overlay.remove();
        previousFocus?.focus();
        resolve(accepted);
      };
      const onKeyDown = (event: KeyboardEvent) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          finish(false);
        } else if (event.key === 'Tab') {
          event.preventDefault();
          const focusOrder = event.shiftKey ? [confirm, cancel] : [cancel, confirm];
          const current = focusOrder.indexOf(document.activeElement as HTMLButtonElement);
          focusOrder[(current + 1) % focusOrder.length].focus();
        }
      };
      cancel.addEventListener('click', () => finish(false));
      confirm.addEventListener('click', () => finish(true));
      overlay.addEventListener('click', (event) => {
        if (event.target === overlay) finish(false);
      });
      document.addEventListener('keydown', onKeyDown, true);
      document.body.append(overlay);
      cancel.focus();
    });
  }

  private rememberPokemon(pokedexNumber: number) {
    if (this.discoveredPokemon.has(pokedexNumber)) return;
    this.discoveredPokemon.add(pokedexNumber);
    this.scheduleAccountProgressSave();
  }

  private scheduleAccountProgressSave() {
    if (!this.account) return;
    if (this.accountSaveTimer !== undefined) return;
    this.accountSaveTimer = window.setTimeout(() => {
      this.accountSaveTimer = undefined;
      const worldState = this.inBuildingInterior ? this.account?.worldState ?? undefined : {
        location: this.location,
        x: this.gridX,
        y: this.gridY,
      };
      void authApi.updateProfile({
        discoveredPokemon: [...this.discoveredPokemon],
        worldState,
      }).then(({ account }) => {
        if (this.account?.trainerId === account.trainerId) this.account = account;
      }).catch((err) => console.warn('[Conta] Não foi possível salvar o progresso da Pokédex:', err));
    }, 2500);
  }

  private createStation() {
    // Clear only the station footprint and its approach; the surrounding route tiles stay intact.
    const clearTile = (x: number, y: number) => {
      for (const group of ['2', '3', '4']) {
        for (const layer of this.mapLayersByGroup[group] ?? []) layer.removeTileAt(x, y);
      }
      this.collisionLayer.removeTileAt(x, y);
    };
    for (let y = STATION.y; y < STATION.y + STATION.height; y++) {
      for (let x = STATION.x; x < STATION.x + STATION.width; x++) clearTile(x, y);
    }
    for (let x = 57; x <= 74; x++) clearTile(x, STATION.doorFrontY);
    for (let x = STATION.trackStartX; x <= STATION.trackEndX; x++) clearTile(x, STATION.trackY);
    for (let y = STATION.doorFrontY + 1; y <= 12; y++) clearTile(STATION.doorX, y);

    const station = this.add.container(STATION.x * TILE, STATION.y * TILE)
      .setDepth(4 + (STATION.y + STATION.height - 2) / Math.max(1, this.mapHeight));
    const g = this.add.graphics();
    station.add(g);
    const localX = (tileX: number) => (tileX - STATION.x) * TILE;
    const platformY = (STATION.doorFrontY - STATION.y) * TILE;
    const trackY = (STATION.trackY - STATION.y) * TILE;

    // Sandy approach harmonized with battle arena ROUTE_COLORS palette.
    g.fillStyle(0x9d814b).fillRect(localX(STATION.doorX) + 9, platformY, 30, (STATION.trackY - STATION.doorFrontY + 3) * TILE);
    g.fillStyle(0xd0ae6f).fillRect(localX(STATION.doorX) + 12, platformY, 24, (STATION.trackY - STATION.doorFrontY + 3) * TILE);
    g.fillStyle(0xdfc383).fillRect(localX(STATION.doorX) + 16, platformY, 16, (STATION.trackY - STATION.doorFrontY + 3) * TILE);

    // Horizontal track, sleepers, and twin rails; the crossing at the door is walkable.
    const railX = localX(STATION.trackStartX);
    const railWidth = (STATION.trackEndX - STATION.trackStartX + 1) * TILE;
    g.fillStyle(0x685649).fillRect(railX, trackY + 4, railWidth, 36);
    for (let x = railX + 6; x < railX + railWidth; x += 24) {
      g.fillStyle(0x7c5b42).fillRect(x, trackY + 1, 8, 42);
    }
    g.fillStyle(0x424447).fillRect(railX, trackY + 8, railWidth, 5);
    g.fillStyle(0x424447).fillRect(railX, trackY + 31, railWidth, 5);
    g.fillStyle(0xb6b8a9).fillRect(railX, trackY + 8, railWidth, 2);
    g.fillStyle(0xb6b8a9).fillRect(railX, trackY + 31, railWidth, 2);
    const crossingX = localX(STATION.doorX);
    g.fillStyle(0xe0cb94).fillRect(crossingX + 3, trackY + 2, TILE - 6, 40);
    g.lineStyle(2, 0xb1935e).strokeRect(crossingX + 3, trackY + 2, TILE - 6, 40);

    // Platform with a yellow safety edge.
    const platformX = localX(57);
    const platformWidth = 18 * TILE;
    g.fillStyle(0x8b7360).fillRect(platformX, platformY + 2, platformWidth, 35);
    g.fillStyle(0xc8b79a).fillRect(platformX + 4, platformY + 4, platformWidth - 8, 25);
    g.fillStyle(0xeac54c).fillRect(platformX + 5, platformY + 28, platformWidth - 10, 5);
    g.fillStyle(0x705c4c).fillRect(platformX, platformY + 37, platformWidth, 7);

    // Bench and pixel sign sit at the ends of the platform, away from the open doorway.
    const benchX = localX(STATION.benchX);
    g.fillStyle(0x3a3029).fillRect(benchX + 5, platformY + 10, 38, 22);
    g.fillStyle(0x9b5d34).fillRect(benchX + 7, platformY + 10, 34, 8);
    g.fillStyle(0xc17a42).fillRect(benchX + 7, platformY + 19, 34, 7);
    g.fillStyle(0x513a2c).fillRect(benchX + 10, platformY + 26, 5, 10).fillRect(benchX + 33, platformY + 26, 5, 10);
    const signX = localX(STATION.signX);
    g.fillStyle(0x49392e).fillRect(signX + 5, platformY - 12, 38, 44);
    g.fillStyle(0xe7d9b5).fillRect(signX + 9, platformY - 8, 30, 26);
    station.add(this.add.text(signX + 24, platformY + 5, 'STATION', {
      fontFamily: 'monospace', fontSize: '10px', color: '#293e3c', fontStyle: 'bold',
    }).setOrigin(0.5));
    g.fillStyle(0x49392e).fillRect(signX + 22, platformY + 18, 5, 17);

    // Small Hoenn-style station facade with ground contact shadow matching battle lighting.
    const buildingWidth = STATION.width * TILE;
    const buildingHeight = STATION.height * TILE;
    g.fillStyle(0x0a1a0e, 0.28).fillRect(-10, buildingHeight - 4, buildingWidth + 20, 14);
    g.fillStyle(0x08140c, 0.34).fillRect(-6, buildingHeight - 2, buildingWidth + 12, 8);
    g.fillStyle(0x16202a).fillRect(-8, 37, buildingWidth + 16, buildingHeight - 29);
    g.fillStyle(0x9b6246).fillRect(-4, 34, buildingWidth + 8, 52);
    g.fillStyle(0xb87950).fillRect(8, 39, buildingWidth - 16, 40);
    g.fillStyle(0x354c55).fillRect(4, 78, buildingWidth - 8, buildingHeight - 78);
    g.fillStyle(0xe2d0a4).fillRect(12, 86, buildingWidth - 24, buildingHeight - 94);
    g.fillStyle(0x779eaa).fillRect(28, 92, 42, 32).fillRect(buildingWidth - 70, 92, 42, 32);
    g.lineStyle(4, 0x354c55).strokeRect(28, 92, 42, 32).strokeRect(buildingWidth - 70, 92, 42, 32);
    const doorLocalX = localX(STATION.doorX) + TILE / 2;
    g.fillStyle(0x263b3d).fillRect(doorLocalX - 21, 92, 42, 52);
    g.fillStyle(0x8c5840).fillRect(doorLocalX - 16, 97, 32, 47);
    g.fillStyle(0xe7c45b).fillRect(doorLocalX - 2, 118, 4, 4);
    g.fillStyle(0xe5d0a1).fillRect(0, 141, buildingWidth, 7);
    station.add(this.add.text(buildingWidth / 2, 55, 'HOENN STATION', {
      fontFamily: 'monospace', fontSize: '17px', color: '#fff0cf', stroke: '#263b3d', strokeThickness: 3,
    }).setOrigin(0.5));
    this.stationArt = station;
  }

  private createLabBeacon() {
    // Placa clara centralizada sobre a fachada alinhada à colisão.
    const cx = 8 * TILE;
    const cy = 11.5 * TILE;
    const container = this.add.container(cx, cy).setScale(0.8).setDepth(12);
    const plate = this.add.rectangle(0, 0, 210, 24, 0x172724).setStrokeStyle(2, 0xe5c158);
    const label = this.add.text(0, 0, 'LAB. CARLOS HENRIQUE', {
      fontFamily: 'monospace',
      fontSize: '12px',
      fontStyle: 'bold',
      color: '#fff8dc',
    }).setOrigin(0.5);
    const arrow = this.add.text(0, -20, '▼ ESCOLHA SEU INICIAL', {
      fontFamily: 'monospace',
      fontSize: '11px',
      fontStyle: 'bold',
      color: '#e5c158',
      backgroundColor: '#172724',
      padding: { x: 6, y: 2 },
    }).setOrigin(0.5).setName('lab-arrow');
    container.add([plate, label, arrow]);
    this.tweens.add({
      targets: arrow,
      y: -27,
      duration: 650,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.inOut',
    });
    this.labBeacon = container;
    this.updateLabBeaconVisual();
  }

  private updateLabBeaconVisual() {
    if (!this.labBeacon) return;
    const arrow = this.labBeacon.getByName('lab-arrow') as Phaser.GameObjects.Text | null;
    if (arrow) arrow.setVisible(!this.hasStarter());
  }

  private updateLocationLabel() {
    if (this.location === 'lavaridge') {
      this.showLocationLabel('LAVARIDGE TOWN', 'CIDADE INFERNO');
      return;
    }
    if (this.location === 'rustboro') {
      this.showLocationLabel('RUSTBORO CITY', 'CIDADE DO PÔR DO SOL');
      return;
    }
    if (this.location === 'petalburg') {
      this.showLocationLabel('PETALBURG CITY', 'CIDADE SOMBRIA');
      return;
    }
    if (this.location === 'dewford' || this.location === 'route107') {
      this.showLocationLabel('DEWFORD TOWN', 'CIDADE POLUÍDA');
      return;
    }
    if (this.location === 'slateport') {
      this.showLocationLabel('SLATEPORT CITY', 'CIDADE DA PESQUISA');
      return;
    }
    this.showLocationLabel(LOCATIONS[this.location].title.toUpperCase());
  }

  private showLocationLabel(text: string, subtitle?: string) {
    const hudLocation = document.getElementById('hud-location-name');
    if (hudLocation) hudLocation.textContent = text;
    if (!this.locationLabel) return;
    this.tweens.killTweensOf(this.locationLabel);
    this.locationLabelCentered = Boolean(subtitle);
    this.locationLabel
      .setOrigin(this.locationLabelCentered ? 0.5 : 0, 0)
      .setAlign(this.locationLabelCentered ? 'center' : 'left')
      .setAlpha(1)
      .setVisible(true);
    if (subtitle) {
      this.locationLabel.setStyle({
        fontFamily: 'Montserrat, Arial, sans-serif',
        fontSize: '54px',
        fontStyle: 'bold',
        color: '#ffffff',
        backgroundColor: '',
        padding: { x: 0, y: 0 },
        strokeThickness: 0,
      }).setText(text);
      this.locationSubtitleLabel ??= this.add.text(0, 0, '', {
        fontFamily: 'Montserrat, Arial, sans-serif',
        fontSize: '42px',
        fontStyle: 'bold',
        color: '#ffffff',
        backgroundColor: '',
        padding: { x: 0, y: 0 },
        strokeThickness: 0,
      }).setOrigin(0.5, 0).setAlign('center').setDepth(20).setScrollFactor(0);
      this.locationSubtitleLabel.setText(subtitle).setAlpha(1).setVisible(true);
    } else {
      this.locationLabel.setStyle({
        fontFamily: 'Courier New, monospace', fontSize: '10px', color: '#e8d5a2',
        backgroundColor: '#10120a99', padding: { x: 6, y: 4 },
      }).setText(text);
      if (this.locationSubtitleLabel) {
        this.tweens.killTweensOf(this.locationSubtitleLabel);
        this.locationSubtitleLabel.setVisible(false);
      }
    }
    this.positionHudLabels();
    this.tweens.add({
      targets: this.locationLabel,
      alpha: 0,
      delay: 2800,
      duration: 650,
      onComplete: () => this.locationLabel.setVisible(false),
    });
    if (subtitle && this.locationSubtitleLabel) {
      this.tweens.add({
        targets: this.locationSubtitleLabel,
        alpha: 0,
        delay: 2800,
        duration: 650,
        onComplete: () => this.locationSubtitleLabel?.setVisible(false),
      });
    }
  }

  private createPokemonAnimations() {
    for (const id of Object.keys(SPECIES).map(Number)) {
      const key = `pokemon-walk-cycle-${id}`;
      if (this.anims.exists(key) || !this.textures.exists(`pokemon-walk-${id}`)) continue;
      this.anims.create({
        key,
        frames: this.anims.generateFrameNumbers(`pokemon-walk-${id}`),
        frameRate: 8,
        repeat: -1,
      });
    }
  }

  private createPlayerAnimations() {
    for (const character of CHARACTERS) {
      const directions = [
        { name: 'down', frames: character.frames.down },
        { name: 'up', frames: character.frames.up },
        { name: 'side', frames: character.frames.side },
      ];
      const textures = resolveSprites(this.textures, character);
      const styles = [
        { name: 'walk', texture: textures.walk, frameRate: 15 },
        { name: 'run', texture: textures.run, frameRate: 22 },
      ];
      for (const direction of directions) for (const style of styles) {
        this.anims.create({
          key: `${character.id}-${style.name}-${direction.name}`,
          frames: this.anims.generateFrameNumbers(style.texture, { frames: direction.frames }),
          frameRate: style.frameRate,
          repeat: -1,
        });
      }
    }
  }

  private createPlayer(x: number, y: number) {
    // Feet are the sprite anchor; dual-layer ground shadow matches the battle arena standard.
    this.createDewfordLampGlowTexture();
    const glow = this.add.image(0, -13, 'dewford-lamp-glow')
      .setDisplaySize(TILE * 2.2, TILE * 2.2)
      .setAlpha(0.3)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setVisible(this.location === 'dewford' || this.location === 'route107');
    this.playerLight = glow;
    const outerShadow = this.add.ellipse(1, -11, 28, 9, 0x0a1a0e, 0.22);
    const innerShadow = this.add.ellipse(0, -11, 19, 6, 0x08140c, 0.36);
    const figure = this.add.sprite(0, 0, 'player-brendan', 0)
      .setDisplaySize(TILE, TILE * 2).setOrigin(0.5, 1);
    this.playerSprite = figure;
    this.gridX = Math.floor(x / TILE);
    this.gridY = Math.floor(y / TILE);
    this.player = this.add.container(x, y + TILE / 2, [glow, outerShadow, innerShadow, figure]).setDepth(5);
  }

  private createNpcNameTag(
    name: string,
    x: number,
    feetY: number,
    spriteHeightTiles: number,
    depth: number
  ): Phaser.GameObjects.Text {
    return this.add.text(x, feetY - TILE * spriteHeightTiles - 5, name, {
      fontFamily: "'Montserrat', system-ui, -apple-system, sans-serif",
      fontSize: '10px',
      fontStyle: 'bold',
      color: '#ffffff',
      backgroundColor: '#111714',
      padding: { x: 5, y: 3 },
      align: 'center',
      shadow: { offsetX: 1, offsetY: 1, color: '#000000', blur: 0, fill: true },
    }).setOrigin(0.5, 1).setDepth(depth + 0.02);
  }

  private async syncMultiplayerPresence() {
    if (this.multiplayerSyncBusy) return;
    if (!this.gameStarted || !this.account || !this.trainer || !getAuthToken()) {
      this.clearOnlineTrainers();
      return;
    }
    this.multiplayerSyncBusy = true;
    try {
      if (this.inBuildingInterior) {
        if (!this.multiplayerPresenceHidden) {
          this.multiplayerPresenceHidden = true;
          await multiplayerApi.leave();
        }
        this.clearOnlineTrainers();
        return;
      }

      this.multiplayerPresenceHidden = false;
      const direction: OnlineTrainer['direction'] = this.facingFrame === 0
        ? 'down'
        : this.facingFrame === 1
          ? 'up'
          : this.playerSprite.flipX ? 'right' : 'left';
      const { players } = await multiplayerApi.publishPresence({
        location: this.location,
        x: this.player.x / TILE - 0.5,
        y: this.player.y / TILE - 1,
        direction,
      });
      this.multiplayerErrorShown = false;
      this.updateOnlineTrainers(players);
    } catch (error) {
      if (!this.multiplayerErrorShown) {
        console.warn('[Multiplayer] A presença online não pôde ser sincronizada.', error);
        this.multiplayerErrorShown = true;
      }
    } finally {
      this.multiplayerSyncBusy = false;
    }
  }

  private updateOnlineTrainers(players: OnlineTrainer[]) {
    const visibleIds = new Set<number>();
    for (const online of players) {
      if (online.location !== this.location || online.trainerId === this.account?.trainerId) continue;
      visibleIds.add(online.trainerId);
      const character = getCharacter(online.character);
      let view = this.onlineTrainers.get(online.trainerId);
      if (view && view.character !== character.id) {
        this.tweens.killTweensOf(view.container);
        view.container.destroy(true);
        this.onlineTrainers.delete(online.trainerId);
        view = undefined;
      }
      if (!view) {
        const sprites = resolveSprites(this.textures, character);
        const shadow = this.add.ellipse(1, -11, 28, 9, 0x0a1a0e, 0.22);
        const innerShadow = this.add.ellipse(0, -11, 19, 6, 0x08140c, 0.36);
        const sprite = this.add.sprite(0, 0, sprites.walk, character.frames.down[0])
          .setDisplaySize(TILE, TILE * 2).setOrigin(0.5, 1);
        const name = this.add.text(0, -TILE * 2 - 5, online.trainerName.slice(0, 18), {
          fontFamily: "'Montserrat', system-ui, -apple-system, sans-serif", fontSize: '11px', fontStyle: 'bold',
          color: '#ffffff', backgroundColor: '#172724',
          padding: { x: 5, y: 3 }, align: 'center',
        }).setOrigin(0.5, 1).setDepth(30);
        const x = (online.x + 0.5) * TILE;
        const y = (online.y + 1) * TILE;
        const container = this.add.container(x, y, [shadow, innerShadow, sprite, name])
          .setDepth(4 + online.y / Math.max(1, this.mapHeight));
        view = { container, sprite, nameTag: name, character: character.id, targetX: x, targetY: y };
        this.onlineTrainers.set(online.trainerId, view);
      }
      view.nameTag.setText(online.trainerName.slice(0, 18));

      const x = (online.x + 0.5) * TILE;
      const y = (online.y + 1) * TILE;
      const moved = Math.abs(x - view.targetX) + Math.abs(y - view.targetY) > 1;
      const direction = online.direction === 'left' || online.direction === 'right' ? 'side' : online.direction;
      const idleFrame = direction === 'down'
        ? character.frames.down[0]
        : direction === 'up' ? character.frames.up[0] : character.frames.side[0];
      view.sprite.setFlipX(online.direction === 'right');
      if (moved) {
        view.sprite.play(`${character.id}-walk-${direction}`, true);
        this.tweens.killTweensOf(view.container);
        const distance = Math.hypot(x - view.container.x, y - view.container.y);
        if (distance > TILE * 5) view.container.setPosition(x, y);
        else this.tweens.add({ targets: view.container, x, y, duration: 430, ease: 'Linear' });
      } else {
        view.sprite.anims.stop();
        view.sprite.setFrame(idleFrame);
      }
      view.targetX = x;
      view.targetY = y;
      view.container.setDepth(4 + online.y / Math.max(1, this.mapHeight));
    }

    for (const [trainerId, view] of this.onlineTrainers) {
      if (visibleIds.has(trainerId)) continue;
      this.tweens.killTweensOf(view.container);
      view.container.destroy(true);
      this.onlineTrainers.delete(trainerId);
    }
  }

  private clearOnlineTrainers() {
    for (const view of this.onlineTrainers.values()) {
      this.tweens.killTweensOf(view.container);
      view.container.destroy(true);
    }
    this.onlineTrainers.clear();
  }

  update(time: number) {
    this.updateLavaridgeAsh(time);
    this.updateBreedingMachineVisuals(time);
    if (this.gameStarted && (this.location === 'dewford' || this.location === 'route107')
      && !this.inBuildingInterior && !this.changingMap
      && time >= this.nextPollutionDamageAt && !this.pollutionDamagePending) {
      this.nextPollutionDamageAt = time + 5000;
      this.pollutionDamagePending = true;
      const maskActive = this.inventoryItems.some((item) =>
        item.name === 'Máscara de Poluição' && item.quantity > 0 && item.effect_value > 0);
      if (!maskActive) {
        this.playerTeam = this.playerTeam.map((pokemon) => pokemon.current_hp <= 0
          ? pokemon
          : { ...pokemon, current_hp: Math.max(0, pokemon.current_hp - Math.max(1, Math.ceil(pokemon.max_hp * 0.1))) });
        this.renderPartyIndicator();
      }
      void battleApi.applyDewfordPollutionDamage().then((result) => {
        if (result.protected) {
          void this.refreshPartyIndicator();
          return;
        }
        if (!result.damaged?.length) return;
        const damagedHp = new Map(result.damaged.map((entry) => [entry.id, entry.current_hp]));
        this.playerTeam = this.playerTeam.map((pokemon) => {
          const currentHp = damagedHp.get(pokemon.id);
          return currentHp === undefined ? pokemon : { ...pokemon, current_hp: currentHp };
        });
        this.renderPartyIndicator();
      }).catch((error) => {
        console.warn('[Dewford] Não foi possível aplicar o dano da poluição.', error);
      }).finally(() => { this.pollutionDamagePending = false; });
    }
    if (this.changingMap || !this.gameStarted || this.menuOpen || this.pvpUi?.isModalOpen() || this.inventoryOpen || this.storageOpen || this.houseChestOpen || this.houseBreedingOpen || document.getElementById('pookpe-screen')?.hidden === false || document.getElementById('pokeimoveis-screen')?.hidden === false || document.getElementById('pokemart-screen')?.hidden === false || this.starterModalOpen || this.healConfirmBox || this.pokecenterHealing || !this.player || this.moving || this.battleOpen || this.messageBox || this.trainerCooldownCheckPending || this.route110Surrounded) return;
    if (this.route110TravelActive) return;
    if (this.waitForMovementRelease) {
      if (this.isMovementKeyDown()) return;
      this.waitForMovementRelease = false;
    }
    let dx = 0, dy = 0;
    if (this.cursors.left.isDown || this.keys.A.isDown) dx = -1;
    else if (this.cursors.right.isDown || this.keys.D.isDown) dx = 1;
    else if (this.cursors.up.isDown || this.keys.W.isDown) dy = -1;
    else if (this.cursors.down.isDown || this.keys.S.isDown) dy = 1;
    if (!dx && !dy) return;

    const direction = this.facePlayer(dx, dy);
    if (this.inBuildingInterior) {
      const nextGridX = this.gridX + dx;
      const nextGridY = this.gridY + dy;
      if (this.currentInteriorTitle === 'LABORATÓRIO') {
        if (this.location === 'slateport' && this.slateportLabBasement && nextGridY >= LAB_EXIT_TILES.y) {
          this.stopPlayer();
          return;
        }
        const steppingOut =
          dy === 1 &&
          this.gridY === LAB_EXIT_TILES.y &&
          this.gridX >= LAB_EXIT_TILES.xMin &&
          this.gridX <= LAB_EXIT_TILES.xMax;
        if (steppingOut) {
          this.exitBuilding();
          return;
        }
        if (isLabTileBlocked(nextGridX, nextGridY, this.location === 'slateport' ? 'slateport' : 'starter')) {
          this.stopPlayer();
          return;
        }
        this.movePlayerTo(nextGridX, nextGridY, direction);
        return;
      }
      if (this.currentInteriorTitle === 'CENTRO POKÉMON') {
        const steppingOut =
          dy === 1 &&
          this.gridY === POKECENTER_EXIT_TILES.y &&
          this.gridX >= POKECENTER_EXIT_TILES.xMin &&
          this.gridX <= POKECENTER_EXIT_TILES.xMax;
        if (steppingOut) {
          this.exitBuilding();
          return;
        }
        if (isPokecenterTileBlocked(nextGridX, nextGridY)) {
          this.stopPlayer();
          return;
        }
        this.movePlayerTo(nextGridX, nextGridY, direction);
        return;
      }
      if (this.currentInteriorTitle === 'POKÉ LOJA' || this.currentInteriorTitle === 'BOX STORE' || this.currentInteriorTitle === 'LOJA DE TMs') {
        if (dy === 1 && this.gridX === HOUSE_DOOR.x && this.gridY === HOUSE_DOOR.y) {
          this.exitBuilding();
          return;
        }
        const insideRoom = nextGridX >= 1 && nextGridX <= INTERIOR.width - 2
          && nextGridY >= 1 && nextGridY <= INTERIOR.height - 3;
        const atSouthDoor = nextGridY === HOUSE_DOOR.y && nextGridX === HOUSE_DOOR.x;
        if ((!insideRoom && !atSouthDoor) || (insideRoom && this.isInteriorBlocked(nextGridX, nextGridY))) {
          this.stopPlayer();
          return;
        }
        this.movePlayerTo(nextGridX, nextGridY, direction);
        return;
      }
      if (this.currentInteriorTitle === 'GINÁSIO POKÉMON') {
        if (nextGridY >= 9 && (nextGridX === 9 || nextGridX === 10)) {
          this.exitBuilding();
          return;
        }
        const insideGym = nextGridX >= 2 && nextGridX <= GYM_GRID.width - 3
          && nextGridY >= 3 && nextGridY <= GYM_GRID.height - 2;
        const inPitOrPillar = this.location === 'lavaridge'
          ? nextGridX >= 9 && nextGridX <= 10 && nextGridY >= 2 && nextGridY <= 3
          : this.location === 'rustboro'
          ? !(
              // Keep only the marked central aisle and its stairs passable.
              (nextGridX >= 9 && nextGridX <= 10 && nextGridY >= 3 && nextGridY <= 9)
            )
          : (nextGridX >= 4 && nextGridX <= 7 && (nextGridY >= 3 && nextGridY <= 4 || nextGridY >= 6 && nextGridY <= 8)) ||
            (nextGridX >= 12 && nextGridX <= 15 && (nextGridY >= 3 && nextGridY <= 4 || nextGridY >= 6 && nextGridY <= 8)) ||
            (nextGridY === 9 && (nextGridX < 9 || nextGridX > 10));
        if (!insideGym || inPitOrPillar) {
          this.stopPlayer();
          return;
        }
        this.movePlayerTo(nextGridX, nextGridY, direction);
        return;
      }
      if (this.currentInteriorTitle === 'CASA DO MORADOR' || this.currentInteriorTitle === 'CASA DO CARLOS') {
        const steppingOut = dy === 1 && this.gridX === HOUSE_DOOR.x && this.gridY === HOUSE_DOOR.y;
        const insideRoom = nextGridX >= 1 && nextGridX <= INTERIOR.width - 2
          && nextGridY >= 1 && nextGridY <= INTERIOR.height - 3;
        const atSouthDoor = nextGridY === HOUSE_DOOR.y && nextGridX === HOUSE_DOOR.x;
        if (steppingOut) {
          this.exitBuilding();
          return;
        }
        if ((!insideRoom && !atSouthDoor) || (insideRoom && this.isInteriorBlocked(nextGridX, nextGridY))) {
          this.stopPlayer();
          return;
        }
        this.movePlayerTo(nextGridX, nextGridY, direction);
        return;
      }
      if (this.currentPropertyId) {
        if (dy === 1 && this.gridX === HOUSE_DOOR.x
          && this.gridY === HOUSE_DOOR.y) {
          this.exitBuilding();
          return;
        }
        const insideRoom = nextGridX >= 1 && nextGridX <= INTERIOR.width - 2
          && nextGridY >= 1 && nextGridY <= INTERIOR.height - 3;
        const atHouseDoor = nextGridY === HOUSE_DOOR.y && nextGridX === HOUSE_DOOR.x;
        if ((!insideRoom && !atHouseDoor) || this.isInteriorBlocked(nextGridX, nextGridY)) {
          this.stopPlayer();
          return;
        }
      } else {
        const insideRoom = nextGridX >= 1 && nextGridX <= 8 && nextGridY >= 1 && nextGridY <= 5;
        const atSouthDoor = nextGridY === 6 && nextGridX === Math.floor(INTERIOR.width / 2);
        if ((!insideRoom && !atSouthDoor) || (insideRoom && this.isInteriorBlocked(nextGridX, nextGridY))) { this.stopPlayer(); return; }
      }
      this.movePlayerTo(nextGridX, nextGridY, direction);
      return;
    }
    // The beach landing is a narrow passable strip along the west shore.
    // Start the transition as soon as the player reaches it so shore collision
    // and the camera edge cannot make the city entrance feel blocked.
    if (this.location === 'route107' && dx === -1 && this.gridX <= 5
      && this.gridY >= 8 && this.gridY <= 12) {
      this.changeLocation('dewford', 'east', this.gridY, this.mapHeight, { x: 18, y: 8 });
      return;
    }
    const nextGridX = this.gridX + dx;
    const nextGridY = this.gridY + dy;
    if (this.location === 'slateport' && !this.hasDefeatedDrZero() && dy === -1 && this.gridY >= 9
      && nextGridY <= 9 && nextGridX >= 17 && nextGridX <= 19) {
      this.stopPlayer();
      this.speakWithSlateportGatekeeper();
      return;
    }
    if (this.location === 'slateport' && this.hasDefeatedDrZero() && dy === -1
      && nextGridY === 8 && nextGridX >= 17 && nextGridX <= 19) {
      this.changeLocation('route110', 'south', nextGridX, this.mapWidth);
      return;
    }
    if (this.location === 'route107'
      && (nextGridX >= this.mapWidth - 1 || nextGridY <= 0 || nextGridY >= this.mapHeight - 1)) {
      this.stopPlayer();
      return;
    }
    const side = this.outsideSide(nextGridX, nextGridY);
    if (side) {
      if (this.location === 'lavaridge' && side === 'south') {
        this.stopPlayer();
        return;
      }
      if (this.location === 'petalburg' && side === 'west' && !this.earnedBadges.has('Lua')) {
        this.stopPlayer();
        this.showMessage(
          'CAMINHO BLOQUEADO',
          'Você precisa vencer a Líder Yumi no Ginásio de Petalburg e conquistar a Insígnia da Lua antes de seguir para a Rota 104!',
          { titleColor: '#c084fc' }
        );
        return;
      }
      if (this.location === 'rustboro' && side === 'east' && !this.earnedBadges.has('Flora')) {
        this.stopPlayer();
        this.showMessage(
          'CAMINHO BLOQUEADO',
          'Vença o Líder Lee no Ginásio de Rustboro e conquiste a Insígnia Flora para liberar a próxima região!',
          { titleColor: '#7cc94d' }
        );
        return;
      }
      const exit = EXITS[this.location]?.[side];
      const vertical = side === 'north' || side === 'south';
      if (exit && this.isExitCell(side, this.gridX, this.gridY)
        && this.cache.tilemap.exists(`map-${exit.location}`)) {
        this.changeLocation(
          exit.location,
          exit.entry,
          vertical ? this.gridX : this.gridY,
          vertical ? this.mapWidth : this.mapHeight,
        );
      } else {
        this.stopPlayer();
      }
      return;
    }
    // Warp direto ao caminhar para cima na porta do Pokémon Center (prédio vermelho P.C)
    if (dy === -1 && this.isSlateportLabDoorTile(nextGridX, nextGridY)) {
      this.stopPlayer();
      this.enterBuilding('LABORATÓRIO');
      return;
    }
    if (dy === -1 && this.isSlateportTmShopDoorTile(nextGridX, nextGridY)) {
      this.stopPlayer();
      this.enterBuilding('LOJA DE TMs');
      return;
    }
    if (this.isPokecenterDoorTile(nextGridX, nextGridY)) {
      this.stopPlayer();
      this.enterBuilding('CENTRO POKÉMON');
      return;
    }
    if (dy === -1 && this.isPokemartDoorTile(nextGridX, nextGridY)) {
      this.stopPlayer();
      this.enterBuilding('POKÉ LOJA');
      return;
    }
    if (dy === -1 && this.location === 'slateport' && nextGridY === 12 && (nextGridX === 9 || nextGridX === 10)) {
      this.stopPlayer();
      this.enterBuilding('BOX STORE');
      return;
    }
    if (dy === -1 && this.isGymDoorTile(nextGridX, nextGridY)) {
      this.stopPlayer();
      this.enterBuilding('GINÁSIO POKÉMON');
      return;
    }
    // Passagem pela Floresta de Petalburg (Rota 104 sul <-> Rota 104 norte)
    if (this.location === 'route104' && (this.gridX === 10 || this.gridX === 11)) {
      if (dy === -1 && this.gridY === 38) {
        this.warpWithinMap(this.gridX, 29, 1);
        return;
      }
      if (dy === 1 && this.gridY === 30) {
        this.warpWithinMap(this.gridX, 39, 0);
        return;
      }
    }
    if (this.isBlocked(nextGridX, nextGridY)) { this.stopPlayer(); return; }

    const running = this.runningToggle;
    this.movePlayerTo(nextGridX, nextGridY, direction);
  }

  private movePlayerTo(nextGridX: number, nextGridY: number, direction: 'down' | 'up' | 'side') {
    if (this.location === 'route107'
      && (nextGridX >= this.mapWidth - 2 || nextGridY <= 1 || nextGridY >= this.mapHeight - 2)) {
      this.stopPlayer();
      return;
    }
    const running = this.runningToggle;
    this.playerSprite.play(`${this.trainer?.character ?? 'brendan'}-${running ? 'run' : 'walk'}-${direction}`, true);
    const nx = this.inBuildingInterior
      ? this.interiorOrigin.x + nextGridX * TILE + TILE / 2
      : nextGridX * TILE + TILE / 2;
    const ny = this.inBuildingInterior
      ? this.interiorOrigin.y + (nextGridY + 1) * TILE
      : (nextGridY + 1) * TILE;
    const targetScale = this.inBuildingInterior && this.currentInteriorTitle === 'GINÁSIO POKÉMON'
      ? this.gymPerspectiveScale(nextGridY)
      : 1;
    this.moving = true;
    this.tweens.add({ targets: this.player, x: nx, y: ny, scale: targetScale, duration: running ? 150 : 248, ease: 'Linear', onComplete: () => {
      this.gridX = nextGridX;
      this.gridY = nextGridY;
      if (!this.inBuildingInterior) this.scheduleAccountProgressSave();
      this.moving = false;
      this.player.setDepth(this.inBuildingInterior
        ? this.currentInteriorTitle === 'LABORATÓRIO' ? 7 + this.gridY / 100 : 8
        : 4 + this.gridY / Math.max(1, this.mapHeight));
      if (!this.isMovementKeyDown()) this.stopPlayer();
      if (this.inBuildingInterior) return;
      if (this.location === 'route110' && !this.getRoute110Arrival() && this.route110GuardDefeated() && !this.route110ReinforcementTiles.length) {
        const guard = this.trainers.find((t) => t.id === 'route110-passage-guard');
        if (guard && Math.abs(guard.gridX - this.gridX) + Math.abs(guard.gridY - this.gridY) <= 2) {
          this.stopPlayer();
          this.speakRoute110GuardAfterVictory();
          return;
        }
      }
      const passageGuard = this.nearbyRoute110Guard();
      if (passageGuard && !this.messageBox && !this.trainerCooldownCheckPending) {
        this.stopPlayer();
        if (!this.hasStarter()) {
          this.showMessage('GUARDA DA PASSAGEM', 'Volte quando tiver um Pokémon parceiro.');
        } else {
          void this.promptTrainerChallenge(passageGuard);
        }
        return;
      }
      const repelActive = this.repelStepsRemaining > 0;
      if (repelActive) this.repelStepsRemaining -= 1;
      const metWild = this.wildPokemon.find((wild) =>
        Math.floor(wild.container.x / TILE) === this.gridX && Math.floor(wild.container.y / TILE) === this.gridY
      );
      if (metWild && this.hasStarter() && !repelActive) {
        this.openBattle(metWild.speciesId);
        return;
      }
      if (this.isInGrass(this.gridX, this.gridY) && WILD_BY_LOCATION[this.location]?.length) {
        if (!this.hasStarter()) {
          if (this.time.now - this.lastNoStarterNotice > 3200) {
            this.lastNoStarterNotice = this.time.now;
            this.showMessage(
              'SEM POKÉMON NO TIME',
              'Você ainda não escolheu seu Pokémon inicial! Visite o Laboratório do cientista Carlos Henrique em Littleroot antes de entrar nos matinhos.'
            );
          }
          return;
        }
        if (!repelActive && this.time.now - this.lastEncounter > 1500 && Math.random() < 0.12) this.openBattle();
      }
    }});
  }

  private isInteriorBlocked(x: number, y: number) {
    if (this.currentPropertyId) return HOUSE_BLOCKED_TILES.has(`${x},${y}`) || this.currentHouseFurniture.some((item) =>
      item.grid_x !== null && item.grid_y === y && !item.item_key.startsWith('rug-')
      && x >= item.grid_x && x < item.grid_x + houseFurnitureWidth(item.item_key));
    if (this.currentInteriorTitle === 'CASA DO MORADOR' || this.currentInteriorTitle === 'CASA DO CARLOS') return (x === 6 && y === 2) || this.currentHouseFurniture.some((item) =>
      item.grid_x !== null && item.grid_y === y && !item.item_key.startsWith('rug-')
      && x >= item.grid_x && x < item.grid_x + houseFurnitureWidth(item.item_key));
    if (this.currentInteriorTitle === 'POKÉ LOJA' || this.currentInteriorTitle === 'LOJA DE TMs') {
      const sideShelfColumns = (x >= 1 && x <= 3) || (x >= 8 && x <= 10);
      const wallShelfBlocked = sideShelfColumns && y >= 1 && y <= 3;
      const lowerShelfBlocked = sideShelfColumns && y === 5;
      const islandBlocked = ((x >= 2 && x <= 3) || (x >= 8 && x <= 9)) && y === 6;
      const planterBlocked = (x === 1 || x === 10) && y === 7;
      const counterBlocked = y === 4 && x >= 3 && x <= 8;
      const clerkBlocked = x === 6 && y >= 2 && y <= 3;
      return wallShelfBlocked || lowerShelfBlocked || islandBlocked || planterBlocked || counterBlocked || clerkBlocked;
    }
    if (this.currentInteriorTitle === 'BOX STORE') {
      const sideShelfColumns = (x >= 1 && x <= 3) || (x >= 8 && x <= 10);
      const wallShelfBlocked = sideShelfColumns && y >= 1 && y <= 3;
      const lowerShelfBlocked = sideShelfColumns && y === 5;
      const islandBlocked = ((x >= 2 && x <= 3) || (x >= 8 && x <= 9)) && y === 6;
      const planterBlocked = (x === 1 || x === 10) && y === 7;
      const counterBlocked = y === 4 && x >= 4 && x <= 7;
      const clerkBlocked = x >= 5 && x <= 6 && y >= 2 && y <= 3;
      return wallShelfBlocked || lowerShelfBlocked || islandBlocked || planterBlocked || counterBlocked || clerkBlocked;
    }
    if (this.currentInteriorTitle !== 'CENTRO POKÉMON') return false;
    const nurseCounter = y === 3 && x >= 6 && x <= 13;
    const leftSeats = x >= 2 && x <= 3 && y >= 5 && y <= 6;
    const rightSeats = x >= 15 && x <= 17 && y >= 5 && y <= 6;
    return nurseCounter || leftSeats || rightSeats;
  }

  private warpWithinMap(targetX: number, targetY: number, facing: number) {
    if (this.changingMap) return;
    this.changingMap = true;
    this.stopPlayer();
    const camera = this.cameras.main;
    camera.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => {
      this.gridX = targetX;
      this.gridY = targetY;
      this.facingFrame = facing;
      this.playerSprite.setFlipX(false).setFrame(facing);
      this.player.setPosition(targetX * TILE + TILE / 2, (targetY + 1) * TILE).setDepth(4 + targetY / Math.max(1, this.mapHeight));
      this.scheduleAccountProgressSave();
      camera.once(Phaser.Cameras.Scene2D.Events.FADE_IN_COMPLETE, () => {
        this.changingMap = false;
      });
      camera.fadeIn(MAP_FADE_MS, 0, 0, 0);
    });
    camera.fadeOut(MAP_FADE_MS, 0, 0, 0);
  }

  private outsideSide(x: number, y: number): Side | undefined {
    if (y < 0) return 'north';
    if (y >= this.mapHeight) return 'south';
    if (x < 0) return 'west';
    if (x >= this.mapWidth) return 'east';
    return undefined;
  }

  private isExitCell(side: Side, x: number, y: number) {
    if (this.location === 'slateport' && side === 'north') {
      return this.hasDefeatedDrZero() && x >= 17 && x <= 19 && !this.isBlocked(x, y);
    }
    const passage = side === 'north' || side === 'south' ? STARTING_PORTALS[this.location]?.[side] : undefined;
    return (!passage || (x >= passage.minX && x <= passage.maxX)) && !this.isBlocked(x, y);
  }

  private isWalkablePathTile(x: number, y: number) {
    return (this.mapLayersByGroup['2'] ?? []).some((layer) => {
      const gid = layer.getTileAt(x, y)?.index ?? 0;
      return WALKABLE_PATH_TILE_GIDS.has(gid)
        || (this.location === 'route104' && ROUTE104_WALKABLE_BRIDGE_TILE_GIDS.has(gid))
        || (this.location === 'slateport' && SLATEPORT_WALKABLE_PATH_TILE_GIDS.has(gid))
        || (this.location === 'rustboro' && RUSTBORO_WALKABLE_PATH_TILE_GIDS.has(gid));
    });
  }

  private hasSolidMapObjectAt(x: number, y: number) {
    const objectGids = [...(this.mapLayersByGroup['3'] ?? []), ...(this.mapLayersByGroup['4'] ?? [])]
      .map((layer) => layer.getTileAt(x, y)?.index ?? 0);
    const solidObject = objectGids.some((gid) => gid > 0 && !TREE_TILE_GIDS.has(gid));
    const treeTrunk = objectGids.some((gid) => TREE_TRUNK_TILE_GIDS.has(gid));
    const overlayBlocks = (this.mapLayersByGroup['2'] ?? []).some((layer) =>
      BLOCKING_OBJECT_OVERLAY_GIDS.has(layer.getTileAt(x, y)?.index ?? 0));
    return solidObject || treeTrunk || overlayBlocks;
  }

  private isBlocked(x: number, y: number) {
    if (this.location === 'route110' && this.route110ArrivalTiles.some((t) => t.x === x && t.y === y)) return true;
    if (this.location === 'route110' && this.route110ReinforcementTiles.some((t) => t.x === x && t.y === y)) return true;
    if (this.location === 'route110' && x >= 10 && x <= 14 && y >= 40 && y <= 43) return true;
    if (this.trainers.some((t) => t.gridX === x && t.gridY === y)) return true;
    if (this.isSlateportGatekeeperTile(x, y)) return true;
    // The north gate's Tiled collision spans the corridor under the awning.
    if (this.location === 'slateport' && this.hasDefeatedDrZero()
      && x >= 17 && x <= 19 && y >= 0 && y <= 9) return false;
    if (this.location === 'route107'
      && (x >= this.mapWidth - 2 || y <= 1 || y >= this.mapHeight - 2)) return true;
    if (this.location === 'dewford' && y === 0) return true;
    if (this.location === 'dewford' && this.dewfordDecorationCollisionTiles.has(`${x},${y}`)) return true;
    if (this.location === 'rustboro' && y === 0) return true;
    // Helicopter cabin and landing skids block the player even on tiles that
    // the route's pavement rules would otherwise mark as walkable.
    if (this.location === 'route116' && x >= 43 && x <= 48 && y >= 12 && y <= 14) return true;
    // The city path rule below allows normal pavement before consulting the collision layer.
    // Keep the replacement Center's footprint solid here so it cannot be walked onto.
    if (this.location === 'rustboro' && x >= 15 && x <= 18 && y >= 35 && y <= 38) return true;
    if (this.location === 'rustboro' && x >= 15 && x <= 18 && y >= 42 && y <= 45) return true;
    if (this.location === STATION.location) {
      const stationBuilding = x >= STATION.x && x < STATION.x + STATION.width
        && y >= STATION.y && y < STATION.y + STATION.height;
      const stationTrack = y === STATION.trackY && x >= STATION.trackStartX && x <= STATION.trackEndX
        && x !== STATION.doorX;
      const stationSign = x === STATION.signX && y === STATION.signY;
      const stationBench = x === STATION.benchX && y === STATION.benchY;
      if (stationBuilding || stationTrack || stationSign || stationBench) return true;
    }
    const legacyExit = LEGACY_BORDER_EXITS[this.location]?.some((side) =>
      (side === 'north' && y === 0) || (side === 'south' && y === this.mapHeight - 1)
      || (side === 'west' && x === 0) || (side === 'east' && x === this.mapWidth - 1),
    );
    if (legacyExit) return false;
    if (this.isBoxStoreScientistTile(x, y)) return true;
    const collisionTile = this.collisionLayer.getTileAt(x, y);
    const collisionCode = collisionTile && collisionTile.index >= 0 ? collisionTile.index : 0;
    // Water collision wins over every path exception. Include water surfaces
    // and their edge tiles drawn on Slateport's base layer.
    const slateportWater = this.location === 'slateport'
      && (collisionCode === 2 || ['1', '2'].some((group) => (this.mapLayersByGroup[group] ?? []).some((layer) =>
        SLATEPORT_WATER_TILE_GIDS.has(layer.getTileAt(x, y)?.index ?? 0))));
    if (slateportWater) return true;
    // Keep market tables, crates, and displays solid even when they sit on a
    // walkable plaza tile.
    if (this.location === 'slateport' && x >= 2 && x <= 14 && y >= 31 && y <= 53
      && this.hasSolidMapObjectAt(x, y)) return true;
    // In Slateport, some awnings, piers, and building overhangs are drawn on
    // object layers above the paved walkway. Let the player use that pavement.
    if (this.location === 'slateport' && this.isWalkablePathTile(x, y)) return false;
    if (this.hasSolidMapObjectAt(x, y)) return true;
    // Keep the image based Rustboro Gym solid even where the paved city tiles are walkable.
    if (this.location === 'rustboro' && x >= 24 && x <= 29 && y >= 13 && y <= 19
      && !(y === 19 && (x === 26 || x === 27))) return true;
    if (this.isWalkablePathTile(x, y)) return false;
    // Tiled collision layer uses GID 1 for solid objects and GID 2 for water.
    // Read the tile at the candidate cell before moving so tree trunks and fences
    // cannot be entered even when their artwork occupies several visual layers.
    const code = collisionCode;
    if (code === 1 || collisionTile?.collides) return true; // trees, cliffs, fences, and buildings
    if (code === 2 && !WATER_ROUTES.has(this.location)) return true; // water
    return false;
  }

  private facePlayer(dx: number, dy: number): 'down' | 'up' | 'side' {
    if (dx !== 0) {
      this.facingFrame = 2;
      this.playerSprite.setFlipX(dx > 0);
      return 'side';
    }
    this.playerSprite.setFlipX(false);
    this.facingFrame = dy < 0 ? 1 : 0;
    return dy < 0 ? 'up' : 'down';
  }

  private stopPlayer() {
    if (!this.playerSprite) return;
    if (this.player) {
      this.tweens.killTweensOf(this.player);
      this.moving = false;
      const x = this.inBuildingInterior
        ? this.interiorOrigin.x + this.gridX * TILE + TILE / 2
        : this.gridX * TILE + TILE / 2;
      const y = this.inBuildingInterior
        ? this.interiorOrigin.y + (this.gridY + 1) * TILE
        : (this.gridY + 1) * TILE;
      this.player.setPosition(x, y);
    }
    this.playerSprite.anims.stop();
    const character = getCharacter(this.trainer?.character ?? this.selectedCharacter);
    const idleFrame = this.facingFrame === 1 ? character.frames.up[0]
      : this.facingFrame === 2 ? character.frames.side[0] : character.frames.down[0];
    this.playerSprite.setFrame(idleFrame);
  }

  private resetMovementKeys() {
    if (this.cursors) {
      this.cursors.left.reset();
      this.cursors.right.reset();
      this.cursors.up.reset();
      this.cursors.down.reset();
    }
    if (this.keys) {
      for (const name of ['A', 'D', 'W', 'S']) this.keys[name]?.reset();
    }
  }

  private isMovementKeyDown() {
    return this.cursors.left.isDown || this.cursors.right.isDown || this.cursors.up.isDown || this.cursors.down.isDown
      || this.keys.A.isDown || this.keys.D.isDown || this.keys.W.isDown || this.keys.S.isDown;
  }

  private isInGrass(x: number, y: number) {
    return this.tallGrassTiles.has(`${x},${y}`) || this.grassLayer?.getTileAt(x, y)?.index === GRASS_INDEX;
  }

  private changeLocation(
    location: LocationId,
    entry: Side,
    sourceAlong: number,
    sourceEdgeLength: number,
    arrivalOverride?: { x: number; y: number },
  ) {
    if (this.changingMap) return;
    this.changingMap = true;
    this.stopPlayer();
    const hud = document.getElementById('game-hud');
    if (hud) hud.inert = true;
    const camera = this.cameras.main;
    const source = { location: this.location, x: this.gridX, y: this.gridY };
    camera.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => {
      this.clearMapEvents();
      try {
        this.createLocationMap(location);
        const arrival = arrivalOverride ?? this.findEntryPoint(entry, sourceAlong, sourceEdgeLength);
        if (!arrival) throw new Error(`No free entrance for ${location} (${entry}).`);
        this.gridX = arrival.x;
        this.gridY = arrival.y;
        this.facePlayer(entry === 'west' ? 1 : entry === 'east' ? -1 : 0, entry === 'south' ? -1 : 1);
        this.player.setPosition((this.gridX + 0.5) * TILE, (this.gridY + 1) * TILE);
      } catch (error) {
        console.error('Falha ao trocar o mapa.', error);
        this.createLocationMap(source.location);
        this.gridX = source.x;
        this.gridY = source.y;
      }
      this.stopPlayer();
      this.player.setDepth(4 + this.gridY / this.mapHeight);
      if (this.location === 'route107') {
        camera.stopFollow();
        this.updateMapZoom();
      } else camera.startFollow(this.player, true, 0.12, 0.12);
      this.lastEncounter = this.time.now;
      this.refreshWildPokemon();
      this.spawnTrainers();
      this.scheduleAccountProgressSave();
      camera.once(Phaser.Cameras.Scene2D.Events.FADE_IN_COMPLETE, () => {
        this.waitForMovementRelease = this.isMovementKeyDown();
        this.changingMap = false;
        if (hud) hud.inert = false;
      });
      camera.fadeIn(MAP_FADE_MS);
    });
    camera.fadeOut(MAP_FADE_MS);
  }

  private clearMapEvents() {
    this.messageBox?.destroy(true);
    this.messageBox = undefined;
    document.getElementById('game')?.classList.remove('has-message');
    this.wildEncounterCancel?.cancelar();
    this.wildEncounterCancel = undefined;
    this.pendingEncounter = null;
    this.pendingBattleIntro = null;
    this.lastWildId = undefined;
  }

  private findEntryPoint(side: Side, sourceAlong: number, sourceEdgeLength: number) {
    if (this.location === 'forestTrail' && (side === 'west' || side === 'east')) {
      return { x: side === 'west' ? 1 : this.mapWidth - 2, y: 30 };
    }
    if (this.location === 'slateport' && side === 'north') {
      return this.hasDefeatedDrZero() ? { x: 18, y: 9 } : undefined;
    }
    // Route 107 enters Dewford through its east edge, beside the open plaza.
    if (this.location === 'dewford' && side === 'east') {
      return this.isBlocked(18, 8) ? undefined : { x: 18, y: 8 };
    }
    if (this.location === 'route107' && side === 'west') {
      return this.isBlocked(4, 10) ? undefined : { x: 4, y: 10 };
    }
    // Route 116 returns to the upper stretch of Rustboro's eastbound path.
    if (this.location === 'rustboro' && side === 'east' && !this.isBlocked(34, 8)) {
      return { x: 34, y: 8 };
    }
    // Rustboro's east exit enters Route 116 at its west-side map entrance, not at the ferryman.
    if (this.location === 'route116' && side === 'west' && !this.isBlocked(4, 10)) {
      return { x: 4, y: 10 };
    }
    if (this.location === 'petalburg' && side === 'east' && !this.isBlocked(28, 17)) {
      return { x: 28, y: 17 };
    }
    if (this.location === 'petalburg' && side === 'west' && !this.isBlocked(1, 12)) {
      return { x: 1, y: 12 };
    }
    if (this.location === 'route102' && side === 'west' && !this.isBlocked(1, 6)) {
      return { x: 1, y: 6 };
    }
    if (this.location === 'route104' && side === 'east' && !this.isBlocked(38, 61)) {
      return { x: 38, y: 61 };
    }
    const vertical = side === 'north' || side === 'south';
    const passage = vertical ? STARTING_PORTALS[this.location]?.[side] : undefined;
    if (passage) return this.isBlocked(passage.arrival.x, passage.arrival.y) ? undefined : passage.arrival;

    const edgeLength = vertical ? this.mapWidth : this.mapHeight;
    const center = Math.round(sourceAlong / Math.max(1, sourceEdgeLength - 1) * (edgeLength - 1));
    let best: { x: number; y: number; distance: number } | undefined;
    let legacyArrival: { x: number; y: number; distance: number } | undefined;
    for (let along = 0; along < edgeLength; along++) {
      const x = vertical ? along : side === 'west' ? 0 : this.mapWidth - 1;
      const y = vertical ? side === 'north' ? 0 : this.mapHeight - 1 : along;
      if (!this.isExitCell(side, x, y)) continue;
      const distance = Math.abs(along - center);
      if (!legacyArrival || distance < legacyArrival.distance) legacyArrival = { x, y, distance };
      const nextX = x + (side === 'west' ? 1 : side === 'east' ? -1 : 0);
      const nextY = y + (side === 'north' ? 1 : side === 'south' ? -1 : 0);
      if (this.isBlocked(nextX, nextY)) continue;
      const hugsObstacle = vertical
        ? this.isBlocked(nextX - 1, nextY) || this.isBlocked(nextX + 1, nextY)
        : this.isBlocked(nextX, nextY - 1) || this.isBlocked(nextX, nextY + 1);
      const score = distance + (hugsObstacle ? 2 : 0);
      if (!best || score < best.distance) best = { x: nextX, y: nextY, distance: score };
    }
    return best ?? (LEGACY_BORDER_EXITS[this.location]?.includes(side) ? legacyArrival : undefined);
  }

  private getGrassClusters() {
    const tiles: { x: number; y: number }[] = [];
    for (let y = 0; y < this.mapHeight; y++) for (let x = 0; x < this.mapWidth; x++) {
      if (this.isInGrass(x, y)) tiles.push({ x, y });
    }
    const byPosition = new Map(tiles.map((tile) => [`${tile.x},${tile.y}`, tile]));
    const seen = new Set<string>();
    const clusters: { x: number; y: number }[][] = [];
    for (const tile of tiles) {
      const key = `${tile.x},${tile.y}`;
      if (seen.has(key)) continue;
      const cluster: { x: number; y: number }[] = [];
      const queue = [tile];
      seen.add(key);
      while (queue.length) {
        const current = queue.pop()!;
        cluster.push(current);
        for (const next of [
          byPosition.get(`${current.x + 1},${current.y}`), byPosition.get(`${current.x - 1},${current.y}`),
          byPosition.get(`${current.x},${current.y + 1}`), byPosition.get(`${current.x},${current.y - 1}`),
        ]) {
          if (!next) continue;
          const nextKey = `${next.x},${next.y}`;
          if (!seen.has(nextKey)) { seen.add(nextKey); queue.push(next); }
        }
      }
      if (cluster.length >= 2) clusters.push(cluster);
    }
    return clusters;
  }

  private refreshWildPokemon() {
    const clusters = this.getGrassClusters();
    const species = WILD_BY_LOCATION[this.location] ?? [];
    if (!clusters.length || !species.length) return;
    this.spawnWildPokemon(clusters, species);
  }

  private spawnWildPokemon(clusters: { x: number; y: number }[][], species: number[]) {
    this.clearWildPokemon();
    const availableSpecies = Phaser.Utils.Array.Shuffle(
      species.filter((id) => this.textures.exists(`pokemon-${id}`))
    );
    if (!availableSpecies.length) return;
    const count = Math.min(4, clusters.length);
    const chosenClusters = Phaser.Utils.Array.Shuffle([...clusters]).slice(0, count);
    chosenClusters.forEach((tiles, index) => {
      const id = availableSpecies[index % availableSpecies.length];
      const start = Phaser.Utils.Array.GetRandom(tiles);
      const animation = `pokemon-walk-cycle-${id}`;
      const walkKey = `pokemon-walk-${id}`;
      const hasWalkTex = this.textures.exists(walkKey);
      const sheet = hasWalkTex ? this.textures.get(walkKey).source[0] : null;
      const renderer = this.game.renderer;
      const canAnimate = hasWalkTex && sheet !== null && this.anims.exists(animation) && (
        !(renderer instanceof Phaser.Renderer.WebGL.WebGLRenderer) || sheet.width <= renderer.getMaxTextureSize()
      );
      const wx = start.x * TILE + TILE / 2;
      const wy = start.y * TILE + TILE * 0.72;
      // Sombra dupla de solo + escala proporcional unificada ao padrão da arena de batalha
      const outerShadow = this.add.ellipse(1, 3, 30, 10, 0x0a1a0e, 0.22);
      const innerShadow = this.add.ellipse(0, 3, 21, 7, 0x08140c, 0.36);
      const sprite = this.add.sprite(0, 5, canAnimate ? `pokemon-walk-${id}` : `pokemon-${id}`)
        .setDisplaySize(POKEMON_DISPLAY_SIZE, POKEMON_DISPLAY_SIZE)
        .setOrigin(0.5, 0.84);
      if (canAnimate) sprite.play(animation);
      const container = this.add.container(wx, wy, [outerShadow, innerShadow, sprite])
        .setDepth(4 + start.y / Math.max(1, this.mapHeight));
      const roamer: Roamer = { speciesId: id, container, sprite, tiles };
      this.wildPokemon.push(roamer);
      this.wander(roamer);
    });
  }

  private wander(roamer: Roamer) {
    if (!roamer.container.active || !roamer.sprite.active || !roamer.tiles.length) return;
    this.tweens.killTweensOf(roamer.sprite);
    roamer.sprite.setDisplaySize(POKEMON_DISPLAY_SIZE, POKEMON_DISPLAY_SIZE).setY(5);

    const currentX = Math.floor(roamer.container.x / TILE);
    const currentY = Math.floor(roamer.container.y / TILE);
    const nearby = roamer.tiles.filter((tile) => Math.abs(tile.x - currentX) + Math.abs(tile.y - currentY) === 1);
    const destination = Phaser.Utils.Array.GetRandom(nearby.length ? nearby : roamer.tiles);
    const x = destination.x * TILE + TILE / 2;
    const y = destination.y * TILE + TILE * 0.72;
    roamer.sprite.setFlipX(x > roamer.container.x);
    const duration = Phaser.Math.Between(1600, 2400);
    const baseSX = roamer.sprite.scaleX;
    const baseSY = roamer.sprite.scaleY;

    // Squash-and-stretch + leve salto rítmico igual à animação RUN da batalha
    this.tweens.add({
      targets: roamer.sprite,
      scaleX: baseSX * 1.05,
      scaleY: baseSY * 0.94,
      y: 2,
      duration: 185,
      yoyo: true,
      repeat: Math.max(3, Math.floor(duration / 370) - 1),
      ease: 'Sine.inOut',
    });
    this.tweens.add({
      targets: roamer.container,
      x,
      y,
      duration,
      ease: 'Sine.inOut',
      onUpdate: () => {
        if (!roamer.container.active) return;
        roamer.container.setDepth(4 + (roamer.container.y / TILE) / Math.max(1, this.mapHeight));
      },
      onComplete: () => {
        if (!roamer.container.active || !roamer.sprite.active) return;
        this.tweens.killTweensOf(roamer.sprite);
        roamer.sprite.setDisplaySize(POKEMON_DISPLAY_SIZE, POKEMON_DISPLAY_SIZE).setY(5);
        // Respiração orgânica estilo Emerald enquanto o Pokémon aguarda na grama
        this.tweens.add({
          targets: roamer.sprite,
          scaleX: baseSX * 0.975,
          scaleY: baseSY * 1.032,
          duration: 520,
          yoyo: true,
          repeat: -1,
          ease: 'Sine.inOut',
        });
        roamer.nextMove = this.time.delayedCall(Phaser.Math.Between(1100, 2100), () => {
          roamer.nextMove = undefined;
          this.wander(roamer);
        });
      },
    });
  }

  private clearWildPokemon() {
    for (const wild of this.wildPokemon) {
      wild.nextMove?.remove();
      this.tweens.killTweensOf(wild.container);
      this.tweens.killTweensOf(wild.sprite);
      wild.container.destroy(true);
    }
    this.wildPokemon = [];
  }

  private clearTrainers() {
    for (const trainer of this.trainers) {
      this.tweens.killTweensOf(trainer.container.list);
      trainer.container.destroy(true);
    }
    this.trainers = [];
  }

  private findNearestWalkable(targetX: number, targetY: number): { x: number; y: number } {
    for (let radius = 0; radius <= 6; radius++) {
      for (let dy = -radius; dy <= radius; dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
          const x = targetX + dx;
          const y = targetY + dy;
          if (x <= 0 || y <= 0 || x >= this.mapWidth - 1 || y >= this.mapHeight - 1) continue;
          if (x === this.gridX && y === this.gridY) continue;
          if (!this.isBlocked(x, y)) return { x, y };
        }
      }
    }
    return { x: Math.max(1, Math.min(this.mapWidth - 2, targetX)), y: Math.max(1, Math.min(this.mapHeight - 2, targetY)) };
  }

  private spawnTrainers() {
    this.clearTrainers();
    if (this.location === 'route110') this.migrateRoute110RescueScene();
    const arrival = this.location === 'route110' ? this.getRoute110Arrival() : undefined;
    const specs = TRAINERS_BY_LOCATION[this.location] ?? [];
    for (const spec of specs) {
      if (arrival && spec.id === 'route110-passage-guard') continue;
      // The Route 110 guard stands on the grass immediately west of the bridge.
      // Do not relocate him based on the bridge's decorative tile collisions.
      const pos = spec.id === 'route110-passage-guard'
        ? { x: spec.x, y: spec.y }
        : this.findNearestWalkable(spec.x, spec.y);
      const px = pos.x * TILE + TILE / 2;
      const py = (pos.y + 1) * TILE;
      const charDef = getCharacter(spec.character ?? 'youngster');
      const textures = resolveSprites(this.textures, charDef);
      const outerShadow = this.add.ellipse(1, -11, 28, 9, 0x0a1a0e, 0.22);
      const innerShadow = this.add.ellipse(0, -11, 19, 6, 0x08140c, 0.36);
      const figure = (spec.character === 'route110-guard' && this.textures.exists('route110-guard')
        ? this.add.image(0, 0, 'route110-guard')
        : this.add.sprite(0, 0, textures.walk, charDef.frames.down[0]))
        .setDisplaySize(spec.character === 'route110-guard' ? TILE * 1.05 : TILE,
          spec.character === 'route110-guard' ? TILE * 1.55 : TILE * 2)
        .setOrigin(0.5, 1);
      // Aplica tint apenas em fallback (quando usa o próprio spritesheet, preserva as cores originais da batalha)
      if (spec.character !== 'route110-guard' && textures.walk === 'player-brendan' && charDef.id !== 'brendan') {
        figure.setTint(spec.tint);
      }
      const trainerHeight = spec.character === 'route110-guard' ? TILE * 1.55 : TILE * 2;
      const nameText = this.add.text(0, -trainerHeight - 2, spec.name, {
        fontFamily: "'Montserrat', system-ui, -apple-system, sans-serif",
        fontSize: '11px',
        fontStyle: 'bold',
        color: '#ffffff',
        shadow: { offsetX: 1, offsetY: 1, color: '#000000', blur: 0, fill: true },
      }).setOrigin(0.5);
      const tagW = Math.max(54, nameText.width + 14);
      const tagH = 18;
      const nameTagBg = this.add.graphics();
      nameTagBg.fillStyle(0x111714, 0.74).fillRoundedRect(-tagW / 2, -trainerHeight - 2 - tagH / 2, tagW, tagH, 4);
      const container = this.add.container(px, py, [outerShadow, innerShadow, figure, nameTagBg, nameText])
        .setDepth(4 + pos.y / Math.max(1, this.mapHeight));

      // Respiração sutil estilo batalha ancorada nos pés
      this.tweens.add({
        targets: figure,
        scaleY: figure.scaleY * 1.025,
        duration: 720,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.inOut',
      });

      this.trainers.push({
        ...spec,
        gridX: pos.x,
        gridY: pos.y,
        container,
      });
    }
    if (this.location === 'route110') {
      if (arrival) this.placeRoute110Arrival(arrival);
      else this.restoreRoute110Reinforcements();
    }
  }

  private route110SceneKey() {
    return `pokeadventure:route110-reinforcements:${this.account?.trainerId ?? 'guest'}`;
  }

  private placeRoute110Reinforcements(tiles: typeof this.route110ReinforcementTiles) {
    if (this.location !== 'route110' || this.route110ReinforcementTiles.length) return;
    this.route110ReinforcementTiles = tiles;
    for (const tile of tiles) {
      const key = `route110-reinforcement-${tile.direction}`;
      const x = (tile.x + 0.5) * TILE;
      const y = (tile.y + 1) * TILE;
      const shadow = this.add.ellipse(0, -11, 28, 9, 0x0a1a0e, 0.35);
      const sprite = this.add.image(0, 0, key).setOrigin(0.5, 1).setDisplaySize(TILE * 1.05, TILE * 1.55);
      const actor = this.add.container(x, y, [shadow, sprite]).setDepth(4 + tile.y / Math.max(1, this.mapHeight));
      this.route110ReinforcementActors.push(actor);
    }
  }

  private restoreRoute110Reinforcements() {
    try {
      const saved = localStorage.getItem(this.route110SceneKey());
      if (!saved) return;
      const tiles = JSON.parse(saved) as typeof this.route110ReinforcementTiles;
      if (Array.isArray(tiles) && tiles.length === 3 && tiles.every((t) =>
        Number.isInteger(t.x) && Number.isInteger(t.y) && ['back', 'side', 'front'].includes(t.direction))) {
        this.placeRoute110Reinforcements(tiles);
        this.route110Surrounded = tiles.some((t) => t.x === this.gridX && Math.abs(t.y - this.gridY) <= 1)
          && tiles.some((t) => t.y === this.gridY && t.x === this.gridX - 1);
        if (this.route110Surrounded) this.scheduleRoute110Cutscene();
      }
    } catch { /* armazenamento indisponível */ }
  }

  private showRoute110Reinforcements() {
    const tiles = [
      { x: this.gridX, y: this.gridY + 1, direction: 'back' as const },
      { x: this.gridX - 1, y: this.gridY, direction: 'side' as const },
      { x: this.gridX, y: this.gridY - 1, direction: 'front' as const },
    ];
    this.stopPlayer();
    this.route110Surrounded = true;
    this.cameras.main.flash(350, 255, 255, 255);
    this.placeRoute110Reinforcements(tiles);
    try { localStorage.setItem(this.route110SceneKey(), JSON.stringify(tiles)); } catch { /* armazenamento indisponível */ }
    this.scheduleRoute110Cutscene();
  }

  private getRoute110Arrival(): { x: number; y: number } | undefined {
    try {
      const saved = localStorage.getItem(this.route110SceneKey() + ':arrival:rescue');
      if (!saved) return;
      const point = JSON.parse(saved);
      if (Number.isInteger(point.x) && Number.isInteger(point.y)) return point;
    } catch { /* armazenamento indisponível */ }
  }

  private migrateRoute110RescueScene() {
    try {
      const key = this.route110SceneKey();
      if (this.account?.trainerId === 1000000 && !localStorage.getItem(key + ':reset-before-guard')) {
        localStorage.removeItem(`pokeadventure:route110-guard:${this.account.trainerId}`);
        localStorage.removeItem(key + ':arrival');
        localStorage.removeItem(key + ':arrival:rescue');
        localStorage.removeItem(key);
        localStorage.setItem(key + ':reset-before-guard', 'true');
      }
      // A cena antiga podia marcar a entrada como concluída antes de O Resgate.
      if (localStorage.getItem(key + ':arrival') && !localStorage.getItem(key + ':arrival:rescue')) {
        localStorage.removeItem(key + ':arrival');
        localStorage.removeItem(key);
      }
    } catch { /* armazenamento indisponível */ }
  }

  private scheduleRoute110Cutscene() {
    if (this.route110CutsceneTimer || this.route110CutsceneCleanup) return;
    this.route110CutsceneTimer = this.time.delayedCall(1800, () => {
      this.route110CutsceneTimer = undefined;
      if (this.location !== 'route110' || !this.route110Surrounded) return;
      this.playRoute110Cutscene();
    });
  }

  private playRoute110Cutscene() {
    const frame = document.createElement('iframe');
    frame.title = 'Entrada da Equipe Astra';
    frame.src = `/route110-rescue.html${this.musicMuted ? '?muted=1' : ''}`;
    frame.allow = 'autoplay';
    Object.assign(frame.style, { position: 'fixed', inset: '0', width: '100%', height: '100%', border: '0', zIndex: '10000', background: '#000' });
    const cleanup = () => {
      window.clearTimeout(timeout);
      window.removeEventListener('message', onMessage);
      frame.remove();
      this.route110CutsceneCleanup = undefined;
    };
    const finish = () => {
      if (this.route110CutsceneCleanup !== cleanup) return;
      cleanup();
      if (this.location !== 'route110') return;
      const front = this.route110ReinforcementTiles.find((t) => t.direction === 'front');
      const center = front ? { x: front.x, y: front.y + 1 } : { x: this.gridX, y: this.gridY };
      for (const actor of this.route110ReinforcementActors) actor.destroy(true);
      this.route110ReinforcementActors = [];
      this.route110ReinforcementTiles = [];
      const guard = this.trainers.find((t) => t.id === 'route110-passage-guard');
      if (guard) {
        guard.container.destroy(true);
        this.trainers = this.trainers.filter((t) => t !== guard);
      }
      try { localStorage.setItem(this.route110SceneKey() + ':arrival:rescue', JSON.stringify(center)); } catch { /* armazenamento indisponível */ }
      this.placeRoute110Arrival(center);
      this.route110Surrounded = false;
      this.cameras.main.flash(250, 255, 255, 255);
    };
    const onMessage = (event: MessageEvent) => {
      if (event.origin === window.location.origin && event.source === frame.contentWindow && event.data?.type === 'route110-rescue-end') finish();
    };
    const timeout = window.setTimeout(finish, 30000);
    this.route110CutsceneCleanup = cleanup;
    window.addEventListener('message', onMessage);
    frame.addEventListener('error', finish, { once: true });
    document.body.append(frame);
  }

  private placeRoute110Arrival(center: { x: number; y: number }) {
    if (this.route110ArrivalActors.length) return;
    const guest = { x: center.x - 2, y: center.y };
    const charizard = { x: center.x - 4, y: center.y };
    this.route110ArrivalTiles = [guest, charizard];
    const guestSprite = this.add.image(0, 0, 'route110-astra-guest').setOrigin(0.5, 1)
      .setDisplaySize(TILE * 0.9, TILE * 1.33);
    const guestActor = this.add.container((guest.x + 0.5) * TILE, (guest.y + 1) * TILE, [
      this.add.ellipse(0, -9, 26, 8, 0x0a1a0e, 0.35), guestSprite,
    ]).setDepth(4 + guest.y / Math.max(1, this.mapHeight));
    const dragon = this.add.sprite(0, 0, 'route110-charizard', 8).setOrigin(0.5, 1)
      .setDisplaySize(TILE * 2.2, TILE * 2.2);
    const dragonActor = this.add.container((charizard.x + 0.5) * TILE, (charizard.y + 1) * TILE, [
      this.add.ellipse(0, -7, 38, 11, 0x0a1a0e, 0.32), dragon,
    ]).setDepth(4 + charizard.y / Math.max(1, this.mapHeight));
    this.route110ArrivalActors = [dragonActor, guestActor];
  }

  private isFacingRoute110Guest() {
    if (this.location !== 'route110' || !this.route110ArrivalTiles.length) return false;
    const guest = this.route110ArrivalTiles[0];
    const frontX = this.gridX + (this.facingFrame === 2 ? (this.playerSprite.flipX ? 1 : -1) : 0);
    const frontY = this.gridY + (this.facingFrame === 0 ? 1 : this.facingFrame === 1 ? -1 : 0);
    return guest.x === frontX && guest.y === frontY;
  }

  private speakWithRoute110Guest() {
    const next = (message: string, onConfirm: () => void) =>
      this.showMessage('DESCONHECIDO', message, { prompt: 'ESPAÇO · CONTINUAR ›', onConfirm });
    next('Ufa, ainda bem que eu estava por perto, ksksksksk! Ah, desculpa se te assustei.', () =>
      next('Meu nome é... deixa pra lá. Por enquanto, não vou me apresentar. Agora, uma coisa.', () =>
        next('Não vá por esse caminho. Está cheio de membros da Equipe Astra. A cidade acima virou o centro deles.', () =>
          next('Não é interessante você ir lá agora. O próximo ginásio fica em Lavaridge Town. Venha, vou te levar no meu amigão!', () => {
            void this.travelToLavaridgeWithGuest();
          })
        )
      )
    );
  }

  private travelToLavaridgeWithGuest() {
    if (this.route110TravelActive || this.changingMap) return;
    this.route110TravelActive = true;
    this.stopPlayer();
    const frame = document.createElement('iframe');
    frame.title = 'Viagem para Lavaridge Town';
    frame.src = '/route110-travel.html';
    Object.assign(frame.style, { position: 'fixed', inset: '0', width: '100%', height: '100%', border: '0', zIndex: '10000', background: '#000' });
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      window.clearTimeout(timeout);
      window.removeEventListener('message', onMessage);
      const close = () => { frame.remove(); this.route110TravelActive = false; };
      if (this.location !== 'route110' || this.changingMap) { close(); return; }
      this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_IN_COMPLETE, close);
      this.changeLocation('lavaridge', 'south', 0, 1);
    };
    const onMessage = (event: MessageEvent) => {
      if (event.origin === window.location.origin && event.source === frame.contentWindow && event.data?.type === 'route110-travel-loaded') finish();
    };
    const timeout = window.setTimeout(finish, 12000);
    window.addEventListener('message', onMessage);
    frame.addEventListener('error', finish, { once: true });
    document.body.append(frame);
  }

  private speakRoute110GuardAfterVictory() {
    this.showMessage('GUARDA DA PASSAGEM', 'Droga... Hahahahahah! Vou ter que chamar reforço. ASTRAAAAAA!', {
      prompt: 'ESPAÇO · CONTINUAR ›',
      onConfirm: () => this.showRoute110Reinforcements(),
    });
  }

  private findAdjacentTrainer(): ActiveTrainer | undefined {
    return this.trainers.find(
      (t) => Math.abs(t.gridX - this.gridX) + Math.abs(t.gridY - this.gridY) === 1
    );
  }

  private route110GuardDefeated() {
    try { return localStorage.getItem(`pokeadventure:route110-guard:${this.account?.trainerId ?? 'guest'}`) === 'true'; }
    catch { return false; }
  }

  private nearbyRoute110Guard() {
    if (this.location !== 'route110' || this.route110GuardDefeated()) return undefined;
    return this.trainers.find((t) => t.id === 'route110-passage-guard'
      && Math.abs(t.gridX - this.gridX) + Math.abs(t.gridY - this.gridY) <= 2);
  }

  private async promptTrainerChallenge(trainer: ActiveTrainer) {
    if (trainer.id === 'route110-passage-guard' && this.route110GuardDefeated()) return;
    if (this.trainerCooldownCheckPending || this.messageBox) return;
    this.trainerCooldownCheckPending = true;
    try {
      const cooldown = await battleApi.getTrainerCooldown(trainer.id);
      const nearby = () => trainer.id === 'route110-passage-guard'
        ? this.nearbyRoute110Guard()?.id === trainer.id : this.findAdjacentTrainer()?.id === trainer.id;
      if (!this.gameStarted || this.changingMap || this.battleOpen || !nearby()) return;
      if (cooldown.remainingMs > 0) {
        const seconds = Math.ceil(cooldown.remainingMs / 1000);
        this.showMessage(
          `TREINADOR · ${trainer.name.toUpperCase()}`,
          `${trainer.name} está se recuperando da última batalha. Você poderá desafiá-lo novamente em ${seconds} segundo${seconds === 1 ? '' : 's'}.`
        );
        return;
      }
      this.pendingEncounter = {
        type: 'TRAINER',
        trainerKey: trainer.id,
        trainerName: trainer.name,
        trainerCharacter: trainer.character ?? 'youngster',
      };
      this.showMessage(`TREINADOR · ${trainer.name.toUpperCase()}`, trainer.challengeText, {
        prompt: 'ESPAÇO · BATALHAR ›',
        titleColor: '#fca5a5',
        promptColor: '#fca5a5',
        borderColor: 0xfca5a5,
      });
    } catch (error) {
      if (!this.messageBox && !this.changingMap && (this.findAdjacentTrainer()?.id === trainer.id || this.nearbyRoute110Guard()?.id === trainer.id)) {
        this.showMessage('TREINADOR', error instanceof Error ? error.message : 'Não foi possível consultar o treinador.');
      }
    } finally {
      this.trainerCooldownCheckPending = false;
    }
  }

  private interact() {
    if (this.route110TravelActive) return;
    if (document.getElementById('pokemart-screen')?.hidden === false) return;
    if (this.changingMap || !this.gameStarted || this.menuOpen || this.pvpUi?.isModalOpen() || this.starterModalOpen || this.storageOpen || this.houseChestOpen || this.houseBreedingOpen || document.getElementById('pookpe-screen')?.hidden === false || document.getElementById('pokeimoveis-screen')?.hidden === false || this.battleOpen || this.battleOverlay.isOpen()) return;
    if (this.healConfirmBox) {
      this.resolveHealConfirmChoice();
      return;
    }
    if (this.pokecenterHealing) return;
    // Space can arrive midway through a run tween; cancel it and show the idle frame.
    this.stopPlayer();
    if (this.inventoryOpen) { this.closeInventory(); return; }

    if (this.messageBox) {
      this.messageBox.destroy(true);
      this.messageBox = undefined;
      document.getElementById('game')?.classList.remove('has-message');

      const choice = this.pendingMessageChoices?.[this.pendingMessageChoiceIndex];
      const onConfirm = choice?.onSelect ?? this.pendingMessageConfirm;
      this.pendingMessageConfirm = undefined;
      this.pendingMessageChoices = undefined;
      this.pendingMessageChoiceButtons = undefined;
      if (onConfirm) {
        onConfirm();
        return;
      }

      if (this.pendingEncounter?.type === 'TRAINER') {
        const encounter = this.pendingEncounter;
        this.pendingEncounter = null;
        void this.startBattleIntro(encounter);
      }
      return;
    }

    if (!this.inBuildingInterior) {
      if (this.isFacingRoute110Guest()) {
        this.speakWithRoute110Guest();
        return;
      }
      const trainer = this.findAdjacentTrainer();
      if (trainer) {
        if (!this.hasStarter()) {
          this.showMessage(
            `TREINADOR · ${trainer.name.toUpperCase()}`,
            'Você ainda não tem um Pokémon para batalhar! Visite o Laboratório do cientista Carlos Henrique em Littleroot para escolher seu inicial.'
          );
          return;
        }
        void this.promptTrainerChallenge(trainer);
        return;
      }
      if (this.isFacingSlateportScientist()) {
        this.speakWithSlateportScientist();
        return;
      }
      if (this.isFacingSlateportGatekeeper()) {
        this.speakWithSlateportGatekeeper();
        return;
      }
      if (this.isFacingBoxStoreScientist()) {
        this.speakWithBoxStoreScientist();
        return;
      }
      if (this.isFacingFerryNpc()) {
        this.speakWithFerryPilot();
        return;
      }
      if (this.isFacingSlateportHangarDoor()) {
        this.openSlateportFlightMenu();
        return;
      }
      if (this.isFacingRoute107Conductor()) {
        this.speakWithRoute107Conductor();
        return;
      }
      if (this.isFacingKarl()) {
        void this.speakWithKarl();
        return;
      }
    }

    if (!this.inBuildingInterior && this.location === STATION.location
      && this.gridX === STATION.doorX && this.gridY === STATION.doorFrontY && this.facingFrame === 1) {
      this.showMessage('STATION', 'Welcome to the station. The next train will arrive shortly.');
      return;
    }
    if (this.inBuildingInterior) {
      if (this.currentInteriorTitle === 'LABORATÓRIO') {
        if (this.location === 'slateport' && this.isFacingSlateportLabStairs()) {
          this.switchSlateportLabFloor(!this.slateportLabBasement);
          return;
        }
        const target = getLabInteractionTarget(
          this.gridX,
          this.gridY,
          this.facingFrame,
          this.playerSprite.flipX,
          this.location === 'slateport' ? 'slateport' : 'starter'
        );
        if (target === 'EXIT') {
          this.exitBuilding();
        } else if (target === 'CARLOS') {
          if (!this.hasStarter()) {
            this.showMessage(
              'CARLOS HENRIQUE · CIENTISTA',
              'Olá! Sou Carlos Henrique, Mestre em Física e criador das Pokébolas! Vá até a mesa à direita e escolha o seu primeiro Pokémon parceiro.'
            );
          } else {
            const partner = this.starterPokemonName ?? this.playerTeam[0]?.nickname ?? 'seu parceiro';
            this.showMessage(
              'CARLOS HENRIQUE · CIENTISTA',
              `Parabéns por escolher ${partner}! Com física, estratégia e dedicação vocês irão longe. Desejo uma excelente jornada por Hoenn!`
            );
          }
        } else if (target === 'CHIEF') {
          this.speakWithSlateportLabChief();
        } else if (target === 'SCIENTIST') {
          if (this.location === 'slateport' && this.isFacingSlateportLabTmCaseScientist()) {
            void this.speakWithSlateportTmCaseScientist();
          } else {
            this.showMessage('CIENTISTA', 'Os pesquisadores estão ocupados com seus estudos.');
          }
        } else if (target === 'TABLE') {
          if (this.hasStarter()) {
            const partner = this.starterPokemonName ?? this.playerTeam[0]?.nickname ?? 'seu inicial';
            this.showMessage(
              'MESA DAS POKÉBOLAS',
              `Você já escolheu ${partner} como seu Pokémon inicial! Apenas um parceiro pode ser escolhido no laboratório.`
            );
          } else {
            this.openStarterModal();
          }
        } else if (target === 'MACHINE') {
          this.showMessage(
            'MÁQUINA DE LABORATÓRIO',
            this.location === 'slateport'
              ? 'Um equipamento de contenção usado pelos pesquisadores para estudar energia Pokémon.'
              : 'Um protótipo de câmara de contenção desenvolvido por Carlos Henrique para calibrar Pokébolas.'
          );
        } else if (target === 'PC') {
          this.showMessage(
            'EQUIPAMENTOS DO LAB.',
            'Dados de pesquisa dos 27 Pokémon iniciais (Gen 1 a Gen 9) e equações de física das Pokébolas.'
          );
        } else if (target === 'BOOKSHELF') {
          this.showMessage(
            'ESTANTES DO LABORATÓRIO',
            'Livros de Física Teórica, Mecânica das Pokébolas e enciclopédias Pokémon de todas as gerações.'
          );
        } else {
          this.showMessage(
            this.location === 'slateport' ? 'LABORATÓRIO DE SLATEPORT' : 'LABORATÓRIO DO CARLOS HENRIQUE',
            this.location === 'slateport'
              ? 'O laboratório está cheio de pesquisadores trabalhando. O tapete vermelho ao sul leva até a saída.'
              : this.hasStarter()
                ? 'Use o tapete vermelho ao sul para sair do laboratório e começar sua aventura.'
                : 'Converse com o cientista Carlos Henrique ou interaja com a mesa das Pokébolas à direita.'
          );
        }
        return;
      }
      if (this.currentInteriorTitle === 'CENTRO POKÉMON') {
        const target = getPokecenterInteractionTarget(
          this.gridX,
          this.gridY,
          this.facingFrame,
          this.playerSprite.flipX
        );
        if (target === 'EXIT') {
          this.exitBuilding();
        } else if (target === 'JOY') {
          if (!this.hasStarter()) {
            this.showMessage(
              'ENFERMEIRA JOY · CENTRO POKÉMON',
              'Bem-vindo ao Centro Pokémon! Você ainda não tem nenhum Pokémon no time. Visite o Laboratório do cientista Carlos Henrique em Littleroot para escolher seu inicial!'
            );
          } else {
            this.showHealConfirmDialog();
          }
        } else if (target === 'PC') {
          void this.openPokemonStorage(true);
        } else if (target === 'PLANT') {
          this.showMessage(
            'CENTRO POKÉMON',
            'Uma planta bem cuidada que deixa o ambiente do Centro Pokémon ainda mais acolhedor.'
          );
        } else {
          this.showMessage(
            'CENTRO POKÉMON',
            'Vá até o balcão vermelho para falar com a Enfermeira Joy e curar seu time, ou pise no tapete vermelho para sair.'
          );
        }
        return;
      }
      if (this.currentInteriorTitle === 'GINÁSIO POKÉMON') {
        if (this.gridY >= 8 && (this.gridX === 9 || this.gridX === 10)) {
          this.exitBuilding();
        } else if (this.gridY <= 4 && this.gridX >= 8 && this.gridX <= 11) {
          if (this.location === 'lavaridge') {
            this.pendingEncounter = { type: 'TRAINER', trainerKey: 'kaien-lavaridge-gym', trainerName: 'Líder Kaien', trainerCharacter: 'kaien' };
            this.showMessage('LÍDER DE GINÁSIO · KAIEN', 'Groudon... maldito... Terei minha vingança contra ele por destruir minha cidade. Mas até lá você receberá a furiaaaaaaa!', { prompt: 'ESPAÇO · BATALHAR ›', titleColor: '#ff7137' });
          }
          else if (this.location === 'dewford') void this.challengeGymLeaderMagnus();
          else if (this.location === 'rustboro') void this.challengeGymLeaderLee();
          else void this.challengeGymLeaderYumi();
        } else {
          const gymName = this.location === 'rustboro' ? 'GINÁSIO DE RUSTBORO' : this.location === 'dewford' ? 'GINÁSIO METAL' : 'GINÁSIO DE PETALBURG';
          const guidance = this.location === 'rustboro'
            ? 'Caminhe até o tapete ao sul para sair ou fale com o Líder Lee no altar.'
            : this.location === 'dewford'
              ? 'Caminhe até o altar ao norte para desafiar Magnus ou até o tapete ao sul para sair.'
              : 'Caminhe até o tapete ao sul para sair automaticamente ou fale com a líder Yumi no altar.';
          this.showMessage(gymName, guidance);
        }
        return;
      }
      if (this.currentInteriorTitle === 'CASA DO MORADOR') {
        const frontX = this.gridX + (this.facingFrame === 2 ? (this.playerSprite.flipX ? 1 : -1) : 0);
        const frontY = this.gridY + (this.facingFrame === 0 ? 1 : this.facingFrame === 1 ? -1 : 0);
        if (frontX === 6 && frontY === 2) {
          this.speakWithClara();
        } else if (this.gridY >= 6 && this.gridX === Math.floor(INTERIOR.width / 2)) {
          this.exitBuilding();
        } else {
          this.showMessage('CASA DO MORADOR', 'Fique diante da Clara e aperte Enter ou Espaço para conversar. A saída fica ao sul.');
        }
        return;
      }
      if (this.currentInteriorTitle === 'CASA DO CARLOS') {
        const frontX = this.gridX + (this.facingFrame === 2 ? (this.playerSprite.flipX ? 1 : -1) : 0);
        const frontY = this.gridY + (this.facingFrame === 0 ? 1 : this.facingFrame === 1 ? -1 : 0);
        if (frontX === 6 && frontY === 2) {
          this.speakWithCarlos();
        } else if (this.gridY >= 6 && this.gridX === Math.floor(INTERIOR.width / 2)) {
          this.exitBuilding();
        } else {
          this.showMessage('CASA DO CARLOS', 'Fique diante do Carlos e aperte Enter ou Espaço para conversar. A saída fica ao sul.');
        }
        return;
      }
      if (this.currentPropertyId) {
        const atDoor = this.gridX === HOUSE_DOOR.x && this.gridY === HOUSE_DOOR.y;
        if (atDoor) {
          this.exitBuilding();
          return;
        }
        const frontX = this.gridX + (this.facingFrame === 2 ? (this.playerSprite.flipX ? 1 : -1) : 0);
        const frontY = this.gridY + (this.facingFrame === 0 ? 1 : this.facingFrame === 1 ? -1 : 0);
        const facingHouseChest = this.currentHouseFurniture.find((item) =>
          (item.item_key === 'small-chest' || item.item_key === 'large-chest')
          && item.grid_x === frontX && item.grid_y === frontY
        );
        const facingHousePc = this.currentHouseFurniture.some((item) => item.item_key === 'poke-pc'
          && item.grid_x !== null && item.grid_y !== null
          && frontX >= item.grid_x && frontX < item.grid_x + houseFurnitureWidth(item.item_key)
          && frontY === item.grid_y);
        const facingHealingMachine = this.currentHouseFurniture.find((item) => item.item_key === 'healing-machine'
          && item.grid_x === frontX && item.grid_y === frontY);
        const facingBreedingMachine = this.currentHouseFurniture.find((item) => item.item_key === 'breeding-machine'
          && item.grid_x === frontX && item.grid_y === frontY);
        if (facingHealingMachine && this.currentPropertyId) {
          if (!this.hasStarter()) {
            this.showMessage('MÁQUINA DE CURA', 'Você ainda não tem Pokémon no time para recuperar.');
          } else {
            this.showHealConfirmDialog({ propertyId: this.currentPropertyId, furnitureId: facingHealingMachine.id });
          }
        }
        else if (facingHouseChest) void this.openHouseChest(facingHouseChest);
        else if (facingBreedingMachine) void this.openHouseBreeding(facingBreedingMachine);
        else if (facingHousePc) void this.openPokemonStorage();
        else this.showMessage('CASA PARTICULAR', 'Fique diante da máquina de breeding, da máquina de cura, de um baú ou do PC e aperte Enter ou Espaço para usar. Desça pelo tapete ao sul para sair.');
      }
      else if (this.currentInteriorTitle === 'POKÉ LOJA' || this.currentInteriorTitle === 'LOJA DE TMs') {
        if (this.gridX === HOUSE_DOOR.x && this.gridY === HOUSE_DOOR.y) this.exitBuilding();
        else if (this.gridY === 5 && this.gridX >= 3 && this.gridX <= 8 && this.facingFrame === 1) {
          if (this.currentInteriorTitle === 'LOJA DE TMs' && !this.hasTmCase()) {
            this.showMessage('ATENDENTE', 'Você precisa da TM Case para comprar TMs.');
          } else {
            void this.openPokeMart(this.currentInteriorTitle === 'LOJA DE TMs' ? 'tmshop' : 'pokemart');
          }
        } else {
          this.showMessage(this.currentInteriorTitle === 'LOJA DE TMs' ? 'LOJA DE TMs' : 'POKÉ MART', this.currentInteriorTitle === 'LOJA DE TMs'
            ? 'Fique diante do balcão e fale com a atendente para ver as TMs. Você precisa da TM Case para comprar.'
            : 'Fique diante do balcão, olhe para a atendente e aperte Enter ou Espaço para comprar. Desça pelo tapete para sair.');
        }
      }
      else if (this.currentInteriorTitle === 'BOX STORE') {
        if (this.gridX === HOUSE_DOOR.x && this.gridY === HOUSE_DOOR.y) this.exitBuilding();
        else if (this.gridY === 5 && this.gridX >= 4 && this.gridX <= 7 && this.facingFrame === 1) {
          void this.openPokeMart('boxstore');
        } else {
          this.showMessage('BOX STORE', 'Fique diante do balcão, olhe para a vendedora e aperte Enter ou Espaço para comprar Boxes. Desça pelo tapete para sair.');
        }
      }
      else if (this.gridY >= 6 && this.gridX === Math.floor(INTERIOR.width / 2)) this.exitBuilding();
      else this.showMessage('INTERIOR', 'Explore a sala. A porta para sair fica ao sul.');
      return;
    }
    const entrance = this.findBuildingEntrance();
    if (entrance) {
      if (entrance.propertyId) {
        void this.visitHouse(entrance.title, entrance.propertyId);
        return;
      }
      this.enterBuilding(entrance.title);
      return;
    }
    this.showMessage(LOCATIONS[this.location].title.toUpperCase(), 'Explore as trilhas, atravesse as saídas nas bordas e procure Pokémon na grama alta.');
  }

  private showMessage(
    title: string,
    message: string,
    options: {
      prompt?: string;
      titleColor?: string;
      promptColor?: string;
      borderColor?: number;
      onConfirm?: () => void;
      choices?: Array<{ label: string; onSelect: () => void }>;
    } = {},
  ) {
    const { width: viewWidth } = this.getHudViewport();
    const zoom = Math.max(0.01, this.cameras.main.zoom);
    const uiUnit = 1 / zoom;
    const panelWidth = Math.max(1, Math.min(820, viewWidth - 48));
    const centerX = this.scale.width / 2;
    const centerY = this.scale.height / 2;
    const panelLeft = centerX - panelWidth / 2;
    const panelBottom = Math.min(
      centerY + (this.scale.height - 28 - centerY) / zoom,
      this.scale.height - 8 * uiUnit,
    );
    const box = this.add.container(0, 0).setDepth(40).setScrollFactor(0);
    const paddingX = 18 * uiUnit;
    const paddingY = 12 * uiUnit;
    const titleText = this.add.text(0, 0, title, {
      fontFamily: "'Montserrat', system-ui, -apple-system, sans-serif",
      fontSize: `${15 * uiUnit}px`,
      fontStyle: 'bold',
      color: options.titleColor ?? '#ffffff',
      shadow: { offsetX: 1, offsetY: 1, color: '#000000', blur: 0, fill: true },
    });
    const messageText = this.add.text(0, 0, message, {
      fontFamily: "'Montserrat', system-ui, -apple-system, sans-serif",
      fontSize: `${14 * uiUnit}px`,
      color: '#f3f4f6',
      wordWrap: { width: panelWidth - paddingX * 2 },
      lineSpacing: 4 * uiUnit,
      padding: { top: 4 * uiUnit, bottom: 4 * uiUnit },
      shadow: { offsetX: 1, offsetY: 1, color: '#000000', blur: 0, fill: true },
    });
    const spacing = 8 * uiUnit;
    const choicesHeight = options.choices?.length ? 30 * uiUnit : 0;
    const panelHeight = Math.max(88 * uiUnit, paddingY * 2 + titleText.height + spacing + messageText.height + choicesHeight + 28 * uiUnit);
    const panelTop = Math.max(8 * uiUnit, panelBottom - panelHeight);

    const bg = this.add.graphics();
    bg.fillStyle(0x11151d, 0.88).fillRoundedRect(panelLeft, panelTop, panelWidth, panelHeight, 4 * uiUnit);
    bg.lineStyle(2 * uiUnit, options.borderColor ?? 0x828c99, 0.95).strokeRoundedRect(panelLeft, panelTop, panelWidth, panelHeight, 4 * uiUnit);
    bg.lineStyle(1 * uiUnit, 0x242a34, 0.95).strokeRoundedRect(panelLeft + 2 * uiUnit, panelTop + 2 * uiUnit, panelWidth - 4 * uiUnit, panelHeight - 4 * uiUnit, 3 * uiUnit);

    const triX = panelLeft + panelWidth - 18 * uiUnit;
    const triY = panelBottom - 12 * uiUnit;
    const triSize = 6 * uiUnit;
    const tri = this.add.graphics();
    tri.fillStyle(0xdc2626, 1);
    tri.fillTriangle(triX - triSize, triY - triSize, triX + triSize, triY - triSize, triX, triY + triSize * 0.6);
    tri.lineStyle(1 * uiUnit, 0x09090b, 1);
    tri.strokeTriangle(triX - triSize, triY - triSize, triX + triSize, triY - triSize, triX, triY + triSize * 0.6);

    titleText.setPosition(panelLeft + paddingX, panelTop + paddingY);
    messageText.setPosition(panelLeft + paddingX, panelTop + paddingY + titleText.height + spacing);
    box.add([bg, titleText, messageText, tri]);
    this.pendingMessageChoiceButtons = undefined;
    this.pendingMessageChoices = options.choices;
    this.pendingMessageChoiceIndex = 0;
    if (options.choices?.length) {
      const choiceGap = 10 * uiUnit;
      const availableWidth = panelWidth - paddingX * 2 - choiceGap * (options.choices.length - 1);
      const buttonWidth = Math.min(178 * uiUnit, availableWidth / options.choices.length);
      const buttonHeight = 30 * uiUnit;
      const rowWidth = buttonWidth * options.choices.length + choiceGap * (options.choices.length - 1);
      const rowLeft = panelLeft + (panelWidth - rowWidth) / 2;
      const rowTop = panelTop + paddingY + titleText.height + spacing + messageText.height + 4 * uiUnit;
      this.pendingMessageChoiceButtons = options.choices.map((choice, index) => {
        const container = this.add.container(rowLeft + index * (buttonWidth + choiceGap), rowTop);
        const background = this.add.graphics();
        const label = this.add.text(buttonWidth / 2, buttonHeight / 2, choice.label, {
          fontFamily: "'Montserrat', system-ui, -apple-system, sans-serif",
          fontSize: `${Math.min(13, buttonWidth / 12) * uiUnit}px`,
          fontStyle: 'bold',
          color: '#f7e8bc',
          align: 'center',
        }).setOrigin(0.5);
        container.add([background, label]);
        container.setSize(buttonWidth, buttonHeight)
          .setInteractive(new Phaser.Geom.Rectangle(0, 0, buttonWidth, buttonHeight), Phaser.Geom.Rectangle.Contains);
        container.on('pointerover', () => {
          this.pendingMessageChoiceIndex = index;
          this.updateMessageChoiceButtons();
        });
        container.on('pointerdown', () => {
          this.pendingMessageChoiceIndex = index;
          this.updateMessageChoiceButtons();
          this.interact();
        });
        box.add(container);
        return { container, background };
      });
      this.updateMessageChoiceButtons();
    }
    this.messageBox = box;
    this.pendingMessageConfirm = options.onConfirm;
    document.getElementById('game')?.classList.add('has-message');
  }

  private updateMessageChoiceButtons() {
    if (!this.pendingMessageChoiceButtons?.length) return;
    this.pendingMessageChoiceButtons.forEach(({ background, container }, index) => {
      const selected = index === this.pendingMessageChoiceIndex;
      const width = container.width;
      const height = container.height;
      background.clear();
      background.fillStyle(selected ? 0x8a4e20 : 0x202832, 0.98).fillRoundedRect(0, 0, width, height, 4);
      background.lineStyle(selected ? 2 : 1, selected ? 0xf2d18a : 0x647184, 1)
        .strokeRoundedRect(0, 0, width, height, 4);
    });
  }

  private getHudViewport() {
    const zoom = Math.max(0.01, this.cameras.main.zoom);
    return { width: this.scale.width / zoom, height: this.scale.height / zoom };
  }

  private isPokecenterDoorTile(x: number, y: number): boolean {
    if (x < 0 || y <= 0 || x >= this.mapWidth || y >= this.mapHeight) return false;
    if (this.location === 'oldale' && x === 6 && y === 16) return true;
    if (this.location === 'rustboro' && (y === 38 || y === 39) && (x === 16 || x === 17)) return true;
    // Dewford's PokéCenter door is at (2, 10) in the town TMX. Keep an
    // explicit entrance because its layered facade tiles can be obscured by
    // the custom town dressing and fail the generic tile-pair check.
    if (this.location === 'dewford' && x === 2 && y === 10) return true;
    if (this.location === 'lavaridge' && x === 9 && y === 6) return true;
    for (const layer of this.mapLayersByGroup['3'] ?? []) {
      const doorIdx = layer.getTileAt(x, y)?.index ?? 0;
      const aboveIdx = layer.getTileAt(x, y - 1)?.index ?? 0;
      // Porta exata do prédio vermelho P.C no tileset de Hoenn (363 abaixo de 250)
      if (doorIdx === 363 && aboveIdx === 250) return true;
    }
    return false;
  }

  private isPokemartDoorTile(x: number, y: number): boolean {
    if (x < 0 || y <= 0 || x >= this.mapWidth || y >= this.mapHeight) return false;
    if (this.isSlateportTmShopBuildingTile(x, y)) return false;
    if (this.location === 'rustboro' && x === 16 && y === 45) return true;
    if (this.location === 'lavaridge' && x === 15 && y === 5) return true;
    for (const layer of this.mapLayersByGroup['3'] ?? []) {
      const doorIdx = layer.getTileAt(x, y)?.index ?? 0;
      const aboveIdx = layer.getTileAt(x, y - 1)?.index ?? 0;
      // As portas azuis usam o tile 363 abaixo do tile 253 no mapa de Hoenn.
      if (doorIdx === 363 && aboveIdx === 253) return true;
    }
    return false;
  }

  private isGymDoorTile(x: number, y: number): boolean {
    if (x < 0 || y <= 0 || x >= this.mapWidth || y >= this.mapHeight) return false;
    if (this.location === 'rustboro' && y === 19 && (x === 26 || x === 27)) return true;
    if (this.location === 'petalburg' && y === 8 && x >= 14 && x <= 16) return true;
    if (this.location === 'dewford' && y === 17 && (x === 7 || x === 8)) return true;
    if (this.location === 'lavaridge' && y === 15 && (x === 4 || x === 5)) return true;
    return false;
  }

  private findNearestPokecenterDoorFront(aroundX: number, aroundY: number): { x: number; y: number } | undefined {
    let best: { x: number; y: number; dist: number } | undefined;
    for (let dy = -4; dy <= 2; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const doorX = aroundX + dx;
        const doorY = aroundY + dy;
        if (!this.isPokecenterDoorTile(doorX, doorY)) continue;
        const frontX = doorX;
        const frontY = doorY + 1;
        if (frontY >= this.mapHeight || this.isBlocked(frontX, frontY)) continue;
        const dist = Math.abs(frontX - aroundX) + Math.abs(frontY - aroundY);
        if (!best || dist < best.dist) best = { x: frontX, y: frontY, dist };
      }
    }
    return best ? { x: best.x, y: best.y } : undefined;
  }

  private findNearestPokemartDoorFront(aroundX: number, aroundY: number): { x: number; y: number } | undefined {
    let best: { x: number; y: number; dist: number } | undefined;
    for (let dy = -4; dy <= 2; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const doorX = aroundX + dx;
        const doorY = aroundY + dy;
        if (!this.isPokemartDoorTile(doorX, doorY)) continue;
        const frontX = doorX;
        const frontY = doorY + 1;
        if (frontY >= this.mapHeight || this.isBlocked(frontX, frontY)) continue;
        const dist = Math.abs(frontX - aroundX) + Math.abs(frontY - aroundY);
        if (!best || dist < best.dist) best = { x: frontX, y: frontY, dist };
      }
    }
    return best ? { x: best.x, y: best.y } : undefined;
  }

  private housePropertyId(x: number, y: number) {
    if (this.location === 'oldale') {
      const oldaleHomes = [
        { x1: 4, x2: 7, y1: 4, y2: 7 },
        { x1: 14, x2: 17, y1: 13, y2: 16 },
      ];
      const home = oldaleHomes.find(({ x1, x2, y1, y2 }) => x >= x1 && x <= x2 && y >= y1 && y <= y2);
      if (home) return `${this.location}:${home.x1}-${home.y1}`;
    }
    const queue: Array<{ x: number; y: number }> = [{ x, y }];
    const visited = new Set<string>([`${x},${y}`]);
    let minX = x, minY = y;
    for (let index = 0; index < queue.length && queue.length < 256; index++) {
      const cell = queue[index];
      minX = Math.min(minX, cell.x);
      minY = Math.min(minY, cell.y);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nextX = cell.x + dx, nextY = cell.y + dy;
        const key = `${nextX},${nextY}`;
        if (visited.has(key) || this.collisionLayer.getTileAt(nextX, nextY)?.index !== 1) continue;
        visited.add(key);
        queue.push({ x: nextX, y: nextY });
      }
    }
    return `${this.location}:${minX}-${minY}`;
  }

  private async visitHouse(title: string, propertyId: string) {
    if (propertyId === 'slateport:1-2' || propertyId.startsWith('slateport:8-') || propertyId.startsWith('slateport:7-')) {
      this.enterBuilding('BOX STORE');
      return;
    }
    if (!this.account) {
      this.showMessage('CASA À VENDA', 'Entre na sua conta para comprar uma casa e salvar a propriedade.');
      return;
    }
    if (this.houseVisitPending || this.inBuildingInterior) return;
    this.houseVisitPending = true;
    try {
      const status = await housesApi.status(propertyId);
      // The response may arrive after another interaction has already opened an interior.
      if (this.inBuildingInterior) return;
      if (status.available) {
        const price = new Intl.NumberFormat('pt-BR').format(status.price);
        this.showMessage('CASA DISPONÍVEL', `${status.title}. Deseja comprar por ₽ ${price}?`, {
          prompt: 'ESPAÇO · COMPRAR  |  ESC · CANCELAR',
          titleColor: '#f0d895',
          promptColor: '#f0d895',
          borderColor: 0xd6aa55,
          onConfirm: () => { void this.buyHouse(propertyId, title); },
        });
        return;
      }
      if (status.ownedByYou || status.hasAccess) {
        const { furniture } = await housesApi.furniture(propertyId);
        this.enterBuilding(title, propertyId, status.interiorStyle, furniture);
        return;
      }
      const marketNotice = status.listingPrice === null
        ? `Proprietário: ${status.ownerName}.`
        : `À venda no Pookpe por ₽ ${new Intl.NumberFormat('pt-BR').format(status.listingPrice)}.`;
      this.showMessage('CASA PARTICULAR', `${status.title} · ${marketNotice} Procure o anúncio no Pookpe para comprar.`);
    } catch {
      this.showMessage('CASA PARTICULAR', 'Não é possível entrar nesta casa.');
    } finally {
      this.houseVisitPending = false;
    }
  }

  private async buyHouse(propertyId: string, title: string) {
    try {
      const result = await housesApi.buy(propertyId);
      const { account } = await authApi.me();
      if (this.account?.trainerId === account.trainerId) {
        this.account = account;
        this.money = account.money;
        this.loadMoney();
        this.updateAccountControls();
      }
      this.enterBuilding(title, propertyId, result.house.interiorStyle);
      this.showMessage('CASA COMPRADA', `${result.message} Esta casa agora é sua.`);
    } catch (error) {
      this.showMessage('COMPRA NÃO CONCLUÍDA', error instanceof Error ? error.message : 'Não foi possível comprar esta casa.');
    }
  }

  private findBuildingEntrance(): { title: string; propertyId?: string } | undefined {
    let frontX = this.gridX, frontY = this.gridY;
    if (this.facingFrame === 0) frontY++;
    else if (this.facingFrame === 1) frontY--;
    else frontX += this.playerSprite.flipX ? 1 : -1;
    if (frontX < 0 || frontY < 0 || frontX >= this.mapWidth || frontY >= this.mapHeight) return undefined;
    if (this.location === 'littleroot') {
      const { x, y } = LITTLEROOT_LAB_DOOR;
      return frontX === x && frontY === y && this.gridY === y + 1 ? { title: 'LABORATÓRIO' } : undefined;
    }
    if (this.isSlateportLabDoorTile(frontX, frontY)) {
      return { title: 'LABORATÓRIO' };
    }
    if (this.isSlateportTmShopDoorTile(frontX, frontY)) {
      return { title: 'LOJA DE TMs' };
    }
    if (this.isSlateportTmShopBuildingTile(frontX, frontY)) return undefined;
    // O restante da fachada do laboratório não é uma casa comprável.
    if (this.location === 'slateport'
      && frontX >= 24 && frontX <= 31
      && frontY >= 32 && frontY <= 39) return undefined;
    if (this.location === 'slateport' && frontX >= 8 && frontX <= 13 && frontY >= 8 && frontY <= 12) {
      return { title: 'BOX STORE' };
    }
    // The replacement Center sprite is not represented by a facade tile, so
    // recognize its actual doorway directly for the standard interact key too.
    if (this.location === 'rustboro'
      && (frontX === 16 || frontX === 17)
      && (frontY === 38 || frontY === 39)) {
      return { title: 'CENTRO POKÉMON' };
    }
    if (this.location === 'lavaridge' && frontX === 9 && frontY === 6) {
      return { title: 'CENTRO POKÉMON' };
    }
    if (this.location === 'lavaridge' && frontX === 15 && frontY === 5) {
      return { title: 'POKÉ LOJA' };
    }
    if (this.location === 'rustboro' && frontX === 9 && frontY === 38) {
      return { title: 'CASA DO CARLOS' };
    }
    // A casa grande a oeste do Centro Pokémon usa fachada própria do mapa; a porta não é um tile clicável.
    if (this.location === 'rustboro' && frontX === 9 && frontY === 38) {
      return { title: 'CASA DO MORADOR' };
    }
    // Petalburg's replacement Gym facade has no Tiled doorway tile, so
    // recognize its visible doorway before checking the map collision layer.
    if (this.location === 'petalburg' && frontX >= 14 && frontX <= 16 && frontY >= 7 && frontY <= 9) {
      return { title: 'GINÁSIO POKÉMON' };
    }
    // A casa pequena a oeste do ginásio é a residência de um morador, não um imóvel à venda.
    if (this.location === 'petalburg' && frontX >= 6 && frontX <= 8 && frontY === 5) {
      return { title: 'CASA DO MORADOR' };
    }
    const isBuildingTile = (x: number, y: number) => this.collisionLayer.getTileAt(x, y)?.index === 1
      || this.hasSolidMapObjectAt(x, y);
    if (!isBuildingTile(frontX, frontY)) return undefined;

    // Buildings have a broad collision footprint; this keeps trees, rocks, and signs from acting like doors.
    let solidTiles = 0;
    for (let y = frontY - 2; y <= frontY + 2; y++) {
      for (let x = frontX - 2; x <= frontX + 2; x++) {
        if (isBuildingTile(x, y)) solidTiles++;
      }
    }
    if (solidTiles < 5) return undefined;

    // Oldale has a red Center on the lower left and homes separate from the Poké Loja.
    if (this.location === 'oldale') {
      const leftCenter = frontX >= 5 && frontX <= 8 && frontY >= 13 && frontY <= 16;
      if (leftCenter) return { title: 'CENTRO POKÉMON' };
      const oldaleHouses = [
        { x1: 4, x2: 7, y1: 4, y2: 7 },
        { x1: 14, x2: 17, y1: 13, y2: 16 },
      ];
      const home = oldaleHouses.find(({ x1, x2, y1, y2 }) => frontX >= x1 && frontX <= x2 && frontY >= y1 && frontY <= y2);
      if (home) return { title: 'CASA DE HOENN', propertyId: `${this.location}:${home.x1}-${home.y1}` };
    }
    if (this.location === 'rustboro' && frontX >= 24 && frontX <= 29 && frontY >= 15 && frontY <= 19) {
      return { title: 'GINÁSIO POKÉMON' };
    }

    const rawMap = this.cache.tilemap.get(`map-${this.location}`) as unknown as {
      data?: { layers?: { name: string; objects?: { name?: string; x: number; y: number }[] }[] }
    };
    const people = rawMap.data?.layers?.find((layer) => layer.name === 'people')?.objects ?? [];
    const service = people.find((object) => {
      const name = (object.name ?? '').toLowerCase();
      const isService = name.includes('shopkeeper') || name.includes('nurse') || name.includes('center') || name.includes('mart');
      const px = object.x / SOURCE_TILE, py = object.y / SOURCE_TILE;
      return isService && Math.abs(px - frontX) + Math.abs(py - frontY) <= 7;
    });
    // No tileset de Hoenn, fachadas azuis são Poké Marts e fachadas vermelhas P.C (23..26, 136..139, 249..252, 362..365) são PokéCenters.
    const martFacadeTiles = new Set([140, 141, 142, 143, 253, 254, 255, 256, 362, 363, 368, 369]);
    const centerFacadeTiles = new Set([23, 24, 25, 26, 136, 137, 138, 139, 249, 250, 251, 252, 362, 363, 364, 365]);
    let martFacadeCount = 0, centerFacadeCount = 0;
    for (const layer of this.mapLayersByGroup['3'] ?? []) {
      for (let y = frontY - 4; y <= frontY + 1; y++) for (let x = frontX - 4; x <= frontX + 4; x++) {
        const index = layer.getTileAt(x, y)?.index ?? 0;
        if (martFacadeTiles.has(index)) martFacadeCount++;
        if (centerFacadeTiles.has(index)) centerFacadeCount++;
      }
    }
    if (centerFacadeCount >= 6 && centerFacadeCount >= martFacadeCount) return { title: 'CENTRO POKÉMON' };
    if (martFacadeCount >= 6) return { title: 'POKÉ LOJA' };
    // Use NPC names only as a fallback, so a nearby shopkeeper cannot override the facade.
    const serviceName = (service?.name ?? '').toLowerCase();
    if (serviceName.includes('shopkeeper') || serviceName.includes('mart')) return { title: 'POKÉ LOJA' };
    if (serviceName.includes('nurse') || serviceName.includes('center')) return { title: 'CENTRO POKÉMON' };
    return { title: 'CASA DE HOENN', propertyId: this.housePropertyId(frontX, frontY) };
  }

  private enterBuilding(title: string, propertyId?: string, interiorStyle: HouseInteriorStyle = 'classic', furniture: HouseFurniture[] = []) {
    if (this.inBuildingInterior) return;
    // Clear a leftover room before making another one, in case an earlier transition was interrupted.
    this.frontierInterior?.destroy(true);
    this.frontierInterior = undefined;
    // Cancel any overworld tween that may have started while a house lookup was pending.
    this.stopPlayer();
    this.waitForMovementRelease = this.isMovementKeyDown();
    this.inBuildingInterior = true;
    this.slateportLabBasement = false;
    this.applyWorldTimeTint();
    this.currentInteriorTitle = title;
    this.currentPropertyId = propertyId ?? null;
    this.currentInteriorStyle = interiorStyle;
    this.currentHouseFurniture = title === 'CASA DO MORADOR'
      ? CLARA_HOME_FURNITURE
      : title === 'CASA DO CARLOS' ? CARLOS_GARDEN_FURNITURE : furniture;
    this.savedOverworldPosition = { x: this.gridX, y: this.gridY, width: this.mapWidth, height: this.mapHeight };
    for (const layer of this.mapLayers) layer.setVisible(false);
    for (const art of this.mapArt) art.setVisible(false);
    for (const wild of this.wildPokemon) wild.container.setVisible(false);
    for (const trainer of this.trainers) trainer.container.setVisible(false);
    this.stationArt?.setVisible(false);
    this.labBeacon?.setVisible(false);

    const isLab = title === 'LABORATÓRIO';
    const isPokecenter = title === 'CENTRO POKÉMON';
    const isPokemart = title === 'POKÉ LOJA' || title === 'LOJA DE TMs';
    const isBoxStore = title === 'BOX STORE';
    const isGym = title === 'GINÁSIO POKÉMON';
    const roomW = isLab ? LAB_GRID.width : isPokecenter ? POKECENTER_GRID.width : isGym ? GYM_GRID.width : INTERIOR.width;
    const roomH = isLab ? LAB_GRID.height : isPokecenter ? POKECENTER_GRID.height : isGym ? GYM_GRID.height : INTERIOR.height;
    this.mapWidth = roomW;
    this.mapHeight = roomH;
    this.interiorOrigin = {
      x: Math.floor((this.scale.width - roomW * TILE) / 2),
      y: Math.floor((this.scale.height - roomH * TILE) / 2),
    };
    if (isGym && this.location === 'lavaridge') this.cameras.main.setBackgroundColor('#000000');
    this.gridX = isLab
      ? LAB_EXIT_TILES.xMin
      : isPokecenter
      ? POKECENTER_EXIT_TILES.xMin
      : isGym
      ? 9
      : Math.floor(INTERIOR.width / 2);
    this.gridY = isLab
      ? LAB_EXIT_TILES.y - 1
      : isPokecenter
      ? POKECENTER_EXIT_TILES.y - 1
      : isGym
      ? 8
      : INTERIOR.height - 3;
    this.facingFrame = 1;
    this.playerSprite.setFlipX(false).setFrame(1);
    this.player.setScrollFactor(0).setPosition(
      this.interiorOrigin.x + this.gridX * TILE + TILE / 2,
      this.interiorOrigin.y + (this.gridY + 1) * TILE,
    ).setDepth(isLab ? 7 + this.gridY / 100 : 8).setScale(isGym ? this.gymPerspectiveScale(this.gridY) : 1);
    this.cameras.main.stopFollow().setZoom(1).setScroll(0, 0).setBounds(0, 0, this.scale.width, this.scale.height);
    this.positionHudLabels();

    if (isLab) {
      if (this.location === 'slateport' && this.slateportLabBasement) {
        const room = this.add.container(0, 0).setDepth(6).setScrollFactor(0);
        this.drawSlateportLabBasement(room);
        this.frontierInterior = room;
        this.showLocationLabel('LABORATÓRIO DE SLATEPORT  ·  SUBTERRÂNEO');
      } else {
        this.labHandles = buildLabInterior(
          this,
          this.interiorOrigin.x,
          this.interiorOrigin.y,
          TILE,
          this.hasStarter(),
          this.location === 'slateport' ? 'slateport' : 'starter'
        );
        this.frontierInterior = this.labHandles.room;
        if (this.location === 'slateport') this.drawSlateportLabStairs(this.labHandles.room, false);
        this.showLocationLabel(this.location === 'slateport'
          ? 'LABORATÓRIO DE SLATEPORT  ·  TÉRREO'
          : 'LABORATÓRIO  ·  CARLOS HENRIQUE');
      }
    } else if (isPokecenter) {
      this.pokecenterHandles = buildPokecenterInterior(
        this,
        this.interiorOrigin.x,
        this.interiorOrigin.y,
        TILE
      );
      this.frontierInterior = this.pokecenterHandles.room;
      this.showLocationLabel('CENTRO POKÉMON  ·  ENFERMEIRA JOY');
    } else if (isPokemart) {
      const room = this.add.container(0, 0).setDepth(6).setScrollFactor(0);
      this.drawPokemartInterior(room, title === 'LOJA DE TMs' ? 'LOJA DE TMs' : 'POKÉ MART');
      this.frontierInterior = room;
      this.showLocationLabel(title === 'LOJA DE TMs' ? 'LOJA DE TMs  ·  TÉCNICAS' : 'POKÉ MART  ·  LOJA DE ITENS');
    } else if (isBoxStore) {
      const room = this.add.container(0, 0).setDepth(6).setScrollFactor(0);
      this.drawBoxStoreInterior(room);
      this.frontierInterior = room;
      this.showLocationLabel('BOX STORE  ·  LOJA DE CAIXAS');
    } else if (isGym) {
      const room = this.add.container(0, 0).setDepth(6).setScrollFactor(0);
          if (this.location === 'lavaridge') {
            const x = this.interiorOrigin.x, y = this.interiorOrigin.y;
            room.add(this.add.rectangle(x, y, GYM_GRID.width * TILE, GYM_GRID.height * TILE, 0x000000).setOrigin(0));
            room.add(this.add.image(x + GYM_GRID.width * TILE / 2, y, 'kaien-gym-interior')
              .setOrigin(.5, 0).setDisplaySize(GYM_GRID.height * TILE * 1199 / 1312, GYM_GRID.height * TILE));
          }
          else if (this.location === 'rustboro') this.drawPetalburgGymInterior(room, 'grass');
          else if (this.location === 'dewford') this.drawDewfordGymInterior(room);
          else this.drawPetalburgGymInterior(room);
      this.frontierInterior = room;
      this.showLocationLabel(this.location === 'lavaridge'
        ? 'GINÁSIO DE LAVARIDGE  ·  LÍDER KAIEN'
        : this.location === 'rustboro'
        ? 'GINÁSIO DE RUSTBORO  ·  LÍDER LEE'
        : this.location === 'dewford'
          ? 'GINÁSIO METAL  ·  LÍDER MAGNUS'
          : 'GINÁSIO DE PETALBURG  ·  LÍDER YUMI');
    } else {
      const room = this.add.container(0, 0).setDepth(6).setScrollFactor(0);
      const g = this.add.graphics();
      this.drawHouseInterior(room, g, interiorStyle, this.currentHouseFurniture, title === 'CASA DO CARLOS');
      if (title === 'CASA DO MORADOR') {
        const npcX = this.interiorOrigin.x + 6 * TILE + TILE / 2;
        const npcY = this.interiorOrigin.y + 3 * TILE;
        room.add(this.add.image(npcX, npcY, 'clara-npc')
          .setDisplaySize(TILE * 2, TILE * 2).setOrigin(0.5, 1).setDepth(7));
        room.add(this.createNpcNameTag('CLARA', npcX, npcY, 2, 7));
      }
      if (title === 'CASA DO CARLOS') {
        const npcX = this.interiorOrigin.x + 6 * TILE + TILE / 2;
        const npcY = this.interiorOrigin.y + 3 * TILE;
        room.add(this.add.image(npcX, npcY, 'carlos-gardener-npc')
          .setDisplaySize(TILE * 1.5, TILE * 1.56).setOrigin(0.5, 1).setDepth(7));
        room.add(this.createNpcNameTag('CARLOS · JARDINEIRO', npcX, npcY, 1.56, 7));
      }
      this.frontierInterior = room;
      const roomTitle = propertyId ? `CASA · ${title.toUpperCase()}` : title;
      this.showLocationLabel(`${roomTitle}  ·  INTERIOR${this.currentPropertyId ? ' · SUA CASA' : ''}`);
    }
  }

  private drawPokemartInterior(room: Phaser.GameObjects.Container, signText = 'POKÉ MART') {
    const x = this.interiorOrigin.x;
    const y = this.interiorOrigin.y;
    const width = INTERIOR.width * TILE;
    const height = INTERIOR.height * TILE;
    const tx = (column: number) => x + column * TILE;
    const ty = (row: number) => y + row * TILE;
    const g = this.add.graphics();

    g.fillStyle(0x101923).fillRect(0, 0, this.scale.width, this.scale.height);
    g.fillStyle(0x07101a, 0.48).fillRect(x - 14, y - 10, width + 28, height + 24);
    g.fillStyle(0x22384b).fillRect(x - 8, y - 8, width + 16, height + 16);
    g.fillStyle(0x273f52).fillRect(x, y, width, height);
    g.fillStyle(0x9ebdca).fillRect(x + 5, y + 5, width - 10, TILE * 3.1);
    g.fillStyle(0xd5c49c).fillRect(x + 5, ty(3), width - 10, height - TILE * 3 - 5);

    // Piso quadriculado e rodapés deixam o caminho livre mais fácil de ler.
    for (let row = 3; row < INTERIOR.height - 1; row++) {
      for (let column = 1; column < INTERIOR.width - 1; column++) {
        const shade = (row + column) % 2 ? 0xd8c9a7 : 0xcfbf9b;
        g.fillStyle(shade).fillRect(tx(column), ty(row), TILE, TILE);
        g.lineStyle(1, 0xb49d75, 0.34).strokeRect(tx(column), ty(row), TILE, TILE);
      }
    }
    g.fillStyle(0x2b506d).fillRect(x + 5, ty(3) - 5, width - 10, 9);
    g.fillStyle(0xd6bd70).fillRect(x + 5, ty(3) - 5, width - 10, 3);
    g.fillStyle(0x7c99a8).fillRect(x + 5, ty(0) + TILE * 2.9, width - 10, 5);

    // Quadros de produtos, relógio e luminárias completam a parede do fundo.
    for (const column of [1, 10]) {
      const posterX = tx(column) + 8, posterY = ty(0) + 10;
      g.fillStyle(0x244f70).fillRect(posterX - 3, posterY - 3, 32, 29);
      g.fillStyle(0xf5efdc).fillRect(posterX, posterY, 26, 23);
      g.fillStyle(0xd64742).fillCircle(posterX + 13, posterY + 8, 5);
      g.fillStyle(0xf8f4dc).fillCircle(posterX + 13, posterY + 15, 5);
      g.lineStyle(2, 0x244f70).lineBetween(posterX + 8, posterY + 12, posterX + 18, posterY + 12);
      g.fillStyle(0x244f70).fillCircle(posterX + 13, posterY + 12, 2);
    }
    g.fillStyle(0x244f70).fillCircle(tx(9) + TILE / 2, ty(0) + 28, 10);
    g.fillStyle(0xf4eedb).fillCircle(tx(9) + TILE / 2, ty(0) + 28, 7);
    g.fillStyle(0xd64742).fillCircle(tx(9) + TILE / 2, ty(0) + 28, 2);
    for (const column of [2, 9]) {
      g.fillStyle(0xf1e8cf, 0.8).fillRect(tx(column) + TILE / 2 - 4, ty(0) + 43, 8, 3);
      g.fillStyle(0xf5d985, 0.18).fillCircle(tx(column) + TILE / 2, ty(0) + 54, 17);
    }

    // Placa central sem faixas sobre o texto.
    const signX = tx(4), signY = ty(0) + 11;
    g.fillStyle(0x244f70).fillRoundedRect(signX - 5, signY - 4, TILE * 4 + 10, 39, 4);
    g.fillStyle(0xf8f4dc).fillRoundedRect(signX, signY, TILE * 4, 31, 3);
    g.fillStyle(0xd64742).fillRect(signX + 8, signY + 5, 5, 21);
    g.fillStyle(0xd64742).fillRect(signX + TILE * 4 - 13, signY + 5, 5, 21);

    const shelfRows = [1.38, 2.35];
    const shelfColumns = [1, 2, 3, 8, 9, 10];
    for (let rowIndex = 0; rowIndex < shelfRows.length; rowIndex++) {
      const shelfY = ty(shelfRows[rowIndex]);
      for (let columnIndex = 0; columnIndex < shelfColumns.length; columnIndex++) {
        const column = shelfColumns[columnIndex];
        g.fillStyle(0x25445d).fillRoundedRect(tx(column) + 2, shelfY - 2, TILE - 4, 36, 3);
        g.fillStyle(0xf1e8c9).fillRect(tx(column) + 6, shelfY + 2, TILE - 12, 25);
        g.fillStyle(0x765338).fillRect(tx(column) + 1, shelfY + 29, TILE - 2, 7);
        g.fillStyle(0xb88b56).fillRect(tx(column) + 4, shelfY + 27, TILE - 8, 3);
      }
    }

    // Prateleiras baixas deixam os produtos à vista e mantêm o corredor central aberto.
    const lowerShelfY = ty(5) + 5;
    for (const column of [1, 8]) {
      g.fillStyle(0x172c3b, 0.28).fillRoundedRect(tx(column) - 2, lowerShelfY + 20, TILE * 3 + 4, 19, 4);
      g.fillStyle(0x25445d).fillRoundedRect(tx(column), lowerShelfY, TILE * 3, 24, 4);
      g.fillStyle(0xf1e8c9).fillRect(tx(column) + 5, lowerShelfY + 3, TILE * 3 - 10, 15);
      g.fillStyle(0xd6bd70).fillRect(tx(column), lowerShelfY + 21, TILE * 3, 3);
      g.fillStyle(0x765338).fillRect(tx(column) + 4, lowerShelfY + 25, TILE * 3 - 8, 5);
    }

    // Dois expositores centrais organizam a área vazia sem fechar o caminho até o caixa.
    for (const column of [2, 8]) {
      const displayY = ty(6) + 7;
      g.fillStyle(0x172c3b, 0.24).fillRoundedRect(tx(column) - 2, displayY + 19, TILE * 2 + 4, 15, 4);
      g.fillStyle(0x294c65).fillRoundedRect(tx(column), displayY, TILE * 2, 28, 4);
      g.fillStyle(0xf1e8c9).fillRoundedRect(tx(column) + 5, displayY + 3, TILE * 2 - 10, 19, 3);
      g.fillStyle(0x8eb7c8).fillRect(tx(column) + 5, displayY + 20, TILE * 2 - 10, 3);
      g.fillStyle(0xd6bd70).fillRect(tx(column), displayY + 26, TILE * 2, 3);
    }

    // Vasos nos cantos e um emblema no tapete central.
    for (const column of [1, 10]) {
      const plantX = tx(column) + TILE / 2, plantY = ty(7) + 17;
      g.fillStyle(0x765338).fillRoundedRect(plantX - 9, plantY + 4, 18, 14, 3);
      g.fillStyle(0xb88b56).fillRect(plantX - 9, plantY + 4, 18, 4);
      g.fillStyle(0x2b7d45).fillCircle(plantX, plantY - 2, 10);
      g.fillStyle(0x55a85c).fillCircle(plantX - 5, plantY - 4, 6);
      g.fillStyle(0x7acb64).fillCircle(plantX + 4, plantY - 6, 5);
      g.fillStyle(0x9add77).fillRect(plantX - 1, plantY - 11, 2, 5);
    }
    const floorBall = this.add.image(tx(6) + TILE / 2, ty(7) + TILE / 2, 'pokemart-floor-pokeball')
      .setDisplaySize(28, 28).setAlpha(0.3);

    // O balcão é desenhado depois da atendente para cobrir a parte de trás dela.
    const counterArt = this.add.graphics();
    // Balcão compacto, com tampo claro, frente azul e detalhes de madeira/dourado.
    const counterX = tx(3.5), counterY = ty(4.05), counterW = TILE * 5;
    counterArt.fillStyle(0x172c3b, 0.35).fillRoundedRect(counterX - 4, counterY + 12, counterW + 8, TILE * 0.82, 5);
    counterArt.fillStyle(0x173950).fillRoundedRect(counterX, counterY + 8, counterW, TILE * 0.72, 5);
    counterArt.fillStyle(0xf1e8cf).fillRoundedRect(counterX - 3, counterY, counterW + 6, 16, 4);
    counterArt.fillStyle(0x8eb7c8).fillRect(counterX, counterY + 12, counterW, 6);
    counterArt.fillStyle(0x2b607a).fillRect(counterX + 4, counterY + 22, counterW - 8, TILE * 0.39);
    counterArt.fillStyle(0xd6bd70).fillRect(counterX + 4, counterY + 20, counterW - 8, 3);
    counterArt.fillStyle(0x173950).fillRoundedRect(counterX + 12, counterY + 26, counterW - 24, TILE * 0.24, 3);
    counterArt.lineStyle(2, 0x6fa5bb, 0.9).strokeRoundedRect(counterX + 16, counterY + 29, counterW - 32, TILE * 0.16, 2);
    // Caixa pequeno no canto, sem os blocos repetidos que pareciam vitrines.
    counterArt.fillStyle(0x193c56).fillRoundedRect(counterX + counterW - 48, counterY - 15, 30, 17, 3);
    counterArt.fillStyle(0xdcecf0).fillRoundedRect(counterX + counterW - 44, counterY - 12, 22, 10, 2);
    counterArt.fillStyle(0x4da5bd).fillRect(counterX + counterW - 39, counterY - 9, 12, 4);

    // A porta e o tapete ocupam a mesma célula usada pela colisão do mapa.
    const matX = tx(HOUSE_DOOR.x) + 5;
    const matY = ty(HOUSE_DOOR.y) + 5;
    g.fillStyle(0x22384b).fillRoundedRect(matX - 3, matY - 2, TILE - 4, TILE - 7, 3);
    g.fillStyle(0xa6433e).fillRect(matX, matY, TILE - 10, TILE - 13);
    g.fillStyle(0xd6bd70).fillRect(matX + 5, matY + 5, TILE - 20, 3);
    room.add(g);
    room.add(floorBall);

    const clerk = this.add.sprite(tx(6) + TILE / 2, ty(4.05) + TILE * 0.55, 'player-lass', 0)
      .setDisplaySize(TILE * 0.96, TILE * 1.95)
      .setOrigin(0.5, 1);
    room.add(clerk);
    room.add(counterArt);
    room.add(this.createNpcNameTag('Atendente', clerk.x, clerk.y, 1.95, 6));

    const title = this.add.text(x + width / 2, signY + 13, signText, {
      fontFamily: 'monospace', fontSize: '15px', fontStyle: 'bold', color: '#244f70',
    }).setOrigin(0.5);
    room.add(title);
  }

  private drawBoxStoreInterior(room: Phaser.GameObjects.Container) {
    const x = this.interiorOrigin.x;
    const y = this.interiorOrigin.y;
    const width = INTERIOR.width * TILE;
    const height = INTERIOR.height * TILE;
    const tx = (column: number) => x + column * TILE;
    const ty = (row: number) => y + row * TILE;
    const g = this.add.graphics();

    // Fundo e paredes da loja de Boxes (tons quentes de boutique com detalhes em vermelho e dourado).
    g.fillStyle(0x140f16).fillRect(0, 0, this.scale.width, this.scale.height);
    g.fillStyle(0x0a070c, 0.55).fillRect(x - 14, y - 10, width + 28, height + 24);
    g.fillStyle(0x4b242c).fillRect(x - 8, y - 8, width + 16, height + 16);
    g.fillStyle(0x5c2c35).fillRect(x, y, width, height);
    g.fillStyle(0xead9c3).fillRect(x + 5, y + 5, width - 10, TILE * 3.1);
    g.fillStyle(0xd9c2a3).fillRect(x + 5, ty(3), width - 10, height - TILE * 3 - 5);

    // Piso quadriculado da loja.
    for (let row = 3; row < INTERIOR.height - 1; row++) {
      for (let column = 1; column < INTERIOR.width - 1; column++) {
        const shade = (row + column) % 2 ? 0xe4d2b8 : 0xd6bfa0;
        g.fillStyle(shade).fillRect(tx(column), ty(row), TILE, TILE);
        g.lineStyle(1, 0xb59772, 0.35).strokeRect(tx(column), ty(row), TILE, TILE);
      }
    }
    // Tapete central vermelho e dourado guiando até o balcão.
    g.fillStyle(0x9e3236).fillRect(tx(5) + 6, ty(5) + 6, TILE * 2 - 12, TILE * 3 - 8);
    g.lineStyle(2, 0xe5c16c, 0.9).strokeRect(tx(5) + 8, ty(5) + 8, TILE * 2 - 16, TILE * 3 - 12);

    // Rodapés da parede.
    g.fillStyle(0x7c3138).fillRect(x + 5, ty(3) - 5, width - 10, 9);
    g.fillStyle(0xe5c16c).fillRect(x + 5, ty(3) - 5, width - 10, 3);
    g.fillStyle(0xbfa688).fillRect(x + 5, ty(0) + TILE * 2.9, width - 10, 5);

    // Quadros decorativos na parede.
    for (const column of [1, 10]) {
      const posterX = tx(column) + 8, posterY = ty(0) + 10;
      g.fillStyle(0x5c242b).fillRect(posterX - 3, posterY - 3, 32, 29);
      g.fillStyle(0xfaf3e4).fillRect(posterX, posterY, 26, 23);
      g.fillStyle(0xd64742).fillRect(posterX + 5, posterY + 5, 16, 13);
      g.fillStyle(0xe5c16c).fillRect(posterX + 11, posterY + 5, 4, 13);
      g.fillStyle(0xe5c16c).fillRect(posterX + 5, posterY + 10, 16, 3);
    }

    // Placa central BOX STORE.
    const signX = tx(4), signY = ty(0) + 11;
    g.fillStyle(0x5c242b).fillRoundedRect(signX - 5, signY - 4, TILE * 4 + 10, 39, 4);
    g.fillStyle(0xfaf3e4).fillRoundedRect(signX, signY, TILE * 4, 31, 3);
    g.fillStyle(0xc63f43).fillRect(signX + 8, signY + 5, 5, 21);
    g.fillStyle(0xc63f43).fillRect(signX + TILE * 4 - 13, signY + 5, 5, 21);

    // Prateleiras na parede do fundo.
    const shelfRows = [1.38, 2.35];
    const shelfColumns = [1, 2, 3, 8, 9, 10];
    for (const rowPos of shelfRows) {
      const shelfY = ty(rowPos);
      for (const column of shelfColumns) {
        g.fillStyle(0x4b242c).fillRoundedRect(tx(column) + 2, shelfY - 2, TILE - 4, 36, 3);
        g.fillStyle(0xf5ead5).fillRect(tx(column) + 6, shelfY + 2, TILE - 12, 25);
        g.fillStyle(0x8c5c3a).fillRect(tx(column) + 1, shelfY + 29, TILE - 2, 7);
        g.fillStyle(0xc8935c).fillRect(tx(column) + 4, shelfY + 27, TILE - 8, 3);
      }
    }

    // Prateleiras baixas laterais.
    const lowerShelfY = ty(5) + 5;
    for (const column of [1, 8]) {
      g.fillStyle(0x2d151b, 0.28).fillRoundedRect(tx(column) - 2, lowerShelfY + 20, TILE * 3 + 4, 19, 4);
      g.fillStyle(0x5c242b).fillRoundedRect(tx(column), lowerShelfY, TILE * 3, 24, 4);
      g.fillStyle(0xf5ead5).fillRect(tx(column) + 5, lowerShelfY + 3, TILE * 3 - 10, 15);
      g.fillStyle(0xe5c16c).fillRect(tx(column), lowerShelfY + 21, TILE * 3, 3);
      g.fillStyle(0x8c5c3a).fillRect(tx(column) + 4, lowerShelfY + 25, TILE * 3 - 8, 5);
    }

    // Expositores centrais com as 3 Boxes em destaque.
    for (const column of [2, 8]) {
      const displayY = ty(6) + 7;
      g.fillStyle(0x2d151b, 0.24).fillRoundedRect(tx(column) - 2, displayY + 19, TILE * 2 + 4, 15, 4);
      g.fillStyle(0x6b2c35).fillRoundedRect(tx(column), displayY, TILE * 2, 28, 4);
      g.fillStyle(0xfaf3e4).fillRoundedRect(tx(column) + 5, displayY + 3, TILE * 2 - 10, 19, 3);
      g.fillStyle(0xe5c16c).fillRect(tx(column), displayY + 26, TILE * 2, 3);
    }

    // Vasos nos cantos.
    for (const column of [1, 10]) {
      const plantX = tx(column) + TILE / 2, plantY = ty(7) + 17;
      g.fillStyle(0x8c5c3a).fillRoundedRect(plantX - 9, plantY + 4, 18, 14, 3);
      g.fillStyle(0xc8935c).fillRect(plantX - 9, plantY + 4, 18, 4);
      g.fillStyle(0x2b7d45).fillCircle(plantX, plantY - 2, 10);
      g.fillStyle(0x55a85c).fillCircle(plantX - 5, plantY - 4, 6);
      g.fillStyle(0x7acb64).fillCircle(plantX + 4, plantY - 6, 5);
    }

    // Tapete da porta de saída.
    const matX = tx(HOUSE_DOOR.x) + 5;
    const matY = ty(HOUSE_DOOR.y) + 5;
    g.fillStyle(0x4b242c).fillRoundedRect(matX - 3, matY - 2, TILE - 4, TILE - 7, 3);
    g.fillStyle(0xb63d3f).fillRect(matX, matY, TILE - 10, TILE - 13);
    g.fillStyle(0xe5c16c).fillRect(matX + 5, matY + 5, TILE - 20, 3);

    // Sombra suave sob o balcão da vendedora.
    g.fillStyle(0x1f0f14, 0.25).fillEllipse(tx(6), ty(4.65), TILE * 3.1, TILE * 0.75);
    room.add(g);

    // NPC vendedora com seu balcão próprio em tamanho proporcional.
    if (this.textures.exists('boxstore-vendor')) {
      const vendorX = tx(6);
      const vendorY = ty(4.85);
      const vendor = this.add.image(vendorX, vendorY, 'boxstore-vendor')
        .setDisplaySize(TILE * 2.6, TILE * 1.66)
        .setOrigin(0.5, 1)
        .setDepth(7);
      room.add(vendor);
      room.add(this.createNpcNameTag('Vendedora', vendorX, vendorY, 1.66, 7));
    }

    const title = this.add.text(x + width / 2, signY + 13, 'BOX STORE', {
      fontFamily: 'monospace', fontSize: '15px', fontStyle: 'bold', color: '#5c242b',
    }).setOrigin(0.5);
    room.add(title);
  }

  private gymPerspectiveScale(gridY: number) {
    if (this.location === 'rustboro') return 1;
    const t = Phaser.Math.Clamp((9 - gridY) / 6, 0, 1);
    return Number((0.94 - t * 0.20).toFixed(3));
  }

  private drawPetalburgGymInterior(room: Phaser.GameObjects.Container, theme: 'dark' | 'grass' = 'dark') {
    const g = this.add.graphics();
    const x = this.interiorOrigin.x;
    const y = this.interiorOrigin.y;
    const width = GYM_GRID.width * TILE;
    const height = GYM_GRID.height * TILE;

    g.fillStyle(0x07050c).fillRect(0, 0, this.scale.width, this.scale.height);
    g.fillStyle(0x1b102c, 0.7).fillRect(x - 10, y - 10, width + 20, height + 20);
    g.lineStyle(2, 0x6b21a8, 0.85).strokeRect(x - 4, y - 4, width + 8, height + 8);
    room.add(g);

    const interiorArt = this.add.image(x, y, theme === 'grass' ? 'rustboro-gym-interior' : 'petalburg-gym-interior')
      .setOrigin(0, 0)
      .setDisplaySize(width, height);
    room.add(interiorArt);

    const leaderKey = theme === 'grass' ? this.ensureLeeFrontTexture() : this.ensureYumiFrontTexture();
    const yumiX = x + width / 2;
    const yumiY = y + TILE * 3.1;
    const yumiShadow = this.add.ellipse(yumiX, yumiY - 2, TILE * 0.52, TILE * 0.18, 0x090412, 0.58).setScrollFactor(0);
    room.add(yumiShadow);
    if (leaderKey) {
      const texImg = this.textures.get(leaderKey).getSourceImage() as HTMLCanvasElement;
      const targetH = Math.round(TILE * (theme === 'grass' ? 1.25 : 0.92));
      const targetW = texImg.height > 0 ? Math.round(targetH * (texImg.width / texImg.height)) : Math.round(TILE * (theme === 'grass' ? 0.92 : 0.68));
      const leaderSprite = this.add.image(yumiX, yumiY, leaderKey)
        .setOrigin(0.5, 1)
        .setDisplaySize(targetW, targetH)
        .setScrollFactor(0);
      room.add(leaderSprite);
    } else if (this.textures.exists(theme === 'grass' ? 'lee-gym-leader' : 'yumi-gym-leader')) {
      const yumiFallback = this.add.image(yumiX, yumiY, theme === 'grass' ? 'lee-gym-leader' : 'yumi-gym-leader')
        .setOrigin(0.5, 1)
        .setDisplaySize(Math.round(TILE * (theme === 'grass' ? 0.92 : 0.68)), Math.round(TILE * (theme === 'grass' ? 1.25 : 0.92)))
        .setScrollFactor(0);
      room.add(yumiFallback);
    }
    const leaderName = theme === 'grass' ? 'Líder Lee' : 'Líder Yumi';
    const yumiTag = this.add.text(yumiX, yumiY - TILE * (theme === 'grass' ? 1.38 : 1.05), leaderName, {
      fontFamily: "'Montserrat', system-ui, -apple-system, sans-serif",
      fontSize: '11px',
      fontStyle: 'bold',
      color: '#ffffff',
      shadow: { offsetX: 1, offsetY: 1, color: '#000000', blur: 0, fill: true },
    }).setOrigin(0.5).setScrollFactor(0);
    const yumiTagBg = this.add.graphics().setScrollFactor(0);
    yumiTagBg.fillStyle(0x111714, 0.78).fillRoundedRect(yumiX - (yumiTag.width + 14) / 2, yumiY - TILE * 1.05 - 9, yumiTag.width + 14, 18, 4);
    room.add([yumiTagBg, yumiTag]);
  }

  private drawDewfordGymInterior(room: Phaser.GameObjects.Container) {
    const x = this.interiorOrigin.x;
    const y = this.interiorOrigin.y;
    const width = GYM_GRID.width * TILE;
    const height = GYM_GRID.height * TILE;
    const artWidth = height * 1.5;
    const artX = x + (width - artWidth) / 2;
    const bg = this.add.graphics();
    bg.fillStyle(0x050509).fillRect(0, 0, this.scale.width, this.scale.height);
    room.add(bg);
    if (this.textures.exists('dewford-gym-interior')) {
      room.add(this.add.image(artX, y, 'dewford-gym-interior').setOrigin(0).setDisplaySize(artWidth, height));
    }

    const leaderKey = this.ensureMagnusFrontTexture();
    const leaderX = x + width / 2;
    const leaderY = y + TILE * 4.02;
    room.add(this.add.ellipse(leaderX, leaderY - 2, TILE * 0.62, TILE * 0.2, 0x090812, 0.62).setScrollFactor(0));
    if (leaderKey) {
      const source = this.textures.get(leaderKey).getSourceImage() as HTMLCanvasElement;
      const leaderHeight = Math.round(TILE * 1.08);
      const leaderWidth = source.height ? Math.round(leaderHeight * source.width / source.height) : TILE;
      room.add(this.add.image(leaderX, leaderY, leaderKey).setOrigin(0.5, 1).setDisplaySize(leaderWidth, leaderHeight).setScrollFactor(0));
    }
    const label = this.add.text(leaderX, leaderY - TILE * 1.4, 'Líder Magnus', {
      fontFamily: "'Montserrat', system-ui, -apple-system, sans-serif",
      fontSize: '11px', fontStyle: 'bold', color: '#ffffff',
      shadow: { offsetX: 1, offsetY: 1, color: '#000000', blur: 0, fill: true },
    }).setOrigin(0.5).setScrollFactor(0);
    const labelBg = this.add.graphics().setScrollFactor(0);
    labelBg.fillStyle(0x111318, 0.86).fillRoundedRect(leaderX - (label.width + 14) / 2, leaderY - TILE * 1.4 - 9, label.width + 14, 18, 4);
    room.add([labelBg, label]);
  }

  private ensureMagnusFrontTexture(): string | null {
    const key = 'magnus-front';
    if (this.textures.exists(key)) return key;
    if (!this.textures.exists('magnus-gym-leader')) return null;
    const source = this.textures.get('magnus-gym-leader').getSourceImage() as HTMLImageElement;
    const frameWidth = Math.floor(source.width / 2);
    const frameHeight = Math.floor(source.height / 3);
    if (!frameWidth || !frameHeight) return null;
    const texture = this.textures.createCanvas(key, frameWidth, frameHeight);
    if (!texture) return null;
    const context = texture.getContext();
    context.drawImage(source, 0, 0, frameWidth, frameHeight, 0, 0, frameWidth, frameHeight);
    const alpha = context.getImageData(0, 0, frameWidth, frameHeight).data;
    let minX = frameWidth, minY = frameHeight, maxX = -1, maxY = -1;
    for (let py = 0; py < frameHeight; py++) {
      for (let px = 0; px < frameWidth; px++) {
        if (alpha[(py * frameWidth + px) * 4 + 3] <= 20) continue;
        minX = Math.min(minX, px);
        minY = Math.min(minY, py);
        maxX = Math.max(maxX, px);
        maxY = Math.max(maxY, py);
      }
    }
    if (maxX >= minX && maxY >= minY) {
      const trimmed = document.createElement('canvas');
      trimmed.width = maxX - minX + 1;
      trimmed.height = maxY - minY + 1;
      const trimmedContext = trimmed.getContext('2d');
      if (trimmedContext) {
        trimmedContext.drawImage(texture.getSourceImage() as HTMLCanvasElement, minX, minY, trimmed.width, trimmed.height, 0, 0, trimmed.width, trimmed.height);
        texture.setSize(trimmed.width, trimmed.height);
        context.clearRect(0, 0, frameWidth, frameHeight);
        context.drawImage(trimmed, 0, 0);
      }
    }
    texture.refresh();
    return key;
  }

  private ensureYumiFrontTexture(): string | null {
    const outKey = 'yumi-front-alpha';
    if (this.textures.exists(outKey)) return outKey;
    if (!this.textures.exists('yumi-gym-leader')) return null;
    const src = this.textures.get('yumi-gym-leader').getSourceImage() as HTMLImageElement;
    const cropW = Math.floor(src.width * 0.48);
    const cropH = src.height;
    if (cropW <= 0 || cropH <= 0) return null;

    const work = document.createElement('canvas');
    work.width = cropW;
    work.height = cropH;
    const wctx = work.getContext('2d');
    if (!wctx) return null;
    wctx.drawImage(src, 0, 0, cropW, cropH, 0, 0, cropW, cropH);

    const imgData = wctx.getImageData(0, 0, cropW, cropH);
    const d = imgData.data;
    const visited = new Uint8Array(cropW * cropH);
    const isBackdrop = (idx: number) => {
      const p = idx * 4;
      const r = d[p], g = d[p + 1], b = d[p + 2];
      return r > 185 && g > 185 && b > 185 && Math.max(r, g, b) - Math.min(r, g, b) < 28;
    };
    const queue = new Int32Array(cropW * cropH);
    let head = 0, tail = 0;
    const enqueue = (x: number, y: number) => {
      const idx = y * cropW + x;
      if (visited[idx] || !isBackdrop(idx)) return;
      visited[idx] = 1;
      queue[tail++] = idx;
    };
    for (let x = 0; x < cropW; x++) { enqueue(x, 0); enqueue(x, cropH - 1); }
    for (let y = 0; y < cropH; y++) { enqueue(0, y); enqueue(cropW - 1, y); }
    while (head < tail) {
      const idx = queue[head++];
      d[idx * 4 + 3] = 0;
      const x = idx % cropW;
      const y = (idx / cropW) | 0;
      if (x > 0) enqueue(x - 1, y);
      if (x + 1 < cropW) enqueue(x + 1, y);
      if (y > 0) enqueue(x, y - 1);
      if (y + 1 < cropH) enqueue(x, y + 1);
    }
    wctx.putImageData(imgData, 0, 0);

    let minX = cropW, minY = cropH, maxX = -1, maxY = -1;
    for (let y = 0; y < cropH; y++) {
      for (let x = 0; x < cropW; x++) {
        if (d[(y * cropW + x) * 4 + 3] > 20) {
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX < minX || maxY < minY) return null;
    const trimW = maxX - minX + 1;
    const trimH = maxY - minY + 1;
    const tex = this.textures.createCanvas(outKey, trimW, trimH);
    if (!tex) return null;
    tex.getContext().drawImage(work, minX, minY, trimW, trimH, 0, 0, trimW, trimH);
    tex.refresh();
    return outKey;
  }

  private ensureLeeFrontTexture(): string | null {
    const outKey = 'lee-front-alpha';
    if (this.textures.exists(outKey)) return outKey;
    if (!this.textures.exists('lee-gym-leader')) return null;
    const src = this.textures.get('lee-gym-leader').getSourceImage() as HTMLImageElement;
    const frameW = Math.floor(src.width / 4);
    if (frameW <= 0 || src.height <= 0) return null;
    const work = document.createElement('canvas');
    work.width = frameW;
    work.height = src.height;
    const ctx = work.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(src, 0, 0, frameW, src.height, 0, 0, frameW, src.height);
    const pixels = ctx.getImageData(0, 0, frameW, src.height).data;
    let minX = frameW, minY = src.height, maxX = -1, maxY = -1;
    for (let py = 0; py < src.height; py++) for (let px = 0; px < frameW; px++) {
      if (pixels[(py * frameW + px) * 4 + 3] <= 20) continue;
      minX = Math.min(minX, px); minY = Math.min(minY, py);
      maxX = Math.max(maxX, px); maxY = Math.max(maxY, py);
    }
    if (maxX < minX || maxY < minY) return null;
    const tex = this.textures.createCanvas(outKey, maxX - minX + 1, maxY - minY + 1);
    if (!tex) return null;
    tex.getContext().drawImage(work, minX, minY, maxX - minX + 1, maxY - minY + 1, 0, 0, maxX - minX + 1, maxY - minY + 1);
    tex.refresh();
    return outKey;
  }

  private badgeStorageKey() {
    return `pokeadventure:badges:v2:${this.account?.trainerId ?? 'guest'}`;
  }

  private loadEarnedBadges() {
    this.earnedBadges.clear();
    try {
      const raw = window.localStorage.getItem(this.badgeStorageKey());
      if (raw) {
        const list = JSON.parse(raw);
        if (Array.isArray(list)) {
          for (const item of list) {
            if (typeof item !== 'string') continue;
            this.earnedBadges.add(item === 'Metal' ? 'Engrenagem' : item);
          }
        }
      }
      const resetFlag = `${this.badgeStorageKey()}-moon-reset-v2`;
      if (!window.localStorage.getItem(resetFlag)) {
        this.earnedBadges.delete('Lua');
        window.localStorage.setItem(resetFlag, '1');
        this.saveEarnedBadges();
      }
    } catch {
      // ignore storage errors
    }
  }

  private saveEarnedBadges() {
    try {
      window.localStorage.setItem(this.badgeStorageKey(), JSON.stringify([...this.earnedBadges]));
    } catch {
      // ignore storage errors
    }
  }

  private async challengeGymLeaderYumi() {
    if (this.trainerCooldownCheckPending || this.messageBox) return;
    if (this.earnedBadges.has('Lua')) {
      this.showMessage(
        'LÍDER DE GINÁSIO · YUMI',
        'Você já conquistou a Insígnia da Lua! Siga para o oeste da Cidade Sombria rumo à Rota 104 e continue sua jornada.',
        { titleColor: '#c084fc' }
      );
      return;
    }
    this.trainerCooldownCheckPending = true;
    try {
      const cooldown = await battleApi.getTrainerCooldown('yumi-petalburg-gym');
      if (!this.gameStarted || this.changingMap || this.battleOpen || !this.inBuildingInterior) return;
      if (cooldown.remainingMs > 0) {
        const seconds = Math.ceil(cooldown.remainingMs / 1000);
        this.showMessage(
          'LÍDER DE GINÁSIO · YUMI',
          `Yumi está reorganizando sua equipe das trevas. Você poderá desafiá-la novamente em ${seconds} segundo${seconds === 1 ? '' : 's'}.`
        );
        return;
      }
      this.pendingEncounter = {
        type: 'TRAINER',
        trainerKey: 'yumi-petalburg-gym',
        trainerName: 'Líder Yumi',
        trainerCharacter: 'yumi',
      };
      this.showMessage(
        'LÍDER DE GINÁSIO · YUMI',
        'Bem-vindo... Hoje nossa cidade é conhecida como Cidade Sombria, graças a Darkrai, que instaurou a escuridão eterna e fez todos nós nos adaptarmos a ela. Agora mostre se você tem força para enfrentar meus Pokémon Sombrios e Fantasmas!',
        { prompt: 'ESPAÇO · BATALHAR ›', titleColor: '#c084fc' }
      );
    } catch {
      if (!this.gameStarted || this.changingMap || this.battleOpen || !this.inBuildingInterior) return;
      this.pendingEncounter = {
        type: 'TRAINER',
        trainerKey: 'yumi-petalburg-gym',
        trainerName: 'Líder Yumi',
        trainerCharacter: 'yumi',
      };
      this.showMessage(
        'LÍDER DE GINÁSIO · YUMI',
        'Bem-vindo... Hoje nossa cidade é conhecida como Cidade Sombria, graças a Darkrai, que instaurou a escuridão eterna e fez todos nós nos adaptarmos a ela. Agora mostre se você tem força para enfrentar meus Pokémon Sombrios e Fantasmas!',
        { prompt: 'ESPAÇO · BATALHAR ›', titleColor: '#c084fc' }
      );
    } finally {
      this.trainerCooldownCheckPending = false;
    }
  }

  private async challengeGymLeaderLee() {
    if (this.trainerCooldownCheckPending || this.messageBox) return;
    this.trainerCooldownCheckPending = true;
    try {
      const cooldown = await battleApi.getTrainerCooldown('lee-rustboro-gym');
      if (!this.gameStarted || this.changingMap || this.battleOpen || !this.inBuildingInterior) return;
      if (cooldown.remainingMs > 0) {
        const seconds = Math.ceil(cooldown.remainingMs / 1000);
        this.showMessage(
          'LÍDER DE GINÁSIO · LEE',
          `Lee está cuidando das plantas do ginásio. Você poderá desafiá-lo novamente em ${seconds} segundo${seconds === 1 ? '' : 's'}.`
        );
        return;
      }
      this.pendingEncounter = {
        type: 'TRAINER',
        trainerKey: 'lee-rustboro-gym',
        trainerName: 'Líder Lee',
        trainerCharacter: 'lee',
      };
      this.showMessage(
        'LÍDER DE GINÁSIO · LEE',
        'Você viu as plantas, né? Celebi causou tudo isso e fez a floresta crescer na nossa cidade. Agora temos que viver assim. Para continuar, vai ter que me derrotar... e tome cuidado com os gases paralisantes, garoto! Hehehe!',
        { prompt: 'ESPAÇO · BATALHAR ›', titleColor: '#7cc94d' }
      );
    } catch {
      if (!this.gameStarted || this.changingMap || this.battleOpen || !this.inBuildingInterior) return;
      this.pendingEncounter = {
        type: 'TRAINER',
        trainerKey: 'lee-rustboro-gym',
        trainerName: 'Líder Lee',
        trainerCharacter: 'lee',
      };
      this.showMessage(
        'LÍDER DE GINÁSIO · LEE',
        'Você viu as plantas, né? Celebi causou tudo isso e fez a floresta crescer na nossa cidade. Agora temos que viver assim. Para continuar, vai ter que me derrotar... e tome cuidado com os gases paralisantes, garoto! Hehehe!',
        { prompt: 'ESPAÇO · BATALHAR ›', titleColor: '#7cc94d' }
      );
    } finally {
      this.trainerCooldownCheckPending = false;
    }
  }

  private async challengeGymLeaderMagnus() {
    if (this.trainerCooldownCheckPending || this.messageBox) return;
    this.trainerCooldownCheckPending = true;
    try {
      const cooldown = await battleApi.getTrainerCooldown('magnus-dewford-gym');
      if (!this.gameStarted || this.changingMap || this.battleOpen || !this.inBuildingInterior) return;
      if (cooldown.remainingMs > 0) {
        const seconds = Math.ceil(cooldown.remainingMs / 1000);
        this.showMessage('LÍDER DE GINÁSIO · MAGNUS', `Magnus está ajustando o equipamento do ginásio. Você poderá desafiá-lo novamente em ${seconds} segundo${seconds === 1 ? '' : 's'}.`);
        return;
      }
      this.pendingEncounter = { type: 'TRAINER', trainerKey: 'magnus-dewford-gym', trainerName: 'Líder Magnus', trainerCharacter: 'magnus' };
      this.showMessage(
        'LÍDER DE GINÁSIO · MAGNUS',
        'Olá, garoto! Espero que esteja pronto para nossa batalha. Registeel fez isso com nossa cidade, e venho pesquisando há anos como reverter. Vou pôr em prática agora minhas pesquisas. Tome cuidado com os gases! Hahahahahaha!',
        { prompt: 'ESPAÇO · BATALHAR ›', titleColor: '#b8bdc7' },
      );
    } catch {
      if (!this.gameStarted || this.changingMap || this.battleOpen || !this.inBuildingInterior) return;
      this.pendingEncounter = { type: 'TRAINER', trainerKey: 'magnus-dewford-gym', trainerName: 'Líder Magnus', trainerCharacter: 'magnus' };
      this.showMessage('LÍDER DE GINÁSIO · MAGNUS', 'Olá, garoto! Espero que esteja pronto para nossa batalha. Registeel fez isso com nossa cidade, e venho pesquisando há anos como reverter. Vou pôr em prática agora minhas pesquisas. Tome cuidado com os gases! Hahahahahaha!', { prompt: 'ESPAÇO · BATALHAR ›', titleColor: '#b8bdc7' });
    } finally {
      this.trainerCooldownCheckPending = false;
    }
  }

  private registerHouseFurnitureFrames() {
    const atlas = this.textures.get('house-furniture-atlas');
    if (!atlas) return;
    const frames: Record<string, { x: number; y: number; width: number; height: number }> = {
      'small-chest': { x: 42, y: 88, width: 138, height: 132 },
      'large-chest': { x: 330, y: 55, width: 125, height: 165 },
      'single-bed-green': { x: 55, y: 250, width: 130, height: 202 },
      'single-bed-blue': { x: 365, y: 250, width: 130, height: 202 },
      'rug-red': { x: 40, y: 492, width: 188, height: 120 },
      desk: { x: 10, y: 652, width: 248, height: 142 },
      plant: { x: 295, y: 820, width: 122, height: 174 },
      wardrobe: { x: 1028, y: 27, width: 145, height: 198 },
      bookcase: { x: 25, y: 814, width: 160, height: 190 },
      chair: { x: 910, y: 654, width: 82, height: 118 },
      fireplace: { x: 1060, y: 818, width: 194, height: 184 },
      painting: { x: 1372, y: 822, width: 140, height: 150 },
    };
    for (const [name, frame] of Object.entries(frames)) {
      if (!atlas.has(name)) atlas.add(name, 0, frame.x, frame.y, frame.width, frame.height);
    }
  }

  private registerHouseHealingMachineTexture() {
    const textureKey = 'house-healing-machine';
    if (this.textures.exists(textureKey)) return;
    const reference = this.textures.get('healing-machine-reference')?.getSourceImage() as HTMLImageElement | undefined;
    if (!reference) return;

    const source = { x: 53, y: 257, width: 324, height: 414 };
    const texture = this.textures.createCanvas(textureKey, source.width, source.height);
    if (!texture) return;
    const context = texture.getContext();
    context.imageSmoothingEnabled = false;
    context.drawImage(reference, source.x, source.y, source.width, source.height, 0, 0, source.width, source.height);

    // O sprite de referência usa preto sólido atrás da máquina; remova só o preto
    // puro para manter o contorno escuro do pixel art ao desenhar no quarto.
    const pixels = context.getImageData(0, 0, source.width, source.height);
    for (let index = 0; index < pixels.data.length; index += 4) {
      if (pixels.data[index] <= 3 && pixels.data[index + 1] <= 3 && pixels.data[index + 2] <= 3) pixels.data[index + 3] = 0;
    }
    context.putImageData(pixels, 0, 0);
    texture.refresh();
    document.documentElement.style.setProperty('--house-healing-machine-image', `url("${texture.getCanvas().toDataURL('image/png')}")`);
  }

  private registerHouseBreedingMachineFrames() {
    const reference = this.textures.get('breeding-machine-reference')?.getSourceImage() as HTMLImageElement | undefined;
    if (!reference) return;
    const frames = [
      { x: 29, y: 242, width: 292, height: 390 },
      { x: 326, y: 242, width: 292, height: 390 },
      { x: 623, y: 242, width: 292, height: 390 },
      { x: 919, y: 242, width: 293, height: 390 },
      { x: 1215, y: 242, width: 294, height: 390 },
    ];
    frames.forEach((source, index) => {
      const textureKey = `house-breeding-machine-${index}`;
      if (!this.textures.exists(textureKey)) {
        const texture = this.textures.createCanvas(textureKey, source.width, source.height);
        if (!texture) return;
        const context = texture.getContext();
        context.imageSmoothingEnabled = false;
        context.drawImage(reference, source.x, source.y, source.width, source.height, 0, 0, source.width, source.height);
        const pixels = context.getImageData(0, 0, source.width, source.height);
        for (let pixel = 0; pixel < pixels.data.length; pixel += 4) {
          // The reference sheet's backdrop is dark purple-black (#050306), not
          // absolute black. Remove that narrow color range while keeping the
          // machine's pixel outline, which starts above these values.
          if (pixels.data[pixel] <= 10 && pixels.data[pixel + 1] <= 8 && pixels.data[pixel + 2] <= 10) pixels.data[pixel + 3] = 0;
        }
        context.putImageData(pixels, 0, 0);
        texture.refresh();
      }
      const canvas = this.textures.get(textureKey)?.getSourceImage() as HTMLCanvasElement | undefined;
      if (canvas) document.documentElement.style.setProperty(`--house-breeding-machine-image-${index}`, `url("${canvas.toDataURL('image/png')}")`);
    });
  }

  private breedingMachineSpriteIndex(item: HouseFurniture, now = Date.now()) {
    if (item.breeding_started_at_ms === null || item.breeding_started_at_ms === undefined
      || item.breeding_completes_at_ms === null || item.breeding_completes_at_ms === undefined) return 0;
    const started = Number(item.breeding_started_at_ms);
    const completes = Number(item.breeding_completes_at_ms);
    const progress = Math.max(0, Math.min(100, ((now - started) / Math.max(1, completes - started)) * 100));
    return progress >= 100 ? 4 : progress >= 80 ? 3 : progress >= 50 ? 2 : 1;
  }

  private updateBreedingMachineImage(furnitureId: string, spriteIndex: number) {
    const image = this.frontierInterior?.getByName(furnitureId);
    if (image instanceof Phaser.GameObjects.Image) image.setTexture(`house-breeding-machine-${spriteIndex}`);
  }

  private updateBreedingMachineVisuals(time: number) {
    if (time < this.nextBreedingVisualUpdateAt) return;
    this.nextBreedingVisualUpdateAt = time + 700;
    for (const item of this.currentHouseFurniture) {
      if (item.item_key === 'breeding-machine' && item.grid_x !== null && item.grid_y !== null) {
        this.updateBreedingMachineImage(item.id, this.breedingMachineSpriteIndex(item));
      }
    }
  }

  private houseFurnitureFrame(itemKey: string) {
    const frames: Record<string, string> = {
      'small-chest': 'small-chest', 'large-chest': 'large-chest',
      'single-bed-green': 'single-bed-green', 'single-bed-blue': 'single-bed-blue',
      'rug-red': 'rug-red', desk: 'desk', plant: 'plant', wardrobe: 'wardrobe',
      bookcase: 'bookcase', chair: 'chair', fireplace: 'fireplace', painting: 'painting',
    };
    return frames[itemKey] ?? null;
  }

  private drawHouseInterior(room: Phaser.GameObjects.Container, g: Phaser.GameObjects.Graphics, style: HouseInteriorStyle, furniture: HouseFurniture[] = [], grassFloor = false) {
    const palettes = {
      classic: { wall: 0xe5d6b6, floor: 0xcbb184, plank: 0xb99d70, trim: 0x765746, rug: 0x9f4f43, wood: 0x76543c, accent: 0xe5bd61, glass: 0x76b7d4 },
      modern: { wall: 0xe1e6e5, floor: 0xb9c2c0, plank: 0x9daaa7, trim: 0x56666b, rug: 0x426c92, wood: 0x5b6568, accent: 0x6dc8d2, glass: 0x77c5e1 },
      garden: { wall: 0xded9b6, floor: 0xb6b27b, plank: 0x99965e, trim: 0x665541, rug: 0x668c4d, wood: 0x76523a, accent: 0xe2bd69, glass: 0x84bfd0 },
    }[style];
    const x = this.interiorOrigin.x, y = this.interiorOrigin.y;
    const width = INTERIOR.width * TILE, height = INTERIOR.height * TILE;
    const tileX = (column: number) => x + column * TILE;
    const tileY = (row: number) => y + row * TILE;
    const tileRect = (column: number, row: number, columns: number, rows: number, color: number, border = palettes.trim) => {
      const rx = tileX(column) + 3, ry = tileY(row) + 3, rw = columns * TILE - 6, rh = rows * TILE - 6;
      g.fillStyle(border).fillRect(rx - 2, ry + 2, rw + 4, rh + 4);
      g.fillStyle(color).fillRect(rx, ry, rw, rh);
      g.lineStyle(2, border).strokeRect(rx, ry, rw, rh);
    };

    g.fillStyle(0x0a1518).fillRect(0, 0, this.scale.width, this.scale.height);
    g.fillStyle(0x000000, 0.3).fillRect(x - 13, y - 10, width + 26, height + 28);
    g.fillStyle(0x4a3b36).fillRect(x - 8, y - 8, width + 16, height + 16);
    g.fillStyle(palettes.trim).fillRect(x, y, width, height);
    g.fillStyle(palettes.wall).fillRect(x + 8, y + 8, width - 16, height - 16);
    g.fillStyle(palettes.floor).fillRect(x + TILE, y + TILE, width - TILE * 2, height - TILE * 2);
    if (grassFloor) {
      g.fillStyle(0x648b43).fillRect(x + TILE, y + TILE, width - TILE * 2, height - TILE * 2);
      for (let row = 1; row < INTERIOR.height - 1; row++) {
        for (let column = 1; column < INTERIOR.width - 1; column++) {
          const tileX = x + column * TILE;
          const tileY = y + row * TILE;
          const shade = (column * 7 + row * 11) % 3;
          g.fillStyle(shade === 0 ? 0x6f9949 : shade === 1 ? 0x5e8440 : 0x71994a, 0.62)
            .fillRect(tileX + 3, tileY + 4, TILE - 6, TILE - 8);
          g.fillStyle(0x8eae58, 0.8)
            .fillRect(tileX + 9 + (row % 3) * 5, tileY + 11 + (column % 4) * 6, 2, 5)
            .fillRect(tileX + 20 + (column % 3) * 4, tileY + 16 + (row % 3) * 5, 2, 4);
        }
      }
    }

    // Warm floorboards and a clean wall-to-floor seam make the walkable area clear.
    for (let row = 1; row < INTERIOR.height - 1; row++) {
      const seamY = tileY(row) + (row % 2 ? TILE * 0.55 : TILE * 0.32);
      g.lineStyle(1, palettes.plank, 0.65).lineBetween(x + TILE, seamY, x + width - TILE, seamY);
    }
    for (let column = 1; column < INTERIOR.width - 1; column++) {
      const seamX = tileX(column) + TILE / 2;
      g.lineStyle(1, palettes.plank, 0.3).lineBetween(seamX, y + TILE, seamX, y + height - TILE);
    }
    g.fillStyle(palettes.trim).fillRect(x + 8, y + TILE - 8, width - 16, 9);
    g.fillStyle(palettes.accent).fillRect(x + 8, y + TILE - 8, width - 16, 3);

    // Two windows brighten the back wall without filling the room with furniture.
    for (const column of [3, 8]) {
      g.fillStyle(palettes.trim).fillRect(tileX(column) + 6, y + 13, TILE * 1.5, 22);
      g.fillStyle(palettes.glass).fillRect(tileX(column) + 10, y + 17, TILE * 1.5 - 8, 14);
      g.lineStyle(2, 0xf8eac6).lineBetween(tileX(column) + TILE * 0.75, y + 17, tileX(column) + TILE * 0.75, y + 31);
    }
    // The welcome mat is the only doorway marker; walking south from it exits directly.
    const matX = tileX(HOUSE_DOOR.x) + 5;
    const matY = tileY(HOUSE_DOOR.y) + 5;
    g.fillStyle(palettes.trim).fillRect(matX - 3, matY - 2, TILE - 4, TILE - 7);
    g.fillStyle(palettes.rug).fillRect(matX, matY, TILE - 10, TILE - 13);
    g.lineStyle(2, palettes.accent).strokeRect(matX + 4, matY + 4, TILE - 18, TILE - 21);
    const furnitureDepth: Array<{ x: number; bottom: number; object: Phaser.GameObjects.GameObject }> = [];
    for (const item of furniture) {
      if (item.grid_x === null || item.grid_y === null) continue;
      const fx = tileX(item.grid_x), fy = tileY(item.grid_y);
      if (item.item_key === 'poke-pc') {
        // O PC ocupa duas células lado a lado e fica apoiado na linha da célula.
        // Um Graphics separado permite ordenar os móveis pela base, sem desenhar
        // o PC por baixo do sprite de um móvel colocado ao lado.
        const pc = this.add.graphics();
        const pcWidth = TILE * 2 - 12 * (TILE / 48);
        drawPokemonPc(pc, fx + (TILE * 2 - pcWidth) / 2, fy + TILE - TILE * 1.65, TILE);
        furnitureDepth.push({ x: fx, bottom: fy + TILE, object: pc });
      } else if (item.item_key === 'healing-machine' && this.textures.exists('house-healing-machine')) {
        const machine = this.add.image(fx + TILE / 2, fy + TILE, 'house-healing-machine')
          .setDisplaySize(TILE * 0.9, TILE * 1.25).setOrigin(0.5, 1).setName(item.id);
        furnitureDepth.push({ x: fx, bottom: fy + TILE, object: machine });
      } else if (item.item_key === 'breeding-machine' && this.textures.exists(`house-breeding-machine-${this.breedingMachineSpriteIndex(item)}`)) {
        const spriteIndex = this.breedingMachineSpriteIndex(item);
        const machine = this.add.image(fx + TILE / 2, fy + TILE, `house-breeding-machine-${spriteIndex}`)
          .setDisplaySize(TILE * 1.125, TILE * 1.5).setOrigin(0.5, 1).setName(item.id);
        furnitureDepth.push({ x: fx, bottom: fy + TILE, object: machine });
      } else {
        const frame = this.houseFurnitureFrame(item.item_key);
        if (!frame || !this.textures.get('house-furniture-atlas').has(frame)) continue;
        const dimensions: Record<string, { width: number; height: number }> = {
          'small-chest': { width: 38, height: 38 }, 'large-chest': { width: 40, height: 42 },
          'single-bed-green': { width: 40, height: 54 }, 'single-bed-blue': { width: 40, height: 54 },
          'rug-red': { width: 50, height: 31 }, desk: { width: 54, height: 40 },
          plant: { width: 34, height: 42 }, wardrobe: { width: 42, height: 58 },
          bookcase: { width: 46, height: 58 }, chair: { width: 31, height: 38 },
          fireplace: { width: 53, height: 50 }, painting: { width: 39, height: 37 },
        };
        const size = dimensions[item.item_key] ?? { width: 40, height: 40 };
        const sprite = this.add.image(fx + TILE / 2, fy + TILE, 'house-furniture-atlas', frame)
          .setDisplaySize(size.width * 1.5, size.height * 1.5).setOrigin(0.5, 1);
        furnitureDepth.push({ x: fx, bottom: fy + TILE, object: sprite });
      }
    }
    room.add(g);
    furnitureDepth.sort((a, b) => a.bottom - b.bottom || a.x - b.x)
      .forEach(({ object }) => room.add(object));
  }

  private exitBuilding() {
    if (!this.savedOverworldPosition) return;
    const wasPokecenter = this.currentInteriorTitle === 'CENTRO POKÉMON';
    const wasPokemart = this.currentInteriorTitle === 'POKÉ LOJA';
    const wasTmShop = this.currentInteriorTitle === 'LOJA DE TMs';
    const wasBoxStore = this.currentInteriorTitle === 'BOX STORE';
    this.inBuildingInterior = false;
    this.currentInteriorTitle = '';
    this.currentPropertyId = null;
    this.currentHouseFurniture = [];
    this.frontierInterior?.destroy(true);
    this.frontierInterior = undefined;
    this.labHandles = undefined;
    this.pokecenterHandles = undefined;
    this.healConfirmBox?.destroy(true);
    this.healConfirmBox = undefined;
    this.pokecenterHealing = false;
    this.mapWidth = this.savedOverworldPosition.width;
    this.mapHeight = this.savedOverworldPosition.height;
    const savedX = this.savedOverworldPosition.x;
    const savedY = this.savedOverworldPosition.y;
    if (wasTmShop) {
      this.gridX = savedX;
      this.gridY = savedY;
      this.facingFrame = 0;
      this.playerSprite.setFlipX(false).setFrame(0);
    } else if (wasBoxStore) {
      this.gridX = 10;
      this.gridY = 13;
      this.facingFrame = 0;
      this.playerSprite.setFlipX(false).setFrame(0);
    } else if (wasPokecenter || wasPokemart) {
      // Centros e lojas devolvem o treinador exatamente em frente à porta.
      const doorFront = wasPokecenter
        ? this.findNearestPokecenterDoorFront(savedX, savedY)
        : this.findNearestPokemartDoorFront(savedX, savedY);
      this.gridX = doorFront?.x ?? savedX;
      this.gridY = doorFront?.y ?? savedY;
      this.facingFrame = 0;
      this.playerSprite.setFlipX(false).setFrame(0);
    } else {
      const candY = savedY + 1;
      this.gridX = savedX;
      this.gridY = candY < this.mapHeight && !this.isBlocked(savedX, candY) ? candY : savedY;
    }
    this.interiorOrigin = { x: 0, y: 0 };
    this.player.setScrollFactor(1).setScale(1).setPosition(this.gridX * TILE + TILE / 2, (this.gridY + 1) * TILE).setDepth(4 + this.gridY / this.mapHeight);
    this.savedOverworldPosition = undefined;
    for (const layer of this.mapLayers) if (layer !== this.collisionLayer) layer.setVisible(true);
    for (const art of this.mapArt) art.setVisible(true);
    for (const wild of this.wildPokemon) wild.container.setVisible(true);
    for (const trainer of this.trainers) trainer.container.setVisible(true);
    this.stationArt?.setVisible(true);
    this.labBeacon?.setVisible(true);
    this.setOverworldCameraBounds();
    this.cameras.main.startFollow(this.player, true, 0.12, 0.12);
    this.updateMapZoom();
    this.cameras.main.setBackgroundColor('#3b8233');
    this.applyWorldTimeTint();
    this.updateLocationLabel();
  }

  private showHealConfirmDialog(houseMachine: { propertyId: string; furnitureId: string } | null = null) {
    if (this.healConfirmBox || this.pokecenterHealing) return;
    this.stopPlayer();
    this.healConfirmChoice = 'YES';
    this.healConfirmHouseMachine = houseMachine;
    const title = houseMachine ? 'MÁQUINA DE CURA · SUA CASA' : 'ENFERMEIRA JOY · CENTRO POKÉMON';
    const description = houseMachine
      ? 'A máquina vai recuperar toda a sua equipe gratuitamente. Deseja continuar?'
      : `A cura completa custa ₽ ${new Intl.NumberFormat('pt-BR').format(POKECENTER_HEAL_COST)}. Deseja recuperar todos os Pokémon do seu time?`;

    const { width: viewWidth, height: viewHeight } = this.getHudViewport();
    const panelWidth = Math.min(900, viewWidth - 40);
    const panelLeft = (viewWidth - panelWidth) / 2;
    const panelBottom = viewHeight - 24;
    const box = this.add.container(0, 0).setDepth(42).setScrollFactor(0);

    box.add(
      this.add
        .rectangle(viewWidth / 2, panelBottom - 58, panelWidth, 116, 0x101b19, 0.96)
        .setStrokeStyle(2, 0xf26f68)
    );
    box.add(
      this.add.text(panelLeft + 34, panelBottom - 102, title, {
        fontFamily: 'monospace',
        fontSize: '14px',
        fontStyle: 'bold',
        color: '#fda4af',
      })
    );
    box.add(
      this.add.text(
        panelLeft + 34,
        panelBottom - 80,
        description,
        {
          fontFamily: 'sans-serif',
          fontSize: '17px',
          color: '#f5f2e1',
          wordWrap: { width: panelWidth - 76 },
        }
      )
    );

    const btnY = panelBottom - 26;
    const yesBtn = this.add
      .rectangle(panelLeft + panelWidth - 224, btnY, 152, 30, 0x15803d, 1)
      .setStrokeStyle(2, 0xfde047)
      .setName('heal-yes-bg')
      .setInteractive({ useHandCursor: true });
    const yesTxt = this.add
      .text(panelLeft + panelWidth - 224, btnY, '▶ SIM, CURAR', {
        fontFamily: 'monospace',
        fontSize: '12px',
        fontStyle: 'bold',
        color: '#ffffff',
      })
      .setOrigin(0.5)
      .setName('heal-yes-txt');

    const noBtn = this.add
      .rectangle(panelLeft + panelWidth - 82, btnY, 108, 30, 0x1e2c2a, 1)
      .setStrokeStyle(2, 0x64748b)
      .setName('heal-no-bg')
      .setInteractive({ useHandCursor: true });
    const noTxt = this.add
      .text(panelLeft + panelWidth - 82, btnY, 'NÃO', {
        fontFamily: 'monospace',
        fontSize: '12px',
        fontStyle: 'bold',
        color: '#cbd5e1',
      })
      .setOrigin(0.5)
      .setName('heal-no-txt');

    box.add(
      this.add.text(panelLeft + 34, btnY - 7, '← → ESCOLHER · ESPAÇO CONFIRMAR', {
        fontFamily: 'monospace',
        fontSize: '11px',
        color: '#94a3b8',
      })
    );

    yesBtn.on('pointerover', () => {
      this.healConfirmChoice = 'YES';
      this.updateHealConfirmVisual();
    });
    yesBtn.on('pointerdown', () => {
      this.healConfirmChoice = 'YES';
      this.resolveHealConfirmChoice();
    });
    noBtn.on('pointerover', () => {
      this.healConfirmChoice = 'NO';
      this.updateHealConfirmVisual();
    });
    noBtn.on('pointerdown', () => {
      this.healConfirmChoice = 'NO';
      this.resolveHealConfirmChoice();
    });

    box.add([yesBtn, yesTxt, noBtn, noTxt]);
    this.healConfirmBox = box;
    this.updateHealConfirmVisual();
  }

  private updateHealConfirmVisual() {
    if (!this.healConfirmBox) return;
    const yesBg = this.healConfirmBox.getByName('heal-yes-bg') as Phaser.GameObjects.Rectangle | null;
    const yesTxt = this.healConfirmBox.getByName('heal-yes-txt') as Phaser.GameObjects.Text | null;
    const noBg = this.healConfirmBox.getByName('heal-no-bg') as Phaser.GameObjects.Rectangle | null;
    const noTxt = this.healConfirmBox.getByName('heal-no-txt') as Phaser.GameObjects.Text | null;
    const yes = this.healConfirmChoice === 'YES';

    yesBg?.setFillStyle(yes ? 0x15803d : 0x1e2c2a, 1).setStrokeStyle(2, yes ? 0xfde047 : 0x475569);
    yesTxt?.setText(yes ? '▶ SIM, CURAR' : 'SIM, CURAR').setColor(yes ? '#ffffff' : '#94a3b8');
    noBg?.setFillStyle(!yes ? 0x991b1b : 0x1e2c2a, 1).setStrokeStyle(2, !yes ? 0xfde047 : 0x475569);
    noTxt?.setText(!yes ? '▶ NÃO' : 'NÃO').setColor(!yes ? '#ffffff' : '#94a3b8');
  }

  private closeHealConfirmDialog(showFarewell = false) {
    const houseMachine = this.healConfirmHouseMachine;
    this.healConfirmHouseMachine = null;
    this.healConfirmBox?.destroy(true);
    this.healConfirmBox = undefined;
    if (showFarewell) {
      this.showMessage(
        houseMachine ? 'MÁQUINA DE CURA · SUA CASA' : 'ENFERMEIRA JOY · CENTRO POKÉMON',
        houseMachine ? 'Tudo bem. A máquina fica disponível quando sua equipe precisar.' : 'Tudo bem! Volte sempre que seus Pokémon precisarem descansar.'
      );
    }
  }

  private resolveHealConfirmChoice() {
    const choice = this.healConfirmChoice;
    const houseMachine = this.healConfirmHouseMachine;
    this.closeHealConfirmDialog(false);
    if (choice === 'NO') {
      this.showMessage(
        houseMachine ? 'MÁQUINA DE CURA · SUA CASA' : 'ENFERMEIRA JOY · CENTRO POKÉMON',
        houseMachine ? 'Tudo bem. A máquina fica disponível quando sua equipe precisar.' : 'Tudo bem! Volte sempre que seus Pokémon precisarem descansar.'
      );
      return;
    }
    void this.executePokecenterHeal(houseMachine);
  }

  private async executePokecenterHeal(houseMachine: { propertyId: string; furnitureId: string } | null = null) {
    if (this.pokecenterHealing) return;
    const isHomeMachine = Boolean(houseMachine);
    const healerName = isHomeMachine ? 'MÁQUINA DE CURA · SUA CASA' : 'ENFERMEIRA JOY · CENTRO POKÉMON';
    if (!isHomeMachine && this.money < POKECENTER_HEAL_COST) {
      this.showMessage(
        'ENFERMEIRA JOY · SALDO INSUFICIENTE',
        `A cura custa ₽ ${new Intl.NumberFormat('pt-BR').format(POKECENTER_HEAL_COST)}. Você precisa de mais dinheiro para recuperar seu time.`
      );
      return;
    }
    this.pokecenterHealing = true;
    const healingMusicFinished = this.startHealingMusic();
    const machineSprite = houseMachine
      ? this.frontierInterior?.getByName(houseMachine.furnitureId) as Phaser.GameObjects.Image | null
      : null;
    const machineScale = machineSprite ? { x: machineSprite.scaleX, y: machineSprite.scaleY } : null;
    machineSprite?.setTint(0xbaf7ff);
    const machineTween = machineSprite ? this.tweens.add({
      targets: machineSprite,
      alpha: { from: 1, to: 0.68 },
      duration: 420,
      ease: 'Sine.InOut',
      yoyo: true,
      repeat: -1,
    }) : undefined;

    // Aviso discreto durante a animação da máquina de cura
    const { width: viewWidth, height: viewHeight } = this.getHudViewport();
    const panelWidth = Math.min(900, viewWidth - 40);
    const panelLeft = (viewWidth - panelWidth) / 2;
    const panelBottom = viewHeight - 24;
    const healingBanner = this.add.container(0, 0).setDepth(42).setScrollFactor(0);
    healingBanner.add(
      this.add
        .rectangle(viewWidth / 2, panelBottom - 44, panelWidth, 88, 0x101b19, 0.96)
        .setStrokeStyle(2, 0x4ade80)
    );
    healingBanner.add(
      this.add.text(panelLeft + 34, panelBottom - 76, isHomeMachine ? 'MÁQUINA DE CURA · RECUPERANDO TIME...' : 'ENFERMEIRA JOY · CURANDO TIME...', {
        fontFamily: 'monospace',
        fontSize: '14px',
        fontStyle: 'bold',
        color: '#86efac',
      })
    );
    healingBanner.add(
      this.add.text(panelLeft + 34, panelBottom - 54, isHomeMachine
        ? 'Sua equipe está sendo recuperada sem nenhum custo.'
        : 'Certo! Vou cuidar dos seus Pokémon por um instante...', {
        fontFamily: 'sans-serif',
        fontSize: '18px',
        color: '#f5f2e1',
      })
    );

    try {
      const [healRes] = await Promise.all([
        houseMachine
          ? housesApi.healAtHome(houseMachine.propertyId, houseMachine.furnitureId)
          : battleApi.healTeam(),
        this.pokecenterHandles
          ? this.pokecenterHandles.playHealAnimation(this.playerTeam.map((pokemon) => pokemon.species.pokedex_number)).catch(() => undefined)
          : Promise.resolve(),
        healingMusicFinished,
      ]);
      this.playerTeam = healRes.team.sort((a, b) => a.slot_position - b.slot_position).slice(0, 6);
      this.money = healRes.money;
      if (this.account) this.account = { ...this.account, money: healRes.money };
      this.loadMoney();
      this.updateAccountControls();
      // A resposta da cura já contém o time inteiro atualizado. Não faça uma
      // segunda leitura concorrente que possa substituir esses HPs por dados antigos.
      this.renderPartyIndicator();
      healingBanner.destroy(true);
      this.pokecenterHealing = false;
      this.showMessage(
        healerName,
        isHomeMachine
          ? 'Sua equipe foi curada gratuitamente pela máquina e está pronta para a batalha.'
          : `Obrigado por esperar! O time foi curado por ₽ ${new Intl.NumberFormat('pt-BR').format(POKECENTER_HEAL_COST)} e está pronto para a batalha. Esperamos vê-lo novamente!`
      );
    } catch (err) {
      healingBanner.destroy(true);
      this.pokecenterHealing = false;
      const msg =
        err instanceof Error
          ? err.message
          : 'Não foi possível conectar ao servidor para salvar a cura do time.';
      this.showMessage(isHomeMachine ? 'MÁQUINA DE CURA · ERRO' : 'CENTRO POKÉMON · ERRO', msg);
    } finally {
      machineTween?.stop();
      machineSprite?.clearTint().setAlpha(1);
      if (machineSprite && machineScale) machineSprite.setScale(machineScale.x, machineScale.y);
      this.stopHealingMusic();
      this.startBackgroundMusic();
    }
  }

  private openStarterModal() {
    if (!this.starterScreen || this.hasStarter()) return;
    this.stopPlayer();
    this.starterModalOpen = true;
    this.starterChoosing = false;
    this.starterSelectedDex = null;
    this.starterScreen.hidden = false;
    const errEl = document.getElementById('starter-error');
    if (errEl) { errEl.hidden = true; errEl.textContent = ''; }
    this.renderStarterModal();
  }

  private closeStarterModal() {
    if (this.starterChoosing) return;
    this.starterModalOpen = false;
    if (this.starterScreen) this.starterScreen.hidden = true;
  }

  private renderStarterModal() {
    const tabsEl = document.getElementById('starter-gen-tabs');
    const gridEl = document.getElementById('starter-grid');
    const regionLabel = document.getElementById('starter-region-label');
    const summaryEl = document.getElementById('starter-selection-summary');
    const confirmBtn = document.getElementById('starter-confirm') as HTMLButtonElement | null;
    if (!tabsEl || !gridEl) return;

    tabsEl.replaceChildren();
    for (const group of STARTER_GENERATIONS) {
      const tab = document.createElement('button');
      tab.type = 'button';
      tab.className = `starter-gen-tab${group.generation === this.starterSelectedGen ? ' active' : ''}`;
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-selected', String(group.generation === this.starterSelectedGen));
      tab.textContent = group.label;
      tab.addEventListener('click', () => {
        if (this.starterChoosing) return;
        this.starterSelectedGen = group.generation;
        this.renderStarterModal();
      });
      tabsEl.append(tab);
    }

    const activeGroup =
      STARTER_GENERATIONS.find((g) => g.generation === this.starterSelectedGen) ?? STARTER_GENERATIONS[0];
    if (regionLabel) {
      regionLabel.textContent = `${activeGroup.label} · ${activeGroup.region}`;
    }

    gridEl.replaceChildren();
    for (const option of activeGroup.starters) {
      const selected = option.pokedexNumber === this.starterSelectedDex;
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `starter-card${selected ? ' is-selected' : ''}`;
      card.setAttribute('role', 'radio');
      card.setAttribute('aria-checked', String(selected));

      const dex = document.createElement('span');
      dex.className = 'starter-dex';
      dex.textContent = `#${String(option.pokedexNumber).padStart(3, '0')}`;

      const lv = document.createElement('span');
      lv.className = 'starter-lv-pill';
      lv.textContent = 'NV. 5';

      const spriteWrap = document.createElement('div');
      spriteWrap.className = 'starter-sprite-wrap';
      const img = document.createElement('img');
      img.src = option.spriteUrl;
      img.alt = option.name;
      img.onerror = () => {
        if (img.src !== option.fallbackSpriteUrl) img.src = option.fallbackSpriteUrl;
      };
      spriteWrap.append(img);

      const nameEl = document.createElement('strong');
      nameEl.className = 'starter-name';
      nameEl.textContent = option.name.toUpperCase();

      const typesEl = document.createElement('div');
      typesEl.className = 'starter-types';
      for (const t of option.types) {
        const badge = document.createElement('span');
        badge.className = 'starter-type-badge';
        badge.style.backgroundColor = TYPE_BADGE_COLORS[t] ?? '#3b4d63';
        badge.textContent = TYPE_PT_LABEL[t] ?? t.toUpperCase();
        typesEl.append(badge);
      }

      card.append(dex, lv, spriteWrap, nameEl, typesEl);
      card.addEventListener('click', () => {
        if (this.starterChoosing) return;
        this.starterSelectedDex = option.pokedexNumber;
        this.renderStarterModal();
      });
      gridEl.append(card);
    }

    const picked = ALL_STARTER_OPTIONS.find((s) => s.pokedexNumber === this.starterSelectedDex);
    if (summaryEl) {
      summaryEl.textContent = picked
        ? `SELECIONADO: ${picked.name.toUpperCase()} (GEN ${picked.generation} · NV. 5)`
        : 'SELECIONE UM PARCEIRO ACIMA';
    }
    if (confirmBtn) {
      confirmBtn.disabled = !picked || this.starterChoosing;
      confirmBtn.textContent = this.starterChoosing ? 'SALVANDO...' : 'ESCOLHER PARCEIRO';
    }
  }

  private async confirmStarterSelection() {
    if (this.starterChoosing || !this.starterSelectedDex || this.hasStarter()) return;
    const errEl = document.getElementById('starter-error');
    if (errEl) { errEl.hidden = true; errEl.textContent = ''; }

    this.starterChoosing = true;
    this.renderStarterModal();

    try {
      const res = await battleApi.chooseStarter(this.starterSelectedDex);
      this.hasChosenStarter = true;
      this.starterPokemonName = res.pokemon.nickname;
      this.playerTeam = res.team.sort((a, b) => a.slot_position - b.slot_position).slice(0, 6);
      ensurePokemonMoves(res.pokemon);
      this.selectedTeamPokemonId = res.pokemon.id;
      this.rememberPokemon(res.pokemon.species.pokedex_number);
      this.starterChoosing = false;
      this.closeStarterModal();
      await this.refreshPartyIndicator();
      this.showMessage(
        'CARLOS HENRIQUE · CIENTISTA',
        `Parabéns! Você escolheu ${res.pokemon.nickname} (Nv. ${res.pokemon.level}) como seu primeiro parceiro! Agora você já pode explorar os matinhos e batalhar!`
      );
    } catch (err) {
      this.starterChoosing = false;
      if (errEl) {
        errEl.textContent =
          err instanceof Error ? err.message : 'Não foi possível salvar seu Pokémon inicial.';
        errEl.hidden = false;
      }
      this.renderStarterModal();
    }
  }

  private async openPokemonStorage(chargeCenterFee = false) {
    if (this.changingMap || this.battleOpen || this.inventoryOpen || this.storageOpen) return;
    this.resetMovementKeys();
    this.stopPlayer();
    const screen = document.getElementById('storage-screen');
    if (!screen) return;
    this.storageOpen = true;
    this.storageBoxNumber = 1;
    this.selectedStoragePokemon = null;
    screen.hidden = false;
    this.setPokemonStorageStatus('Conectando ao sistema de armazenamento…');
    try {
      const state: PokemonStorageState & { money?: number } = chargeCenterFee
        ? await battleApi.openPokemonStorageAtCenter()
        : await battleApi.getPokemonStorage();
      this.storageTeam = state.team.sort((a, b) => a.slot_position - b.slot_position);
      this.storedPokemon = state.stored;
      if (typeof state.money === 'number') {
        this.money = state.money;
        if (this.account) this.account = { ...this.account, money: state.money };
        this.loadMoney();
      }
      this.renderPokemonStorage();
      this.setPokemonStorageStatus(chargeCenterFee
        ? 'Acesso ao PC do Centro Pokémon: ₽ 100. Pokémon armazenados ficam salvos na sua conta.'
        : 'Pokémon armazenados nas boxes ficam salvos na sua conta.');
    } catch (error) {
      this.storageTeam = [...this.playerTeam];
      this.storedPokemon = [];
      this.renderPokemonStorage();
      this.setPokemonStorageStatus(error instanceof Error ? error.message : 'Não foi possível carregar as boxes.');
    }
  }

  private closePokemonStorage() {
    const screen = document.getElementById('storage-screen');
    if (!this.storageOpen || !screen) return;
    this.storageOpen = false;
    screen.hidden = true;
    this.selectedStoragePokemon = null;
    this.resetMovementKeys();
  }

  private setPokemonStorageStatus(message: string, isError = false) {
    const status = document.getElementById('storage-status');
    if (!status) return;
    status.textContent = message;
    status.classList.toggle('is-error', isError);
  }

  private beginStorageDrag(event: PointerEvent) {
    if (this.storageBusy || (event.pointerType === 'mouse' && event.button !== 0)) return;
    const target = event.target as HTMLElement;
    const teamCard = target.closest<HTMLButtonElement>('[data-storage-team-id]');
    const boxCard = target.closest<HTMLButtonElement>('[data-storage-box-id]');
    const card = teamCard ?? boxCard;
    const id = Number(teamCard?.dataset.storageTeamId ?? boxCard?.dataset.storageBoxId);
    if (!card || !Number.isInteger(id) || id <= 0) return;
    this.storageDrag = {
      id,
      source: teamCard ? 'team' : 'box',
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      active: false,
    };
  }

  private updateStorageDrag(event: PointerEvent) {
    const drag = this.storageDrag;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (!drag.active && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) >= 9) {
      drag.active = true;
      const selector = drag.source === 'team' ? `[data-storage-team-id="${drag.id}"]` : `[data-storage-box-id="${drag.id}"]`;
      document.querySelector(selector)?.classList.add('is-dragging');
    }
    if (!drag.active) return;
    document.querySelectorAll('#storage-party-panel, #storage-box-panel').forEach((panel) => panel.classList.remove('is-drop-target'));
    const hovered = document.elementFromPoint(event.clientX, event.clientY);
    const dropPanel = drag.source === 'team'
      ? hovered?.closest('#storage-box-panel')
      : hovered?.closest('#storage-party-panel');
    dropPanel?.classList.add('is-drop-target');
  }

  private async finishStorageDrag(event: PointerEvent) {
    const drag = this.storageDrag;
    if (!drag || drag.pointerId !== event.pointerId) return;
    this.storageDrag = null;
    document.querySelectorAll('.storage-pokemon-card, .storage-box-slot, #storage-party-panel, #storage-box-panel')
      .forEach((node) => node.classList.remove('is-dragging', 'is-drop-target'));
    if (!drag.active) return;
    event.preventDefault();
    this.suppressStorageClick = true;
    window.setTimeout(() => { this.suppressStorageClick = false; }, 0);
    const hovered = document.elementFromPoint(event.clientX, event.clientY);
    const droppedInBox = drag.source === 'team' && Boolean(hovered?.closest('#storage-box-panel'));
    const droppedInTeam = drag.source === 'box' && Boolean(hovered?.closest('#storage-party-panel'));
    if (!droppedInBox && !droppedInTeam) return;
    const pokemon = drag.source === 'team'
      ? this.storageTeam.find((member) => member.id === drag.id)
      : this.storedPokemon.find((member) => member.id === drag.id);
    if (pokemon) await this.transferStoragePokemon(pokemon, drag.source);
  }

  private cancelStorageDrag() {
    this.storageDrag = null;
    document.querySelectorAll('.storage-pokemon-card, .storage-box-slot, #storage-party-panel, #storage-box-panel')
      .forEach((node) => node.classList.remove('is-dragging', 'is-drop-target'));
  }

  private renderPokemonStorage() {
    const teamList = document.getElementById('storage-team-list');
    const boxGrid = document.getElementById('storage-box-grid');
    const detail = document.getElementById('storage-detail');
    const action = document.getElementById('storage-action') as HTMLButtonElement | null;
    const title = document.getElementById('storage-box-title');
    const teamCount = document.getElementById('storage-team-count');
    const previousBox = document.getElementById('storage-box-prev') as HTMLButtonElement | null;
    const nextBox = document.getElementById('storage-box-next') as HTMLButtonElement | null;
    if (!teamList || !boxGrid || !detail || !action) return;

    const maxBox = Math.max(1, ...this.storedPokemon.map((pokemon) => pokemon.box_number ?? 1));
    if (this.storageBoxNumber > maxBox) this.storageBoxNumber = maxBox;
    if (title) title.textContent = `BOX ${this.storageBoxNumber}`;
    if (teamCount) teamCount.textContent = `${this.storageTeam.length} / 6`;
    if (previousBox) previousBox.disabled = this.storageBoxNumber <= 1;
    if (nextBox) nextBox.disabled = this.storageBoxNumber >= maxBox;

    teamList.replaceChildren();
    this.storageTeam.forEach((pokemon) => {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `storage-pokemon-card${this.selectedStoragePokemon?.pokemon.id === pokemon.id ? ' is-selected' : ''}`;
      card.dataset.storageTeamId = String(pokemon.id);
      card.setAttribute('aria-pressed', String(this.selectedStoragePokemon?.pokemon.id === pokemon.id));
      const sprite = document.createElement('img');
      sprite.src = pokemon.species.sprite_icon_url || pokemon.species.sprite_front_url;
      sprite.alt = '';
      sprite.draggable = false;
      const copy = document.createElement('span');
      copy.className = 'storage-pokemon-copy';
      const name = document.createElement('strong');
      name.textContent = pokemon.nickname;
      const info = document.createElement('small');
      info.textContent = `Nv. ${pokemon.level} · HP ${pokemon.current_hp}/${pokemon.max_hp}`;
      copy.append(name, info);
      const state = document.createElement('b');
      state.className = pokemon.is_active ? 'is-active' : '';
      state.textContent = pokemon.is_active ? 'ATIVO' : 'TIME';
      card.append(sprite, copy, state);
      teamList.append(card);
    });

    boxGrid.replaceChildren();
    const pokemonByPosition = new Map(
      this.storedPokemon
        .filter((pokemon) => (pokemon.box_number ?? 1) === this.storageBoxNumber)
        .map((pokemon) => [pokemon.box_position ?? 1, pokemon] as const)
    );
    for (let position = 1; position <= 30; position += 1) {
      const pokemon = pokemonByPosition.get(position);
      if (!pokemon) {
        const empty = document.createElement('div');
        empty.className = 'storage-box-slot is-empty';
        empty.setAttribute('aria-label', `Espaço vazio ${position}`);
        boxGrid.append(empty);
        continue;
      }
      const slot = document.createElement('button');
      slot.type = 'button';
      slot.className = `storage-box-slot${this.selectedStoragePokemon?.pokemon.id === pokemon.id ? ' is-selected' : ''}`;
      slot.dataset.storageBoxId = String(pokemon.id);
      slot.title = `${pokemon.nickname} · Nv. ${pokemon.level} · HP ${pokemon.current_hp}/${pokemon.max_hp}`;
      slot.setAttribute('aria-pressed', String(this.selectedStoragePokemon?.pokemon.id === pokemon.id));
      const sprite = document.createElement('img');
      sprite.src = pokemon.species.sprite_icon_url || pokemon.species.sprite_front_url;
      sprite.alt = pokemon.nickname;
      sprite.draggable = false;
      const name = document.createElement('span');
      name.textContent = pokemon.nickname;
      slot.append(sprite, name);
      boxGrid.append(slot);
    }

    detail.replaceChildren();
    const detailLabel = document.createElement('span');
    detailLabel.className = 'storage-detail-label';
    detailLabel.textContent = 'DADOS DO POKÉMON';
    detail.append(detailLabel);
    if (!this.selectedStoragePokemon) {
      const empty = document.createElement('div');
      empty.className = 'storage-detail-empty';
      empty.textContent = 'Selecione um Pokémon para ver os dados.';
      detail.append(empty);
      action.disabled = true;
      action.textContent = 'SELECIONE UM POKÉMON';
      return;
    }
    const { pokemon, source } = this.selectedStoragePokemon;
    const image = document.createElement('img');
    image.className = 'storage-detail-sprite';
    image.src = pokemon.species.sprite_front_url || pokemon.species.sprite_icon_url;
    image.alt = pokemon.nickname;
    image.draggable = false;
    const name = document.createElement('strong');
    name.className = 'storage-detail-name';
    name.textContent = pokemon.nickname;
    const species = document.createElement('span');
    species.className = 'storage-detail-species';
    species.textContent = `#${String(pokemon.species.pokedex_number).padStart(3, '0')} ${pokemon.species.name} · Nv. ${pokemon.level}`;
    const hp = document.createElement('span');
    hp.className = 'storage-detail-hp';
    hp.textContent = `HP ${pokemon.current_hp} / ${pokemon.max_hp}`;
    const types = createPokemonTypeBadges(pokemon.species.type_primary, pokemon.species.type_secondary);
    types.classList.add('storage-detail-types');
    detail.append(image, name, species, hp, types);
    action.disabled = this.storageBusy || (source === 'team' ? this.storageTeam.length <= 1 : this.storageTeam.length >= 6);
    action.textContent = source === 'team' ? 'GUARDAR NA BOX' : 'RETIRAR PARA O TIME';
  }

  private async moveSelectedStoragePokemon() {
    if (this.storageBusy || !this.selectedStoragePokemon) return;
    const { pokemon, source } = this.selectedStoragePokemon;
    await this.transferStoragePokemon(pokemon, source);
  }

  private async transferStoragePokemon(pokemon: PlayerPokemon, source: 'team' | 'box') {
    if (this.storageBusy) return;
    this.storageBusy = true;
    const action = document.getElementById('storage-action') as HTMLButtonElement | null;
    if (action) action.disabled = true;
    this.setPokemonStorageStatus(source === 'team' ? `Guardando ${pokemon.nickname}…` : `Retirando ${pokemon.nickname} da box…`);
    try {
      const state = source === 'team'
        ? await battleApi.storePokemon(pokemon.id)
        : await battleApi.retrievePokemon(pokemon.id);
      this.storageTeam = state.team.sort((a, b) => a.slot_position - b.slot_position);
      this.storedPokemon = state.stored;
      this.playerTeam = [...this.storageTeam];
      if (source === 'team') {
        this.storageBoxNumber = this.storedPokemon.find((member) => member.id === pokemon.id)?.box_number ?? this.storageBoxNumber;
      }
      this.playerTeam.forEach(ensurePokemonMoves);
      this.selectedStoragePokemon = null;
      this.renderPartyIndicator();
      this.renderPokemonStorage();
      this.setPokemonStorageStatus(source === 'team' ? `${pokemon.nickname} foi guardado na Box.` : `${pokemon.nickname} voltou para o time.`);
    } catch (error) {
      this.setPokemonStorageStatus(error instanceof Error ? error.message : 'Não foi possível atualizar o armazenamento.', true);
    } finally {
      this.storageBusy = false;
      this.renderPokemonStorage();
    }
  }

  private openInventory() {
    if (this.changingMap || !this.inventoryScreen) return;
    this.resetMovementKeys();
    this.stopPlayer();
    this.inventoryOpen = true;
    this.inventoryScreen.hidden = false;
    const location = document.getElementById('inventory-location');
    if (location) location.textContent = LOCATIONS[this.location].title;
    const title = document.getElementById('inventory-title');
    if (title) title.textContent = this.trainer?.name ? `Mochila de ${this.trainer.name}` : 'Mochila do treinador';
    this.renderInventoryTab();
  }

  private openNavDexScreen() {
    const content = this.inventoryContent;
    if (this.navDexOverlay || !this.inventoryOpen || !content) return;
    const locationName = LOCATIONS[this.location]?.title ?? this.location;
    const pokemonIds = [...new Set(WILD_BY_LOCATION[this.location] ?? [])];
    this.navDexOverlay = content;
    this.inventoryTab = 'dex';
    this.inventoryScreen?.setAttribute('data-navdex', 'true');
    renderInventoryScreen(content, 'dex', {
      ...this.buildInventoryContext(),
      dexIds: pokemonIds,
      discovered: new Set(pokemonIds),
      dexPresentation: {
        title: 'NAV DEX',
        progressLabel: `${locationName.toUpperCase()} · ${pokemonIds.length} ESPÉCIES DISPONÍVEIS`,
        catalogTitle: `CATÁLOGO DE ${locationName.toUpperCase()}`,
        entryStatus: 'DISPONÍVEL NESTA ÁREA',
        entryDescription: (_id, name) => `${name} pode aparecer em ${locationName}.`,
        footerPrompt: 'SELECIONE UM POKÉMON PARA CONSULTAR',
        footerCount: `${pokemonIds.length} ENCONTROS POSSÍVEIS`,
      },
      onCloseInventory: () => this.closeNavDexScreen(),
    });
  }

  private closeNavDexScreen() {
    if (!this.navDexOverlay) return;
    this.navDexOverlay = undefined;
    this.inventoryScreen?.removeAttribute('data-navdex');
    if (this.inventoryOpen) {
      this.inventoryTab = 'bag';
      this.renderInventoryTab();
    }
  }

  private renderInventoryTab() {
    const content = this.inventoryContent;
    if (!content) return;
    content.dataset.view = this.inventoryTab;
    content.dataset.sub = this.inventoryTab === 'team' ? this.teamSubTab : '';
    // Sub-telas do time usam o mesmo contexto e preservam sua própria navegação.
    if (this.inventoryTab === 'team' && this.teamSubTab !== 'summary') {
      content.replaceChildren();
      const heading = (text: string) => {
        const element = document.createElement('h3');
        element.className = 'inventory-section-title';
        element.textContent = text;
        content.append(element);
      };
      const line = (text: string) => {
        const element = document.createElement('p');
        element.className = 'inventory-line';
        element.textContent = text;
        content.append(element);
      };
      this.renderTeamInventoryTab(content, heading, line);
      return;
    }
    renderInventoryScreen(content, this.inventoryTab, this.buildInventoryContext());
  }

  private buildInventoryContext(): InventoryViewContext {
    const character = getCharacter(this.trainer?.character ?? this.selectedCharacter);
    const availableInventory = this.inventoryItems.filter((item) => item.quantity > 0);
    const nonTm = availableInventory.filter((item) => !tmHmKind(item));
    const isBall = (item: InventoryItem) => item.category === 'POKEBALL';
    const isBox = (item: InventoryItem) => /^box (normal|rara|epica)$/i.test(
      item.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim(),
    );
    const isItemPocket = (item: InventoryItem) => {
      const name = item.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
      return isBox(item) || name === 'nugget' || name.startsWith('pedra ')
        || name.startsWith('mega pedra') || name === 'cartao de montaria' || name === 'amuleto de agilidade' || name === 'tm case'
        || name === 'vale da cidade';
    };
    const isMedicine = (item: InventoryItem) => item.category === 'POTION'
      || (item.category === 'STATUS' && item.name !== 'Máscara de Poluição'
        && item.name !== 'Nav Dex' && item.name !== 'Exp. Share' && !isItemPocket(item));
    const tmItems = availableInventory
      .map((item) => ({ item, kind: tmHmKind(item) }))
      .filter((entry): entry is { item: InventoryItem; kind: 'TM' | 'HM' } => entry.kind !== null);
    const exits: InventoryViewContext['exits'] = {};
    for (const [side, exit] of Object.entries(EXITS[this.location] ?? {})) {
      if (exit) exits[side as Side] = LOCATIONS[exit.location]?.title ?? exit.location;
    }
    const dexIds = [...new Set<number>([...Object.keys(SPECIES).map(Number), ...this.discoveredPokemon])]
      .sort((a, b) => a - b);
    return {
      trainerName: this.trainer?.name ?? 'SEM PERFIL',
      trainerId: this.trainer?.id ?? '00000',
      characterId: character.id,
      characterName: character.name,
      characterTagline: character.tagline,
      avatarUrl: this.account?.profileImage || PROFILE_AVATARS[0],
      money: this.money,
      location: LOCATIONS[this.location].title,
      team: this.playerTeam,
      selectedTeamId: this.selectedTeamPokemonId,
      pockets: [
        { id: 'balls', name: 'POKÉ BOLAS', icon: 'ball', items: nonTm.filter(isBall) },
        { id: 'medicine', name: 'MEDICINA', icon: 'med', items: nonTm.filter(isMedicine) },
        { id: 'other', name: 'ITENS', icon: 'bag', items: nonTm.filter((item) => !isBall(item) && !isMedicine(item)) },
        { id: 'tmhm', name: 'TMs / HMs', icon: 'tm', items: tmItems.map(({ item }) => item) },
      ],
      tmItems,
      dexIds,
      discovered: this.discoveredPokemon,
      badges: BADGES,
      earnedBadges: this.earnedBadges,
      exits,
      visited: [...this.visitedLocations].map((id) => LOCATIONS[id]?.title ?? id),
      musicMuted: this.musicMuted,
      fullscreen: Boolean(document.fullscreenElement) || this.fullscreenFallback,
      speciesName: (id) => SPECIES[id]
        ?? this.playerTeam.find((p) => p.species.pokedex_number === id)?.species.name
        ?? ALL_STARTER_OPTIONS.find((s) => s.pokedexNumber === id)?.name
        ?? 'Pokémon',
      dexSprite: staticPokemonSpriteUrl,
      dexSpriteFallback: staticPokemonSpriteFallbackUrl,
      itemSprite: itemSpriteUrl,
      largeSprite: (pokemon) => getCachedOrPrimaryDisplaySprite(pokemon.species.pokedex_number, {
        back: false, preferAnimated: true, fallbackUrl: pokemon.species.sprite_front_url,
      }),
      paintCharacter: (canvas, id) => this.drawCharacter(canvas, id),
      onSelectTeam: (id) => { this.selectedTeamPokemonId = id; this.renderInventoryTab(); },
      onReorderTeam: (sourceId, targetId) => this.moveTeamPokemon(sourceId, targetId),
      onOpenStatus: () => { this.teamSubTab = 'status'; this.renderInventoryTab(); },
      teamReorderNotice: this.teamReorderNotice,
      onCloseInventory: () => this.closeInventory(),
      onUseBagItem: async (itemId, pokemonId) => {
        await battleApi.useInventoryItem(itemId, pokemonId);
        this.playPotionHealingSound();
        this.inventoryItems = (await battleApi.getInventory()).filter((item) => item.quantity > 0);
        await this.refreshPartyIndicator();
        this.renderInventoryTab();
        return '';
      },
      onOpenBox: async (itemId) => {
        const result = await battleApi.openInventoryBox(itemId);
        if (result.money !== undefined) {
          this.money = result.money;
          if (this.account) this.account = { ...this.account, money: result.money };
          this.loadMoney();
          this.updateAccountControls();
        }
        this.inventoryItems = await battleApi.getInventory();
        this.renderInventoryTab();
        return result.message;
      },
      onUseRepelItem: async (itemId) => {
        const mask = this.inventoryItems.find((item) => item.id === itemId && item.name === 'Máscara de Poluição');
        const result = await battleApi.useInventoryItem(itemId);
        this.showHudActiveItem(
          mask?.name ?? this.inventoryItems.find((item) => item.id === itemId)?.name ?? 'Item',
          Boolean(mask),
        );
        if (mask) {
          mask.effect_value = 1;
          this.renderInventoryTab();
          return result.message;
        }
        this.repelStepsRemaining += result.repelSteps ?? 0;
        await this.refreshPartyIndicator();
        this.renderInventoryTab();
        return `Repelente ativo por ${this.repelStepsRemaining} passos.`;
      },
      onUseNavDex: () => this.openNavDexScreen(),
      onGiveBagItem: async (itemId, pokemonId) => {
        await battleApi.giveInventoryItem(itemId, pokemonId);
        this.inventoryItems = (await battleApi.getInventory()).filter((item) => item.quantity > 0);
        await this.refreshPartyIndicator();
        this.renderInventoryTab();
        return '';
      },
      onTrashBagItem: async (itemId, quantity) => {
        const result = await battleApi.trashInventoryItem(itemId, quantity);
        await this.refreshPartyIndicator();
        this.renderInventoryTab();
        return result.message;
      },
      onOpenMoves: () => { this.teamSubTab = 'moves'; this.renderInventoryTab(); },
      onToggleMusic: () => this.toggleBackgroundMusic(),
      onToggleFullscreen: () => { void this.toggleFullscreen().then(() => this.renderInventoryTab()); },
      onClick: () => this.playButtonClick(),
    };
  }

  private renderTeamInventoryTab(
    content: HTMLElement,
    heading: (text: string) => void,
    line: (text: string) => void,
  ) {
    const headerRow = document.createElement('div');
    headerRow.className = 'team-header-bar';

    const titleEl = document.createElement('h3');
    titleEl.className = 'inventory-section-title';
    titleEl.textContent = `SEU TIME · ${this.playerTeam.length} / 6`;

    const subTabs = document.createElement('div');
    subTabs.className = 'team-subtabs';
    subTabs.setAttribute('role', 'tablist');
    subTabs.setAttribute('aria-label', 'Abas do menu de Pokémon');

    const subTabSpecs: Array<{ id: 'summary' | 'moves'; label: string }> = [
      { id: 'summary', label: 'Resumo' },
      { id: 'moves', label: 'Moves' },
    ];
    for (const tabSpec of subTabSpecs) {
      const btn = document.createElement('button');
      btn.type = 'button';
      const active = this.teamSubTab === tabSpec.id;
      btn.className = `team-subtab${active ? ' is-active' : ''}`;
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', String(active));
      btn.textContent = tabSpec.label.toUpperCase();
      btn.addEventListener('click', () => {
        if (this.teamSubTab === tabSpec.id) return;
        this.playButtonClick();
        this.teamSubTab = tabSpec.id;
        this.renderInventoryTab();
      });
      subTabs.append(btn);
    }
    if (this.teamSubTab === 'summary') {
      const reorderButton = document.createElement('button');
      reorderButton.type = 'button';
      reorderButton.className = `team-subtab${this.teamReorderMode ? ' is-active' : ''}`;
      reorderButton.setAttribute('aria-pressed', String(this.teamReorderMode));
      reorderButton.textContent = this.teamReorderMode ? 'Concluir ordem' : 'Organizar';
      reorderButton.addEventListener('click', () => {
        this.playButtonClick();
        this.teamReorderMode = !this.teamReorderMode;
        this.teamReorderSelectionId = null;
        this.teamReorderNotice = this.teamReorderMode
          ? 'Clique em um Pokémon e depois no destino para trocar as posições.'
          : '';
        this.renderInventoryTab();
      });
      subTabs.append(reorderButton);
    }

    headerRow.append(titleEl, subTabs);
    if (this.teamSubTab === 'summary') content.append(headerRow);

    if (!this.playerTeam.length) {
      line('Seu time ainda está vazio.');
      line('Encontre Pokémon nas áreas de grama alta para iniciar sua equipe.');
      return;
    }

    const selected =
      this.playerTeam.find((p) => p.id === this.selectedTeamPokemonId) ??
      this.playerTeam.find((p) => p.is_active) ??
      this.playerTeam[0];
    this.selectedTeamPokemonId = selected.id;

    const categoryLabels: Record<BattleMoveCategory, string> = {
      physical: 'FÍSICO',
      special: 'ESPECIAL',
      status: 'STATUS',
    };

    const appendTypeBadges = (container: HTMLElement, primary: string, secondary?: string | null) => {
      const rawTypes = [primary, secondary].filter((t): t is string => Boolean(t && t.trim()));
      for (const rawType of rawTypes) {
        const badge = document.createElement('span');
        badge.className = 'move-type-badge';
        const palette = getTypePalette(rawType);
        badge.style.background = palette.bg;
        badge.style.borderColor = palette.accent;
        badge.textContent = formatPokemonTypePT(rawType).toUpperCase();
        container.append(badge);
      }
    };

    if (this.teamSubTab === 'status') {
      const statusScreen = document.createElement('section');
      statusScreen.className = 'team-status-screen';

      const statusHeader = document.createElement('header');
      statusHeader.className = 'team-status-header';
      const statusTitle = document.createElement('h3');
      statusTitle.textContent = 'STATUS DO POKÉMON';
      const backToTeam = document.createElement('button');
      backToTeam.type = 'button';
      backToTeam.className = 'moves-detail-back team-status-back';
      backToTeam.textContent = '← VOLTAR AO TIME';
      backToTeam.addEventListener('click', () => {
        this.playButtonClick();
        this.teamSubTab = 'summary';
        this.renderInventoryTab();
      });
      statusHeader.append(statusTitle, backToTeam);

      const statusContent = document.createElement('div');
      statusContent.className = 'team-status-content';

      const hero = document.createElement('section');
      hero.className = 'team-status-hero';
      const heroSprite = document.createElement('img');
      heroSprite.src = getCachedOrPrimaryDisplaySprite(selected.species.pokedex_number, {
        back: false,
        preferAnimated: true,
        fallbackUrl: selected.species.sprite_front_url,
      });
      heroSprite.alt = selected.nickname;
      heroSprite.onerror = () => {
        if (heroSprite.src !== selected.species.sprite_front_url) heroSprite.src = selected.species.sprite_front_url;
      };
      const heroInfo = document.createElement('div');
      heroInfo.className = 'team-status-hero-info';
      const heroName = document.createElement('h2');
      heroName.textContent = `${selected.nickname} · Nv. ${selected.level}`;
      const speciesName = document.createElement('p');
      speciesName.textContent = `Espécie: ${selected.species.name}`;
      const heroTypes = document.createElement('div');
      heroTypes.className = 'team-summary-types';
      appendTypeBadges(heroTypes, selected.species.type_primary, selected.species.type_secondary);
      heroInfo.append(heroName, speciesName, heroTypes);
      hero.append(heroSprite, heroInfo);

      const hpValue = Math.max(0, Math.min(selected.max_hp, selected.current_hp));
      const hpPercent = Math.round(hpValue / Math.max(1, selected.max_hp) * 100);
      const hpSection = document.createElement('div');
      hpSection.className = 'team-status-hp';
      const hpLabel = document.createElement('span');
      hpLabel.textContent = 'HP';
      const hpTrack = document.createElement('div');
      hpTrack.className = 'team-status-hp-track';
      const hpFill = document.createElement('i');
      hpFill.style.width = `${hpPercent}%`;
      hpTrack.append(hpFill);
      const hpAmount = document.createElement('strong');
      hpAmount.textContent = `${hpValue}/${selected.max_hp}`;
      hpSection.append(hpLabel, hpTrack, hpAmount);

      const statsSection = document.createElement('section');
      statsSection.className = 'team-status-section';
      const statsHeading = document.createElement('h4');
      statsHeading.textContent = 'ATRIBUTOS';
      const statusStats = document.createElement('div');
      statusStats.className = 'team-status-stats';
      const statusEntries: Array<{ label: string; key: string; value: number }> = [
        { label: 'ATQ', key: 'attack', value: selected.attack },
        { label: 'DEF', key: 'defense', value: selected.defense },
        { label: 'ATQ ESP', key: 'sp_attack', value: selected.sp_attack ?? selected.attack },
        { label: 'DEF ESP', key: 'sp_defense', value: selected.sp_defense ?? selected.defense },
        { label: 'VEL', key: 'speed', value: selected.speed },
      ];
      for (const entry of statusEntries) {
        const stat = document.createElement('div');
        stat.className = 'team-status-stat';
        const label = document.createElement('span');
        label.textContent = entry.label;
        const value = document.createElement('strong');
        value.textContent = String(entry.value);
        if (entry.key === selected.nature_up) value.classList.add('is-nature-up');
        if (entry.key === selected.nature_down) value.classList.add('is-nature-down');
        stat.append(label, value);
        statusStats.append(stat);
      }
      statsSection.append(statsHeading, statusStats);

      const natureCard = document.createElement('section');
      natureCard.className = 'team-status-nature';
      const natureHeading = document.createElement('h4');
      natureHeading.textContent = 'NATURE';
      const natureName = document.createElement('strong');
      natureName.className = 'team-status-nature-name';
      natureName.textContent = selected.nature || 'Hardy';
      natureCard.append(natureHeading, natureName);

      const geneticsSection = document.createElement('section');
      geneticsSection.className = 'team-status-genetics';
      const geneticsHeading = document.createElement('h4');
      geneticsHeading.textContent = 'IVs E EVs';
      const geneticsTable = document.createElement('table');
      const geneticsHead = document.createElement('thead');
      const geneticsHeadRow = document.createElement('tr');
      for (const label of ['ATRIBUTO', 'IV', 'EV']) {
        const cell = document.createElement('th');
        cell.scope = 'col';
        cell.textContent = label;
        geneticsHeadRow.append(cell);
      }
      geneticsHead.append(geneticsHeadRow);
      const geneticsBody = document.createElement('tbody');
      const geneticsEntries: Array<[string, number | undefined, number | undefined]> = [
        ['HP', selected.iv_hp, selected.ev_hp],
        ['ATQ', selected.iv_attack, selected.ev_attack],
        ['DEF', selected.iv_defense, selected.ev_defense],
        ['ATQ ESP', selected.iv_sp_attack, selected.ev_sp_attack],
        ['DEF ESP', selected.iv_sp_defense, selected.ev_sp_defense],
        ['VEL', selected.iv_speed, selected.ev_speed],
      ];
      for (const [label, iv, ev] of geneticsEntries) {
        const row = document.createElement('tr');
        const statLabel = document.createElement('th');
        statLabel.scope = 'row';
        statLabel.textContent = label;
        row.append(statLabel);
        for (const amount of [iv, ev]) {
          const cell = document.createElement('td');
          cell.textContent = String(amount ?? 0);
          row.append(cell);
        }
        geneticsBody.append(row);
      }
      geneticsTable.append(geneticsHead, geneticsBody);
      geneticsSection.append(geneticsHeading, geneticsTable);

      statusContent.append(hero, natureCard, hpSection, statsSection, geneticsSection);
      statusScreen.append(statusHeader, statusContent);
      content.append(statusScreen);
      return;
    }

    if (this.teamSubTab === 'summary') {
      const teamGrid = document.createElement('div');
      teamGrid.className = 'inventory-team-grid';
      const reorderHint = document.createElement('p');
      reorderHint.className = 'team-reorder-hint';
      reorderHint.textContent = this.teamReorderNotice || 'Use Organizar e clique em dois Pokémon para trocar a ordem.';
      content.append(reorderHint);

      this.playerTeam.forEach((pokemon) => {
        const isSelected = pokemon.id === selected.id;
        const row = document.createElement('div');
        const isReorderSource = this.teamReorderSelectionId === pokemon.id;
        row.className = `inventory-pokemon-row inventory-team-card${isSelected ? ' is-selected' : ''}${isReorderSource ? ' is-reorder-source' : ''}`;
        row.setAttribute('role', 'button');
        row.tabIndex = 0;
        row.dataset.teamPokemonId = String(pokemon.id);
        row.setAttribute('aria-pressed', String(isSelected));
        row.setAttribute('aria-label', `${pokemon.nickname}, nível ${pokemon.level}${this.teamReorderMode ? '. Clique para organizar a posição no time.' : ''}`);
        const selectCard = () => {
          if (this.teamReorderMode) {
            if (this.teamReorderSelectionId === null) {
              this.teamReorderSelectionId = pokemon.id;
              this.teamReorderNotice = `${pokemon.nickname} selecionado. Agora clique no Pokémon de destino.`;
            } else if (this.teamReorderSelectionId === pokemon.id) {
              this.teamReorderSelectionId = null;
              this.teamReorderNotice = 'Selecione o Pokémon de origem e depois o destino.';
            } else {
              const sourceId = this.teamReorderSelectionId;
              this.teamReorderSelectionId = null;
              this.teamReorderNotice = '';
              void this.moveTeamPokemon(sourceId, pokemon.id);
              return;
            }
            this.renderInventoryTab();
            return;
          }
          this.playButtonClick();
          this.selectedTeamPokemonId = pokemon.id;
          this.renderInventoryTab();
        };
        row.addEventListener('click', selectCard);
        row.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            selectCard();
          }
        });
        const sprite = document.createElement('img');
        sprite.src = pokemon.species.sprite_front_url || pokemon.species.sprite_icon_url;
        sprite.alt = pokemon.nickname;
        sprite.loading = 'lazy';
        sprite.onerror = () => {
          if (sprite.src !== pokemon.species.sprite_icon_url) sprite.src = pokemon.species.sprite_icon_url;
        };

        const info = document.createElement('div');
        info.className = 'inventory-pokemon-info';
        const title = document.createElement('div');
        title.className = 'inventory-pokemon-title';
        const name = document.createElement('strong');
        name.textContent = pokemon.nickname;
        const level = document.createElement('span');
        level.textContent = `Nv. ${pokemon.level}`;
        title.append(name, level);

        const maxHp = Math.max(1, pokemon.max_hp);
        const currentHp = Math.max(0, Math.min(maxHp, pokemon.current_hp));
        const hpPercent = Math.round((currentHp / maxHp) * 100);
        const hpRow = document.createElement('div');
        hpRow.className = 'inventory-team-hp-row';
        const hpLabel = document.createElement('span');
        hpLabel.textContent = 'HP';
        const hpValue = document.createElement('strong');
        hpValue.textContent = `${currentHp} / ${maxHp}`;
        hpRow.append(hpLabel, hpValue);
        const hpTrack = document.createElement('div');
        hpTrack.className = `inventory-team-hp-track${hpPercent <= 20 ? ' is-low' : hpPercent <= 50 ? ' is-mid' : ''}`;
        hpTrack.setAttribute('role', 'progressbar');
        hpTrack.setAttribute('aria-label', `Vida de ${pokemon.nickname}`);
        hpTrack.setAttribute('aria-valuemin', '0');
        hpTrack.setAttribute('aria-valuemax', String(maxHp));
        hpTrack.setAttribute('aria-valuenow', String(currentHp));
        const hpFill = document.createElement('span');
        hpFill.style.width = `${hpPercent}%`;
        hpTrack.append(hpFill);

        const statusRow = document.createElement('div');
        statusRow.className = 'inventory-pokemon-status-row';
        const condition = pokemon.status_condition?.trim();
        const state = document.createElement('span');
        state.className = `inventory-pokemon-state${currentHp <= 0 ? ' is-fainted' : ''}`;
        state.textContent = currentHp <= 0 ? 'DERROTADO' : pokemon.is_active ? 'EM USO' : 'NO TIME';
        statusRow.append(state);
        if (condition) {
          const conditionLabel: Record<string, string> = {
            BURN: 'QUEIMADO', BURNED: 'QUEIMADO', POISON: 'ENVENENADO', POISONED: 'ENVENENADO',
            PARALYSIS: 'PARALISADO', PARALYZED: 'PARALISADO', SLEEP: 'DORMINDO', ASLEEP: 'DORMINDO',
            FREEZE: 'CONGELADO', FROZEN: 'CONGELADO', TOXIC: 'TOXICADO',
          };
          const normalizedCondition = condition.toUpperCase();
          const negativeStatus = document.createElement('span');
          negativeStatus.className = 'inventory-pokemon-state is-negative';
          negativeStatus.textContent = conditionLabel[normalizedCondition] ?? normalizedCondition.replace(/[_-]+/g, ' ');
          statusRow.append(negativeStatus);
        } else if (currentHp > 0) {
          const healthy = document.createElement('span');
          healthy.className = 'inventory-pokemon-state is-healthy';
          healthy.textContent = 'SEM STATUS NEGATIVO';
          statusRow.append(healthy);
        }

        info.append(title, hpRow, hpTrack, statusRow);
        row.append(sprite, info);
        teamGrid.append(row);
      });
      content.append(teamGrid);

      // Resumo detalhado do Pokémon selecionado
      const moveState = ensurePokemonMoves(selected);
      const summaryCard = document.createElement('div');
      summaryCard.className = 'team-summary-card';

      const summarySpriteWrap = document.createElement('div');
      summarySpriteWrap.className = 'team-summary-sprite-wrap';
      const summarySprite = document.createElement('img');
      summarySprite.src = getCachedOrPrimaryDisplaySprite(selected.species.pokedex_number, {
        back: false,
        preferAnimated: true,
        fallbackUrl: selected.species.sprite_front_url,
      });
      summarySprite.alt = selected.nickname;
      summarySprite.onerror = () => {
        if (summarySprite.src !== selected.species.sprite_front_url) {
          summarySprite.src = selected.species.sprite_front_url;
        }
      };
      summarySpriteWrap.append(summarySprite);

      const summaryBody = document.createElement('div');
      summaryBody.className = 'team-summary-body';

      const summaryTop = document.createElement('div');
      summaryTop.className = 'team-summary-top';
      const summaryName = document.createElement('strong');
      summaryName.textContent = `${selected.nickname} · Nv. ${selected.level}`;
      const summaryTypes = document.createElement('div');
      summaryTypes.className = 'team-summary-types';
      appendTypeBadges(summaryTypes, selected.species.type_primary, selected.species.type_secondary);
      summaryTop.append(summaryName, summaryTypes);

      const statsGrid = document.createElement('div');
      statsGrid.className = 'team-stats-grid';
      const statsEntries: Array<[string, string]> = [
        ['HP', `${selected.current_hp} / ${selected.max_hp}`],
        ['ATQ', String(selected.attack)],
        ['DEF', String(selected.defense)],
        ['ATQ ESP', String(selected.sp_attack ?? selected.attack)],
        ['DEF ESP', String(selected.sp_defense ?? selected.defense)],
        ['VEL', String(selected.speed)],
      ];
      for (const [labelText, valText] of statsEntries) {
        const chip = document.createElement('div');
        chip.className = 'team-stat-chip';
        const lbl = document.createElement('span');
        lbl.textContent = labelText;
        const val = document.createElement('strong');
        val.textContent = valText;
        chip.append(lbl, val);
        statsGrid.append(chip);
      }

      const equippedCount = moveState.equipped.filter(Boolean).length;
      const summaryFoot = document.createElement('div');
      summaryFoot.className = 'team-summary-foot';
      const movesCount = document.createElement('span');
      movesCount.textContent = `${equippedCount}/${MAX_ACTIVE_MOVES} ataques equipados · ${moveState.unlocked.length} desbloqueados`;
      const openMovesBtn = document.createElement('button');
      openMovesBtn.type = 'button';
      openMovesBtn.className = 'move-equip-btn';
      openMovesBtn.textContent = 'GERENCIAR MOVES →';
      openMovesBtn.addEventListener('click', () => {
        this.playButtonClick();
        this.teamSubTab = 'moves';
        this.renderInventoryTab();
      });
      summaryFoot.append(movesCount, openMovesBtn);

      summaryBody.append(summaryTop, statsGrid, summaryFoot);
      summaryCard.append(summarySpriteWrap, summaryBody);
      content.append(summaryCard);
      return;
    }

    // === ABA MOVES ===
    const moveState = ensurePokemonMoves(selected);
    const learnset = getLearnsetForSpecies(
      selected.species.pokedex_number,
      selected.species.type_primary,
      selected.species.type_secondary
    );

    // Cabeçalho compacto do Pokémon selecionado
    const focusBar = document.createElement('div');
    focusBar.className = 'moves-pokemon-banner';
    const focusSprite = document.createElement('img');
    focusSprite.src = getCachedOrPrimaryDisplaySprite(selected.species.pokedex_number, {
      back: false,
      preferAnimated: true,
      fallbackUrl: selected.species.sprite_front_url,
    });
    focusSprite.alt = selected.nickname;
    focusSprite.onerror = () => {
      if (focusSprite.src !== selected.species.sprite_front_url) {
        focusSprite.src = selected.species.sprite_front_url;
      }
    };
    const focusInfo = document.createElement('div');
    focusInfo.className = 'moves-pokemon-banner-info';
    const focusTitle = document.createElement('strong');
    focusTitle.textContent = `${selected.nickname} · Nv. ${selected.level}`;
    const equippedCount = moveState.equipped.filter(Boolean).length;
    const rangeLabels: Record<BattleMoveCategory, string> = {
      physical: 'PERTO',
      special: 'LONGE',
      status: 'STATUS',
    };

    const focusSub = document.createElement('span');
    focusSub.textContent = `Espécie: ${selected.species.name} · ${equippedCount}/${MAX_ACTIVE_MOVES} ativos · ${moveState.unlocked.length} desbloqueados`;
    focusInfo.append(focusTitle, focusSub);
    const focusTypes = document.createElement('div');
    focusTypes.className = 'team-summary-types';
    appendTypeBadges(focusTypes, selected.species.type_primary, selected.species.type_secondary);
    focusBar.append(focusSprite, focusInfo, focusTypes);

    // Tela de golpes: ataques à esquerda, ficha do Pokémon à direita.
    const movesLayout = document.createElement('div');
    movesLayout.className = 'moves-handheld-layout moves-redesign-screen';
    const equippedPanel = document.createElement('section');
    equippedPanel.className = 'moves-handheld-panel moves-handheld-equipped moves-attack-panel';
    const equippedHeading = document.createElement('h3');
    equippedHeading.className = 'moves-handheld-heading';
    equippedHeading.textContent = `ATAQUES · ${equippedCount} / ${MAX_ACTIVE_MOVES}`;
    const dragHint = document.createElement('p');
    dragHint.className = 'moves-drag-hint';
    dragHint.textContent = 'Arraste um golpe para outro botão para trocar as posições.';
    equippedPanel.append(equippedHeading, dragHint);

    const pokemonPanel = document.createElement('section');
    pokemonPanel.className = 'moves-handheld-panel moves-pokemon-panel';
    const pokemonHeading = document.createElement('h3');
    pokemonHeading.className = 'moves-handheld-heading';
    pokemonHeading.textContent = 'POKÉMON';
    const pokemonContent = document.createElement('div');
    pokemonContent.className = 'moves-pokemon-content';
    pokemonContent.append(focusBar);
    const heldItemCard = document.createElement('section');
    heldItemCard.className = `moves-held-item-card${selected.held_item ? ' has-item' : ' is-empty'}`;
    const heldItemHeading = document.createElement('h4');
    heldItemHeading.textContent = selected.held_item ? 'ITEM SEGURADO' : 'ITEM SEGURADO · NENHUM';
    heldItemCard.append(heldItemHeading);
    if (selected.held_item) {
      const heldItemBody = document.createElement('div');
      heldItemBody.className = 'moves-held-item-body';
      const heldItemSprite = document.createElement('img');
      heldItemSprite.src = itemSpriteUrl(selected.held_item);
      heldItemSprite.alt = '';
      heldItemSprite.setAttribute('aria-hidden', 'true');
      const heldItemInfo = document.createElement('div');
      heldItemInfo.className = 'moves-held-item-info';
      const heldItemName = document.createElement('strong');
      heldItemName.textContent = selected.held_item;
      const heldItemEffect = document.createElement('p');
      heldItemEffect.textContent = selected.held_item_description
        || 'Item equipado neste Pokémon. Consulte a descrição na mochila para ver seu efeito.';
      heldItemInfo.append(heldItemName, heldItemEffect);
      heldItemBody.append(heldItemSprite, heldItemInfo);
      const heldItemStatus = document.createElement('p');
      heldItemStatus.className = 'moves-held-item-status';
      heldItemStatus.setAttribute('aria-live', 'polite');
      const takeHeldItem = document.createElement('button');
      takeHeldItem.type = 'button';
      takeHeldItem.className = 'moves-held-item-take';
      takeHeldItem.textContent = 'PEGAR ITEM · DEVOLVER À MOCHILA';
      takeHeldItem.addEventListener('click', () => {
        this.playButtonClick();
        takeHeldItem.disabled = true;
        takeHeldItem.textContent = 'RETIRANDO ITEM...';
        void battleApi.takePokemonHeldItem(selected.id)
          .then(async () => {
            await this.refreshPartyIndicator();
            this.renderInventoryTab();
          })
          .catch((error: unknown) => {
            heldItemStatus.textContent = error instanceof Error
              ? error.message
              : 'Não foi possível devolver o item à mochila.';
            takeHeldItem.disabled = false;
            takeHeldItem.textContent = 'PEGAR ITEM · DEVOLVER À MOCHILA';
          });
      });
      heldItemCard.append(heldItemBody, takeHeldItem, heldItemStatus);
    } else {
      const emptyHeldItem = document.createElement('p');
      emptyHeldItem.className = 'moves-held-item-empty';
      emptyHeldItem.textContent = 'Este Pokémon não está segurando nenhum item. Você pode entregar um item pela mochila.';
      heldItemCard.append(emptyHeldItem);
    }
    pokemonContent.append(heldItemCard);
    pokemonPanel.append(pokemonHeading, pokemonContent);

    const backToSummary = document.createElement('button');
    backToSummary.type = 'button';
    backToSummary.className = 'moves-detail-back moves-summary-back';
    backToSummary.textContent = '← VOLTAR AO TIME';
    backToSummary.addEventListener('click', () => {
      this.playButtonClick();
      this.teamSubTab = 'summary';
      this.renderInventoryTab();
    });
    pokemonPanel.insertBefore(backToSummary, pokemonContent);

    const activeGrid = document.createElement('div');
    activeGrid.className = 'moves-active-grid';
    let draggedMoveId: string | null = null;
    activeGrid.addEventListener('dragstart', (event) => {
      const card = (event.target as HTMLElement).closest<HTMLElement>('.move-slot-card[data-move-slot-index]');
      const slotIndex = Number(card?.dataset.moveSlotIndex);
      const slot = Number.isInteger(slotIndex) ? moveState.equipped[slotIndex] : null;
      if (!card || !slot) {
        event.preventDefault();
        return;
      }
      draggedMoveId = slot.moveId;
      card.classList.add('is-dragging');
      if (event.dataTransfer) {
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', slot.moveId);
      }
    });
    activeGrid.addEventListener('dragend', () => {
      draggedMoveId = null;
      activeGrid.querySelectorAll('.is-dragging, .is-drop-target').forEach((card) => {
        card.classList.remove('is-dragging', 'is-drop-target');
      });
    });
    activeGrid.addEventListener('dragover', (event) => {
      const card = (event.target as HTMLElement).closest<HTMLElement>('.move-slot-card[data-move-slot-index]');
      if (!draggedMoveId || !card) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
      card.classList.add('is-drop-target');
    });
    activeGrid.addEventListener('dragleave', (event) => {
      const card = (event.target as HTMLElement).closest<HTMLElement>('.move-slot-card[data-move-slot-index]');
      if (card && (!(event.relatedTarget instanceof Node) || !card.contains(event.relatedTarget))) {
        card.classList.remove('is-drop-target');
      }
    });
    activeGrid.addEventListener('drop', (event) => {
      const card = (event.target as HTMLElement).closest<HTMLElement>('.move-slot-card[data-move-slot-index]');
      if (!draggedMoveId || !card) return;
      event.preventDefault();
      const targetSlotIndex = Number(card.dataset.moveSlotIndex);
      const sourceSlotIndex = moveState.equipped.findIndex((slot) => slot?.moveId === draggedMoveId);
      if (!Number.isInteger(targetSlotIndex) || targetSlotIndex < 0 || targetSlotIndex >= COMBAT_SLOTS.length
        || sourceSlotIndex < 0 || sourceSlotIndex === targetSlotIndex) return;
      assignMoveToSlot(selected, draggedMoveId, targetSlotIndex as CombatSlotIndex);
      draggedMoveId = null;
      this.playButtonClick();
      this.renderInventoryTab();
    });

    for (const slotDesc of COMBAT_SLOTS) {
      const slot = moveState.equipped[slotDesc.index];
      const def = slot ? getMoveById(slot.moveId) : undefined;

      const bindingRow = document.createElement('div');
      bindingRow.className = 'move-slot-binding-row';
      const bindChip = document.createElement('span');
      bindChip.className = 'move-binding-chip';
      bindChip.textContent = slotDesc.label;
      const bindHint = document.createElement('span');
      bindHint.className = 'move-binding-hint';
      bindHint.textContent = slotDesc.hint;
      bindingRow.append(bindChip, bindHint);

      if (!slot || !def) {
        const emptyCard = document.createElement('div');
        emptyCard.className = 'move-slot-card is-empty';
        emptyCard.dataset.moveSlotIndex = String(slotDesc.index);
        emptyCard.setAttribute('aria-label', `${slotDesc.label}, vazio. Arraste um ataque para cá.`);
        const emptyLabel = document.createElement('span');
        emptyLabel.className = 'move-empty-text';
        emptyLabel.textContent = 'Vazio · Atribua um golpe desbloqueado abaixo';
        emptyCard.append(bindingRow, emptyLabel);
        activeGrid.append(emptyCard);
        continue;
      }

      const card = document.createElement('article');
      card.className = 'move-slot-card';
      card.dataset.moveSlotIndex = String(slotDesc.index);
      card.draggable = true;
      card.setAttribute('aria-label', `${def.name}, equipado em ${slotDesc.label}. Arraste para trocar a posição.`);
      const palette = getTypePalette(def.type);
      card.style.setProperty('--move-accent', palette.accent);

      const cardTop = document.createElement('div');
      cardTop.className = 'move-slot-top';
      const moveName = document.createElement('strong');
      moveName.textContent = def.name;
      const typeBadge = document.createElement('span');
      typeBadge.className = 'move-type-badge';
      typeBadge.style.background = palette.bg;
      typeBadge.style.borderColor = palette.accent;
      typeBadge.textContent = def.type.toUpperCase();
      cardTop.append(moveName, typeBadge);

      const metaRow = document.createElement('div');
      metaRow.className = 'move-slot-meta';
      const catTag = document.createElement('span');
      catTag.className = `move-cat-tag is-${def.category}`;
      catTag.textContent = `${categoryLabels[def.category]} · ${rangeLabels[def.category]}`;
      const powerTag = document.createElement('span');
      powerTag.textContent = `PODER ${def.power > 0 ? def.power : '—'}`;
      const accTag = document.createElement('span');
      accTag.textContent = `PREC. ${def.accuracy > 0 ? `${def.accuracy}%` : '—'}`;
      const cdTag = document.createElement('span');
      cdTag.className = 'move-pp-tag';
      cdTag.textContent = `Recarga: ${getMoveCooldown(def).toFixed(1)}s`;
      metaRow.append(catTag, powerTag, accTag, cdTag);

      const desc = document.createElement('p');
      desc.className = 'move-slot-desc';
      desc.textContent = def.description;

      card.append(bindingRow, cardTop, metaRow, desc);
      activeGrid.append(card);
    }
    // A lista completa de aprendizado abre como uma tela separada pelo botão abaixo.
    const learnsetPanel = document.createElement('section');
    learnsetPanel.className = 'moves-learnset-screen';
    learnsetPanel.hidden = true;
    const learnsetBack = document.createElement('button');
    learnsetBack.type = 'button';
    learnsetBack.className = 'moves-detail-back';
    learnsetBack.textContent = '← VOLTAR AOS ATAQUES';
    learnsetBack.addEventListener('click', () => { learnsetPanel.hidden = true; });
    const learnsetHeading = document.createElement('h3');
    learnsetHeading.className = 'moves-learnset-title';
    learnsetHeading.textContent = `APRENDER GOLPES · ${selected.species.name.toUpperCase()}`;
    learnsetPanel.append(learnsetBack, learnsetHeading);

    const currentMoves = document.createElement('section');
    currentMoves.className = 'moves-current-summary';
    const currentTitle = document.createElement('h3');
    currentTitle.textContent = 'ATAQUES EQUIPADOS AGORA';
    currentMoves.append(currentTitle);
    const currentGrid = document.createElement('div');
    currentGrid.className = 'moves-current-grid';
    for (const slotDesc of COMBAT_SLOTS) {
      const slot = moveState.equipped[slotDesc.index];
      const move = slot ? getMoveById(slot.moveId) : undefined;
      const card = document.createElement('article');
      card.className = `moves-current-card${move ? '' : ' is-empty'}`;
      const binding = document.createElement('span');
      binding.className = 'moves-current-binding';
      binding.textContent = slotDesc.label;
      const key = document.createElement('small');
      key.textContent = slotDesc.hint;
      const name = document.createElement('strong');
      name.textContent = move?.name ?? 'Vazio';
      card.append(binding, key, name);
      if (move) {
        const type = document.createElement('span');
        type.className = 'move-type-badge';
        const palette = getTypePalette(move.type);
        type.style.background = palette.bg;
        type.style.borderColor = palette.accent;
        type.textContent = formatPokemonTypePT(move.type).toUpperCase();
        card.append(type);
      }
      currentGrid.append(card);
    }
    currentMoves.append(currentGrid);
    learnsetPanel.append(currentMoves);

    const learnsetList = document.createElement('div');
    learnsetList.className = 'learnset-list';

    const equippedSlotByMoveId = new Map<string, number>();
    moveState.equipped.forEach((slot, idx) => {
      if (slot) equippedSlotByMoveId.set(slot.moveId, idx);
    });
    const unlockedIds = new Set(moveState.unlocked);

    for (const entry of learnset) {
      const def = getMoveById(entry.moveId);
      if (!def) continue;

      const assignedSlotIdx = equippedSlotByMoveId.get(def.id);
      const isEquipped = assignedSlotIdx !== undefined;
      const isUnlocked = unlockedIds.has(def.id) || entry.level <= selected.level;
      const palette = getTypePalette(def.type);

      const row = document.createElement('div');
      row.className = `learnset-row${!isUnlocked ? ' is-locked' : ''}${isEquipped ? ' is-equipped' : ''}`;

      const lvPill = document.createElement('span');
      lvPill.className = 'learnset-lv';
      lvPill.textContent = `Nv. ${String(entry.level).padStart(2, '0')}`;

      const mainCol = document.createElement('div');
      mainCol.className = 'learnset-main';

      const topLine = document.createElement('div');
      topLine.className = 'learnset-top-line';
      const mName = document.createElement('strong');
      mName.textContent = def.name;
      const tBadge = document.createElement('span');
      tBadge.className = 'move-type-badge';
      tBadge.style.background = palette.bg;
      tBadge.style.borderColor = palette.accent;
      tBadge.textContent = def.type.toUpperCase();
      const cTag = document.createElement('span');
      cTag.className = `move-cat-tag is-${def.category}`;
      cTag.textContent = `${categoryLabels[def.category]} · ${rangeLabels[def.category]}`;
      topLine.append(mName, tBadge, cTag);

      const statsLine = document.createElement('div');
      statsLine.className = 'learnset-stats-line';
      statsLine.textContent = `Poder: ${def.power > 0 ? def.power : '—'} · Precisão: ${def.accuracy > 0 ? `${def.accuracy}%` : '—'} · Recarga: ${getMoveCooldown(def).toFixed(1)}s`;

      const descLine = document.createElement('p');
      descLine.className = 'learnset-desc';
      descLine.textContent = def.description;

      mainCol.append(topLine, statsLine, descLine);

      const actionCol = document.createElement('div');
      actionCol.className = 'learnset-action';

      if (isUnlocked) {
        const slotBtnGroup = document.createElement('div');
        slotBtnGroup.className = 'learnset-slot-buttons';
        slotBtnGroup.setAttribute('role', 'group');
        slotBtnGroup.setAttribute('aria-label', `Atribuir ${def.name} a um botão`);

        for (const slotDesc of COMBAT_SLOTS) {
          const isHere = assignedSlotIdx === slotDesc.index;
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = `learnset-slot-btn${isHere ? ' is-assigned' : ''}`;
          btn.textContent = slotDesc.label;
          btn.title = isHere
            ? `${def.name} já está em ${slotDesc.label} (${slotDesc.hint})`
            : `Atribuir ${def.name} em ${slotDesc.label} (${slotDesc.hint})`;
          btn.setAttribute('aria-pressed', String(isHere));
          btn.addEventListener('click', () => {
            this.playButtonClick();
            assignMoveToSlot(selected, def.id, slotDesc.index);
            this.renderInventoryTab();
          });
          slotBtnGroup.append(btn);
        }
        actionCol.append(slotBtnGroup);
      } else {
        const lockedPill = document.createElement('span');
        lockedPill.className = 'move-status-pill is-locked';
        lockedPill.textContent = `BLOQUEADO · NV. ${String(entry.level).padStart(2, '0')}`;
        actionCol.append(lockedPill);
      }

      row.append(lvPill, mainCol, actionCol);
      learnsetList.append(row);
    }

    learnsetPanel.append(learnsetList);
    const manageMoves = document.createElement('button');
    manageMoves.type = 'button';
    manageMoves.className = 'moves-open-learnset';
    manageMoves.textContent = 'APRENDER / TROCAR ATAQUES';
    manageMoves.addEventListener('click', () => { learnsetPanel.hidden = false; });
    equippedPanel.append(manageMoves, activeGrid);
    movesLayout.append(equippedPanel, pokemonPanel);
    content.append(movesLayout);
    content.append(learnsetPanel);
  }

  private closeInventory() {
    this.resetMovementKeys();
    this.stopPlayer();
    this.navDexOverlay = undefined;
    this.inventoryScreen?.removeAttribute('data-navdex');
    this.inventoryOpen = false;
    if (this.inventoryScreen) this.inventoryScreen.hidden = true;
    if (this.returnToTitleAfterInventory) {
      this.returnToTitleAfterInventory = false;
      this.menuOpen = true;
      this.titleScreen?.classList.remove('is-hidden');
    }
  }

  private showGameQuickMenu() {
    const menu = document.getElementById('game-quick-menu-dock');
    if (!menu) return;
    menu.hidden = false;
    for (const screenId of ['pokegram-screen', 'pookpe-screen', 'pokeimoveis-screen', 'pokemart-screen']) {
      const screen = document.getElementById(screenId);
      if (screen) screen.hidden = true;
    }
    this.stopPokegramPolling();
  }

  private showHudActiveItem(itemName: string, staysActive = false) {
    const indicator = document.getElementById('hud-active-item');
    if (!indicator) return;
    if (this.activeHudItemTimeout !== undefined) {
      window.clearTimeout(this.activeHudItemTimeout);
      this.activeHudItemTimeout = undefined;
    }
    indicator.replaceChildren();
    indicator.dataset.itemName = itemName;
    indicator.setAttribute('aria-label', `Item em uso: ${itemName}`);
    const image = document.createElement('img');
    image.src = itemSpriteUrl(itemName);
    image.alt = itemName;
    image.onerror = () => { indicator.hidden = true; };
    indicator.append(image);
    indicator.hidden = false;
    if (!staysActive) {
      this.activeHudItemTimeout = window.setTimeout(() => {
        indicator.hidden = true;
        this.activeHudItemTimeout = undefined;
      }, 5000);
    }
  }

  private openBattle(speciesId?: number) {
    if (!this.hasStarter() || this.battleOpen) return;
    const species = WILD_BY_LOCATION[this.location] ?? [];
    if (!species.length) return;
    const available = species.filter((id) => id !== this.lastWildId && this.textures.exists(`pokemon-${id}`));
    const encounterId = speciesId && species.includes(speciesId) && this.textures.exists(`pokemon-${speciesId}`)
      ? speciesId
      : Phaser.Utils.Array.GetRandom(available.length ? available : species);
    this.lastWildId = encounterId;
    this.rememberPokemon(encounterId);
    const name = SPECIES[encounterId] ?? `Pokémon #${encounterId}`;
    // Encontros selvagens nos matinhos iniciais variam entre Level 5 e Level 15
    const level = Phaser.Math.Between(5, 15);

    void this.startBattleIntro({ type: 'WILD', speciesId: encounterId, speciesName: name, level });
  }

  private async startBattleIntro(encounter: PendingEncounter, skipEntrance = false, introFinished?: Promise<void>) {
    if (!this.hasStarter() || this.battleOpen) return;
    this.pvpUi?.close(true);
    pvpSocketService.setStatus('in_battle');
    this.battleOpen = true;
    this.pendingEncounter = encounter;
    this.pendingBattleIntro = encounter;
    this.lastEncounter = this.time.now;
    this.stopPlayer();
    document.getElementById('party-indicator')?.classList.add('is-hidden');
    if (this.input.keyboard) {
      this.input.keyboard.resetKeys();
      this.input.keyboard.enabled = false;
    }
    this.pauseActiveMusic();
    this.tweens.pauseAll();

    if (encounter.type === 'TRAINER' && encounter.trainerKey === 'kaien-lavaridge-gym') {
      const [ready] = await Promise.all([
        this.preparePendingBattle(true),
        playKaienIntro(this.trainer?.name ?? 'Treinador', this.account?.profileImage || undefined),
      ]);
      if (this.pendingBattleIntro !== encounter) return;
      this.pendingBattleIntro = null;
      if (ready) this.battleOverlay.reveal();
      return;
    }

    if (skipEntrance) {
      await Promise.all([this.preparePendingBattle(), introFinished]);
      if (this.pendingBattleIntro !== encounter) return;
      this.pendingBattleIntro = null;
      this.battleOverlay.reveal();
      return;
    }

    const opponent = encounter.type === 'WILD'
      ? {
          kind: 'WILD' as const,
          name: encounter.speciesName,
          spriteUrl: animatedPokemonSpriteUrl(encounter.speciesId),
          fallbackSpriteUrl: `/assets/pokemon/${encounter.speciesId}.png`,
        }
      : {
          kind: 'TRAINER' as const,
          name: encounter.trainerName,
          avatarUrl: await this.getTrainerPortraitUrl(encounter.trainerCharacter ?? 'youngster'),
          isGymLeader: encounter.trainerCharacter === 'yumi' || encounter.trainerCharacter === 'lee' || encounter.trainerCharacter === 'magnus',
          gymTheme: encounter.trainerCharacter === 'lee' ? 'grass' as const : encounter.trainerCharacter === 'magnus' ? 'metal' as const : 'dark' as const,
          tagLabel: encounter.trainerCharacter === 'yumi' || encounter.trainerCharacter === 'lee' || encounter.trainerCharacter === 'magnus' ? 'LÍDER DE GINÁSIO' : undefined,
        };
    if (this.pendingBattleIntro !== encounter) return;

    this.wildEncounterCancel = iniciarEncontro({
      kind: encounter.type === 'WILD' ? 'WILD' : 'TRAINER',
      opponent,
      player: {
        name: this.trainer?.name ?? 'Treinador',
        avatarUrl: this.account?.profileImage || PROFILE_AVATARS[0],
      },
      prepareBattle: () => this.preparePendingBattle(),
      finish: (ready) => {
        this.wildEncounterCancel = undefined;
        this.pendingBattleIntro = null;
        if (ready) this.battleOverlay.reveal();
      },
    });
  }

  private getTrainerPortraitUrl(characterId: string): Promise<string> {
    if (characterId === 'kaien') return Promise.resolve('/assets/characters/kaien.png');
    if (characterId === 'route110-guard') return Promise.resolve('/assets/characters/route110-guard.png');
    if (characterId === 'magnus') return Promise.resolve('/assets/characters/magnus-battle-sprite.png');
    if (characterId === 'lee') {
      return Promise.resolve('/assets/characters/lee-battle-entrance.png');
    }
    if (characterId === 'yumi') {
      if (this.textures.exists('yumi-vs-portrait')) {
        const src = this.textures.get('yumi-vs-portrait').getSourceImage() as HTMLImageElement;
        if (src.width > 0 && src.height > 0) {
          const canvas = document.createElement('canvas');
          canvas.width = src.width;
          canvas.height = src.height;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(src, 0, 0);
            const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const d = imgData.data;
            const visited = new Uint8Array(canvas.width * canvas.height);
            const isBlack = (idx: number) => {
              const p = idx * 4;
              return d[p] < 18 && d[p + 1] < 18 && d[p + 2] < 18;
            };
            const queue = new Int32Array(canvas.width * canvas.height);
            let head = 0, tail = 0;
            const enqueue = (x: number, y: number) => {
              const idx = y * canvas.width + x;
              if (visited[idx] || !isBlack(idx)) return;
              visited[idx] = 1;
              queue[tail++] = idx;
            };
            for (let x = 0; x < canvas.width; x++) { enqueue(x, 0); enqueue(x, canvas.height - 1); }
            for (let y = 0; y < canvas.height; y++) { enqueue(0, y); enqueue(canvas.width - 1, y); }
            while (head < tail) {
              const idx = queue[head++];
              d[idx * 4 + 3] = 0;
              const x = idx % canvas.width;
              const y = (idx / canvas.width) | 0;
              if (x > 0) enqueue(x - 1, y);
              if (x + 1 < canvas.width) enqueue(x + 1, y);
              if (y > 0) enqueue(x, y - 1);
              if (y + 1 < canvas.height) enqueue(x, y + 1);
            }
            ctx.putImageData(imgData, 0, 0);
            try {
              return Promise.resolve(canvas.toDataURL('image/png'));
            } catch {
              return Promise.resolve('/assets/characters/yumi-vs-portrait.jpg');
            }
          }
        }
      }
      return Promise.resolve('/assets/characters/yumi-vs-portrait.jpg');
    }
    const character = getCharacter(characterId);
    return new Promise((resolve) => {
      const draw = (image: HTMLImageElement, fallback = false) => {
        const canvas = document.createElement('canvas');
        try {
          drawCharacterPortrait(canvas, image, fallback ? getCharacter('brendan') : character);
          resolve(canvas.toDataURL('image/png'));
        } catch {
          resolve('/assets/brendan-walking-alpha.png');
        }
      };
      const image = new Image();
      image.onload = () => draw(image);
      image.onerror = () => {
        const fallback = new Image();
        fallback.onload = () => draw(fallback, true);
        fallback.onerror = () => resolve('/assets/brendan-walking-alpha.png');
        fallback.src = getCharacter('brendan').walkFile;
      };
      image.src = character.walkFile;
    });
  }

  private preparePendingBattle(hiddenUntilReveal = true): Promise<boolean> {
    if (!this.battleOpen || !this.pendingBattleIntro) return Promise.resolve(false);

    const encounter = this.pendingBattleIntro;
    const params = encounter.type === 'WILD'
      ? {
          opponentType: 'WILD' as const,
          opponentSpeciesId: encounter.speciesId,
          opponentName: encounter.speciesName,
          opponentLevel: encounter.level,
          location: this.isInGrass(this.gridX, this.gridY) ? 'wild-grass' : this.location,
          playerCharacterId: this.selectedCharacter,
        }
      : {
          opponentType: 'TRAINER' as const,
          trainerKey: encounter.trainerKey,
          trainerName: encounter.trainerName,
          location:
            encounter.trainerKey === 'dr-zero-slateport'
              ? 'route102'
              : encounter.trainerKey === 'yumi-petalburg-gym'
              ? 'petalburg-gym'
              : encounter.trainerKey === 'lee-rustboro-gym'
                ? 'rustboro-gym'
                : this.location,
          playerCharacterId: this.selectedCharacter,
        };

    return this.battleOverlay.open(params, (result) => {
      this.battleOpen = false;
      pvpSocketService.setStatus('idle');
      this.pendingBattleIntro = null;
      this.wildEncounterCancel?.cancelar();
      this.wildEncounterCancel = undefined;
      document.getElementById('party-indicator')?.classList.remove('is-hidden');
      this.pendingEncounter = null;
      this.lastEncounter = this.time.now;
      if (result.evolvedPokedexNumbers) {
        for (const dexNum of result.evolvedPokedexNumbers) {
          this.rememberPokemon(dexNum);
        }
      }
      if (result.capturedPokedexNumbers) {
        for (const dexNum of result.capturedPokedexNumbers) {
          this.rememberPokemon(dexNum);
        }
      }
      if (encounter.type === 'TRAINER' && encounter.trainerKey === 'route110-passage-guard' && result.status === 'PLAYER_WON') {
        try { localStorage.setItem(`pokeadventure:route110-guard:${this.account?.trainerId ?? 'guest'}`, 'true'); } catch { /* armazenamento indisponível */ }
        if (result.trainerReward) void this.refreshMoneyAfterTrainerBattle();
        this.speakRoute110GuardAfterVictory();
      } else if (encounter.type === 'TRAINER' && encounter.trainerKey === 'dr-zero-slateport' && result.status === 'PLAYER_WON') {
        try { localStorage.setItem(this.drZeroVictoryKey(), 'true'); } catch { /* armazenamento indisponível */ }
        this.removeSlateportGatekeeper();
        if (result.trainerReward) void this.refreshMoneyAfterTrainerBattle();
        this.showMessage('DR. ZERO', 'Impressionante... Você venceu. Pode prosseguir.');
      } else if (encounter.type === 'TRAINER' && encounter.trainerKey === 'kaien-lavaridge-gym' && result.status === 'PLAYER_WON') {
        this.earnedBadges.add('Ira');
        this.saveEarnedBadges();
        if (result.trainerReward) void this.refreshMoneyAfterTrainerBattle();
        if (result.trainerItemReward) void battleApi.getInventory().then(items => { this.inventoryItems = items; }).catch(() => undefined);
        this.showMessage('KAIEN · INSÍGNIA DA IRA', 'Parabéns, moleque! Você ganhou a Insígnia da Ira e suas recompensas!', { titleColor: '#ff7137' });
      } else if (encounter.type === 'TRAINER' && encounter.trainerKey === 'yumi-petalburg-gym' && result.status === 'PLAYER_WON') {
        const isFirstWin = !this.earnedBadges.has('Lua');
        this.earnedBadges.add('Lua');
        this.saveEarnedBadges();
        if (result.trainerReward) void this.refreshMoneyAfterTrainerBattle();
        if (isFirstWin) {
          this.showMessage(
            'INSÍGNIA DA LUA CONQUISTADA!',
            'Parabéns! Você venceu a Líder Yumi e recebeu a Insígnia da Lua! Ela já está no seu Trainer Card e o caminho a oeste para a Rota 104 foi liberado.',
            { titleColor: '#c084fc' }
          );
        }
      } else if (encounter.type === 'TRAINER' && encounter.trainerKey === 'lee-rustboro-gym' && result.status === 'PLAYER_WON') {
        const isFirstWin = !this.earnedBadges.has('Flora');
        this.earnedBadges.add('Flora');
        this.saveEarnedBadges();
        if (result.trainerReward) void this.refreshMoneyAfterTrainerBattle();
        if (result.trainerItemReward) {
          void battleApi.getInventory().then((items) => { this.inventoryItems = items; }).catch(() => undefined);
        }
        if (isFirstWin) {
          this.showMessage(
            'LÍDER LEE · INSÍGNIA FLORA',
            `Parabéns, garoto! Você me derrotou e conquistou a Insígnia Flora${result.trainerItemReward ? ' e a TM Bullet Seed' : ''}! Agora fale com o velho no heliponto ao oeste — ele vai levar você para a próxima cidade!`,
            { titleColor: '#7cc94d' }
          );
        } else if (result.trainerItemReward) {
          this.showMessage('RECOMPENSA DO GINÁSIO', 'Você recebeu a TM Bullet Seed e a recompensa em Pokédolares.');
        }
      } else if (encounter.type === 'TRAINER' && encounter.trainerKey === 'magnus-dewford-gym' && result.status === 'PLAYER_WON') {
        const isFirstWin = !this.earnedBadges.has('Engrenagem');
        this.earnedBadges.add('Engrenagem');
        this.saveEarnedBadges();
        if (result.trainerReward) void this.refreshMoneyAfterTrainerBattle();
        if (result.trainerItemReward) {
          void battleApi.getInventory().then((items) => { this.inventoryItems = items; }).catch(() => undefined);
        }
        const amount = result.trainerReward?.amount ?? 0;
        const amountText = new Intl.NumberFormat('pt-BR').format(amount);
        const prizeCopy = result.trainerReward && result.trainerItemReward
          ? `Você recebeu a TM Metal Claw e ₽ ${amountText}.`
          : result.trainerReward
            ? `Você recebeu ₽ ${amountText}.`
            : result.trainerItemReward
              ? 'Você recebeu a TM Metal Claw.'
              : '';
        this.showMessage(
          isFirstWin ? 'MAGNUS · INSÍGNIA DA ENGRENAGEM' : 'LÍDER MAGNUS',
          `${isFirstWin ? 'Parabéns, garoto! Você conquistou a Insígnia da Engrenagem! ' : 'Foi uma boa batalha, amigo! '}${prizeCopy} A insígnia está no seu Trainer Card. Para prosseguir, fale com o maquinista a leste da cidade.`,
          { titleColor: '#cbd1dc' },
        );
      } else if (result.trainerReward) {
        void this.refreshMoneyAfterTrainerBattle();
        const amount = new Intl.NumberFormat('pt-BR').format(result.trainerReward.amount);
        const rewardCopy = result.trainerReward.amount > 0
          ? `Você recebeu ₽ ${amount} por vencer o treinador.`
          : 'Seu saldo atingiu o limite e não foi possível adicionar Pokédolares.';
        this.showMessage('RECOMPENSA DO TREINADOR', `${rewardCopy} Você poderá desafiá-lo novamente em 1 minuto.`);
      }
      void this.refreshPartyIndicator();
      this.tweens.resumeAll();
      this.startBackgroundMusic();

      if (this.input.keyboard) {
        this.input.keyboard.enabled = true;
        this.input.keyboard.resetKeys();
      }
      // Restaura a câmera e a visibilidade do mapa após a batalha.
      window.requestAnimationFrame(() => {
        if (!this.inBuildingInterior) {
          for (const layer of this.mapLayers) layer.setVisible(layer !== this.collisionLayer);
          for (const art of this.mapArt) art.setVisible(true);
          for (const wild of this.wildPokemon) wild.container.setVisible(true);
          for (const trainer of this.trainers) trainer.container.setVisible(true);
          this.stationArt?.setVisible(true);
          this.labBeacon?.setVisible(true);
          this.cameras.main.resetFX();
          this.setOverworldCameraBounds();
          this.updateMapZoom();
    this.applyWorldTimeTint();
          if (this.location === 'route107') this.updateMapZoom();
          else {
            this.cameras.main.centerOn(this.player.x, this.player.y);
            this.cameras.main.startFollow(this.player, true, 0.12, 0.12);
          }
        }
      });
    }, {
      hiddenUntilReveal,
      onBattleStart: () => {
        this.startBattleMusic();
      },
      onBattleEnd: (status) => this.playBattleOutcomeMusic(status),
    });
  }

  private async startPvpBattle(payload: PvpBattleStartPayload) {
    if (this.battleOpen || this.battleOverlay.isOpen()) return;
    if (this.inventoryOpen) this.closeInventory();
    if (this.storageOpen) this.closePokemonStorage();
    if (this.houseChestOpen) this.closeHouseChest();
    if (this.houseBreedingOpen) this.closeHouseBreeding();
    this.pvpUi?.close(false);

    this.battleOpen = true;
    this.stopPlayer();
    document.getElementById('party-indicator')?.classList.add('is-hidden');
    if (this.input.keyboard) {
      this.input.keyboard.resetKeys();
      this.input.keyboard.enabled = false;
    }
    this.pauseActiveMusic();
    this.tweens.pauseAll();

    await this.battleOverlay.openPvp(
      payload,
      () => {
        this.battleOpen = false;
        document.getElementById('party-indicator')?.classList.remove('is-hidden');
        this.lastEncounter = this.time.now;
        pvpSocketService.setStatus('idle');
        this.tweens.resumeAll();
        this.startBackgroundMusic();

        if (this.input.keyboard) {
          this.input.keyboard.enabled = true;
          this.input.keyboard.resetKeys();
        }
        window.requestAnimationFrame(() => {
          if (!this.inBuildingInterior) {
            for (const layer of this.mapLayers) layer.setVisible(layer !== this.collisionLayer);
            for (const art of this.mapArt) art.setVisible(true);
              for (const wild of this.wildPokemon) wild.container.setVisible(true);
            for (const trainer of this.trainers) trainer.container.setVisible(true);
            this.stationArt?.setVisible(true);
            this.labBeacon?.setVisible(true);
            this.cameras.main.resetFX();
            this.setOverworldCameraBounds();
            this.updateMapZoom();
    this.applyWorldTimeTint();
            if (this.location === 'route107') this.updateMapZoom();
            else {
              this.cameras.main.centerOn(this.player.x, this.player.y);
              this.cameras.main.startFollow(this.player, true, 0.12, 0.12);
            }
          }
        });
      },
      {
        hiddenUntilReveal: false,
        onBattleStart: () => {
          this.startBattleMusic();
        },
        onBattleEnd: (status) => this.playBattleOutcomeMusic(status),
      }
    );
  }
}

new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game-viewport',
  width: VIEW_WIDTH,
  height: VIEW_HEIGHT,
  pixelArt: true,
  antialias: false,
  roundPixels: true,
  backgroundColor: '#3b8233',
  scale: { mode: Phaser.Scale.RESIZE, autoCenter: Phaser.Scale.CENTER_BOTH },
  scene: [RouteScene],
});
