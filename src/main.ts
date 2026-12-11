import Phaser from 'phaser';
import { BattleArena } from './battle/engine/BattleArena';
import { battleApi } from './battle/battleApi';
import type { PlayerPokemon } from './battle/types';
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
import { buildLittlerootPlaza, isLittlerootPlazaBlocked } from './littlerootPlaza';
import {
  ALL_STARTER_OPTIONS,
  STARTER_GENERATIONS,
  TYPE_BADGE_COLORS,
  TYPE_PT_LABEL,
} from './starters';
import './style.css';
import {
  BADGES, BAG_POCKETS, CHARACTERS, drawCharacterPortrait, getCharacter, loadTrainer, normalizeCharacterSheet,
  randomId, randomName, removeSpriteSheetBackdrop, resolveSprites, sanitizeName, saveTrainer,
  type Trainer,
} from './trainer';

const SOURCE_TILE = 16;
const MAP_SCALE = 3;
const TILE = SOURCE_TILE * MAP_SCALE;
const VIEW_WIDTH = 960;
const VIEW_HEIGHT = 576;
const POKEMON_DISPLAY_SIZE = 86;
const LOADING_SCREEN_URL = '/anims/Poke%20Adventure%20%E2%80%93%20Tela%20de%20carregamento.html';
const BATTLE_INTRO_URL = '/anims/Tela%20de%20versus%20pixel%20art.html';
const BACKGROUND_MUSIC_URL = new URL('../sounds/Chill & Relaxing Pokémon Music Mix.mp3', import.meta.url).href;
const INTRO_MUSIC_URL = new URL('../sounds/intro.mp3', import.meta.url).href;
const BATTLE_MUSIC_URL = new URL('../sounds/batlle.mp3', import.meta.url).href;
const BUTTON_CLICK_URL = new URL('../sounds/menubuttomclick.mp3', import.meta.url).href;
const BATTLE_START_URL = new URL('../sounds/battlestart.mp3', import.meta.url).href;
const MONEY_STORAGE_KEY = 'pokeadventure:money';
const STARTING_MONEY = 3000;
const GRASS_INDEX = 95; // Phaser preserves Tiled's global tile ID (GID).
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
type InventoryTab = 'profile' | 'team' | 'bag' | 'dex' | 'map' | 'settings';
type Side = 'north' | 'south' | 'east' | 'west';
type Exit = { location: LocationId; entry: Side };
const EXITS: Record<string, Partial<Record<Side, Exit>>> = {};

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

type Roamer = { sprite: Phaser.GameObjects.Sprite; tiles: { x: number; y: number }[] };

