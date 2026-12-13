import Phaser from 'phaser';
import { BattleArena } from './battle/engine/BattleArena';
import {
  authApi,
  battleApi,
  pookpeApi,
  pokegramApi,
  getAuthToken,
  type AccountProfile,
  type BankRecipient,
  type PokegramChallenge,
  type PokegramGroup,
  type PokegramInvite,
  type PokegramMember,
  type PokegramMessage,
  type PookpeKind,
  type PookpeListing,
} from './battle/battleApi';
import { getLearnsetForSpecies, getMoveById, getMoveCooldown, type MoveCategory as BattleMoveCategory } from './battle/movesData';
import {
  assignMoveToSlot,
  COMBAT_SLOTS,
  ensurePokemonMoves,
  MAX_ACTIVE_MOVES,
} from './battle/movesStore';
import { getCachedOrPrimaryDisplaySprite } from './battle/spriteStandard';
import { formatPokemonTypePT, getTypePalette } from './battle/typeEffectiveness';
import { iniciarEncontro } from './battle/wildEncounterIntro';
import type { BattleStatus, InventoryItem, PlayerPokemon } from './battle/types';
import {
  buildLabInterior,
  getLabInteractionTarget,
  isLabTileBlocked,
  LAB_EXIT_TILES,
  LAB_GRID,
  type LabInteriorHandles,
} from './labInterior';
import {
  buildPokecenterInterior,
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
import { stylizeHoennMap } from './overworldArt';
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
const MAP_FADE_MS = 180;
const LOADING_SCREEN_URL = '/anims/Poke%20Adventure%20%E2%80%93%20Tela%20de%20carregamento.html';
const BACKGROUND_MUSIC_URL = new URL('../sounds/Chill & Relaxing Pokémon Music Mix.mp3', import.meta.url).href;
const BATTLE_MUSIC_URL = new URL('../sounds/batlle.mp3', import.meta.url).href;
const WIN_MUSIC_URL = new URL('../sounds/winmusic.mp3', import.meta.url).href;
const DEFEAT_MUSIC_URL = new URL('../sounds/defeatmusic.mp3', import.meta.url).href;
const HEALING_MUSIC_URL = new URL('../sounds/pokemon-healing.mp3', import.meta.url).href;
const BUTTON_CLICK_URL = new URL('../sounds/menubuttomclick.mp3', import.meta.url).href;
const GRASS_INDEX = 95; // Phaser preserves Tiled's global tile ID (GID).
const PROFILE_AVATARS = Array.from({ length: 6 }, (_, index) =>
  `/assets/profile-avatars/avatar-${String(index + 1).padStart(2, '0')}.png`
);
const animatedPokemonSpriteUrl = (pokedexNumber: number) =>
  `https://archives.bulbagarden.net/wiki/Special:FilePath/Ani${String(pokedexNumber).padStart(3, '0')}MS.png`;
const staticPokemonSpriteUrl = (pokedexNumber: number) =>
  `/assets/pokemon/${pokedexNumber}.png`;
const staticPokemonSpriteFallbackUrl = (pokedexNumber: number) =>
  `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/${pokedexNumber}.png`;
const itemSpriteUrl = (name: string) => {
  const slug = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const machine = /^(tm|hm)-?\d/.exec(slug);
  if (machine) return `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/items/${machine[1]}-normal.png`;
  const aliases: Record<string, string> = {
    pocao: 'potion', 'super-pocao': 'super-potion', 'hiper-pocao': 'hyper-potion',
    pokebola: 'poke-ball', 'grande-bola': 'great-ball', 'ultra-bola': 'ultra-ball',
    'bola-mestre': 'master-ball', 'bola-premier': 'premier-ball',
    antidoto: 'antidote', despertar: 'awakening', 'cura-total': 'full-heal',
    reviver: 'revive', repelente: 'repel', 'super-repelente': 'super-repel',
    itemfinder: 'dowsing-machine', 'item-detector': 'dowsing-machine', detector: 'dowsing-machine',
  };
  return `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/items/${aliases[slug] ?? slug}.png`;
};
const tmHmKind = (item: InventoryItem): 'TM' | 'HM' | null => {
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
  description.textContent = item.description || (item.effect_value ? `Efeito: ${item.effect_value}` : 'Guardado na mochila');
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
// Compact Hoenn-style station placed above Route 103's existing eastbound trail.
const STATION = {
  location: 'route103', x: 63, y: 6, width: 7, height: 3,
  doorX: 66, doorFrontY: 9, trackY: 10, trackStartX: 55, trackEndX: 78,
  signX: 74, signY: 9, benchX: 59, benchY: 9,
};
const INTERIOR = { width: 10, height: 8 };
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
  lilycove: { file: 'lilycove-city', title: 'Lilycove City' },
  mossdeep: { file: 'mossdeep-city', title: 'Mossdeep City' },
  ...Object.fromEntries(Array.from({ length: 34 }, (_, index) => {
    const number = index + 101;
    const id = `route${number}`;
    return [id, { file: `hoenn-route-${number}`, title: `Rota ${number}` }];
  })),
};

type LocationId = keyof typeof LOCATIONS & string;
type InventoryTab = 'profile' | 'team' | 'bag' | 'dex' | 'tmhm' | 'map' | 'settings';
type Side = 'north' | 'south' | 'east' | 'west';
type Exit = { location: LocationId; entry: Side };
const EXITS: Record<string, Partial<Record<Side, Exit>>> = {};
// These existing connections cross a Tiled edge with no opening in the collision layer.
const LEGACY_BORDER_EXITS: Partial<Record<LocationId, readonly Side[]>> = {
  petalburg: ['north'], route116: ['east'], pacifidlog: ['south'], route112: ['north', 'south'],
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
connect('oldale', 'north', 'route103', 'south');
connect('oldale', 'west', 'route102', 'east');
connect('route102', 'west', 'petalburg', 'east');
connect('petalburg', 'north', 'route104', 'south');
connect('route104', 'north', 'rustboro', 'south');
connect('rustboro', 'east', 'route116', 'west');
connect('route116', 'east', 'verdanturf', 'west');
connect('verdanturf', 'east', 'route117', 'west');
connect('route117', 'east', 'mauville', 'west');
connect('mauville', 'north', 'route111', 'south');
connect('mauville', 'south', 'route110', 'north');
connect('route110', 'south', 'slateport', 'north');
connect('route110', 'west', 'route103', 'east');
connect('slateport', 'south', 'route109', 'north');
connect('mauville', 'east', 'route118', 'west');
connect('route118', 'east', 'route119', 'west');
connect('route119', 'north', 'fortree', 'south');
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
connect('route112', 'north', 'lavaridge', 'south');
connect('route112', 'west', 'route114', 'east');
connect('route111', 'north', 'route112', 'south');
connect('route112', 'east', 'route113', 'west');
connect('route113', 'east', 'fallarbor', 'south');
connect('route105', 'east', 'route106', 'west');
connect('route106', 'east', 'dewford', 'west');
connect('dewford', 'east', 'route107', 'west');
connect('route107', 'east', 'route108', 'west');
connect('route108', 'east', 'route109', 'west');

const SPECIES: Record<number, string> = {
  72: 'Tentacool', 183: 'Marill', 261: 'Poochyena', 263: 'Zigzagoon', 264: 'Linoone',
  265: 'Wurmple', 270: 'Lotad', 273: 'Seedot', 276: 'Taillow', 278: 'Wingull',
  280: 'Ralts', 283: 'Surskit', 285: 'Shroomish', 290: 'Nincada', 293: 'Whismur',
  296: 'Makuhita', 300: 'Skitty', 320: 'Wailmer', 322: 'Numel', 324: 'Torkoal',
  327: 'Spinda', 328: 'Trapinch', 331: 'Cacnea', 333: 'Swablu', 335: 'Zangoose',
  336: 'Seviper', 339: 'Barboach', 341: 'Corphish', 349: 'Feebas', 352: 'Kecleon',
  353: 'Shuppet', 355: 'Duskull', 359: 'Absol', 363: 'Spheal', 369: 'Relicanth', 370: 'Luvdisc', 279: 'Pelipper',
};

const WILD_BY_LOCATION: Record<string, number[]> = {
  route101: [261, 263, 265], route102: [263, 265, 273, 280], route103: [278, 279, 263],
  route104: [276, 278, 270, 261], route105: [72, 278, 320], route106: [296, 278, 72],
  route107: [278, 72, 320], route108: [278, 72, 320], route109: [278, 320, 183],
  route110: [276, 278, 283, 300], route111: [328, 322, 335, 276], route112: [322, 324, 261],
  route113: [327, 276, 278], route114: [285, 331, 336, 335], route115: [276, 280, 335],
  route116: [290, 293, 276], route117: [263, 265, 270, 273], route118: [278, 339, 349],
  route119: [278, 333, 352, 264], route120: [285, 280, 359, 335], route121: [278, 263, 261],
  route122: [353, 355, 278], route123: [335, 336, 331], route124: [72, 278, 370],
  route125: [278, 72, 363], route126: [278, 339, 369], route127: [278, 72, 370],
  route128: [278, 72, 320], route129: [278, 72, 320], route130: [278, 72, 320],
  route131: [278, 72, 370], route132: [278, 72, 370], route133: [278, 72, 370],
  route134: [278, 72, 370],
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

type PendingEncounter =
  | { type: 'WILD'; speciesId: number; speciesName: string; level: number }
  | { type: 'TRAINER'; trainerName: string; trainerCharacter?: string };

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
};

class RouteScene extends Phaser.Scene {
  private battleOverlay!: BattleArena;
  private player!: Phaser.GameObjects.Container;
  private playerSprite!: Phaser.GameObjects.Sprite;
  private gridX = 10;
  private gridY = 11;
  private facingFrame = 0;
  private location: LocationId = 'littleroot';
  private mapWidth = 20;
  private mapHeight = 20;
  private cursors!: Phaser.Types.Input.Keyboard.CursorKeys;
  private keys!: Record<string, Phaser.Input.Keyboard.Key>;
  private runningToggle = false;
  private moving = false;
  private changingMap = false;
  private waitForMovementRelease = false;
  private gameStarted = false;
  private menuOpen = true;
  private pokecellOpen = false;
  private pokebankRecipients: BankRecipient[] = [];
  private pokebankSelectedRecipient: BankRecipient | null = null;
  private pokebankTransferBusy = false;
  private pokegramTab: 'global' | 'groups' | 'inbox' = 'global';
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
  private pookpePage: 'browse' | 'sell' | 'mine' = 'browse';
  private pookpeKindFilter: PookpeKind | 'ALL' = 'ALL';
  private pookpeListings: PookpeListing[] = [];
  private pookpeMine: PookpeListing[] = [];
  private pookpeStoredPokemon: PlayerPokemon[] = [];
  private pookpeLoading = false;
  private pookpeActionBusy = false;
  private inBuildingInterior = false;
  private currentInteriorTitle = '';
  private interiorOrigin = { x: 0, y: 0 };
  private inventoryOpen = false;
  private inventoryOpenedFromPokecell = false;
  private storageOpen = false;
  private storageTeam: PlayerPokemon[] = [];
  private storedPokemon: PlayerPokemon[] = [];
  private storageBoxNumber = 1;
  private selectedStoragePokemon: { pokemon: PlayerPokemon; source: 'team' | 'box' } | null = null;
  private storageBusy = false;
  private storageDrag: { id: number; source: 'team' | 'box'; pointerId: number; x: number; y: number; active: boolean } | null = null;
  private suppressStorageClick = false;
  private inventoryTab: InventoryTab = 'profile';
  private teamSubTab: 'summary' | 'moves' = 'summary';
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
  private pokecenterHealing = false;
  private labBeacon?: Phaser.GameObjects.Container;
  private lastNoStarterNotice = 0;
  private openingScreen?: HTMLElement;
  private loadingScreen?: HTMLElement;
  private loadingFrame?: HTMLIFrameElement;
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
  private savedOverworldPosition?: { x: number; y: number; width: number; height: number };
  private frontierInterior?: Phaser.GameObjects.Container;
  private stationArt?: Phaser.GameObjects.Container;
  private mapArt: Phaser.GameObjects.Image[] = [];
  private battleOpen = false;
  private pendingEncounter: PendingEncounter | null = null;
  private pendingBattleIntro: PendingEncounter | null = null;
  private wildEncounterCancel?: { cancelar: () => void };
  private messageBox?: Phaser.GameObjects.Container;
  private lastEncounter = 0;
  private lastWildId?: number;
  private mapLayers: Phaser.Tilemaps.TilemapLayer[] = [];
  private mapLayersByGroup: Record<string, Phaser.Tilemaps.TilemapLayer[]> = {};
  private collisionLayer!: Phaser.Tilemaps.TilemapLayer;
  private grassLayer?: Phaser.Tilemaps.TilemapLayer;
  private tallGrassTiles = new Set<string>();
  private wildPokemon: Roamer[] = [];
  private trainers: ActiveTrainer[] = [];
  private visitedLocations = new Set<LocationId>(['littleroot']);
  private locationLabel!: Phaser.GameObjects.Text;
  private runStateLabel!: Phaser.GameObjects.Text;

  constructor() { super('route'); }

  preload() {
    this.load.image('hoenn-overworld', '/assets/gracidea/tileset.png');
    this.load.image('nurse-joy-source', '/assets/characters/nurse-joy-sheet.png');
    for (const [id, location] of Object.entries(LOCATIONS)) {
      this.load.tilemapTiledJSON(`map-${id}`, `/assets/gracidea/hoenn/${location.file}.json`);
    }
    for (const id of Object.keys(SPECIES).map(Number)) {
      this.load.image(`pokemon-${id}`, `/assets/pokemon/${id}.png`);
      this.load.spritesheet(`pokemon-walk-${id}`, `/assets/pokemon/animated/${id}.png`, { frameWidth: 96, frameHeight: 96 });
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
    this.battleOverlay = new BattleArena('battle-root');
    this.cameras.main.setBackgroundColor('#3b8233');
    this.scale.on('resize', () => this.updateMapZoom());
    this.prepareCharacterSheets();
    this.createPlayerAnimations();
    this.createPokemonAnimations();
    this.createLocationMap('littleroot');
    this.locationLabel = this.add.text(18, 104, '', {
      fontFamily: 'monospace', fontSize: '12px', color: '#f3f3d8',
      backgroundColor: '#172724', padding: { x: 8, y: 6 },
    }).setDepth(20).setScrollFactor(0);
    this.updateLocationLabel();
    this.runStateLabel = this.add.text(VIEW_WIDTH - 18, 18, 'CORRIDA OFF', {
      fontFamily: 'monospace', fontSize: '12px', color: '#f3f3d8',
      backgroundColor: '#172724', padding: { x: 8, y: 5 },
    }).setOrigin(1, 0).setDepth(20).setScrollFactor(0).setVisible(false);
    this.positionHudLabels();
    this.createPlayer(13 * TILE + TILE / 2, 18 * TILE + TILE / 2);
    this.setupTitleMenu();

    if (this.input.keyboard) {
      this.cursors = this.input.keyboard.createCursorKeys();
      // Do not capture typing keys from the trainer profile form.
      this.keys = this.input.keyboard.addKeys('W,A,S,D,SPACE', false) as Record<string, Phaser.Input.Keyboard.Key>;
      this.input.keyboard.on('keyup', () => {
        if (this.waitForMovementRelease && !this.isMovementKeyDown()) this.waitForMovementRelease = false;
      });
      this.input.keyboard.on('keydown-SHIFT', (event: KeyboardEvent) => {
        if (document.querySelector('.bag-discard-overlay') || this.changingMap || event.repeat || this.battleOpen || this.battleOverlay.isOpen() || this.isTextEntry(event.target)) return;
        this.runningToggle = !this.runningToggle;
        this.runStateLabel.setText(`CORRIDA ${this.runningToggle ? 'ON' : 'OFF'}`);
      });
      this.input.keyboard.on('keydown-SPACE', (event: KeyboardEvent) => {
        if (!document.querySelector('.bag-discard-overlay') && !this.isTextEntry(event.target)) this.interact();
      });
      for (const key of ['LEFT', 'RIGHT', 'A', 'D']) this.input.keyboard.on(`keydown-${key}`, (event: KeyboardEvent) => {
        if (!this.healConfirmBox || this.isTextEntry(event.target)) return;
        this.healConfirmChoice = key === 'LEFT' || key === 'A' ? 'YES' : 'NO';
        this.updateHealConfirmVisual();
      });
      this.input.keyboard.on('keydown-ENTER', (event: KeyboardEvent) => {
        if (!this.healConfirmBox || this.isTextEntry(event.target)) return;
        this.resolveHealConfirmChoice();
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
        if (this.storageOpen) { this.closePokemonStorage(); return; }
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
    this.cameras.main.startFollow(this.player, true, 0.12, 0.12);
    this.refreshWildPokemon();
    this.spawnTrainers();
  }

  private titleScreen?: HTMLElement;
  private startButton?: HTMLButtonElement;

  private setupTitleMenu() {
    this.titleScreen = document.getElementById('title-screen') ?? undefined;
    this.openingScreen = document.getElementById('opening-screen') ?? undefined;
    this.loadingScreen = document.getElementById('loading-screen') ?? undefined;
    this.loadingFrame = document.getElementById('loading-frame') as HTMLIFrameElement | null ?? undefined;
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
          if (status) status.textContent = 'Verificando sua sessão...';
        }
      }
      if (event.source === this.loadingFrame?.contentWindow && event.data?.type === 'pokeadventure:loaded') {
        this.finishLoading();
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
    this.partyGrid = document.getElementById('party-grid') ?? undefined;
    this.partyGrid?.addEventListener('click', (event) => {
      const slot = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-party-pokemon-id]');
      const pokemonId = Number(slot?.dataset.partyPokemonId);
      if (Number.isInteger(pokemonId) && pokemonId > 0) void this.setPartyPokemonActive(pokemonId);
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
      if (this.changingMap || this.menuOpen || this.inventoryOpen || this.battleOpen || this.starterModalOpen) return;
      this.resetMovementKeys();
      this.stopPlayer();
      this.openAccountScreen('game');
    });
    document.getElementById('auth-form')?.addEventListener('submit', (event) => void this.submitAuth(event));
    document.querySelectorAll<HTMLButtonElement>('[data-auth-mode]').forEach((button) => {
      button.addEventListener('click', () => this.setAuthMode(button.dataset.authMode === 'register'));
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
    const pokecell = document.getElementById('pokecell');
    const pokecellLauncher = document.getElementById('pokecell-launcher');
    const pokecellClose = document.getElementById('pokecell-close');
    const pokecellDevice = document.getElementById('pokecell-device');
    const pokecellHome = pokecellDevice?.querySelector<HTMLElement>('.game-quick-menu');
    const pokebankScreen = document.getElementById('pokebank-screen');
    const pokebankResults = document.getElementById('pokebank-player-results');
    const pokegramScreen = document.getElementById('pokegram-screen');
    const pokegramContent = document.getElementById('pokegram-content');
    const pookpeScreen = document.getElementById('pookpe-screen');
    const pookpeContent = document.getElementById('pookpe-content');
    const showPookpe = (open: boolean) => {
      if (!pokecellHome || !pokebankScreen || !pokegramScreen || !pookpeScreen) return;
      this.stopPokegramPolling();
      pokecellHome.hidden = open;
      pokebankScreen.hidden = true;
      pokegramScreen.hidden = true;
      pookpeScreen.hidden = !open;
      if (!open) return;
      this.pookpePage = 'browse';
      this.pookpeKindFilter = 'ALL';
      this.renderPookpe();
      void this.refreshPookpe(true);
    };
    const showPokegram = (open: boolean) => {
      if (!pokecellHome || !pokebankScreen || !pokegramScreen || !pookpeScreen) return;
      pokecellHome.hidden = open;
      pokebankScreen.hidden = true;
      pokegramScreen.hidden = !open;
      pookpeScreen.hidden = true;
      if (!open) {
        this.stopPokegramPolling();
        return;
      }
      this.pokegramTab = 'global';
      this.pokegramInviteResults = [];
      this.renderPokegram();
      void this.refreshPokegram(true);
      this.stopPokegramPolling();
      this.pokegramPollTimer = window.setInterval(() => void this.refreshPokegram(false), 4500);
    };
    const showPokebank = (open: boolean) => {
      if (!pokecellHome || !pokebankScreen || !pokegramScreen || !pookpeScreen) return;
      this.stopPokegramPolling();
      pokecellHome.hidden = open;
      pokebankScreen.hidden = !open;
      pokegramScreen.hidden = true;
      pookpeScreen.hidden = true;
      if (!open) return;
      this.pokebankSelectedRecipient = null;
      this.pokebankRecipients = [];
      pokebankResults?.replaceChildren();
      const selected = document.getElementById('pokebank-selected-recipient');
      if (selected) selected.hidden = true;
      const send = document.getElementById('pokebank-send') as HTMLButtonElement | null;
      if (send) send.disabled = true;
      const query = document.getElementById('pokebank-player-query') as HTMLInputElement | null;
      const amount = document.getElementById('pokebank-transfer-amount') as HTMLInputElement | null;
      if (query) query.value = '';
      if (amount) amount.value = '';
      this.setPokebankStatus(this.account ? '' : 'Entre na sua conta para buscar jogadores e transferir dinheiro.');
      this.updatePokebankBalance();
      this.setPokebankTransferControls();
      if (this.account) void this.refreshPokebankAccount();
      query?.focus();
    };
    const togglePokecell = (open: boolean) => {
      if (!pokecell || !pokecellLauncher || !pokecellDevice) return;
      this.pokecellOpen = open;
      pokecellDevice.hidden = !open;
      if (open) showPookpe(false);
      if (open) showPokebank(false);
      if (open) showPokegram(false);
      else this.stopPokegramPolling();
      pokecellLauncher.setAttribute('aria-expanded', String(open));
      pokecell.classList.toggle('is-open', open);
      if (open) pokecellClose?.focus();
      else pokecellLauncher.focus();
    };
    pokecellLauncher?.addEventListener('click', () => togglePokecell(!this.pokecellOpen));
    pokecellClose?.addEventListener('click', () => togglePokecell(false));
    pokecell?.querySelector<HTMLButtonElement>('[data-pokebank-open]')?.addEventListener('click', (event) => {
      event.stopPropagation();
      showPokebank(true);
    });
    pokecell?.querySelector<HTMLButtonElement>('[data-pokegram-open]')?.addEventListener('click', (event) => {
      event.stopPropagation();
      showPokegram(true);
    });
    pokecell?.querySelector<HTMLButtonElement>('[data-pookpe-open]')?.addEventListener('click', (event) => {
      event.stopPropagation();
      showPookpe(true);
    });
    document.getElementById('pokebank-back')?.addEventListener('click', () => showPokebank(false));
    document.getElementById('pokebank-search-form')?.addEventListener('submit', (event) => {
      event.preventDefault();
      void this.searchPokebankPlayers();
    });
    pokebankResults?.addEventListener('click', (event) => {
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-trainer-id]');
      const trainerId = Number(button?.dataset.trainerId);
      const player = this.pokebankRecipients.find((candidate) => candidate.trainerId === trainerId);
      if (!button || !player) return;
      this.pokebankSelectedRecipient = player;
      this.renderPokebankRecipients();
      const selected = document.getElementById('pokebank-selected-recipient');
      const name = document.getElementById('pokebank-selected-name');
      if (selected) selected.hidden = false;
      if (name) name.textContent = `${player.trainerName} · #${String(player.trainerId).slice(-5)}`;
      this.setPokebankTransferControls();
      this.setPokebankStatus('');
    });
    document.getElementById('pokebank-transfer-form')?.addEventListener('submit', (event) => {
      event.preventDefault();
      void this.sendPokebankTransfer();
    });
    document.getElementById('pokegram-back')?.addEventListener('click', () => showPokegram(false));
    document.querySelectorAll<HTMLButtonElement>('[data-pokegram-tab]').forEach((button) => {
      button.addEventListener('click', () => {
        const tab = button.dataset.pokegramTab;
        if (tab !== 'global' && tab !== 'groups' && tab !== 'inbox') return;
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
    document.getElementById('pookpe-back')?.addEventListener('click', () => showPookpe(false));
    document.querySelectorAll<HTMLButtonElement>('[data-pookpe-page]').forEach((button) => {
      button.addEventListener('click', () => {
        const page = button.dataset.pookpePage;
        if (page !== 'browse' && page !== 'sell' && page !== 'mine') return;
        this.pookpePage = page;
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
        this.pookpeKindFilter = filter === 'ALL' || filter === 'ITEM' || filter === 'TM' || filter === 'HM' || filter === 'POKEMON' ? filter : 'ALL';
        void this.refreshPookpe(true);
      }
      if (target.matches('[data-pookpe-asset]')) this.updatePookpeQuantityControl(target as HTMLSelectElement);
    });
    pookpeContent?.addEventListener('click', (event) => {
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-pookpe-action]');
      if (!button) return;
      void this.handlePookpeAction(button);
    });
    pokecell?.querySelector('.game-quick-menu')?.addEventListener('click', (event) => {
      if ((event.target as HTMLElement).closest('button')) togglePokecell(false);
    });
    const pokecellShortcut = (event: KeyboardEvent) => {
      if (event.code !== 'Tab' || event.shiftKey || event.repeat || this.isTextEntry(event.target)) return;
      if (!this.gameStarted || this.menuOpen || this.changingMap || this.inventoryOpen || this.battleOpen
        || this.battleOverlay.isOpen() || this.messageBox || this.starterModalOpen || this.healConfirmBox
        || this.pokecenterHealing || document.getElementById('account-screen')?.hidden === false) return;
      event.preventDefault();
      togglePokecell(!this.pokecellOpen);
    };
    document.addEventListener('keydown', pokecellShortcut);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      document.removeEventListener('keydown', pokecellShortcut);
      togglePokecell(false);
    });
    document.querySelectorAll<HTMLButtonElement>('[data-fullscreen-toggle]').forEach((button) => {
      button.addEventListener('click', () => void this.toggleFullscreen());
    });
    this.syncFullscreenControls();
    document.querySelectorAll<HTMLButtonElement>('[data-hud-tab]').forEach((button) => {
      button.addEventListener('click', () => {
        const tab = button.dataset.hudTab as InventoryTab | undefined;
        if (!tab) return;
        this.inventoryTab = tab;
        if (tab !== 'team') this.teamSubTab = 'summary';
        this.openInventory(true);
      });
    });
    document.getElementById('game-menu-button')?.addEventListener('click', () => {
      if (this.changingMap) return;
      togglePokecell(false);
      this.menuOpen = true;
      this.titleScreen?.classList.remove('is-hidden');
      this.setStartButtonLabel('VOLTAR AO JOGO');
    });
    document.getElementById('inventory-close')?.addEventListener('click', () => this.closeInventory());
    document.getElementById('inventory-pokecell-back')?.addEventListener('click', () => this.closeInventory());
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
      await this.refreshPartyIndicator();
      const status = document.getElementById('auth-status');
      if (status) status.textContent = '';
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Não foi possível validar sua sessão.';
      if (message.includes('(401)')) authApi.clearSession();
      const status = document.getElementById('auth-status');
      if (status) status.textContent = message.includes('(401)') ? 'Sua sessão expirou. Entre novamente.' : message;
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
    this.cameras.main.startFollow(this.player, true, 0.12, 0.12);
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

  private async submitAuth(event: Event) {
    event.preventDefault();
    const emailInput = document.getElementById('auth-email') as HTMLInputElement | null;
    const passwordInput = document.getElementById('auth-password') as HTMLInputElement | null;
    const button = document.getElementById('auth-submit') as HTMLButtonElement | null;
    const status = document.getElementById('auth-status');
    const email = emailInput?.value.trim().toLowerCase() ?? '';
    const password = passwordInput?.value ?? '';
    if (!email || !password) return;
    if (button) button.disabled = true;
    if (status) status.textContent = this.authRegisterMode ? 'Criando sua conta...' : 'Entrando...';
    try {
      const result = this.authRegisterMode
        ? await authApi.register(email, password)
        : await authApi.login(email, password);
      this.applyAccount(result.account);
      this.restoreWorldState(result.account.worldState);
      await this.refreshPartyIndicator();
      if (passwordInput) passwordInput.value = '';
      const authScreen = document.getElementById('auth-screen');
      if (authScreen) authScreen.hidden = true;
      this.showAccountLanding();
      if (status) status.textContent = '';
    } catch (err) {
      if (status) status.textContent = err instanceof Error ? err.message : 'Não foi possível acessar sua conta.';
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
    const status = document.getElementById('auth-status');
    if (title) title.textContent = register ? 'Crie sua conta' : 'Entre na sua conta';
    if (submit) submit.textContent = register ? 'CRIAR CONTA' : 'ENTRAR';
    if (password) password.autocomplete = register ? 'new-password' : 'current-password';
    if (hint) hint.hidden = !register;
    document.querySelectorAll<HTMLButtonElement>('[data-auth-mode]').forEach((button) => {
      const active = button.dataset.authMode === (register ? 'register' : 'login');
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    });
    if (status) status.textContent = '';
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
    if (location) location.textContent = LOCATIONS[this.location]?.title ?? 'Russas';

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
    this.money = STARTING_MONEY;
    this.updateAccountControls();
    this.updateTrainerDisplays();
    this.loadMoney();
    const accountScreen = document.getElementById('account-screen');
    if (accountScreen) accountScreen.hidden = true;
    this.titleScreen?.classList.add('is-hidden');
    const authScreen = document.getElementById('auth-screen');
    const status = document.getElementById('auth-status');
    if (authScreen) authScreen.hidden = false;
    if (status) status.textContent = 'Você saiu da conta. Entre para carregar sua aventura.';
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
      button.title = label;
      const text = button.querySelector<HTMLElement>('.fullscreen-label');
      if (text) text.textContent = 'PokeScreen';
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
    this.healingMusic.loop = true;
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
    for (const [name, track] of [
      ['background', this.bgMusic], ['battle', this.battleMusic], ['victory', this.winMusic], ['defeat', this.defeatMusic], ['healing', this.healingMusic],
    ] as const) {
      track.addEventListener('error', () => console.error(`[Audio] Falha ao carregar a faixa ${name}:`, track.error));
    }
    this.buttonClickSound = new Audio(BUTTON_CLICK_URL);
    this.buttonClickSound.volume = 0.45;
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

  private startHealingMusic() {
    this.pauseActiveMusic();
    if (this.healingMusic) {
      this.healingMusic.currentTime = 0;
      this.playMusic(this.healingMusic);
    }
  }

  private stopHealingMusic() {
    if (!this.healingMusic) return;
    this.healingMusic.pause();
    this.healingMusic.currentTime = 0;
    this.healingMusic.loop = true;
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
    if (!this.buttonClickSound) return;
    this.buttonClickSound.currentTime = 0;
    void this.buttonClickSound.play().catch(() => { /* Mantém a interface utilizável se o áudio falhar. */ });
  }

  private playButtonHover() {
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
    try { localStorage.setItem('pokeadventure:music-muted', String(this.musicMuted)); } catch { /* preferência temporária */ }
    if (this.musicMuted) this.activeMusic?.pause();
    else if (this.gameStarted) this.playMusic(this.activeMusic ?? this.bgMusic);
    this.renderInventoryTab();
  }

  private beginGame() {
    if (!this.loadingScreen || !this.loadingFrame) { this.finishLoading(); return; }
    this.loadingScreen.hidden = false;
    this.loadingFrame.src = `${LOADING_SCREEN_URL}?session=${Date.now()}`;
  }

  private finishLoading() {
    if (this.loadingScreen) this.loadingScreen.hidden = true;
    this.gameStarted = true;
    const gameHud = document.getElementById('game-hud');
    if (gameHud) gameHud.hidden = false;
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

      const sprite = document.createElement('img');
      sprite.className = 'party-sprite';
      sprite.src = pokemon.species.sprite_icon_url || pokemon.species.sprite_front_url;
      sprite.alt = pokemon.nickname;
      sprite.onerror = () => sprite.remove();
      slot.append(sprite);

      const maxHp = Math.max(1, pokemon.max_hp);
      const hpPercent = Math.round(Math.max(0, Math.min(maxHp, pokemon.current_hp)) / maxHp * 100);
      const hpTrack = document.createElement('span');
      hpTrack.className = `party-hp-track${hpPercent <= 20 ? ' is-low' : hpPercent <= 50 ? ' is-mid' : ''}`;
      hpTrack.setAttribute('aria-hidden', 'true');
      const hpFill = document.createElement('span');
      hpFill.style.width = `${hpPercent}%`;
      hpTrack.append(hpFill);
      slot.append(hpTrack);

      this.partyGrid.append(slot);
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
    this.grassLayer = undefined;
    this.tallGrassTiles.clear();
    this.clearWildPokemon();
    this.clearTrainers();
    this.location = locationId;
    this.visitedLocations.add(locationId);

    const tilemap = this.make.tilemap({ key: `map-${locationId}` });
    const tileset = tilemap.addTilesetImage('overworld', 'hoenn-overworld', SOURCE_TILE, SOURCE_TILE, 2, 2);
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
      layer.setScale(MAP_SCALE).setDepth(layerDepths[layerGroup] + offset);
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
    if (locationId === 'oldale') this.replaceOldaleRightMartWithHouse();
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
        extraDirtRects: locationId === 'oldale'
          ? [{ x: 8, y: this.mapHeight - 2, w: 3, h: 2 }]
          : undefined,
      });
      this.mapArt = art;
      this.tallGrassTiles = tallGrassCells;
    }
    if (locationId === 'littleroot') this.createLabBeacon();
    this.setOverworldCameraBounds();
    this.updateMapZoom();
    this.updateLocationLabel();
  }

  private setOverworldCameraBounds() {
    this.cameras.main.setBounds(0, 0, this.mapWidth * TILE, this.mapHeight * TILE);
  }

  private updateMapZoom() {
    if (this.inBuildingInterior || !this.mapWidth || !this.scale.width) return;
    const camera = this.cameras.main;
    const mapFit = Math.max(camera.width / (this.mapWidth * TILE), camera.height / (this.mapHeight * TILE));
    camera.setZoom(Math.max(0.6, mapFit, camera.width / VIEW_WIDTH * OVERWORLD_CAMERA_DISTANCE));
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
      const p = point(18, this.scale.width <= 600 ? 74 : 104);
      this.locationLabel.setPosition(p.x, p.y);
    }
    if (this.runStateLabel) {
      const p = point(this.scale.width - 18, 18);
      this.runStateLabel.setPosition(p.x, p.y);
    }
  }

  private loadMoney() {
    const label = document.getElementById('money-value');
    if (label) label.textContent = new Intl.NumberFormat('pt-BR').format(this.money);
  }

  private updatePokebankBalance() {
    const balance = document.getElementById('pokebank-balance-value');
    if (balance) balance.textContent = new Intl.NumberFormat('pt-BR').format(this.money);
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
      const overview = await pokegramApi.overview();
      const before = JSON.stringify([this.pokegramGroups, this.pokegramInvites, this.pokegramChallenges]);
      this.pokegramGroups = overview.groups;
      this.pokegramInvites = overview.invites;
      this.pokegramChallenges = overview.challenges;
      if (this.pokegramSelectedGroupId && !this.pokegramGroups.some((group) => group.id === this.pokegramSelectedGroupId)) {
        this.pokegramSelectedGroupId = null;
        this.pokegramMembers = [];
      }
      const changed = before !== JSON.stringify([this.pokegramGroups, this.pokegramInvites, this.pokegramChallenges]);
      if (forceRender || changed) this.renderPokegram();
      if (this.pokegramTab === 'groups' && this.pokegramSelectedGroupId) {
        const { members } = await pokegramApi.members(this.pokegramSelectedGroupId);
        const oldMembers = JSON.stringify(this.pokegramMembers.map((member) => member.trainerId));
        this.pokegramMembers = members;
        if (oldMembers !== JSON.stringify(members.map((member) => member.trainerId))) this.renderPokegram();
      }
      await this.refreshPokegramMessages();
      if (forceRender) this.setPokegramStatus('Conectado ao Pokegram.');
    } catch (error) {
      this.setPokegramStatus(error instanceof Error ? error.message : 'Não foi possível atualizar o Pokegram.', 'error');
    } finally {
      this.pokegramPollBusy = false;
    }
  }

  private async refreshPokegramMessages() {
    if (!this.account) return;
    const groupId = this.pokegramTab === 'groups' ? this.pokegramSelectedGroupId : null;
    if (this.pokegramTab !== 'global' && (!groupId || this.pokegramTab !== 'groups')) return;
    const key = groupId ? `group:${groupId}` : 'global';
    const cached = this.pokegramMessages.get(key) ?? [];
    try {
      const { messages } = await pokegramApi.messages(groupId ? 'groups' : 'global', cached[cached.length - 1]?.id ?? 0, groupId ?? undefined);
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
      content.innerHTML = '<div class="pokegram-empty-state"><strong>Entre na sua conta</strong><span>Use o Pokegram para conversar e formar grupos.</span></div>';
      this.setPokegramStatus('Entre na sua conta para usar o Pokegram.', 'error');
      return;
    }
    if (this.pokegramTab === 'global') {
      content.innerHTML = `<div class="pokegram-channel"><header><strong>CHAT GLOBAL</strong><small>Converse com treinadores de todo o jogo</small></header><div id="pokegram-messages" class="pokegram-messages" data-pg-feed="global"></div><form data-pg-form="send-message" data-pg-channel="global"><input name="message" maxlength="400" autocomplete="off" placeholder="Escreva uma mensagem..." aria-label="Mensagem do chat global" required /><button type="submit" aria-label="Enviar mensagem">➤</button></form></div>`;
      this.renderPokegramMessages('global');
      return;
    }
    if (this.pokegramTab === 'groups') {
      this.renderPokegramGroups(content);
      return;
    }
    this.renderPokegramInbox(content);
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
      if (kind === 'create-group') {
        const name = String(data.get('name') ?? '').trim();
        this.pokegramActionBusy = true;
        const { group } = await pokegramApi.createGroup(name);
        this.pokegramSelectedGroupId = group.id;
        this.pokegramMembers = [{ trainerId: this.account.trainerId, trainerName: this.trainer?.name ?? 'Você', role: 'OWNER' }];
        this.pokegramGroups = [group, ...this.pokegramGroups.filter((item) => item.id !== group.id)];
        this.pokegramTab = 'groups';
        this.renderPokegram();
        this.setPokegramStatus(`Grupo ${group.name} criado.`, 'success');
        void this.refreshPokegram(true);
        return;
      }
      if (kind === 'send-message') {
        const input = form.elements.namedItem('message') as HTMLInputElement | null;
        const message = String(data.get('message') ?? '').trim();
        const channel = form.dataset.pgChannel === 'groups' ? 'groups' : 'global';
        const groupId = Number(form.dataset.pgGroupId) || undefined;
        if (!message) return;
        this.pokegramActionBusy = true;
        const { id } = await pokegramApi.sendMessage(channel, message, groupId);
        const key = channel === 'global' ? 'global' : `group:${groupId}`;
        const cached = this.pokegramMessages.get(key) ?? [];
        cached.push({
          id, channelType: channel === 'global' ? 'GLOBAL' : 'GROUP', groupId: groupId ?? null,
          senderTrainerId: this.account.trainerId, senderName: this.trainer?.name ?? 'Você',
          message, createdAt: new Date().toISOString(),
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
      const [market, mine, account, storage, inventory] = await Promise.all([
        pookpeApi.listings(this.pookpeKindFilter === 'ALL' ? undefined : this.pookpeKindFilter),
        pookpeApi.mine(),
        authApi.me(),
        battleApi.getPokemonStorage(),
        battleApi.getInventory(),
      ]);
      if (this.account?.trainerId !== account.account.trainerId) return;
      this.pookpeListings = market.listings;
      this.pookpeMine = mine.listings;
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
    document.querySelectorAll<HTMLButtonElement>('[data-pookpe-page]').forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.pookpePage === this.pookpePage));
    });
    if (!this.account) {
      content.innerHTML = '<div class="pookpe-empty-state"><strong>Entre na sua conta</strong><span>Compre e anuncie produtos na feira de treinadores.</span></div>';
      this.setPookpeStatus('Entre na sua conta para usar o Pookpe.', 'error');
      return;
    }
    if (this.pookpePage === 'sell') this.renderPookpeSell(content);
    else this.renderPookpeListings(content, this.pookpePage === 'mine' ? this.pookpeMine : this.pookpeListings);
  }

  private renderPookpeListings(content: HTMLElement, listings: PookpeListing[]) {
    const mine = this.pookpePage === 'mine';
    const filters = ['ALL', 'ITEM', 'TM', 'HM', 'POKEMON'] as const;
    const filterNames: Record<typeof filters[number], string> = {
      ALL: 'TUDO', ITEM: 'ITENS', TM: 'TMs', HM: 'HMs', POKEMON: 'POKÉMON',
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
      const action = mine
        ? `<button type="button" data-pookpe-action="cancel" data-listing-id="${listing.id}">RETIRAR</button>`
        : `<button type="button" data-pookpe-action="buy" data-listing-id="${listing.id}">COMPRAR</button>`;
      return `<article class="pookpe-listing-card"><div class="pookpe-product-art">${sprite ? `<img src="${this.escapePokegramHtml(sprite)}" alt="" loading="lazy" />` : '<span aria-hidden="true">◇</span>'}</div><div class="pookpe-product-copy"><span class="pookpe-kind">${typeLabel}</span><strong>${this.escapePokegramHtml(title)}</strong><small>${subtitle}</small><small>Por ${this.escapePokegramHtml(listing.sellerName)}</small></div><footer><strong>₽ ${new Intl.NumberFormat('pt-BR').format(listing.price)}</strong>${action}</footer></article>`;
    }).join('');
    const emptyText = mine ? 'Você ainda não tem ofertas ativas.' : 'Não encontramos ofertas nessa categoria.';
    content.innerHTML = `<div class="pookpe-market-page">${mine ? '<header class="pookpe-section-heading"><strong>SUAS OFERTAS</strong><small>Produtos reservados na feira</small></header>' : `<header class="pookpe-section-heading"><strong>FEIRA DE TREINADORES</strong><small>Ofertas publicadas por outros jogadores</small></header>${filterBar}`}<div class="pookpe-listing-list">${cards || `<div class="pookpe-empty-state"><strong>${emptyText}</strong><span>${mine ? 'Anuncie um item ou Pokémon pela aba Vender.' : 'Tente outra categoria ou volte mais tarde.'}</span></div>`}</div></div>`;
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
    content.innerHTML = `<div class="pookpe-sell-page"><header class="pookpe-section-heading"><strong>ANUNCIAR NA FEIRA</strong><small>O produto fica reservado até vender ou você retirar a oferta.</small></header><form data-pookpe-form="create-listing" class="pookpe-sell-form"><label for="pookpe-asset">O QUE VOCÊ VAI VENDER?</label><select id="pookpe-asset" name="asset" data-pookpe-asset required><option value="">Escolha um item ou Pokémon</option>${itemOptions ? `<optgroup label="Itens, TMs e HMs">${itemOptions}</optgroup>` : ''}${pokemonOptions ? `<optgroup label="Pokémon disponíveis">${pokemonOptions}</optgroup>` : ''}</select><div class="pookpe-form-row" data-pookpe-quantity-wrap><label for="pookpe-quantity">QUANTIDADE</label><input id="pookpe-quantity" name="quantity" type="number" min="1" max="999" value="1" required /></div><label for="pookpe-price">PREÇO TOTAL</label><div class="pookpe-price-field"><span>₽</span><input id="pookpe-price" name="price" type="number" min="1" max="2000000000" step="1" placeholder="0" required /></div><button type="submit" ${!inventory.length && !pokemon.length ? 'disabled' : ''}>PUBLICAR OFERTA</button><p>O preço é pelo lote anunciado. A transferência é feita automaticamente quando outro jogador compra.</p></form>${!inventory.length && !pokemon.length ? '<div class="pookpe-empty-state"><strong>Nada disponível para anunciar</strong><span>Seus itens, TMs, HMs e Pokémon aparecerão aqui.</span></div>' : ''}</div>`;
    const asset = content.querySelector<HTMLSelectElement>('[data-pookpe-asset]');
    if (asset) this.updatePookpeQuantityControl(asset);
  }

  private updatePookpeQuantityControl(asset: HTMLSelectElement) {
    const wrapper = document.querySelector<HTMLElement>('#pookpe-content [data-pookpe-quantity-wrap]');
    const quantity = document.getElementById('pookpe-quantity') as HTMLInputElement | null;
    if (!wrapper || !quantity) return;
    const option = asset.selectedOptions[0];
    const selectedPokemon = asset.value.startsWith('pokemon:');
    wrapper.hidden = selectedPokemon || !asset.value.startsWith('item:');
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

  private setPokebankStatus(message: string, kind: 'success' | 'error' | null = null) {
    const status = document.getElementById('pokebank-status');
    if (!status) return;
    status.textContent = message;
    status.classList.toggle('is-success', kind === 'success');
    status.classList.toggle('is-error', kind === 'error');
  }

  private setPokebankTransferControls() {
    const authenticated = Boolean(this.account);
    const query = document.getElementById('pokebank-player-query') as HTMLInputElement | null;
    const amount = document.getElementById('pokebank-transfer-amount') as HTMLInputElement | null;
    const search = document.querySelector<HTMLButtonElement>('#pokebank-search-form button[type="submit"]');
    const send = document.getElementById('pokebank-send') as HTMLButtonElement | null;
    if (query) query.disabled = !authenticated;
    if (amount) amount.disabled = !authenticated;
    if (search) search.disabled = !authenticated;
    if (send) send.disabled = !authenticated || !this.pokebankSelectedRecipient || this.pokebankTransferBusy;
  }

  private async refreshPokebankAccount() {
    const trainerId = this.account?.trainerId;
    if (!trainerId) return;
    try {
      const { account } = await authApi.me();
      if (this.account?.trainerId !== trainerId || account.trainerId !== trainerId) return;
      this.account = account;
      this.money = account.money;
      this.loadMoney();
      this.updateAccountControls();
      this.updatePokebankBalance();
    } catch (error) {
      this.setPokebankStatus(error instanceof Error ? error.message : 'Não foi possível atualizar seu saldo.', 'error');
    }
  }

  private async searchPokebankPlayers() {
    const queryInput = document.getElementById('pokebank-player-query') as HTMLInputElement | null;
    const results = document.getElementById('pokebank-player-results');
    const search = document.querySelector<HTMLButtonElement>('#pokebank-search-form button[type="submit"]');
    if (!this.account || !queryInput || !results) {
      this.setPokebankStatus('Entre na sua conta para buscar jogadores.', 'error');
      return;
    }
    const query = queryInput.value.trim();
    if (query.length < 2) {
      this.setPokebankStatus('Digite pelo menos 2 caracteres do nome ou ID.', 'error');
      queryInput.focus();
      return;
    }
    if (search) search.disabled = true;
    results.replaceChildren();
    this.pokebankRecipients = [];
    this.pokebankSelectedRecipient = null;
    const selected = document.getElementById('pokebank-selected-recipient');
    if (selected) selected.hidden = true;
    this.setPokebankTransferControls();
    this.setPokebankStatus('Buscando treinadores...');
    try {
      const { players } = await authApi.searchPlayers(query);
      this.pokebankRecipients = players;
      this.renderPokebankRecipients();
      this.setPokebankStatus(players.length ? `${players.length} treinador(es) encontrado(s).` : 'Nenhum treinador encontrado.');
    } catch (error) {
      this.setPokebankStatus(error instanceof Error ? error.message : 'Não foi possível buscar jogadores.', 'error');
    } finally {
      this.setPokebankTransferControls();
    }
  }

  private renderPokebankRecipients() {
    const results = document.getElementById('pokebank-player-results');
    if (!results) return;
    results.replaceChildren();
    this.pokebankRecipients.forEach((player) => {
      const option = document.createElement('button');
      option.type = 'button';
      option.className = `pokebank-player-option${this.pokebankSelectedRecipient?.trainerId === player.trainerId ? ' is-selected' : ''}`;
      option.dataset.trainerId = String(player.trainerId);
      option.setAttribute('role', 'option');
      option.setAttribute('aria-selected', String(this.pokebankSelectedRecipient?.trainerId === player.trainerId));
      const name = document.createElement('strong');
      name.textContent = player.trainerName;
      const id = document.createElement('small');
      id.textContent = `#${String(player.trainerId).slice(-5)}`;
      option.append(name, id);
      results.append(option);
    });
  }

  private async sendPokebankTransfer() {
    const recipient = this.pokebankSelectedRecipient;
    const amountInput = document.getElementById('pokebank-transfer-amount') as HTMLInputElement | null;
    if (!this.account || !recipient || !amountInput) {
      this.setPokebankStatus('Busque e selecione um treinador antes de enviar.', 'error');
      return;
    }
    const amount = Number(amountInput.value);
    if (!Number.isSafeInteger(amount) || amount <= 0) {
      this.setPokebankStatus('Digite um valor inteiro maior que zero.', 'error');
      amountInput.focus();
      return;
    }
    if (amount > this.money) {
      this.setPokebankStatus('Saldo insuficiente para essa transferência.', 'error');
      amountInput.focus();
      return;
    }
    this.pokebankTransferBusy = true;
    this.setPokebankTransferControls();
    this.setPokebankStatus('Enviando transferência...');
    try {
      const result = await authApi.transferMoney(recipient.trainerId, amount);
      this.account = result.account;
      this.money = result.account.money;
      this.loadMoney();
      this.updateAccountControls();
      this.updatePokebankBalance();
      amountInput.value = '';
      this.setPokebankStatus(
        `Você enviou ₽ ${new Intl.NumberFormat('pt-BR').format(result.amount)} para ${result.recipient.trainerName}.`,
        'success'
      );
    } catch (error) {
      this.setPokebankStatus(error instanceof Error ? error.message : 'Não foi possível concluir a transferência.', 'error');
    } finally {
      this.pokebankTransferBusy = false;
      this.setPokebankTransferControls();
    }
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

  private replaceOldaleRightMartWithHouse() {
    // Reuse the west house's tiles on the right storefront so Oldale has a normal home there.
    const source = { x: 4, y: 4 };
    const target = { x: 13, y: 4 };
    for (const group of ['2', '3', '4']) {
      const sourceLayers = this.mapLayersByGroup[group] ?? [];
      for (let row = 0; row < 4; row++) for (let column = 0; column < 4; column++) {
        const fromX = source.x + column, fromY = source.y + row;
        const toX = target.x + column, toY = target.y + row;
        for (const layer of sourceLayers) {
          const index = layer.getTileAt(fromX, fromY)?.index ?? 0;
          if (index) layer.putTileAt(index, toX, toY);
          else layer.removeTileAt(toX, toY);
        }
        const collision = this.collisionLayer.getTileAt(fromX, fromY)?.index ?? 0;
        if (collision) this.collisionLayer.putTileAt(collision, toX, toY);
        else this.collisionLayer.removeTileAt(toX, toY);
      }
    }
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
    station.add(this.add.text(buildingWidth / 2, 55, 'RUSSAS STATION', {
      fontFamily: 'monospace', fontSize: '17px', color: '#fff0cf', stroke: '#263b3d', strokeThickness: 3,
    }).setOrigin(0.5));
    this.stationArt = station;
  }

  private createLabBeacon() {
    // Placa clara sobre o Laboratório de Littleroot (x=3..10, y=12..16)
    const cx = 7 * TILE;
    const cy = 11.75 * TILE;
    const container = this.add.container(cx, cy).setDepth(12);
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
    if (this.locationLabel) this.locationLabel.setText(LOCATIONS[this.location].title.toUpperCase());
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
    const outerShadow = this.add.ellipse(1, -11, 28, 9, 0x0a1a0e, 0.22);
    const innerShadow = this.add.ellipse(0, -11, 19, 6, 0x08140c, 0.36);
    const figure = this.add.sprite(0, 0, 'player-brendan', 0)
      .setDisplaySize(TILE, TILE * 2).setOrigin(0.5, 1);
    this.playerSprite = figure;
    this.gridX = Math.floor(x / TILE);
    this.gridY = Math.floor(y / TILE);
    this.player = this.add.container(x, y + TILE / 2, [outerShadow, innerShadow, figure]).setDepth(5);
  }

  update() {
    if (this.changingMap || !this.gameStarted || this.menuOpen || this.inventoryOpen || this.storageOpen || this.starterModalOpen || this.healConfirmBox || this.pokecenterHealing || !this.player || this.moving || this.battleOpen || this.messageBox) return;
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
        const steppingOut =
          dy === 1 &&
          this.gridY === LAB_EXIT_TILES.y &&
          this.gridX >= LAB_EXIT_TILES.xMin &&
          this.gridX <= LAB_EXIT_TILES.xMax;
        if (steppingOut) {
          this.exitBuilding();
          return;
        }
        if (isLabTileBlocked(nextGridX, nextGridY)) {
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
      const insideRoom = nextGridX >= 1 && nextGridX <= 8 && nextGridY >= 1 && nextGridY <= 5;
      const atSouthDoor = nextGridY === 6 && nextGridX === Math.floor(INTERIOR.width / 2);
      if ((!insideRoom && !atSouthDoor) || (insideRoom && this.isInteriorBlocked(nextGridX, nextGridY))) { this.stopPlayer(); return; }
      this.movePlayerTo(nextGridX, nextGridY, direction);
      return;
    }
    const nextGridX = this.gridX + dx;
    const nextGridY = this.gridY + dy;
    const side = this.outsideSide(nextGridX, nextGridY);
    if (side) {
      const exit = EXITS[this.location]?.[side];
      const vertical = side === 'north' || side === 'south';
      if (exit && this.isExitCell(side, this.gridX, this.gridY) && this.cache.tilemap.exists(`map-${exit.location}`)) {
        this.changeLocation(exit.location, exit.entry, vertical ? this.gridX : this.gridY, vertical ? this.mapWidth : this.mapHeight);
      } else {
        this.stopPlayer();
      }
      return;
    }
    // Warp direto ao caminhar para cima na porta do Pokémon Center (prédio vermelho P.C)
    if (dy === -1 && this.isPokecenterDoorTile(nextGridX, nextGridY)) {
      this.stopPlayer();
      this.enterBuilding('CENTRO POKÉMON');
      return;
    }
    if (this.isBlocked(nextGridX, nextGridY)) { this.stopPlayer(); return; }

    const running = this.runningToggle;
    this.movePlayerTo(nextGridX, nextGridY, direction);
  }

  private movePlayerTo(nextGridX: number, nextGridY: number, direction: 'down' | 'up' | 'side') {
    const running = this.runningToggle;
    this.playerSprite.play(`${this.trainer?.character ?? 'brendan'}-${running ? 'run' : 'walk'}-${direction}`, true);
    const nx = this.inBuildingInterior
      ? this.interiorOrigin.x + nextGridX * TILE + TILE / 2
      : nextGridX * TILE + TILE / 2;
    const ny = this.inBuildingInterior
      ? this.interiorOrigin.y + (nextGridY + 1) * TILE
      : (nextGridY + 1) * TILE;
    this.moving = true;
    this.tweens.add({ targets: this.player, x: nx, y: ny, duration: running ? 150 : 248, ease: 'Linear', onComplete: () => {
      this.gridX = nextGridX;
      this.gridY = nextGridY;
        if (!this.inBuildingInterior) this.scheduleAccountProgressSave();
      this.moving = false;
      this.player.setDepth(this.inBuildingInterior ? 8 : 4 + this.gridY / Math.max(1, this.mapHeight));
      if (!this.isMovementKeyDown()) this.stopPlayer();
      if (this.inBuildingInterior) return;
      const metWild = this.wildPokemon.find((wild) =>
        Math.floor(wild.container.x / TILE) === this.gridX && Math.floor(wild.container.y / TILE) === this.gridY
      );
      if (metWild && this.hasStarter()) {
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
        if (this.time.now - this.lastEncounter > 1500 && Math.random() < 0.12) this.openBattle();
      }
    }});
  }

  private isInteriorBlocked(x: number, y: number) {
    if (this.currentInteriorTitle !== 'CENTRO POKÉMON') return false;
    const nurseCounter = y === 3 && x >= 6 && x <= 13;
    const leftSeats = x >= 2 && x <= 3 && y >= 5 && y <= 6;
    const rightSeats = x >= 15 && x <= 17 && y >= 5 && y <= 6;
    return nurseCounter || leftSeats || rightSeats;
  }

  private outsideSide(x: number, y: number): Side | undefined {
    if (y < 0) return 'north';
    if (y >= this.mapHeight) return 'south';
    if (x < 0) return 'west';
    if (x >= this.mapWidth) return 'east';
    return undefined;
  }

  private isExitCell(side: Side, x: number, y: number) {
    const passage = side === 'north' || side === 'south' ? STARTING_PORTALS[this.location]?.[side] : undefined;
    return (!passage || (x >= passage.minX && x <= passage.maxX)) && !this.isBlocked(x, y);
  }

  private isBlocked(x: number, y: number) {
    if (this.trainers.some((t) => t.gridX === x && t.gridY === y)) return true;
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
    // Tiled collision layer uses GID 1 for solid objects and GID 2 for water.
    // Read the tile at the candidate cell before moving so tree trunks and fences
    // cannot be entered even when their artwork occupies several visual layers.
    const collisionTile = this.collisionLayer.getTileAt(x, y);
    const code = collisionTile && collisionTile.index >= 0 ? collisionTile.index : 0;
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

  private changeLocation(location: LocationId, entry: Side, sourceAlong: number, sourceEdgeLength: number) {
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
        const arrival = this.findEntryPoint(entry, sourceAlong, sourceEdgeLength);
        if (!arrival) throw new Error(`No free entrance for ${location} (${entry}).`);
        this.gridX = arrival.x;
        this.gridY = arrival.y;
        this.facePlayer(entry === 'west' ? 1 : entry === 'east' ? -1 : 0, entry === 'south' ? -1 : 1);
      } catch (error) {
        console.error('Falha ao trocar o mapa.', error);
        this.createLocationMap(source.location);
        this.gridX = source.x;
        this.gridY = source.y;
      }
      this.stopPlayer();
      this.player.setDepth(4 + this.gridY / this.mapHeight);
      camera.startFollow(this.player, true, 0.12, 0.12);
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
      if (!best || distance < best.distance) best = { x: nextX, y: nextY, distance };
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
    const availableSpecies = species.filter((id) => this.textures.exists(`pokemon-${id}`));
    if (!availableSpecies.length) return;
    const count = Math.min(4, clusters.length);
    const chosenClusters = Phaser.Utils.Array.Shuffle([...clusters]).slice(0, count);
    chosenClusters.forEach((tiles, index) => {
      const id = availableSpecies[index % availableSpecies.length];
      const start = Phaser.Utils.Array.GetRandom(tiles);
      const animation = `pokemon-walk-cycle-${id}`;
      const sheet = this.textures.get(`pokemon-walk-${id}`).source[0];
      const renderer = this.game.renderer;
      const canAnimate = this.anims.exists(animation) && (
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
    const specs = TRAINERS_BY_LOCATION[this.location] ?? [];
    for (const spec of specs) {
      const pos = this.findNearestWalkable(spec.x, spec.y);
      const px = pos.x * TILE + TILE / 2;
      const py = (pos.y + 1) * TILE;
      const charDef = getCharacter(spec.character ?? 'youngster');
      const textures = resolveSprites(this.textures, charDef);
      const outerShadow = this.add.ellipse(1, -11, 28, 9, 0x0a1a0e, 0.22);
      const innerShadow = this.add.ellipse(0, -11, 19, 6, 0x08140c, 0.36);
      const figure = this.add.sprite(0, 0, textures.walk, charDef.frames.down[0])
        .setDisplaySize(TILE, TILE * 2)
        .setOrigin(0.5, 1);
      // Aplica tint apenas em fallback (quando usa o próprio spritesheet, preserva as cores originais da batalha)
      if (textures.walk === 'player-brendan' && charDef.id !== 'brendan') {
        figure.setTint(spec.tint);
      }
      const badgeBg = this.add.circle(0, -TILE * 2 + 2, 10, 0xdc2626, 0.96).setStrokeStyle(1.5, 0xfef3c7);
      const badgeText = this.add.text(0, -TILE * 2 + 2, '!', {
        fontFamily: 'monospace',
        fontSize: '14px',
        fontStyle: 'bold',
        color: '#ffffff',
      }).setOrigin(0.5);
      const container = this.add.container(px, py, [outerShadow, innerShadow, figure, badgeBg, badgeText])
        .setDepth(4 + pos.y / Math.max(1, this.mapHeight));

      // Respiração sutil estilo batalha ancorada nos pés e flutuação do indicador '!'
      this.tweens.add({
        targets: figure,
        scaleY: figure.scaleY * 1.025,
        duration: 720,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.inOut',
      });
      this.tweens.add({
        targets: [badgeBg, badgeText],
        y: -TILE * 2 - 4,
        duration: 620,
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
  }

  private findAdjacentTrainer(): ActiveTrainer | undefined {
    return this.trainers.find(
      (t) => Math.abs(t.gridX - this.gridX) + Math.abs(t.gridY - this.gridY) === 1
    );
  }

  private interact() {
    if (this.changingMap || !this.gameStarted || this.menuOpen || this.starterModalOpen || this.storageOpen || this.battleOpen || this.battleOverlay.isOpen()) return;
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

      if (this.pendingEncounter?.type === 'TRAINER') {
        const encounter = this.pendingEncounter;
        this.pendingEncounter = null;
        void this.startBattleIntro(encounter);
      }
      return;
    }

    if (!this.inBuildingInterior) {
      const trainer = this.findAdjacentTrainer();
      if (trainer) {
        if (!this.hasStarter()) {
          this.showMessage(
            `TREINADOR · ${trainer.name.toUpperCase()}`,
            'Você ainda não tem um Pokémon para batalhar! Visite o Laboratório do cientista Carlos Henrique em Littleroot para escolher seu inicial.'
          );
          return;
        }
        this.pendingEncounter = {
          type: 'TRAINER',
          trainerName: trainer.name,
          trainerCharacter: trainer.character ?? 'youngster',
        };
        this.showMessage(`TREINADOR · ${trainer.name.toUpperCase()}`, trainer.challengeText, {
          prompt: 'ESPAÇO · BATALHAR ›',
          titleColor: '#fca5a5',
          promptColor: '#fca5a5',
          borderColor: 0xfca5a5,
        });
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
        const target = getLabInteractionTarget(
          this.gridX,
          this.gridY,
          this.facingFrame,
          this.playerSprite.flipX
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
              `Parabéns por escolher ${partner}! Com física, estratégia e dedicação vocês irão longe. Desejo uma excelente jornada por Russas!`
            );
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
            'Um protótipo de câmara de contenção desenvolvido por Carlos Henrique para calibrar Pokébolas.'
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
            'LABORATÓRIO DO CARLOS HENRIQUE',
            this.hasStarter()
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
          void this.openPokemonStorage();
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
      if (this.gridY >= 6 && this.gridX === Math.floor(INTERIOR.width / 2)) this.exitBuilding();
      else if (this.currentInteriorTitle === 'POKÉ LOJA' && this.gridY <= 7) {
        this.showMessage('POKÉ LOJA', 'Bem-vindo! Consulte a Mochila com Tab. As compras estarão disponíveis em breve.');
      }
      else this.showMessage('INTERIOR', 'Explore a sala. A porta para sair fica ao sul.');
      return;
    }
    const entrance = this.findBuildingEntrance();
    if (entrance) {
      if (entrance.title === 'POKÉ LOJA') {
        this.showMessage(entrance.title, 'Interior temporariamente desativado.');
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
    options: { prompt?: string; titleColor?: string; promptColor?: string; borderColor?: number } = {},
  ) {
    const { width: viewWidth } = this.getHudViewport();
    const zoom = Math.max(1, this.cameras.main.zoom);
    const uiUnit = 1 / zoom;
    const panelWidth = Math.max(280, Math.min(900, viewWidth - 40));
    const centerX = this.scale.width / 2;
    const centerY = this.scale.height / 2;
    const panelLeft = centerX - panelWidth / 2;
    const panelBottom = centerY + (this.scale.height - 24 - centerY) / Math.max(0.01, this.cameras.main.zoom);
    const box = this.add.container(0, 0).setDepth(40).setScrollFactor(0);
    const paddingX = 18 * uiUnit;
    const paddingY = 10 * uiUnit;
    const titleText = this.add.text(0, 0, title, {
      fontFamily: 'monospace', fontSize: `${10 * uiUnit}px`, color: options.titleColor ?? '#b6e58c',
    });
    const messageText = this.add.text(0, 0, message, {
      fontFamily: 'sans-serif',
      fontSize: `${13 * uiUnit}px`,
      color: '#f2f0dc',
      wordWrap: { width: panelWidth - paddingX * 2 },
      lineSpacing: 1 * uiUnit,
    });
    const promptText = this.add.text(0, 0, options.prompt ?? 'ESPAÇO  ›', {
      fontFamily: 'monospace', fontSize: `${9 * uiUnit}px`, color: options.promptColor ?? '#a6c2a4',
    });
    const spacing = 4 * uiUnit;
    const panelHeight = paddingY * 2 + titleText.height + spacing + messageText.height + spacing + promptText.height;
    const panelTop = panelBottom - panelHeight;
    box.add(this.add.rectangle(centerX, panelTop + panelHeight / 2, panelWidth, panelHeight, 0x17252a, 0.96)
      .setStrokeStyle(2 * uiUnit, options.borderColor ?? 0x90b889));
    titleText.setPosition(panelLeft + paddingX, panelTop + paddingY);
    messageText.setPosition(panelLeft + paddingX, panelTop + paddingY + titleText.height + spacing);
    promptText.setPosition(panelLeft + panelWidth - paddingX - promptText.width, panelBottom - paddingY - promptText.height);
    box.add([titleText, messageText, promptText]);
    this.messageBox = box;
    document.getElementById('game')?.classList.add('has-message');
  }

  private getHudViewport() {
    const zoom = Math.max(0.01, this.cameras.main.zoom);
    return { width: this.scale.width / zoom, height: this.scale.height / zoom };
  }

  private isPokecenterDoorTile(x: number, y: number): boolean {
    if (x < 0 || y <= 0 || x >= this.mapWidth || y >= this.mapHeight) return false;
    if (this.location === 'oldale' && x === 6 && y === 16) return true;
    for (const layer of this.mapLayersByGroup['3'] ?? []) {
      const doorIdx = layer.getTileAt(x, y)?.index ?? 0;
      const aboveIdx = layer.getTileAt(x, y - 1)?.index ?? 0;
      // Porta exata do prédio vermelho P.C no tileset de Hoenn (363 abaixo de 250)
      if (doorIdx === 363 && aboveIdx === 250) return true;
    }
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

  private findBuildingEntrance(): { title: string } | undefined {
    let frontX = this.gridX, frontY = this.gridY;
    if (this.facingFrame === 0) frontY++;
    else if (this.facingFrame === 1) frontY--;
    else frontX += this.playerSprite.flipX ? 1 : -1;
    if (frontX < 0 || frontY < 0 || frontX >= this.mapWidth || frontY >= this.mapHeight) return undefined;
    if (this.location === 'littleroot') {
      const { x, y } = LITTLEROOT_LAB_DOOR;
      return frontX === x && frontY === y && this.gridY === y + 1 ? { title: 'LABORATÓRIO' } : undefined;
    }
    if (this.collisionLayer.getTileAt(frontX, frontY)?.index !== 1) return undefined;

    // Buildings have a broad collision footprint; this keeps trees, rocks, and signs from acting like doors.
    let solidTiles = 0;
    for (let y = frontY - 2; y <= frontY + 2; y++) {
      for (let x = frontX - 2; x <= frontX + 2; x++) {
        if (this.collisionLayer.getTileAt(x, y)?.index === 1) solidTiles++;
      }
    }
    if (solidTiles < 5) return undefined;

    // Oldale's red Center is on the lower left; its blue right building is a regular house.
    if (this.location === 'oldale') {
      const leftCenter = frontX >= 5 && frontX <= 8 && frontY >= 13 && frontY <= 16;
      if (leftCenter) return { title: 'CENTRO POKÉMON' };
      const oldaleHouses = [
        { x1: 4, x2: 7, y1: 4, y2: 7 },
        { x1: 13, x2: 16, y1: 4, y2: 7 },
        { x1: 14, x2: 17, y1: 13, y2: 16 },
      ];
      if (oldaleHouses.some(({ x1, x2, y1, y2 }) => frontX >= x1 && frontX <= x2 && frontY >= y1 && frontY <= y2)) {
        return { title: 'CASA DE RUSSAS' };
      }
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
    return { title: 'CASA DE RUSSAS' };
  }

  private enterBuilding(title: string) {
    this.inBuildingInterior = true;
    this.currentInteriorTitle = title;
    this.savedOverworldPosition = { x: this.gridX, y: this.gridY, width: this.mapWidth, height: this.mapHeight };
    for (const layer of this.mapLayers) layer.setVisible(false);
    for (const art of this.mapArt) art.setVisible(false);
    for (const wild of this.wildPokemon) wild.container.setVisible(false);
    for (const trainer of this.trainers) trainer.container.setVisible(false);
    this.stationArt?.setVisible(false);
    this.labBeacon?.setVisible(false);

    const isLab = title === 'LABORATÓRIO';
    const isPokecenter = title === 'CENTRO POKÉMON';
    const roomW = isLab ? LAB_GRID.width : isPokecenter ? POKECENTER_GRID.width : INTERIOR.width;
    const roomH = isLab ? LAB_GRID.height : isPokecenter ? POKECENTER_GRID.height : INTERIOR.height;
    this.mapWidth = roomW;
    this.mapHeight = roomH;
    this.interiorOrigin = {
      x: Math.floor((this.scale.width - roomW * TILE) / 2),
      y: Math.floor((this.scale.height - roomH * TILE) / 2),
    };
    this.gridX = isLab
      ? LAB_EXIT_TILES.xMin
      : isPokecenter
      ? POKECENTER_EXIT_TILES.xMin
      : Math.floor(INTERIOR.width / 2);
    this.gridY = isLab
      ? LAB_EXIT_TILES.y - 1
      : isPokecenter
      ? POKECENTER_EXIT_TILES.y - 1
      : INTERIOR.height - 3;
    this.facingFrame = 1;
    this.playerSprite.setFlipX(false).setFrame(1);
    this.player.setScrollFactor(0).setPosition(
      this.interiorOrigin.x + this.gridX * TILE + TILE / 2,
      this.interiorOrigin.y + (this.gridY + 1) * TILE,
    ).setDepth(8);
    this.cameras.main.stopFollow().setZoom(1).setScroll(0, 0).setBounds(0, 0, this.scale.width, this.scale.height);
    this.positionHudLabels();

    if (isLab) {
      this.labHandles = buildLabInterior(
        this,
        this.interiorOrigin.x,
        this.interiorOrigin.y,
        TILE,
        this.hasStarter()
      );
      this.frontierInterior = this.labHandles.room;
      this.locationLabel.setText('LABORATÓRIO  ·  CARLOS HENRIQUE');
    } else if (isPokecenter) {
      this.pokecenterHandles = buildPokecenterInterior(
        this,
        this.interiorOrigin.x,
        this.interiorOrigin.y,
        TILE
      );
      this.frontierInterior = this.pokecenterHandles.room;
      this.locationLabel.setText('CENTRO POKÉMON  ·  ENFERMEIRA JOY');
    } else {
      const room = this.add.container(0, 0).setDepth(6).setScrollFactor(0);
      const g = this.add.graphics();
      this.drawEmptyInterior(room, g);
      this.frontierInterior = room;
      this.locationLabel.setText(`${title}  ·  INTERIOR`);
    }
  }

  private drawEmptyInterior(room: Phaser.GameObjects.Container, g: Phaser.GameObjects.Graphics) {
    g.fillStyle(0x17252a).fillRect(0, 0, VIEW_WIDTH, VIEW_HEIGHT);
    const x = this.interiorOrigin.x, y = this.interiorOrigin.y;
    const width = INTERIOR.width * TILE, height = INTERIOR.height * TILE;
    // House interior is 10×8 tiles, centered, with the exit mat in the bottom wall.
    g.fillStyle(0x6b594d).fillRect(x - 4, y - 4, width + 8, height + 8);
    g.fillStyle(0x8b7264).fillRect(x, y, width, height);
    g.fillStyle(0xe5d8b6).fillRect(x + 12, y + 12, width - 24, height - 24);
    g.fillStyle(0xc9b991).fillRect(x + 24, y + TILE, width - 48, height - TILE - 48);
    g.lineStyle(4, 0x6b594d).strokeRect(x, y, width, height);
    for (let gx = x + TILE; gx < x + width - TILE / 2; gx += TILE) {
      g.lineStyle(1, 0xb8a77f, 0.45).lineBetween(gx, y + TILE, gx, y + height - TILE);
    }
    for (let gy = y + TILE * 2; gy < y + height - TILE / 2; gy += TILE) {
      g.lineStyle(1, 0xb8a77f, 0.45).lineBetween(x + TILE / 2, gy, x + width - TILE / 2, gy);
    }
    const matX = x + width / 2 - 38;
    const matY = y + height - 48;
    g.fillStyle(0x78493e).fillRect(matX - 4, matY - 4, 84, 38);
    g.fillStyle(0xb75e4c).fillRect(matX, matY, 76, 30);
    g.lineStyle(2, 0xe2bd7b).strokeRect(matX, matY, 76, 30);
    room.add(g);
  }

  private exitBuilding() {
    if (!this.savedOverworldPosition) return;
    const wasPokecenter = this.currentInteriorTitle === 'CENTRO POKÉMON';
    this.inBuildingInterior = false;
    this.currentInteriorTitle = '';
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
    if (wasPokecenter) {
      // Retorna exatamente em frente à porta do PokéCenter virado para baixo
      const doorFront = this.findNearestPokecenterDoorFront(savedX, savedY);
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
    this.player.setScrollFactor(1).setPosition(this.gridX * TILE + TILE / 2, (this.gridY + 1) * TILE).setDepth(4 + this.gridY / this.mapHeight);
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
    this.updateLocationLabel();
  }

  private showHealConfirmDialog() {
    if (this.healConfirmBox || this.pokecenterHealing) return;
    this.stopPlayer();
    this.healConfirmChoice = 'YES';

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
      this.add.text(panelLeft + 34, panelBottom - 102, 'ENFERMEIRA JOY · CENTRO POKÉMON', {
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
        'Bem-vindo ao Centro Pokémon! Deseja restaurar 100% do HP de todos os Pokémon do seu time?',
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
    this.healConfirmBox?.destroy(true);
    this.healConfirmBox = undefined;
    if (showFarewell) {
      this.showMessage(
        'ENFERMEIRA JOY · CENTRO POKÉMON',
        'Tudo bem! Volte sempre que seus Pokémon precisarem descansar.'
      );
    }
  }

  private resolveHealConfirmChoice() {
    const choice = this.healConfirmChoice;
    this.closeHealConfirmDialog(false);
    if (choice === 'NO') {
      this.showMessage(
        'ENFERMEIRA JOY · CENTRO POKÉMON',
        'Tudo bem! Volte sempre que seus Pokémon precisarem descansar.'
      );
      return;
    }
    void this.executePokecenterHeal();
  }

  private async executePokecenterHeal() {
    if (this.pokecenterHealing) return;
    this.pokecenterHealing = true;
    this.startHealingMusic();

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
      this.add.text(panelLeft + 34, panelBottom - 76, 'ENFERMEIRA JOY · CURANDO TIME...', {
        fontFamily: 'monospace',
        fontSize: '14px',
        fontStyle: 'bold',
        color: '#86efac',
      })
    );
    healingBanner.add(
      this.add.text(panelLeft + 34, panelBottom - 54, 'Certo! Vou cuidar dos seus Pokémon por um instante...', {
        fontFamily: 'sans-serif',
        fontSize: '18px',
        color: '#f5f2e1',
      })
    );

    try {
      const [healRes] = await Promise.all([
        battleApi.healTeam(),
        this.pokecenterHandles
          ? this.pokecenterHandles.playHealAnimation(this.playerTeam.map((pokemon) => pokemon.species.pokedex_number))
          : Promise.resolve(),
      ]);
      this.playerTeam = healRes.team.sort((a, b) => a.slot_position - b.slot_position).slice(0, 6);
      // A resposta da cura já contém o time inteiro atualizado. Não faça uma
      // segunda leitura concorrente que possa substituir esses HPs por dados antigos.
      this.renderPartyIndicator();
      healingBanner.destroy(true);
      this.pokecenterHealing = false;
      this.showMessage(
        'ENFERMEIRA JOY · CENTRO POKÉMON',
        'Obrigado por esperar! Todos os seus Pokémon estão 100% recuperados e prontos para a batalha. Esperamos vê-lo novamente!'
      );
    } catch (err) {
      healingBanner.destroy(true);
      this.pokecenterHealing = false;
      const msg =
        err instanceof Error
          ? err.message
          : 'Não foi possível conectar ao servidor para salvar a cura do time.';
      this.showMessage('CENTRO POKÉMON · ERRO', msg);
    } finally {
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

  private async openPokemonStorage() {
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
      const state = await battleApi.getPokemonStorage();
      this.storageTeam = state.team.sort((a, b) => a.slot_position - b.slot_position);
      this.storedPokemon = state.stored;
      this.renderPokemonStorage();
      this.setPokemonStorageStatus('Pokémon armazenados nas boxes ficam salvos na sua conta.');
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

  private openInventory(fromPokecell = false) {
    if (this.changingMap || !this.inventoryScreen) return;
    this.resetMovementKeys();
    this.stopPlayer();
    this.inventoryOpenedFromPokecell = fromPokecell;
    this.inventoryOpen = true;
    this.inventoryScreen.hidden = false;
    const pokecellBack = document.getElementById('inventory-pokecell-back');
    if (pokecellBack) pokecellBack.hidden = !fromPokecell;
    const location = document.getElementById('inventory-location');
    if (location) location.textContent = LOCATIONS[this.location].title;
    const title = document.getElementById('inventory-title');
    if (title) title.textContent = this.trainer?.name ? `Mochila de ${this.trainer.name}` : 'Mochila do treinador';
    this.renderInventoryTab();
  }

  private renderInventoryTab() {
    const content = this.inventoryContent;
    if (!content) return;
    content.dataset.view = this.inventoryTab;
    content.dataset.sub = this.inventoryTab === 'team' ? this.teamSubTab : '';
    // Sub-aba "Moves" continua usando a tela de golpes já existente.
    if (this.inventoryTab === 'team' && this.teamSubTab === 'moves') {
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
    const nonTm = this.inventoryItems.filter((item) => !tmHmKind(item));
    const isBall = (item: InventoryItem) => item.category === 'POKEBALL';
    const isMedicine = (item: InventoryItem) => item.category === 'POTION' || item.category === 'STATUS';
    const tmItems = this.inventoryItems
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
      teamReorderNotice: this.teamReorderNotice,
      onCloseInventory: () => this.closeInventory(),
      onUseBagItem: async (itemId, pokemonId) => {
        const result = await battleApi.useInventoryItem(itemId, pokemonId);
        this.playPotionHealingSound();
        await this.refreshPartyIndicator();
        this.renderInventoryTab();
        return result.message;
      },
      onGiveBagItem: async (itemId, pokemonId) => {
        const result = await battleApi.giveInventoryItem(itemId, pokemonId);
        await this.refreshPartyIndicator();
        this.renderInventoryTab();
        return result.message;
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
    equippedPanel.append(equippedHeading);

    const pokemonPanel = document.createElement('section');
    pokemonPanel.className = 'moves-handheld-panel moves-pokemon-panel';
    const pokemonHeading = document.createElement('h3');
    pokemonHeading.className = 'moves-handheld-heading';
    pokemonHeading.textContent = 'POKÉMON';
    pokemonPanel.append(pokemonHeading, focusBar);
    const selectedHp = Math.max(0, Math.min(selected.max_hp, selected.current_hp));
    const hpPercent = Math.round(selectedHp / Math.max(1, selected.max_hp) * 100);
    const hpInfo = document.createElement('div');
    hpInfo.className = 'moves-pokemon-hp';
    hpInfo.innerHTML = `<span>HP</span><div class="moves-pokemon-hp-track"><i style="width:${hpPercent}%"></i></div><strong>${selectedHp}/${selected.max_hp}</strong>`;
    const stats = document.createElement('dl');
    stats.className = 'moves-pokemon-stats';
    for (const [label, value] of [
      ['ATQ', selected.attack], ['DEF', selected.defense],
      ['ATQ ESP', selected.sp_attack ?? selected.attack], ['DEF ESP', selected.sp_defense ?? selected.defense],
      ['VEL', selected.speed],
    ] as Array<[string, number]>) {
      const cell = document.createElement('div');
      cell.innerHTML = `<dt>${label}</dt><dd>${value}</dd>`;
      stats.append(cell);
    }
    pokemonPanel.append(hpInfo, stats);
    const backToSummary = document.createElement('button');
    backToSummary.type = 'button';
    backToSummary.className = 'moves-detail-back moves-summary-back';
    backToSummary.textContent = '← VOLTAR AO TIME';
    backToSummary.addEventListener('click', () => {
      this.playButtonClick();
      this.teamSubTab = 'summary';
      this.renderInventoryTab();
    });
    pokemonPanel.append(backToSummary);

    const activeGrid = document.createElement('div');
    activeGrid.className = 'moves-active-grid';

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
        const emptyLabel = document.createElement('span');
        emptyLabel.className = 'move-empty-text';
        emptyLabel.textContent = 'Vazio · Atribua um golpe desbloqueado abaixo';
        emptyCard.append(bindingRow, emptyLabel);
        activeGrid.append(emptyCard);
        continue;
      }

      const card = document.createElement('article');
      card.className = 'move-slot-card';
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
    equippedPanel.append(activeGrid, manageMoves);
    movesLayout.append(equippedPanel, pokemonPanel);
    content.append(movesLayout);
    content.append(learnsetPanel);
  }

  private closeInventory() {
    this.resetMovementKeys();
    this.stopPlayer();
    const returnToPokecell = this.inventoryOpenedFromPokecell;
    this.inventoryOpenedFromPokecell = false;
    this.inventoryOpen = false;
    if (this.inventoryScreen) this.inventoryScreen.hidden = true;
    const pokecellBack = document.getElementById('inventory-pokecell-back');
    if (pokecellBack) pokecellBack.hidden = true;
    if (this.returnToTitleAfterInventory) {
      this.returnToTitleAfterInventory = false;
      this.menuOpen = true;
      this.titleScreen?.classList.remove('is-hidden');
    }
    if (returnToPokecell) this.openPokecellHome();
  }

  private openPokecellHome() {
    const pokecell = document.getElementById('pokecell');
    const launcher = document.getElementById('pokecell-launcher');
    const device = document.getElementById('pokecell-device');
    const home = device?.querySelector<HTMLElement>('.game-quick-menu');
    if (!pokecell || !launcher || !device || !home) return;
    this.pokecellOpen = true;
    device.hidden = false;
    home.hidden = false;
    for (const screenId of ['pokebank-screen', 'pokegram-screen', 'pookpe-screen']) {
      const screen = document.getElementById(screenId);
      if (screen) screen.hidden = true;
    }
    this.stopPokegramPolling();
    launcher.setAttribute('aria-expanded', 'true');
    pokecell.classList.add('is-open');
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

  private async startBattleIntro(encounter: PendingEncounter) {
    if (!this.hasStarter() || this.battleOpen) return;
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

  private preparePendingBattle(): Promise<boolean> {
    if (!this.battleOpen || !this.pendingBattleIntro) return Promise.resolve(false);

    const encounter = this.pendingBattleIntro;
    const params = encounter.type === 'WILD'
      ? {
          opponentType: 'WILD' as const,
          opponentSpeciesId: encounter.speciesId,
          opponentName: encounter.speciesName,
          opponentLevel: encounter.level,
          location: this.location,
        }
      : {
          opponentType: 'TRAINER' as const,
          trainerName: encounter.trainerName,
          location: this.location,
        };

    return this.battleOverlay.open(params, (result) => {
      this.battleOpen = false;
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
          this.cameras.main.centerOn(this.player.x, this.player.y);
          this.cameras.main.startFollow(this.player, true, 0.12, 0.12);
        }
      });
    }, {
      hiddenUntilReveal: true,
      onBattleStart: () => {
        this.startBattleMusic();
      },
      onBattleEnd: (status) => this.playBattleOutcomeMusic(status),
    });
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
