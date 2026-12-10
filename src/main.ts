import Phaser from 'phaser';
import { BattleArena } from './battle/engine/BattleArena';
import './style.css';

const SOURCE_TILE = 16;
const MAP_SCALE = 3;
const TILE = SOURCE_TILE * MAP_SCALE;
const VIEW_WIDTH = 960;
const VIEW_HEIGHT = 576;
const POKEMON_DISPLAY_SIZE = 86;
const GRASS_INDEX = 95; // Phaser preserves Tiled's global tile ID (GID).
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
connect('oldale', 'east', 'route102', 'east');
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
  private battleOpen = false;
  private pendingEncounter: PendingEncounter | null = null;
  private messageBox?: Phaser.GameObjects.Container;
  private lastEncounter = 0;
  private lastWildId?: number;
  private mapLayers: Phaser.Tilemaps.TilemapLayer[] = [];
  private collisionLayer!: Phaser.Tilemaps.TilemapLayer;
  private grassLayer?: Phaser.Tilemaps.TilemapLayer;
  private wildPokemon: Roamer[] = [];
  private trainers: ActiveTrainer[] = [];
  private locationLabel!: Phaser.GameObjects.Text;
  private runStateLabel!: Phaser.GameObjects.Text;

  constructor() { super('route'); }

  preload() {
    this.load.image('hoenn-overworld', '/assets/gracidea/tileset.png');
    for (const [id, location] of Object.entries(LOCATIONS)) {
      this.load.tilemapTiledJSON(`map-${id}`, `/assets/gracidea/hoenn/${location.file}.json`);
    }
    for (const id of Object.keys(SPECIES).map(Number)) {
      this.load.image(`pokemon-${id}`, `/assets/pokemon/${id}.png`);
      this.load.spritesheet(`pokemon-walk-${id}`, `/assets/pokemon/animated/${id}.png`, { frameWidth: 96, frameHeight: 96 });
    }
    this.load.spritesheet('player-brendan', '/assets/brendan-walking-alpha.png', { frameWidth: 16, frameHeight: 32 });
    this.load.spritesheet('player-brendan-running', '/assets/brendan-running-alpha.png', { frameWidth: 16, frameHeight: 32 });
  }

  create() {
    this.battleOverlay = new BattleArena('battle-root');
    this.cameras.main.setBackgroundColor('#78a665');
    this.createPlayerAnimations();
    this.createPokemonAnimations();
    this.createLocationMap('littleroot');
    this.locationLabel = this.add.text(26, 22, '', {
      fontFamily: 'monospace', fontSize: '12px', color: '#f3f3d8',
      backgroundColor: '#203c32dd', padding: { x: 10, y: 7 },
    }).setDepth(20).setScrollFactor(0);
    this.updateLocationLabel();
    this.runStateLabel = this.add.text(VIEW_WIDTH - 168, 22, 'CORRIDA OFF', {
      fontFamily: 'monospace', fontSize: '10px', color: '#f3f3d8',
      backgroundColor: '#203c32dd', padding: { x: 9, y: 7 },
    }).setDepth(20).setScrollFactor(0);
    this.add.text(24, VIEW_HEIGHT - 36, 'SETAS / WASD  ·  SHIFT ALTERNA CORRIDA  ·  ESPAÇO INTERAGE  ·  SAÍDAS NAS BORDAS', {
      fontFamily: 'monospace', fontSize: '9px', color: '#eef4d9',
      backgroundColor: '#203c32cc', padding: { x: 9, y: 6 },
    }).setDepth(20).setScrollFactor(0);
    // Start beside the house path, not on top of the fixed map-person marker.
    this.createPlayer(10 * TILE + TILE / 2, 13 * TILE + TILE / 2);

    if (this.input.keyboard) {
      this.cursors = this.input.keyboard.createCursorKeys();
      this.keys = this.input.keyboard.addKeys('W,A,S,D,SPACE') as Record<string, Phaser.Input.Keyboard.Key>;
      this.input.keyboard.on('keydown-SHIFT', (event: KeyboardEvent) => {
        if (event.repeat || this.battleOpen || this.battleOverlay.isOpen()) return;
        this.runningToggle = !this.runningToggle;
        this.runStateLabel.setText(`CORRIDA ${this.runningToggle ? 'ON' : 'OFF'}`);
      });
      this.input.keyboard.on('keydown-SPACE', () => this.interact());
    }
    this.cameras.main.setBounds(0, 0, this.mapWidth * TILE, this.mapHeight * TILE);
    this.cameras.main.startFollow(this.player, true, 0.12, 0.12);
    this.refreshWildPokemon();
    this.spawnTrainers();
  }

  private createLocationMap(locationId: LocationId) {
    for (const layer of this.mapLayers) layer.destroy();
    this.mapLayers = [];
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
      if (layerGroup === '2' && !this.grassLayer
        && dataLayer.data.some((row) => row.some((tile) => tile.index === GRASS_INDEX))) this.grassLayer = layer;
    }
    const collision = tilemap.createLayer('collision', tileset, 0, 0);
    if (!collision) throw new Error(`Camada de colisão ausente em ${locationId}.`);
    this.collisionLayer = collision.setScale(MAP_SCALE).setVisible(false);
    this.mapLayers.push(this.collisionLayer);
    this.mapWidth = tilemap.width;
    this.mapHeight = tilemap.height;
    this.cameras.main.setBounds(0, 0, this.mapWidth * TILE, this.mapHeight * TILE);
    this.updateLocationLabel();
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
    const directions = [
      { name: 'down', frames: [0, 3, 4] },
      { name: 'up', frames: [1, 5, 6] },
      { name: 'side', frames: [2, 7, 8] },
    ];
    const styles = [
      { name: 'walk', texture: 'player-brendan', frameRate: 8 },
      { name: 'run', texture: 'player-brendan-running', frameRate: 12 },
    ];
    for (const direction of directions) for (const style of styles) {
      this.anims.create({
        key: `brendan-${style.name}-${direction.name}`,
        frames: this.anims.generateFrameNumbers(style.texture, { frames: direction.frames }),
        frameRate: style.frameRate,
        repeat: -1,
      });
    }
  }

  private createPlayer(x: number, y: number) {
    const shadow = this.add.ellipse(0, 14, 24, 9, 0x243a29, 0.35);
    const figure = this.add.sprite(0, -TILE / 2, 'player-brendan', 0).setDisplaySize(TILE, TILE * 2);
    this.playerSprite = figure;
    this.gridX = Math.floor(x / TILE);
    this.gridY = Math.floor(y / TILE);
    this.player = this.add.container(x, y, [shadow, figure]).setDepth(5);
    this.tweens.add({ targets: figure, y: -TILE / 2 - 1, duration: 1100, yoyo: true, repeat: -1, ease: 'Sine.inOut' });
  }

  update() {
    if (!this.player || this.moving || this.battleOpen || this.messageBox) return;
    let dx = 0, dy = 0;
    if (this.cursors.left.isDown || this.keys.A.isDown) dx = -1;
    else if (this.cursors.right.isDown || this.keys.D.isDown) dx = 1;
    else if (this.cursors.up.isDown || this.keys.W.isDown) dy = -1;
    else if (this.cursors.down.isDown || this.keys.S.isDown) dy = 1;
    if (!dx && !dy) return;

    const direction = this.facePlayer(dx, dy);
    const nextGridX = this.gridX + dx;
    const nextGridY = this.gridY + dy;
    const side = this.outsideSide(nextGridX, nextGridY);
    if (side) {
      const exit = EXITS[this.location]?.[side];
      if (exit) this.changeLocation(exit.location, exit.entry);
      else this.stopPlayer();
      return;
    }
    if (this.isBlocked(nextGridX, nextGridY)) { this.stopPlayer(); return; }

    const running = this.runningToggle;
    this.playerSprite.play(`brendan-${running ? 'run' : 'walk'}-${direction}`, true);
    const nx = nextGridX * TILE + TILE / 2;
    const ny = nextGridY * TILE + TILE / 2;
    this.moving = true;
    this.tweens.add({ targets: this.player, x: nx, y: ny, duration: running ? 150 : 248, ease: 'Linear', onComplete: () => {
      this.gridX = nextGridX;
      this.gridY = nextGridY;
      this.moving = false;
      this.player.setDepth(4 + this.gridY / Math.max(1, this.mapHeight));
      if (!this.isMovementKeyDown()) this.stopPlayer();
      if (this.isInGrass(this.gridX, this.gridY) && WILD_BY_LOCATION[this.location]?.length
        && this.time.now - this.lastEncounter > 1500 && Math.random() < 0.12) this.openBattle();
    }});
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
    const exitSide = x === 0 ? 'west' : x === this.mapWidth - 1 ? 'east'
      : y === 0 ? 'north' : y === this.mapHeight - 1 ? 'south' : undefined;
    if (exitSide && EXITS[this.location]?.[exitSide]) return false;
    const code = this.collisionLayer.getTileAt(x, y)?.index;
    if (code === 1) return true; // solid tile from object, cliff, fence, or building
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
    this.playerSprite.anims.stop();
    this.playerSprite.setFrame(this.facingFrame);
  }

  private isMovementKeyDown() {
    return this.cursors.left.isDown || this.cursors.right.isDown || this.cursors.up.isDown || this.cursors.down.isDown
      || this.keys.A.isDown || this.keys.D.isDown || this.keys.W.isDown || this.keys.S.isDown;
  }

  private isInGrass(x: number, y: number) {
    return this.grassLayer?.getTileAt(x, y)?.index === GRASS_INDEX;
  }

  private changeLocation(location: LocationId, entry: Side) {
    this.clearWildPokemon();
    this.clearTrainers();
    this.createLocationMap(location);
    const entryPoint = this.findEntryPoint(entry);
    this.gridX = entryPoint.x;
    this.gridY = entryPoint.y;
    this.player.setPosition(this.gridX * TILE + TILE / 2, this.gridY * TILE + TILE / 2).setDepth(5);
    this.cameras.main.startFollow(this.player, true, 0.12, 0.12);
    this.lastEncounter = this.time.now;
    this.refreshWildPokemon();
    this.spawnTrainers();
  }

  private findEntryPoint(side: Side) {
    const candidates: { x: number; y: number; score: number }[] = [];
    const edgeLength = side === 'north' || side === 'south' ? this.mapWidth : this.mapHeight;
    const center = Math.floor(edgeLength / 2);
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
        fontSize: '12px',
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
    if (this.battleOverlay.isOpen()) return;

    // 1. Se há um aviso de encontro selvagem aberto, ESPAÇO inicia a batalha real
    if (this.battleOpen && this.pendingEncounter?.type === 'WILD') {
      const encounter = this.pendingEncounter;
      this.pendingEncounter = null;
      this.children.getByName('battle-overlay')?.destroy(true);
      this.launchRealBattle(encounter);
      return;
    }

    // 2. Se há uma caixa de diálogo aberta (info do mapa ou desafio de treinador)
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

    // 3. Verifica se há um treinador NPC adjacente para iniciar diálogo de desafio
    const trainer = this.findAdjacentTrainer();
    if (trainer) {
      this.pendingEncounter = { type: 'TRAINER', trainerName: trainer.name };
      const box = this.add.container(0, 0).setDepth(40).setScrollFactor(0);
      box.add(this.add.rectangle(480, 504, 900, 92, 0x17252a, 0.96).setStrokeStyle(2, 0xfca5a5));
      box.add(this.add.text(60, 474, `TREINADOR · ${trainer.name.toUpperCase()}`, {
        fontFamily: 'monospace', fontSize: '11px', color: '#fca5a5',
      }));
      box.add(this.add.text(60, 494, trainer.challengeText, {
        fontFamily: 'sans-serif', fontSize: '15px', color: '#f2f0dc', wordWrap: { width: 780 },
      }));
      box.add(this.add.text(792, 530, 'ESPAÇO · BATALHAR ›', {
        fontFamily: 'monospace', fontSize: '9px', color: '#fca5a5',
      }));
      this.messageBox = box;
      return;
    }

    // 4. Diálogo padrão de exploração do mapa
    const box = this.add.container(0, 0).setDepth(40).setScrollFactor(0);
    box.add(this.add.rectangle(480, 508, 900, 82, 0x17252a, 0.96).setStrokeStyle(2, 0x90b889));
    box.add(this.add.text(60, 481, LOCATIONS[this.location].title.toUpperCase(), { fontFamily: 'monospace', fontSize: '11px', color: '#b6e58c' }));
    box.add(this.add.text(60, 500, 'Explore as trilhas, desafie treinadores (!) com ESPAÇO e procure Pokémon na grama alta.', { fontFamily: 'sans-serif', fontSize: '16px', color: '#f2f0dc' }));
    box.add(this.add.text(858, 530, 'ESPAÇO  ›', { fontFamily: 'monospace', fontSize: '9px', color: '#a6c2a4' }));
    this.messageBox = box;
  }

  private openBattle() {
    const species = WILD_BY_LOCATION[this.location] ?? [];
    if (!species.length) return;
    this.lastEncounter = this.time.now;
    this.battleOpen = true;
    this.stopPlayer();

    const available = species.filter((id) => id !== this.lastWildId && this.textures.exists(`pokemon-${id}`));
    const encounterId = Phaser.Utils.Array.GetRandom(available.length ? available : species);
    this.lastWildId = encounterId;
    const name = SPECIES[encounterId] ?? `Pokémon #${encounterId}`;
    const level = 3;

    this.pendingEncounter = {
      type: 'WILD',
      speciesId: encounterId,
      speciesName: name,
      level,
    };

    const overlay = this.add.container(0, 0).setDepth(30).setName('battle-overlay').setScrollFactor(0);
    overlay.add(this.add.rectangle(VIEW_WIDTH / 2, VIEW_HEIGHT / 2, VIEW_WIDTH, VIEW_HEIGHT, 0x101a23, 0.88));
    overlay.add(this.add.rectangle(480, 289, 572, 318, 0x23343a).setStrokeStyle(2, 0xb6ce99));
    overlay.add(this.add.text(240, 165, 'UM DESAFIO SELVAGEM!', { fontFamily: 'monospace', fontSize: '12px', color: '#c4e69b' }));
    if (this.textures.exists(`pokemon-${encounterId}`)) overlay.add(this.add.image(670, 260, `pokemon-${encounterId}`).setDisplaySize(112, 112));
    overlay.add(this.add.text(592, 320, `${name.toUpperCase()}  Nv. ${level}`, { fontFamily: 'monospace', fontSize: '12px', color: '#eff1d9' }));
    overlay.add(this.add.text(250, 376, `Um ${name} selvagem apareceu!`, { fontFamily: 'sans-serif', fontSize: '17px', color: '#f5f1db' }));
    overlay.add(this.add.text(250, 430, 'ESPAÇO  ·  CONTINUAR', { fontFamily: 'monospace', fontSize: '10px', color: '#b6e58c' }));
  }

  private launchRealBattle(encounter: PendingEncounter) {
    this.battleOpen = true;
    this.stopPlayer();
    this.tweens.pauseAll();

    if (this.input.keyboard) {
      this.input.keyboard.resetKeys();
      this.input.keyboard.enabled = false;
    }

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
      this.pendingEncounter = null;
      this.lastEncounter = this.time.now;
      this.tweens.resumeAll();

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