type TrainerSpec = {
  id: string;
  name: string;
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
  | { type: 'TRAINER'; trainerName: string };

const TRAINERS_BY_LOCATION: Partial<Record<LocationId, TrainerSpec[]>> = {
  littleroot: [
    {
      id: 'rival-littleroot',
      name: 'Rival May',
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
  private gameStarted = false;
  private menuOpen = true;
  private inBuildingInterior = false;
  private currentInteriorTitle = '';
  private interiorOrigin = { x: 0, y: 0 };
  private inventoryOpen = false;
  private inventoryTab: InventoryTab = 'profile';
  private inventoryScreen?: HTMLElement;
  private inventoryContent?: HTMLElement;
  private partyGrid?: HTMLElement;
  private playerTeam: PlayerPokemon[] = [];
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
  private customizeScreen?: HTMLElement;
  private openingScreen?: HTMLElement;
  private loadingScreen?: HTMLElement;
  private loadingFrame?: HTMLIFrameElement;
  private battleIntroScreen?: HTMLElement;
  private battleIntroFrame?: HTMLIFrameElement;
  private trainer?: Trainer;
  private money = STARTING_MONEY;
  private bgMusic?: HTMLAudioElement;
  private battleMusic?: HTMLAudioElement;
  private battleStartSound?: HTMLAudioElement;
  private buttonClickSound?: HTMLAudioElement;
  private activeMusic?: HTMLAudioElement;
  private hoverAudioContext?: AudioContext;
  private lastHoverSoundAt = 0;
  private musicMuted = false;
  private selectedCharacter = 'brendan';
  private selectedGender: 'M' | 'F' = 'M';
  private startAfterCustomize = false;
  private discoveredPokemon = new Set<number>();
  private savedOverworldPosition?: { x: number; y: number; width: number; height: number };
  private frontierInterior?: Phaser.GameObjects.Container;
  private stationArt?: Phaser.GameObjects.Container;
  private plazaArt: Phaser.GameObjects.GameObject[] = [];
  private battleOpen = false;
  private pendingEncounter: PendingEncounter | null = null;
  private pendingBattleIntro: PendingEncounter | null = null;
  private battleIntroTimeout?: number;
  private messageBox?: Phaser.GameObjects.Container;
  private lastEncounter = 0;
  private lastWildId?: number;
  private mapLayers: Phaser.Tilemaps.TilemapLayer[] = [];
  private mapLayersByGroup: Record<string, Phaser.Tilemaps.TilemapLayer[]> = {};
  private collisionLayer!: Phaser.Tilemaps.TilemapLayer;
  private grassLayer?: Phaser.Tilemaps.TilemapLayer;
  private wildPokemon: Roamer[] = [];
  private trainers: ActiveTrainer[] = [];
  private locationLabel!: Phaser.GameObjects.Text;
  private runStateLabel!: Phaser.GameObjects.Text;

  constructor() { super('route'); }

  preload() {
    this.load.image('hoenn-overworld', '/assets/gracidea/tileset.png');
    this.load.image('pokemon-icon', '/assets/branding/pokeadventure-icon.png');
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
    this.cameras.main.setBackgroundColor('#78a665');
    this.scale.on('resize', () => this.updateMapZoom());
    this.prepareCharacterSheets();
    this.createPlayerAnimations();
    this.createPokemonAnimations();
    this.createLocationMap('littleroot');
    this.locationLabel = this.add.text(26, 22, '', {
      fontFamily: 'monospace', fontSize: '20px', color: '#f3f3d8',
      backgroundColor: '#203c32dd', padding: { x: 10, y: 7 },
    }).setDepth(20).setScrollFactor(0);
    this.updateLocationLabel();
    this.runStateLabel = this.add.text(VIEW_WIDTH - 168, 22, 'CORRIDA OFF', {
      fontFamily: 'monospace', fontSize: '17px', color: '#f3f3d8',
      backgroundColor: '#203c32dd', padding: { x: 9, y: 7 },
    }).setOrigin(1, 0).setDepth(20).setScrollFactor(0);
    this.positionHudLabels();
    // Start on the south path into Littleroot's new central plaza.
    this.createPlayer(14 * TILE + TILE / 2, 17 * TILE + TILE / 2);
    this.setupTitleMenu();

    if (this.input.keyboard) {
      this.cursors = this.input.keyboard.createCursorKeys();
      // Do not capture typing keys from the trainer-name field.
      this.keys = this.input.keyboard.addKeys('W,A,S,D,SPACE', false) as Record<string, Phaser.Input.Keyboard.Key>;
      this.input.keyboard.on('keydown-SHIFT', (event: KeyboardEvent) => {
        if (event.repeat || this.battleOpen || this.battleOverlay.isOpen() || this.isTextEntry(event.target)) return;
        this.runningToggle = !this.runningToggle;
        this.runStateLabel.setText(`CORRIDA ${this.runningToggle ? 'ON' : 'OFF'}`);
      });
      this.input.keyboard.on('keydown-SPACE', (event: KeyboardEvent) => {
        if (!this.isTextEntry(event.target)) this.interact();
      });
      this.input.keyboard.on('keydown-TAB', (event: KeyboardEvent) => {
        if (this.isTextEntry(event.target)) return;
        event.preventDefault();
        if (!this.gameStarted || this.menuOpen || this.battleOpen || this.messageBox || this.starterModalOpen || this.healConfirmBox || this.pokecenterHealing) return;
        this.inventoryOpen ? this.closeInventory() : this.openInventory();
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
      for (const key of ['LEFT', 'RIGHT', 'Q', 'E']) this.input.keyboard.on(`keydown-${key}`, (event: KeyboardEvent) => {
        if (!this.inventoryOpen || this.isTextEntry(event.target)) return;
        const tabs: InventoryTab[] = ['profile', 'team', 'bag', 'dex', 'map', 'settings'];
        const step = key === 'LEFT' || key === 'Q' ? -1 : 1;
        this.inventoryTab = tabs[(tabs.indexOf(this.inventoryTab) + step + tabs.length) % tabs.length];
        this.renderInventoryTab();
      });
      this.input.keyboard.on('keydown-ESC', () => {
        if (this.pokecenterHealing) return;
        if (this.healConfirmBox) { this.closeHealConfirmDialog(true); return; }
        if (this.starterModalOpen) { this.closeStarterModal(); return; }
        if (this.inventoryOpen) { this.closeInventory(); return; }
        if (this.customizeScreen && !this.customizeScreen.hidden) { this.closeCustomization(); return; }
        if (!this.gameStarted) return;
        this.menuOpen = !this.menuOpen;
        this.titleScreen?.classList.toggle('is-hidden', !this.menuOpen);
        if (this.startButton) this.startButton.textContent = 'VOLTAR AO JOGO';
      });
    }
    this.cameras.main.setBounds(0, 0, this.mapWidth * TILE, this.mapHeight * TILE);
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
    this.battleIntroScreen = document.getElementById('battle-intro-screen') ?? undefined;
    this.battleIntroFrame = document.getElementById('battle-intro-frame') as HTMLIFrameElement | null ?? undefined;
    window.addEventListener('message', (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (event.source === openingFrame?.contentWindow && event.data?.type === 'pokeadventure:intro-finished') {
        openingFrame.contentWindow?.postMessage({ type: 'pokeadventure:stop-intro-music' }, window.location.origin);
        if (this.openingScreen) this.openingScreen.hidden = true;
        this.titleScreen?.classList.remove('is-hidden');
        this.menuOpen = true;
        this.startBackgroundMusic();
      }
      if (event.source === this.loadingFrame?.contentWindow && event.data?.type === 'pokeadventure:loaded') {
        this.finishLoading();
      }
      if (event.source === this.battleIntroFrame?.contentWindow && event.data?.type === 'pokeadventure:battle-intro-finished') {
        this.finishBattleIntro();
      }
    });
    this.startButton = document.getElementById('start-button') as HTMLButtonElement | null ?? undefined;
    const helpButton = document.getElementById('help-button') as HTMLButtonElement | null;
    const helpPanel = document.getElementById('menu-help');
    this.customizeScreen = document.getElementById('customize-screen') ?? undefined;
    this.inventoryScreen = document.getElementById('inventory-screen') ?? undefined;
    this.inventoryContent = document.getElementById('inventory-content') ?? undefined;
    this.partyGrid = document.getElementById('party-grid') ?? undefined;
    this.setupAudio();
    if (openingFrame) {
      const introUrl = new URL('/anims/Poke%20Adventure%20%E2%80%93%20Anima%C3%A7%C3%A3o%20de%20abertura.html', window.location.origin);
      introUrl.searchParams.set('music', INTRO_MUSIC_URL);
      introUrl.searchParams.set('muted', this.musicMuted ? '1' : '0');
      openingFrame.src = introUrl.pathname + introUrl.search;
    }
    this.starterScreen = document.getElementById('starter-screen') ?? undefined;
    document.getElementById('starter-close')?.addEventListener('click', () => this.closeStarterModal());
    document.getElementById('starter-cancel')?.addEventListener('click', () => this.closeStarterModal());
    document.getElementById('starter-confirm')?.addEventListener('click', () => void this.confirmStarterSelection());
    void this.refreshPartyIndicator();
    this.loadMoney();
    this.trainer = loadTrainer();
    this.selectedCharacter = this.trainer?.character ?? 'brendan';
    this.selectedGender = this.trainer?.gender ?? getCharacter(this.selectedCharacter).gender;
    this.updateTrainerDisplays();
    this.applyTrainerCharacter();
    this.renderGenderOptions();
    this.renderCharacterGrid();
    document.getElementById('customize-button')?.addEventListener('click', () => this.openCustomization(false));
    document.getElementById('trainer-chip')?.addEventListener('click', () => this.openCustomization(false));
    document.getElementById('random-name')?.addEventListener('click', () => {
      const input = document.getElementById('trainer-name') as HTMLInputElement | null;
      if (input) input.value = randomName();
      this.updateNamePreview();
    });
    document.getElementById('trainer-name')?.addEventListener('input', () => this.updateNamePreview());
    document.querySelectorAll<HTMLButtonElement>('[data-gender]').forEach((button) => {
      button.addEventListener('click', () => {
        const gender = button.dataset.gender;
        if (gender !== 'M' && gender !== 'F') return;
        this.selectedGender = gender;
        if (getCharacter(this.selectedCharacter).gender !== gender) {
          this.selectedCharacter = CHARACTERS.find((character) => character.gender === gender)?.id ?? this.selectedCharacter;
        }
        this.renderGenderOptions();
        this.renderCharacterGrid();
        this.updateNamePreview();
      });
    });
    document.getElementById('customize-cancel')?.addEventListener('click', () => this.closeCustomization());
    document.getElementById('customize-confirm')?.addEventListener('click', () => this.confirmCustomization());
    document.querySelectorAll<HTMLButtonElement>('[data-inventory-tab]').forEach((button) => {
      button.addEventListener('click', () => {
        const tab = button.dataset.inventoryTab as InventoryTab | undefined;
        if (!tab) return;
        this.inventoryTab = tab;
        this.renderInventoryTab();
      });
    });
    document.getElementById('inventory-close')?.addEventListener('click', () => this.closeInventory());
    if (!this.titleScreen || !this.startButton) return;

    this.startButton.addEventListener('click', () => {
      if (this.gameStarted) {
        this.startBackgroundMusic();
        this.menuOpen = false;
        this.titleScreen!.classList.add('is-hidden');
        return;
      }
      if (!this.trainer) { this.openCustomization(true); return; }
      this.beginGame();
    });
    helpButton?.addEventListener('click', () => {
      if (!helpPanel) return;
      helpPanel.hidden = !helpPanel.hidden;
      helpButton.setAttribute('aria-expanded', String(!helpPanel.hidden));
    });
  }

  private setupAudio() {
    this.bgMusic = new Audio(BACKGROUND_MUSIC_URL);
    this.bgMusic.loop = true;
    this.bgMusic.volume = 0.12;
    this.battleMusic = new Audio(BATTLE_MUSIC_URL);
    this.battleMusic.loop = true;
    this.battleMusic.volume = 0.16;
    this.battleStartSound = new Audio(BATTLE_START_URL);
    this.battleStartSound.volume = 0.48;
    try { this.musicMuted = localStorage.getItem('pokeadventure:music-muted') === 'true'; } catch { this.musicMuted = false; }
    this.bgMusic.muted = this.musicMuted;
    this.battleMusic.muted = this.musicMuted;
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
    this.playMusic(this.bgMusic);
  }

  private startBattleMusic() {
    this.playMusic(this.battleMusic);
  }

  private playMusic(track?: HTMLAudioElement) {
    if (!track) return;
    if (this.activeMusic !== track) {
      this.activeMusic?.pause();
      this.activeMusic = track;
    }
    track.muted = this.musicMuted;
    if (this.musicMuted || !track.paused) return;
    void track.play().catch(() => { /* O navegador pode bloquear até haver interação. */ });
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
    (document.getElementById('opening-frame') as HTMLIFrameElement | null)?.contentWindow?.postMessage({ type: 'pokeadventure:set-intro-muted', muted: this.musicMuted }, window.location.origin);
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
    this.menuOpen = false;
    if (this.startButton) this.startButton.textContent = 'VOLTAR AO JOGO';
    this.titleScreen?.classList.add('is-hidden');
    this.customizeScreen?.setAttribute('hidden', '');
  }

  private isTextEntry(target: EventTarget | null) {
    return target instanceof HTMLElement && (target.matches('input, textarea, select') || target.isContentEditable);
  }

  private openCustomization(startAfter: boolean) {
    if (!this.customizeScreen) return;
    this.startAfterCustomize = startAfter;
    const input = document.getElementById('trainer-name') as HTMLInputElement | null;
    if (input) input.value = this.trainer?.name ?? randomName();
    this.selectedCharacter = this.trainer?.character ?? this.selectedCharacter;
    this.selectedGender = this.trainer?.gender ?? getCharacter(this.selectedCharacter).gender;
    this.renderGenderOptions();
    this.renderCharacterGrid();
    this.customizeScreen.hidden = false;
    this.titleScreen?.classList.add('is-hidden');
    this.updateNamePreview();
    input?.focus();
  }

  private closeCustomization() {
    if (this.customizeScreen) this.customizeScreen.hidden = true;
    this.titleScreen?.classList.remove('is-hidden');
    this.startAfterCustomize = false;
  }

  private renderCharacterGrid() {
    const grid = document.getElementById('character-grid');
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
        this.selectedGender = character.gender;
        this.renderGenderOptions();
        this.renderCharacterGrid();
        this.updateNamePreview();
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

  private renderGenderOptions() {
    document.querySelectorAll<HTMLButtonElement>('[data-gender]').forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.gender === this.selectedGender));
    });
  }

  /** Removes keyed green backdrops while preserving each character's 16×32 animation frames. */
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

  private updateNamePreview() {
    const input = document.getElementById('trainer-name') as HTMLInputElement | null;
    const safeName = sanitizeName(input?.value ?? '');
    const previewName = document.getElementById('preview-name');
    const previewClass = document.getElementById('preview-class');
    const hint = document.getElementById('name-hint');
    if (previewName) previewName.textContent = safeName.toUpperCase() || 'TREINADOR';
    if (previewClass) previewClass.textContent = getCharacter(this.selectedCharacter).tagline;
    if (hint) hint.textContent = safeName ? `${safeName.length} / 10 CARACTERES` : 'DIGITE UM NOME';
    const preview = document.getElementById('trainer-preview') as HTMLCanvasElement | null;
    if (preview) this.drawCharacter(preview, this.selectedCharacter);
  }

  private confirmCustomization() {
    const input = document.getElementById('trainer-name') as HTMLInputElement | null;
    const name = sanitizeName(input?.value ?? '');
    const hint = document.getElementById('name-hint');
    if (!name) {
      if (hint) hint.textContent = 'DIGITE UM NOME DE 1 A 10 CARACTERES';
      input?.focus();
      return;
    }
    this.trainer = { name, character: getCharacter(this.selectedCharacter).id, gender: this.selectedGender, id: this.trainer?.id ?? randomId() };
    saveTrainer(this.trainer);
    this.applyTrainerCharacter();
    this.updateTrainerDisplays();
    const start = this.startAfterCustomize;
    this.closeCustomization();
    if (start) {
      this.startBackgroundMusic();
      this.beginGame();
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
    const canvas = document.getElementById('chip-sprite') as HTMLCanvasElement | null;
    if (canvas) this.drawCharacter(canvas, this.trainer?.character ?? this.selectedCharacter);
  }

  private hasStarter(): boolean {
    return this.hasChosenStarter || this.playerTeam.length > 0;
  }

  private async refreshPartyIndicator() {
    try {
      const [team, starterStatus] = await Promise.all([
        battleApi.getTeam(),
        battleApi.getStarterStatus().catch(() => null),
      ]);
      this.playerTeam = team.sort((a, b) => a.slot_position - b.slot_position).slice(0, 6);
      if (starterStatus) {
        this.hasChosenStarter = starterStatus.hasChosenStarter || this.playerTeam.length > 0;
        this.starterPokemonName =
          starterStatus.starterPokemon?.nickname ?? this.playerTeam[0]?.nickname ?? null;
      } else {
        this.hasChosenStarter = this.playerTeam.length > 0;
        this.starterPokemonName = this.playerTeam[0]?.nickname ?? null;
      }
    } catch {
      // Mantém as seis bolas vazias enquanto o serviço de batalha estiver indisponível.
      this.playerTeam = [];
    }
    this.updateLabBeaconVisual();
    this.labHandles?.updateStarterTakenVisual(this.hasStarter());
    if (!this.partyGrid) return;

    this.partyGrid.replaceChildren();
    for (let index = 0; index < 6; index++) {
      const pokemon = this.playerTeam[index];
      const slot = document.createElement('div');
      slot.className = `party-slot${pokemon?.is_active ? ' is-active' : ''}${pokemon ? ' is-filled' : ''}`;
      slot.setAttribute('role', 'listitem');
      slot.setAttribute('aria-label', pokemon ? `${pokemon.nickname} (HP ${pokemon.current_hp}/${pokemon.max_hp})${pokemon.is_active ? ', Pokémon ativo' : ''}` : `Espaço vazio ${index + 1}`);
      if (pokemon) {
        slot.title = `${pokemon.nickname} · Lv.${pokemon.level} · HP ${pokemon.current_hp}/${pokemon.max_hp}`;
      }

      const ball = document.createElement('span');
      ball.className = 'party-ball';
      ball.setAttribute('aria-hidden', 'true');
      if (pokemon && pokemon.current_hp <= 0) ball.style.opacity = '0.4';
      const center = document.createElement('span');
      center.className = 'party-ball-center';
      ball.append(center);
      slot.append(ball);

      if (pokemon) {
        const sprite = document.createElement('img');
        sprite.className = 'party-sprite';
        sprite.src = pokemon.species.sprite_icon_url;
        sprite.alt = '';
        sprite.onerror = () => sprite.remove();
        slot.append(sprite);
      }

      this.partyGrid.append(slot);
    }
    if (this.inventoryOpen && this.inventoryTab === 'team') this.renderInventoryTab();
  }

  private createLocationMap(locationId: LocationId) {
    for (const object of this.plazaArt) object.destroy();
    this.plazaArt = [];
    this.stationArt?.destroy(true);
    this.stationArt = undefined;
    this.labBeacon?.destroy(true);
    this.labBeacon = undefined;
    for (const layer of this.mapLayers) layer.destroy();
    this.mapLayers = [];
    this.mapLayersByGroup = {};
    this.grassLayer = undefined;
    this.clearWildPokemon();
    this.clearTrainers();
    this.location = locationId;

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
    if (locationId === 'littleroot') {
      this.removeLittlerootSideHomes();
      for (const layer of this.mapLayersByGroup['1'] ?? []) layer.setVisible(false);
      for (const layer of this.mapLayersByGroup['3'] ?? []) {
        for (let y = 0; y < this.mapHeight; y++) for (let x = 0; x < this.mapWidth; x++) {
          const tile = layer.getTileAt(x, y);
          if (tile?.index === 6325 && LITTLEROOT_REMOVED_STATIC_SPRITE_TILES.has(`${x},${y}`)) {
            layer.removeTileAt(x, y);
          }
        }
      }
      for (const layer of this.mapLayersByGroup['2'] ?? []) {
        for (let y = 0; y < this.mapHeight; y++) for (let x = 0; x < this.mapWidth; x++) {
          const tile = layer.getTileAt(x, y);
          const isCircledPad = tile?.index === 93 && LITTLEROOT_REMOVED_PAD_TILES.has(`${x},${y}`);
          if (tile?.index === 659 || isCircledPad || (x === 15 && y === 13 && tile?.index === 205)) {
            layer.removeTileAt(x, y);
          }
        }
      }
      this.collisionLayer.removeTileAt(15, 13);
    }
    if (locationId === STATION.location) this.createStation();
    if (locationId === 'littleroot') this.createLabBeacon();
    if (locationId === 'littleroot') this.plazaArt = buildLittlerootPlaza(this, TILE, this.mapWidth, this.mapHeight);
    this.cameras.main.setBounds(0, 0, this.mapWidth * TILE, this.mapHeight * TILE);
    this.updateLocationLabel();
  }

  private updateMapZoom() {
    if (this.inBuildingInterior || !this.mapWidth || !this.scale.width) return;
    const mapPixelWidth = this.mapWidth * TILE;
    this.cameras.main.setZoom(Math.max(1, this.scale.width / mapPixelWidth));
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
      const p = point(24, 24);
      this.locationLabel.setPosition(p.x, p.y);
    }
    if (this.runStateLabel) {
      const p = point(this.scale.width - 24, 24);
      this.runStateLabel.setPosition(p.x, p.y);
    }
  }

  private loadMoney() {
    try {
      const savedMoney = localStorage.getItem(MONEY_STORAGE_KEY);
      if (savedMoney !== null) {
        const value = Number.parseInt(savedMoney, 10);
        this.money = Number.isFinite(value) && value >= 0 ? value : STARTING_MONEY;
      } else {
        localStorage.setItem(MONEY_STORAGE_KEY, String(this.money));
      }
    } catch {
      this.money = STARTING_MONEY;
    }
    const label = document.getElementById('money-value');
    if (label) label.textContent = new Intl.NumberFormat('pt-BR').format(this.money);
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

  private removeLittlerootSideHomes() {
    const sideHomes = [
      { left: 2, right: 7, top: 4, bottom: 8 },
      { left: 12, right: 17, top: 4, bottom: 8 },
    ];
    for (const home of sideHomes) {
      for (const group of ['2', '3', '4']) {
        for (const layer of this.mapLayersByGroup[group] ?? []) {
          for (let y = home.top; y <= home.bottom; y++) {
            for (let x = home.left; x <= home.right; x++) layer.removeTileAt(x, y);
          }
        }
      }
      for (let y = home.top; y <= home.bottom; y++) {
        for (let x = home.left; x <= home.right; x++) this.collisionLayer.removeTileAt(x, y);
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

    // Sandy approach lines up with the door and stays open across the tracks.
    g.fillStyle(0xc9ad72).fillRect(localX(STATION.doorX) + 12, platformY, 24, (STATION.trackY - STATION.doorFrontY + 3) * TILE);
    g.fillStyle(0xd9c68f).fillRect(localX(STATION.doorX) + 16, platformY, 16, (STATION.trackY - STATION.doorFrontY + 3) * TILE);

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

    // Small Hoenn-style station facade with a centered south-facing door.
    const buildingWidth = STATION.width * TILE;
    const buildingHeight = STATION.height * TILE;
    g.fillStyle(0x243a3c).fillRect(-8, 37, buildingWidth + 16, buildingHeight - 29);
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
    // Placa clara sobre o Laboratório de Littleroot (x=3..10, y=12..16)
    const cx = 7 * TILE;
    const cy = 11.75 * TILE;
    const container = this.add.container(cx, cy).setDepth(12);
    const plate = this.add.rectangle(0, 0, 210, 24, 0x10264a, 0.94).setStrokeStyle(2, 0xffc626);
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
      color: '#ffc626',
      backgroundColor: '#091832dd',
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
    if (this.locationLabel) this.locationLabel.setText(`HOENN  ·  ${LOCATIONS[this.location].title.toUpperCase()}`);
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
    // Feet are the sprite anchor; the small shadow stays tucked against the ground.
    const shadow = this.add.ellipse(0, -13, 18, 6, 0x243a29, 0.3);
    const figure = this.add.sprite(0, 0, 'player-brendan', 0)
      .setDisplaySize(TILE, TILE * 2).setOrigin(0.5, 1);
    this.playerSprite = figure;
    this.gridX = Math.floor(x / TILE);
    this.gridY = Math.floor(y / TILE);
    this.player = this.add.container(x, y + TILE / 2, [shadow, figure]).setDepth(5);
  }

  update() {
    if (!this.gameStarted || this.menuOpen || this.inventoryOpen || this.starterModalOpen || this.healConfirmBox || this.pokecenterHealing || !this.player || this.moving || this.battleOpen || this.messageBox) return;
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
      if (exit) {
        const along = side === 'north' || side === 'south' ? this.gridX : this.gridY;
        const edgeLength = side === 'north' || side === 'south' ? this.mapWidth : this.mapHeight;
        this.changeLocation(exit.location, exit.entry, along, edgeLength);
      }
      else this.stopPlayer();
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
      this.moving = false;
      this.player.setDepth(this.inBuildingInterior ? 8 : 4 + this.gridY / Math.max(1, this.mapHeight));
      if (!this.isMovementKeyDown()) this.stopPlayer();
      if (this.inBuildingInterior) return;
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

  private isBlocked(x: number, y: number) {
    if (this.trainers.some((t) => t.gridX === x && t.gridY === y)) return true;
    if (this.location === 'littleroot' && isLittlerootPlazaBlocked(x, y)) return true;
    if (this.location === STATION.location) {
      const stationBuilding = x >= STATION.x && x < STATION.x + STATION.width
        && y >= STATION.y && y < STATION.y + STATION.height;
      const stationTrack = y === STATION.trackY && x >= STATION.trackStartX && x <= STATION.trackEndX
        && x !== STATION.doorX;
      const stationSign = x === STATION.signX && y === STATION.signY;
      const stationBench = x === STATION.benchX && y === STATION.benchY;
      if (stationBuilding || stationTrack || stationSign || stationBench) return true;
    }
    const exitSide = x === 0 ? 'west' : x === this.mapWidth - 1 ? 'east'
      : y === 0 ? 'north' : y === this.mapHeight - 1 ? 'south' : undefined;
    if (exitSide && EXITS[this.location]?.[exitSide]) return false;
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

  private isMovementKeyDown() {
    return this.cursors.left.isDown || this.cursors.right.isDown || this.cursors.up.isDown || this.cursors.down.isDown
      || this.keys.A.isDown || this.keys.D.isDown || this.keys.W.isDown || this.keys.S.isDown;
  }

  private isInGrass(x: number, y: number) {
    return this.grassLayer?.getTileAt(x, y)?.index === GRASS_INDEX;
  }

  private changeLocation(location: LocationId, entry: Side, sourceAlong?: number, sourceEdgeLength?: number) {
    this.clearWildPokemon();
    this.clearTrainers();
    this.createLocationMap(location);
    const entryPoint = this.findEntryPoint(entry, sourceAlong, sourceEdgeLength);
    this.gridX = entryPoint.x;
    this.gridY = entryPoint.y;
    this.player.setPosition(this.gridX * TILE + TILE / 2, (this.gridY + 1) * TILE).setDepth(5);
    this.cameras.main.startFollow(this.player, true, 0.12, 0.12);
    this.lastEncounter = this.time.now;
    this.refreshWildPokemon();
    this.spawnTrainers();
  }

  private findEntryPoint(side: Side, sourceAlong?: number, sourceEdgeLength?: number) {
    const candidates: { x: number; y: number; score: number }[] = [];
    const edgeLength = side === 'north' || side === 'south' ? this.mapWidth : this.mapHeight;
    const center = sourceAlong === undefined ? Math.floor(edgeLength / 2)
      : Math.round((sourceAlong / Math.max(1, (sourceEdgeLength ?? edgeLength) - 1)) * (edgeLength - 1));
    for (let depth = 0; depth < 6; depth++) {
      for (let offset = 0; offset < edgeLength; offset++) {
        const positions = offset === 0 ? [center] : [center - offset, center + offset];
        for (const along of positions) {
          if (along < 0 || along >= edgeLength) continue;
          let x = along, y = along;
          if (side === 'north') y = depth;
          if (side === 'south') y = this.mapHeight - 1 - depth;
          if (side === 'west') x = depth;
          if (side === 'east') x = this.mapWidth - 1 - depth;
          candidates.push({ x, y, score: offset + depth * 0.6 });
        }
      }
      const open = candidates.filter((candidate) => candidate.score < edgeLength + 6 && !this.isBlocked(candidate.x, candidate.y));
      if (open.length) return open.sort((a, b) => a.score - b.score)[0];
      candidates.length = 0;
    }
    switch (side) {
      case 'north': return { x: Math.floor(this.mapWidth / 2), y: 0 };
      case 'south': return { x: Math.floor(this.mapWidth / 2), y: this.mapHeight - 1 };
      case 'west': return { x: 0, y: Math.floor(this.mapHeight / 2) };
      case 'east': return { x: this.mapWidth - 1, y: Math.floor(this.mapHeight / 2) };
    }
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
      const sprite = this.add.sprite(start.x * TILE + TILE / 2, start.y * TILE + TILE / 2, `pokemon-walk-${id}`)
        .setDisplaySize(POKEMON_DISPLAY_SIZE, POKEMON_DISPLAY_SIZE).setOrigin(0.5, 0.74).setDepth(2.5)
        .play(`pokemon-walk-cycle-${id}`);
      const roamer = { sprite, tiles };
      this.wildPokemon.push(roamer);
      this.wander(roamer);
    });
  }

  private wander(roamer: Roamer) {
    if (!roamer.sprite.active || !roamer.tiles.length) return;
    const currentX = Math.floor(roamer.sprite.x / TILE);
    const currentY = Math.floor(roamer.sprite.y / TILE);
    const nearby = roamer.tiles.filter((tile) => Math.abs(tile.x - currentX) + Math.abs(tile.y - currentY) === 1);
    const destination = Phaser.Utils.Array.GetRandom(nearby.length ? nearby : roamer.tiles);
    const x = destination.x * TILE + TILE / 2;
    const y = destination.y * TILE + TILE / 2;
    roamer.sprite.setFlipX(x > roamer.sprite.x);
    const duration = Phaser.Math.Between(1600, 2400);
    this.tweens.add({
      targets: roamer.sprite,
      scaleX: roamer.sprite.scaleX * 1.04,
      scaleY: roamer.sprite.scaleY * 0.94,
      duration: 180,
      yoyo: true,
      repeat: Math.max(3, Math.floor(duration / 360) - 1),
      ease: 'Sine.inOut',
    });
    this.tweens.add({
      targets: roamer.sprite, x, y,
      duration,
      ease: 'Sine.inOut',
      onComplete: () => this.time.delayedCall(Phaser.Math.Between(1100, 2100), () => this.wander(roamer)),
    });
  }

  private clearWildPokemon() {
    for (const wild of this.wildPokemon) {
      this.tweens.killTweensOf(wild.sprite);
      wild.sprite.destroy();
    }
    this.wildPokemon = [];
  }

  private clearTrainers() {
    for (const trainer of this.trainers) {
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
      const py = pos.y * TILE + TILE / 2;
      const shadow = this.add.ellipse(0, 14, 24, 9, 0x243a29, 0.35);
      const figure = this.add.sprite(0, -TILE / 2, 'player-brendan', 0)
        .setDisplaySize(TILE, TILE * 2)
        .setTint(spec.tint);
      const badgeBg = this.add.circle(0, -TILE - 12, 10, 0xdc2626, 0.95).setStrokeStyle(1.5, 0xffffff);
      const badgeText = this.add.text(0, -TILE - 12, '!', {
        fontFamily: 'monospace',
        fontSize: '15px',
        fontStyle: 'bold',
        color: '#ffffff',
      }).setOrigin(0.5);
      const container = this.add.container(px, py, [shadow, figure, badgeBg, badgeText])
        .setDepth(4 + pos.y / Math.max(1, this.mapHeight));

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
    if (!this.gameStarted || this.menuOpen || this.starterModalOpen || this.pokecenterHealing || this.battleOverlay.isOpen()) return;
    if (this.healConfirmBox) {
      this.resolveHealConfirmChoice();
      return;
    }
    // Space can arrive midway through a run tween; cancel it and show the idle frame.
    this.stopPlayer();
    if (this.inventoryOpen) { this.closeInventory(); return; }

    // Confirma encontros selvagens e desafios de treinadores do fluxo novo de batalha.
    if (this.battleOpen && this.pendingEncounter?.type === 'WILD') {
      const encounter = this.pendingEncounter;
      this.pendingEncounter = null;
      this.children.getByName('battle-overlay')?.destroy(true);
      this.launchRealBattle(encounter);
      return;
    }

    if (this.messageBox) {
      this.messageBox.destroy(true);
      this.messageBox = undefined;

      if (this.pendingEncounter?.type === 'TRAINER') {
        const encounter = this.pendingEncounter;
        this.pendingEncounter = null;
        this.launchRealBattle(encounter);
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
        this.pendingEncounter = { type: 'TRAINER', trainerName: trainer.name };
        const { width: viewWidth, height: viewHeight } = this.getHudViewport();
        const panelWidth = Math.min(900, viewWidth - 40);
        const centerX = this.scale.width / 2;
        const centerY = this.scale.height / 2;
        const panelLeft = centerX - panelWidth / 2;
        const panelBottom = centerY + (this.scale.height - 24 - centerY) / Math.max(0.01, this.cameras.main.zoom);
        const box = this.add.container(0, 0).setDepth(40).setScrollFactor(0);
        box.add(this.add.rectangle(centerX, panelBottom - 46, panelWidth, 92, 0x17252a, 0.96).setStrokeStyle(2, 0xfca5a5));
        box.add(this.add.text(panelLeft + 40, panelBottom - 76, `TREINADOR · ${trainer.name.toUpperCase()}`, {
          fontFamily: 'monospace', fontSize: '18px', color: '#fca5a5',
        }));
        box.add(this.add.text(panelLeft + 40, panelBottom - 56, trainer.challengeText, {
          fontFamily: 'sans-serif', fontSize: '25px', color: '#f2f0dc', wordWrap: { width: panelWidth - 120 },
        }));
        box.add(this.add.text(panelLeft + panelWidth - 145, panelBottom - 20, 'ESPAÇO · BATALHAR ›', {
          fontFamily: 'monospace', fontSize: '16px', color: '#fca5a5',
        }));
        this.messageBox = box;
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
              `Parabéns por escolher ${partner}! Com física, estratégia e dedicação vocês irão longe. Desejo uma excelente jornada por Hoenn!`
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
          const teamCount = this.playerTeam.length;
          const healthyCount = this.playerTeam.filter((p) => p.current_hp > 0).length;
          this.showMessage(
            'PC DO CENTRO POKÉMON',
            teamCount > 0
              ? `Sistema de Armazenamento Pokémon conectado! Equipe atual: ${teamCount} Pokémon (${healthyCount} prontos para batalha).`
              : 'Sistema de Armazenamento Pokémon conectado! Nenhum Pokémon registrado na equipe ainda.'
          );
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

  private showMessage(title: string, message: string) {
    const { width: viewWidth, height: viewHeight } = this.getHudViewport();
    const panelWidth = Math.min(900, viewWidth - 40);
    const centerX = this.scale.width / 2;
    const centerY = this.scale.height / 2;
    const panelLeft = centerX - panelWidth / 2;
    const panelBottom = centerY + (this.scale.height - 24 - centerY) / Math.max(0.01, this.cameras.main.zoom);
    const box = this.add.container(0, 0).setDepth(40).setScrollFactor(0);
    box.add(this.add.rectangle(centerX, panelBottom - 41, panelWidth, 82, 0x17252a, 0.96).setStrokeStyle(2, 0x90b889));
    box.add(this.add.text(panelLeft + 40, panelBottom - 68, title, { fontFamily: 'monospace', fontSize: '18px', color: '#b6e58c' }));
    box.add(this.add.text(panelLeft + 40, panelBottom - 49, message, {
      fontFamily: 'sans-serif',
      fontSize: '26px',
      color: '#f2f0dc',
      wordWrap: { width: panelWidth - 110 },
    }));
    box.add(this.add.text(panelLeft + panelWidth - 112, panelBottom - 20, 'ESPAÇO  ›', { fontFamily: 'monospace', fontSize: '16px', color: '#a6c2a4' }));
    this.messageBox = box;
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
    if (this.collisionLayer.getTileAt(frontX, frontY)?.index !== 1) return undefined;

    // Buildings have a broad collision footprint; this keeps trees, rocks, and signs from acting like doors.
    let solidTiles = 0;
    for (let y = frontY - 2; y <= frontY + 2; y++) {
      for (let x = frontX - 2; x <= frontX + 2; x++) {
        if (this.collisionLayer.getTileAt(x, y)?.index === 1) solidTiles++;
      }
    }
    if (solidTiles < 5) return undefined;

    // Primeira casa / Laboratório do cientista Carlos Henrique em Littleroot (x=3..10, y=12..16)
    if (this.location === 'littleroot') {
      const isLab = frontX >= 3 && frontX <= 10 && frontY >= 12 && frontY <= 16;
      if (isLab) return { title: 'LABORATÓRIO' };
    }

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
        return { title: 'CASA DE HOENN' };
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
    return { title: 'CASA DE HOENN' };
  }

  private enterBuilding(title: string) {
    this.inBuildingInterior = true;
    this.currentInteriorTitle = title;
    this.savedOverworldPosition = { x: this.gridX, y: this.gridY, width: this.mapWidth, height: this.mapHeight };
    for (const layer of this.mapLayers) layer.setVisible(false);
    for (const wild of this.wildPokemon) wild.sprite.setVisible(false);
    for (const trainer of this.trainers) trainer.container.setVisible(false);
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
    for (const layer of this.mapLayers) layer.setVisible(true);
    for (const wild of this.wildPokemon) wild.sprite.setVisible(true);
    for (const trainer of this.trainers) trainer.container.setVisible(true);
    this.labBeacon?.setVisible(true);
    this.cameras.main.setBounds(0, 0, this.mapWidth * TILE, this.mapHeight * TILE).startFollow(this.player, true, 0.12, 0.12);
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
          ? this.pokecenterHandles.playHealAnimation(Math.max(1, this.playerTeam.length))
          : Promise.resolve(),
      ]);
      this.playerTeam = healRes.team.sort((a, b) => a.slot_position - b.slot_position).slice(0, 6);
      await this.refreshPartyIndicator();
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
      this.discoveredPokemon.add(res.pokemon.species.pokedex_number);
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

  private openInventory() {
    if (!this.inventoryScreen) return;
    this.inventoryOpen = true;
    this.inventoryScreen.hidden = false;
    const location = document.getElementById('inventory-location');
    if (location) location.textContent = `${LOCATIONS[this.location].title.toUpperCase()} · TAB / ESC FECHA`;
    this.renderInventoryTab();
  }

  private renderInventoryTab() {
    const content = this.inventoryContent;
    if (!content) return;
    content.replaceChildren();
    document.querySelectorAll<HTMLButtonElement>('[data-inventory-tab]').forEach((button) => {
      const active = button.dataset.inventoryTab === this.inventoryTab;
      button.classList.toggle('active', active);
      button.setAttribute('aria-selected', String(active));
    });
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
    if (this.inventoryTab === 'profile') {
      heading(`TREINADOR · ${this.trainer?.name.toUpperCase() ?? 'SEM PERFIL'}`);
      line(`VISUAL: ${getCharacter(this.trainer?.character ?? this.selectedCharacter).name}`);
      line(`ID: ${this.trainer?.id ?? '—'}`);
      heading('INSÍGNIAS · 0 / 8');
      const badges = document.createElement('div');
      badges.className = 'badge-grid';
      BADGES.forEach((badge) => {
        const item = document.createElement('span');
        item.className = 'badge-chip locked';
        item.textContent = `◇ ${badge}`;
        badges.append(item);
      });
      content.append(badges);
    } else if (this.inventoryTab === 'team') {
      heading(`SEU TIME · ${this.playerTeam.length} / 6`);
      if (!this.playerTeam.length) {
        line('Seu time ainda está vazio.');
        line('Encontre Pokémon nas áreas de grama alta para iniciar sua equipe.');
      } else {
        this.playerTeam.forEach((pokemon) => {
          const row = document.createElement('div');
          row.className = 'inventory-pokemon-row';
          const sprite = document.createElement('img');
          sprite.src = pokemon.species.sprite_icon_url;
          sprite.alt = '';
          const details = document.createElement('span');
          details.textContent = `${pokemon.nickname} · Nv. ${pokemon.level} · HP ${pokemon.current_hp}/${pokemon.max_hp}${pokemon.is_active ? ' · EM USO' : ''}`;
          row.append(sprite, details);
          content.append(row);
        });
      }
    } else if (this.inventoryTab === 'bag') {
      heading('ITENS');
      BAG_POCKETS.forEach((pocket) => {
        const row = document.createElement('div');
        row.className = 'inventory-item-row';
        const icon = document.createElement('span');
        icon.className = `pocket-icon ${pocket.icon}`;
        icon.setAttribute('aria-hidden', 'true');
        const label = document.createElement('div');
        const pocketName = document.createElement('strong');
        pocketName.textContent = pocket.name;
        const contents = document.createElement('span');
        contents.textContent = pocket.items.length
          ? pocket.items.map((item) => `${item.name} × ${item.qty}`).join(' · ')
          : 'Nenhum item';
        label.append(pocketName, contents);
        row.append(icon, label);
        content.append(row);
      });
    } else if (this.inventoryTab === 'dex') {
      heading(`POKÉDEX · ${this.discoveredPokemon.size} REGISTRADOS`);
      const ids = [...this.discoveredPokemon].sort((a, b) => a - b);
      if (!ids.length) line('Ainda sem registros. Encontre Pokémon durante a exploração.');
      ids.forEach((id) => {
        const row = document.createElement('div');
        row.className = 'inventory-pokemon-row';
        const sprite = document.createElement('img');
        sprite.alt = '';
        sprite.loading = 'lazy';
        sprite.src = `https://archives.bulbagarden.net/wiki/Special:FilePath/Ani${String(id).padStart(3, '0')}MS.png`;
        sprite.addEventListener('error', () => sprite.remove(), { once: true });
        const name = document.createElement('span');
        name.textContent = `#${String(id).padStart(3, '0')}  ${SPECIES[id] ?? 'Pokémon'}`;
        row.append(sprite, name);
        content.append(row);
      });
    } else if (this.inventoryTab === 'settings') {
      heading('CONFIGURAÇÕES');
      line('MÚSICA DE FUNDO · VOLUME BAIXO');
      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'music-setting-toggle';
      toggle.setAttribute('aria-pressed', String(!this.musicMuted));
      toggle.textContent = this.musicMuted ? 'ATIVAR MÚSICA' : 'MUTAR MÚSICA';
      toggle.addEventListener('click', () => this.toggleBackgroundMusic());
      content.append(toggle);
      line(`MÚSICA: ${this.musicMuted ? 'MUTADA' : 'ATIVADA'}`);
    } else {
      heading('MAPA DE HOENN');
      const exits = Object.values(EXITS[this.location] ?? {}).map((exit) => LOCATIONS[exit.location].title.toUpperCase());
      line(`VOCÊ ESTÁ EM: ${LOCATIONS[this.location].title.toUpperCase()}`);
      line('PRÓXIMOS CAMINHOS');
      exits.length ? exits.forEach(line) : line('Nenhuma saída mapeada neste local.');
      line('Atravesse as bordas da área para continuar.');
    }
  }

  private closeInventory() {
    this.inventoryOpen = false;
    if (this.inventoryScreen) this.inventoryScreen.hidden = true;
  }

  private openBattle() {
    if (!this.hasStarter()) return;
    const species = WILD_BY_LOCATION[this.location] ?? [];
    if (!species.length) return;
    this.lastEncounter = this.time.now;
    this.battleOpen = true;
    document.getElementById('party-indicator')?.classList.add('is-hidden');
    this.stopPlayer();

    const available = species.filter((id) => id !== this.lastWildId && this.textures.exists(`pokemon-${id}`));
    const encounterId = Phaser.Utils.Array.GetRandom(available.length ? available : species);
    this.lastWildId = encounterId;
    this.discoveredPokemon.add(encounterId);
    const name = SPECIES[encounterId] ?? `Pokémon #${encounterId}`;
    // Encontros selvagens nos matinhos iniciais variam entre Level 5 e Level 15
    const level = Phaser.Math.Between(5, 15);

    this.pendingEncounter = {
      type: 'WILD',
      speciesId: encounterId,
      speciesName: name,
      level,
    };

    const { width: viewWidth, height: viewHeight } = this.getHudViewport();
    const uiScale = 1.3 * Math.min(1, viewWidth / 900, viewHeight / 500);
    const panelWidth = 572 * uiScale;
    const panelHeight = 318 * uiScale;
    const centerX = this.scale.width / 2;
    const centerY = this.scale.height / 2;
    const left = centerX - panelWidth / 2;
    const top = centerY - panelHeight / 2;
    const overlay = this.add.container(0, 0).setDepth(30).setName('battle-overlay').setScrollFactor(0);
    overlay.add(this.add.rectangle(centerX, centerY, viewWidth, viewHeight, 0x101a23, 0.88));
    overlay.add(this.add.rectangle(centerX, centerY, panelWidth, panelHeight, 0x23343a).setStrokeStyle(2, 0xb6ce99));
    overlay.add(this.add.text(left + 46 * uiScale, top + 35 * uiScale, 'UM DESAFIO SELVAGEM!', { fontFamily: 'monospace', fontSize: `${19 * uiScale / 1.3}px`, color: '#c4e69b' }));
    if (this.textures.exists(`pokemon-${encounterId}`)) overlay.add(this.add.image(left + panelWidth - 96 * uiScale, top + 130 * uiScale, `pokemon-${encounterId}`).setDisplaySize(112 * uiScale, 112 * uiScale));
    overlay.add(this.add.text(left + panelWidth - 205 * uiScale, top + 190 * uiScale, `${name.toUpperCase()}  Nv. ${level}`, { fontFamily: 'monospace', fontSize: `${19 * uiScale / 1.3}px`, color: '#eff1d9' }));
    overlay.add(this.add.text(left + 56 * uiScale, top + panelHeight - 72 * uiScale, `Um ${name} selvagem apareceu!`, { fontFamily: 'sans-serif', fontSize: `${26 * uiScale / 1.3}px`, color: '#f5f1db' }));
    overlay.add(this.add.text(left + 56 * uiScale, top + panelHeight - 22 * uiScale, 'ESPAÇO  ·  CONTINUAR', { fontFamily: 'monospace', fontSize: `${17 * uiScale / 1.3}px`, color: '#b6e58c' }));
  }

  private launchRealBattle(encounter: PendingEncounter) {
    if (!this.hasStarter()) {
      this.battleOpen = false;
      this.pendingEncounter = null;
      this.showMessage(
        'SEM POKÉMON NO TIME',
        'Visite o Laboratório do cientista Carlos Henrique em Littleroot para escolher seu primeiro Pokémon!'
      );
      return;
    }
    this.battleOpen = true;
    this.stopPlayer();
    this.tweens.pauseAll();

    if (this.input.keyboard) {
      this.input.keyboard.resetKeys();
      this.input.keyboard.enabled = false;
    }

    this.activeMusic?.pause();
    this.battleStartSound?.pause();
    if (this.battleStartSound) {
      this.battleStartSound.currentTime = 0;
      void this.battleStartSound.play().catch(() => { /* O efeito não bloqueia a transição. */ });
    }

    this.pendingBattleIntro = encounter;
    if (this.battleIntroScreen && this.battleIntroFrame) {
      const introUrl = new URL(BATTLE_INTRO_URL, window.location.href);
      introUrl.searchParams.set('embed', '1');
      introUrl.searchParams.set('a', this.trainer?.name ?? 'Treinador');
      introUrl.searchParams.set('b', encounter.type === 'WILD' ? encounter.speciesName : encounter.trainerName);
      introUrl.searchParams.set('session', String(Date.now()));
      this.battleIntroScreen.hidden = false;
      this.battleIntroFrame.src = introUrl.pathname + introUrl.search;
      window.clearTimeout(this.battleIntroTimeout);
      this.battleIntroTimeout = window.setTimeout(() => this.finishBattleIntro(), 8200);
      return;
    }
    this.finishBattleIntro();
  }

  private finishBattleIntro() {
    if (!this.battleOpen || !this.pendingBattleIntro) return;
    window.clearTimeout(this.battleIntroTimeout);
    this.battleIntroTimeout = undefined;
    if (this.battleIntroScreen) this.battleIntroScreen.hidden = true;
    if (this.battleIntroFrame) this.battleIntroFrame.src = 'about:blank';
    const encounter = this.pendingBattleIntro;
    this.pendingBattleIntro = null;
    this.startBattleMusic();

    const params =
      encounter.type === 'WILD'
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

    void this.battleOverlay.open(params, () => {
      this.battleOpen = false;
      document.getElementById('party-indicator')?.classList.remove('is-hidden');
      this.pendingEncounter = null;
      this.lastEncounter = this.time.now;
      this.tweens.resumeAll();
      this.startBackgroundMusic();

      if (this.input.keyboard) {
        this.input.keyboard.enabled = true;
        this.input.keyboard.resetKeys();
      }
    });
  }
}

new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  width: VIEW_WIDTH,
  height: VIEW_HEIGHT,
  pixelArt: true,
  backgroundColor: '#83ad69',
  scale: { mode: Phaser.Scale.RESIZE, autoCenter: Phaser.Scale.CENTER_BOTH },
  scene: [RouteScene],
});
