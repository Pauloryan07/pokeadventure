import type Phaser from 'phaser';
import { sharedNatureSprites, type TreeStyle } from './battle/engine/natureSprites';
import type { ArenaTheme } from './battle/engine/types';
import {
  drawBattleFlowerCluster,
  drawBattleGroundShadow,
  drawOrganicTallGrassCell,
  fillPixelEllipse,
  hash2d,
  locationSeed,
  paintOrganicBaseGround,
  paintOrganicDirtMask,
  pickVariedTreeStyle,
} from './overworldArt';

type Cell = { x: number; y: number };
type Tree = Cell & { style: TreeStyle };
type Footprint = { x: number; y: number; width: number; height: number };
type Prop = Cell & { kind: 'fence' | 'mail' | 'sign' | 'rock' | 'flowers' };
type StartingMap = 'littleroot' | 'route101';
type Portal = { minX: number; maxX: number; arrival: Cell };

export const STARTING_PORTALS: Partial<Record<string, Partial<Record<'north' | 'south', Portal>>>> = {
  littleroot: { north: { minX: 10, maxX: 12, arrival: { x: 11, y: 1 } } },
  route101: {
    north: { minX: 8, maxX: 10, arrival: { x: 9, y: 1 } },
    south: { minX: 10, maxX: 12, arrival: { x: 11, y: 18 } } },
  oldale: { south: { minX: 8, maxX: 10, arrival: { x: 9, y: 18 } } },
};

const LAB: Footprint = { x: 3, y: 12, width: 7, height: 5 };
export const LITTLEROOT_LAB_DOOR: Cell = { x: 7, y: 16 };
const HOMES: Footprint[] = [
  { x: 2, y: 4, width: 5, height: 5 },
  { x: 13, y: 4, width: 5, height: 5 },
];
const TOWN_PROPS: Prop[] = [
  { x: 7, y: 9, kind: 'mail' }, { x: 14, y: 9, kind: 'mail' },
  { x: 8, y: 4, kind: 'fence' }, { x: 9, y: 4, kind: 'fence' },
  { x: 15, y: 3, kind: 'fence' }, { x: 16, y: 3, kind: 'fence' },
  { x: 13, y: 3, kind: 'sign' },
  { x: 3, y: 17, kind: 'flowers' }, { x: 4, y: 17, kind: 'flowers' },
  { x: 5, y: 17, kind: 'flowers' }, { x: 14, y: 10, kind: 'flowers' },
  { x: 15, y: 10, kind: 'flowers' }, { x: 16, y: 10, kind: 'flowers' },
  { x: 3, y: 9, kind: 'flowers' }, { x: 17, y: 9, kind: 'flowers' },
];
const ROUTE_PROPS: Prop[] = [
  { x: 6, y: 3, kind: 'sign' }, { x: 14, y: 3, kind: 'rock' },
  { x: 4, y: 8, kind: 'rock' }, { x: 15, y: 12, kind: 'rock' },
  { x: 6, y: 15, kind: 'rock' }, { x: 13, y: 17, kind: 'sign' },
  { x: 10, y: 3, kind: 'flowers' }, { x: 5, y: 12, kind: 'flowers' },
  { x: 13, y: 10, kind: 'flowers' }, { x: 15, y: 16, kind: 'flowers' },
];
const ROUTE_GRASS: Footprint[] = [
  { x: 3, y: 4, width: 3, height: 2 }, { x: 4, y: 6, width: 3, height: 1 },
  { x: 12, y: 5, width: 4, height: 2 }, { x: 13, y: 7, width: 3, height: 1 },
  { x: 2, y: 12, width: 3, height: 2 }, { x: 3, y: 14, width: 2, height: 1 },
  { x: 14, y: 13, width: 3, height: 2 }, { x: 14, y: 15, width: 2, height: 1 },
];
const PLAZA_FIXTURES: Footprint[] = [11, 14, 17].map((y) => ({ x: 12, y, width: 3, height: 1 }));

const contains = (area: Footprint, x: number, y: number) =>
  x >= area.x && x < area.x + area.width && y >= area.y && y < area.y + area.height;

function forest(location: StartingMap, width: number, height: number): Tree[] {
  const seed = locationSeed(location);
  const trees: Tree[] = [];
  const add = (x: number, y: number, style?: TreeStyle) =>
    trees.push({ x, y, style: style ?? pickVariedTreeStyle(x, y, seed, false) });

  for (const side of ['north', 'south'] as const) {
    const passage = STARTING_PORTALS[location]?.[side];
    const y = side === 'north' ? 0 : height - 1;
    for (let x = 0; x < (passage?.minX ?? width); x += 2) add(x, y);
    if (passage) for (let x = passage.maxX + 1; x < width; x += 2) add(x, y);
  }
  for (let y = 1; y < height - 1; y++) {
    add(-1, y, pickVariedTreeStyle(-1, y, seed, y % 3 === 0));
    add(width - 1, y, pickVariedTreeStyle(width - 1, y, seed + 7, y % 3 === 1));
  }
  if (location === 'littleroot') {
    for (const x of [1, 3, 5, 7, 14, 16, 18]) add(x, 1, pickVariedTreeStyle(x, 1, seed + 19, x % 4 === 1));
    add(1, 12, 'WIDE');
    add(17, 15, 'PINE');
    add(5, 19, 'BROADLEAF_DEEP');
  } else {
    for (const [x, y] of [[1, 2], [3, 2], [15, 2], [17, 3], [1, 7], [0, 10], [2, 11],
      [17, 8], [16, 10], [17, 11], [1, 16], [3, 17], [6, 18], [15, 17], [17, 18]]) {
      add(x, y, pickVariedTreeStyle(x, y, seed + 31, y % 3 === 0));
    }
  }
  return trees.sort((a, b) => a.y - b.y);
}

export function prepareStartingMap(
  location: StartingMap,
  scene: Phaser.Scene,
  tileSize: number,
  width: number,
  height: number,
  layers: Phaser.Tilemaps.TilemapLayer[],
  collision: Phaser.Tilemaps.TilemapLayer,
  _grassIndex: number,
): {
  art: Phaser.GameObjects.Image[];
  grassLayer?: Phaser.Tilemaps.TilemapLayer;
  tallGrassCells: Set<string>;
} {
  const isTown = location === 'littleroot';
  const theme: ArenaTheme = isTown ? 'GRASS' : 'ROUTE';
  const seed = locationSeed(location);
  sharedNatureSprites.warmUp(theme);

  const buildings = isTown ? [...HOMES, LAB] : [];
  const props = isTown ? TOWN_PROPS : ROUTE_PROPS;
  const trees = forest(location, width, height);
  const details = layers.find((layer) => layer.layer.name === '2');
  const buildingTiles: (Cell & { index: number })[] = [];
  const block = (x: number, y: number) => {
    if (x >= 0 && y >= 0 && x < width && y < height) collision.putTileAt(1, x, y, false);
  };

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const building = buildings.some((area) => contains(area, x, y));
      for (const layer of layers) {
        if (layer === collision) continue;
        const tile = layer.removeTileAt(x, y, true, false);
        if (layer === details && building && tile && tile.index > 0) {
          // Copy the neighboring roof tiles over the original vent.
          const vent = x >= 4 && x <= 5;
          const index = vent && y === 12 ? 476 : vent && y === 13 ? 589 : tile.index;
          buildingTiles.push({ x, y, index });
        }
      }
      collision.removeTileAt(x, y, true, false);
      if (building || (isTown && PLAZA_FIXTURES.some((area) => contains(area, x, y)))) block(x, y);
    }
  }
  for (const { x, y } of trees) {
    block(x, y);
    block(x + 1, y);
  }
  for (const { x, y, kind } of props) if (kind !== 'flowers') block(x, y);

  // Coleta as células de grama alta da Rota 101 para encontros e renderização orgânica da arena
  const tallGrassCells = new Set<string>();
  if (!isTown) {
    for (const area of ROUTE_GRASS) {
      for (let y = area.y; y < area.y + area.height; y++) {
        for (let x = area.x; x < area.x + area.width; x++) {
          if (collision.getTileAt(x, y)?.index !== 1) {
            tallGrassCells.add(`${x},${y}`);
          }
        }
      }
    }
  }

  // Sombra orgânica do bosque sob as árvores de borda
  const canopyShade = new Float32Array(width * height);
  for (const tree of trees) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 2; dx++) {
        const nx = tree.x + dx;
        const ny = tree.y + dy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const dist = Math.hypot(dx - 0.5, dy);
        const shade = Math.max(0, 0.72 - dist * 0.34);
        const idx = ny * width + nx;
        if (shade > canopyShade[idx]) canopyShade[idx] = shade;
      }
    }
  }

  const scale = tileSize / 16;
  const art: Phaser.GameObjects.Image[] = [];
  const addLayer = (key: string, depth: number, paint: Paint) => {
    art.push(pixelImage(scene, `ow-${location}-${key}`, 0, 0, width * 16, height * 16, scale, depth, paint));
  };

  addLayer('ground', 0, (ctx) => {
    // Terreno orgânico dithered (idêntico à arena de batalha)
    paintOrganicBaseGround(ctx, width, height, theme, seed, undefined, canopyShade);

    // Trilhas e praça de terra com bordas arredondadas e dithering orgânico
    if (isTown) drawTownPaths(ctx, theme, seed);
    else drawTrail(ctx, [[0, 9.5], [4, 9.5], [8, 8.5], [11, 8.5], [16, 11.5], [20, 11.5]], 24, theme, seed);

    // Sombras de contato suaves sob casas e laboratório
    for (const area of buildings) {
      ctx.fillStyle = 'rgba(10, 26, 14, 0.30)';
      ctx.fillRect(area.x * 16 + 2, (area.y + area.height) * 16 - 4, area.width * 16 + 1, 5);
      ctx.fillStyle = 'rgba(10, 26, 14, 0.14)';
      ctx.fillRect(area.x * 16 + 4, (area.y + area.height) * 16 + 1, area.width * 16 - 2, 3);
    }

    // Flores orgânicas da paleta da batalha
    for (const prop of props) {
      if (prop.kind === 'flowers') {
        drawBattleFlowerCluster(ctx, prop.x * 16 + 3, prop.y * 16 + 3, prop.x * 19 + prop.y * 37 + seed);
      }
    }

    // Touceiras orgânicas de grama alta (padrão batalha) na Rota 101
    for (const key of tallGrassCells) {
      const [gx, gy] = key.split(',').map(Number);
      drawOrganicTallGrassCell(ctx, gx, gy, seed);
    }

    // Sombras duplas e troncos variados das árvores
    for (const tree of trees) {
      const sprite = sharedNatureSprites.getTree(tree.style);
      const x = (tree.x + 1) * 16;
      const y = (tree.y + 1) * 16 - 2;
      const shadowRx = tree.style === 'WIDE' ? 18 : tree.style === 'CYPRESS' ? 11 : 15;
      drawBattleGroundShadow(ctx, x + 1, y, shadowRx, 5);
      ctx.drawImage(sprite.trunk, Math.round(x - sprite.trunk.width / 2), y - sprite.trunk.height);
    }

    // Arbustos e troncos decorativos nas bordas já bloqueadas da floresta
    for (const tree of trees) {
      if (tree.y < 1 || tree.y >= height - 1) continue;
      const southY = tree.y + 1;
      if (southY < height && collision.getTileAt(Math.max(0, Math.min(width - 1, tree.x)), southY)?.index === 1) continue;
      const roll = hash2d(tree.x, tree.y, seed + 613);
      const px = (tree.x + 1) * 16 + (roll > 0.5 ? 5 : -5);
      const py = (tree.y + 1) * 16 + 1;
      if (roll < 0.24) {
        const variants = ['ROUND', 'FLOWER_WHITE', 'FLOWER_YELLOW', 'DEEP'] as const;
        const bush = sharedNatureSprites.getBush(variants[Math.abs(tree.x * 7 + tree.y * 13) % variants.length]);
        drawBattleGroundShadow(ctx, px, py, 7, 3);
        ctx.drawImage(bush, Math.round(px - bush.width / 2), Math.round(py - bush.height + 2));
      } else if (roll < 0.34 && !isTown) {
        const log = sharedNatureSprites.getLog((tree.x + tree.y) % 2 === 0 ? 'STUMP' : 'LOG_HOLLOW');
        drawBattleGroundShadow(ctx, px, py, Math.round(log.width * 0.42), 3);
        ctx.drawImage(log, Math.round(px - log.width / 2), Math.round(py - log.height + 2));
      }
    }
  });

  if (isTown && details) {
    addLayer('buildings', 1, (ctx) => {
      const tileset = details.tileset[0];
      const atlas = scene.textures.get('hoenn-overworld').getSourceImage() as HTMLImageElement;
      for (const { x, y, index } of buildingTiles) {
        const source = tileset.getTileTextureCoordinates(index) as Cell | null;
        if (source) ctx.drawImage(atlas, source.x, source.y, 16, 16, x * 16, y * 16, 16, 16);
      }
    });
  }

  addLayer('canopy', 6.2, (ctx) => {
    for (const tree of trees) {
      const sprite = sharedNatureSprites.getTree(tree.style);
      const x = (tree.x + 1) * 16;
      const y = (tree.y + 1) * 16 - 2 - sprite.canopyOffsetY;
      ctx.drawImage(sprite.canopy, Math.round(x - sprite.canopy.width / 2), y - sprite.canopy.height);
    }
  });

  for (const { x, y, kind } of props) {
    if (kind === 'flowers') continue;
    art.push(pixelImage(scene, `ow-prop-${kind}-${theme}`, x * tileSize - 2 * scale, (y - 0.5) * tileSize,
      20, 24, scale, 4 + y / height, (ctx) => drawProp(ctx, kind, theme)));
  }

  if (isTown) {
    art.push(pixelImage(scene, 'ow-town-fountain', (13.5 - 22 / 16) * tileSize, 12.25 * tileSize,
      44, 48, scale, 4 + 14 / height, drawFountain));
    for (const y of [11, 17]) {
      art.push(pixelImage(scene, `ow-town-bench-${y}`, 12 * tileSize, (y - 0.25) * tileSize,
        48, 20, scale, 4 + y / height, (ctx) => drawBench(ctx, y === 11)));
    }
  }

  return { art, grassLayer: undefined, tallGrassCells };
}

type Paint = (ctx: CanvasRenderingContext2D) => void;

function pixelImage(
  scene: Phaser.Scene, key: string, x: number, y: number, width: number, height: number,
  scale: number, depth: number, paint: Paint,
) {
  if (!scene.textures.exists(key)) {
    const texture = scene.textures.createCanvas(key, width, height);
    if (!texture) throw new Error(`Não foi possível criar a textura ${key}.`);
    const ctx = texture.getContext();
    ctx.imageSmoothingEnabled = false;
    paint(ctx);
    texture.refresh();
  }
  return scene.add.image(x, y, key).setOrigin(0).setScale(scale).setDepth(depth);
}

export function buildOldaleApproach(scene: Phaser.Scene, tileSize: number, mapWidth: number, mapHeight: number) {
  return pixelImage(scene, 'ow-oldale-south-trail', 0, (mapHeight - 2) * tileSize, mapWidth * 16, 32,
    tileSize / 16, 0.55, (ctx) => {
      const w = ctx.canvas.width;
      const h = ctx.canvas.height;
      const mask = new Uint8Array(w * h);
      trailRows([[0, 9.5], [2, 9.5]], 24, (y, left, right) => {
        const clampedL = Math.max(0, left);
        const clampedR = Math.min(w, right);
        if (y >= 0 && y < h && clampedR > clampedL) mask.fill(1, y * w + clampedL, y * w + clampedR);
      });
      paintOrganicDirtMask(ctx, mask, w, h, 'GRASS', 701, true);
    });
}

function trailRows(knots: readonly [number, number][], halfWidth: number, row: (y: number, left: number, right: number) => void) {
  for (let i = 1; i < knots.length; i++) {
    const [startY, startX] = knots[i - 1];
    const [endY, endX] = knots[i];
    for (let y = startY * 16; y < endY * 16; y++) {
      const t = (y / 16 - startY) / (endY - startY);
      const center = Math.round((startX + (endX - startX) * t * t * (3 - 2 * t)) * 16);
      row(y, center - halfWidth, center + halfWidth);
    }
  }
}

function drawTrail(
  ctx: CanvasRenderingContext2D,
  knots: readonly [number, number][],
  halfWidth: number,
  theme: ArenaTheme,
  seed: number,
) {
  const { width, height } = ctx.canvas;
  const mask = new Uint8Array(width * height);
  trailRows(knots, halfWidth, (y, left, right) => {
    const clampedL = Math.max(0, left);
    const clampedR = Math.min(width, right);
    if (y >= 0 && y < height && clampedR > clampedL) mask.fill(1, y * width + clampedL, y * width + clampedR);
  });
  paintOrganicDirtMask(ctx, mask, width, height, theme, seed + 17, false);
}

function drawTownPaths(ctx: CanvasRenderingContext2D, theme: ArenaTheme, seed: number) {
  const { width, height } = ctx.canvas;
  const mask = new Uint8Array(width * height);
  const fillRow = (y: number, left: number, right: number) => {
    const clampedL = Math.max(0, left);
    const clampedR = Math.min(width, right);
    if (y >= 0 && y < height && clampedR > clampedL) mask.fill(1, y * width + clampedL, y * width + clampedR);
  };
  trailRows([[0, 11.5], [7, 11.5], [11, 12]], 24, fillRow);
  for (let y = 162; y < 297; y++) {
    const corner = Math.max(0, 8 - (y - 162), 8 - (296 - y));
    fillRow(y, 145 + corner, 282 - corner);
  }
  for (let y = 270; y < 289; y++) fillRow(y, 112, 154);
  for (let y = 137; y < 153; y++) fillRow(y, 80, 249);
  paintOrganicDirtMask(ctx, mask, width, height, theme, seed + 29, false);
}

function drawBench(ctx: CanvasRenderingContext2D, north: boolean) {
  // Sombra elíptica dupla da arena de batalha + contornos escuros #1b120c da WOOD_PALETTE
  drawBattleGroundShadow(ctx, 24, 16, 21, 3);
  ctx.fillStyle = '#1b120c';
  ctx.fillRect(5, 8, 6, 10);
  ctx.fillRect(37, 8, 6, 10);
  ctx.fillStyle = '#4a2611';
  ctx.fillRect(6, 9, 4, 8);
  ctx.fillRect(38, 9, 4, 8);
  const back = north ? 4 : 11;
  const seat = north ? 10 : 6;
  ctx.fillStyle = '#1b120c';
  ctx.fillRect(2, seat - 1, 44, 8);
  ctx.fillStyle = '#703e1d';
  ctx.fillRect(3, seat, 42, 6);
  ctx.fillStyle = '#b87640';
  ctx.fillRect(4, seat, 40, 3);
  ctx.fillStyle = '#e8cfa0';
  ctx.fillRect(4, seat, 40, 1);

  ctx.fillStyle = '#1b120c';
  ctx.fillRect(1, back - 1, 46, 7);
  ctx.fillStyle = '#703e1d';
  ctx.fillRect(2, back, 44, 5);
  ctx.fillStyle = '#d4ab70';
  ctx.fillRect(3, back, 42, 2);
  ctx.fillStyle = '#96592d';
  ctx.fillRect(3, back + 2, 42, 2);
}

function drawProp(
  ctx: CanvasRenderingContext2D,
  kind: Exclude<Prop['kind'], 'flowers'>,
  theme: ArenaTheme,
) {
  if (kind === 'rock') {
    // Usa o sprite exato de pedra musgosa da arena de batalha!
    const rock = sharedNatureSprites.getRock(theme, 'ROCK_OUTCROP_LOW');
    drawBattleGroundShadow(ctx, 10, 19, 8, 3);
    ctx.drawImage(rock, Math.round(10 - rock.width / 2), Math.round(20 - rock.height));
    return;
  }

  drawBattleGroundShadow(ctx, 10, 20, 7, 2);
  ctx.fillStyle = '#1b120c';
  ctx.fillRect(7, 9, 6, 12);
  ctx.fillStyle = '#4a2611';
  ctx.fillRect(8, 10, 4, 10);

  if (kind === 'fence') {
    ctx.fillStyle = '#1b120c';
    ctx.fillRect(0, 10, 20, 9);
    ctx.fillStyle = '#703e1d';
    ctx.fillRect(0, 11, 20, 7);
    ctx.fillStyle = '#d4ab70';
    ctx.fillRect(0, 11, 20, 2);
    ctx.fillStyle = '#b87640';
    ctx.fillRect(0, 15, 20, 2);
  } else {
    ctx.fillStyle = '#1b120c';
    ctx.fillRect(2, 5, 16, 10);
    ctx.fillStyle = '#4a2611';
    ctx.fillRect(3, 6, 14, 8);
    ctx.fillStyle = kind === 'mail' ? '#a44b3c' : '#b87640';
    ctx.fillRect(4, 6, 12, 6);
    ctx.fillStyle = '#f2d795';
    ctx.fillRect(6, 8, 8, 1);
    if (kind === 'sign') ctx.fillRect(6, 10, 6, 1);
  }
}

function drawFountain(ctx: CanvasRenderingContext2D): void {
  drawBattleGroundShadow(ctx, 22, 38, 21, 9);
  fillPixelEllipse(ctx, 22, 36, 20, 9, '#16202a');
  fillPixelEllipse(ctx, 22, 34, 19, 9, '#313f4f');
  fillPixelEllipse(ctx, 22, 32, 18, 8, '#9fb4c7');
  fillPixelEllipse(ctx, 22, 31, 16, 7, '#d4e2ee');
  fillPixelEllipse(ctx, 22, 31, 15, 6, '#344b4a');
  fillPixelEllipse(ctx, 22, 30, 13, 5, '#1599a4');
  fillPixelEllipse(ctx, 22, 29, 10, 3, '#25c3c2');

  ctx.fillStyle = '#16202a';
  ctx.fillRect(16, 17, 12, 15);
  ctx.fillStyle = '#495b6e';
  ctx.fillRect(17, 18, 10, 13);
  ctx.fillStyle = '#9fb4c7';
  ctx.fillRect(18, 19, 3, 10);

  ctx.fillStyle = '#183c74';
  ctx.fillRect(16, 8, 12, 13);
  ctx.fillStyle = '#2b6fc1';
  ctx.fillRect(18, 6, 8, 15);
  ctx.fillStyle = '#48b8ef';
  ctx.fillRect(19, 8, 2, 10);
  ctx.fillRect(15, 10, 2, 7);
  ctx.fillRect(27, 9, 2, 8);
  ctx.fillStyle = '#8df0ff';
  ctx.fillRect(20, 3, 4, 2);
  ctx.fillRect(18, 5, 2, 2);
  ctx.fillRect(24, 5, 2, 2);
  ctx.fillStyle = '#d7fbff';
  ctx.fillRect(21, 1, 2, 2);

  ctx.fillStyle = '#dbf9e8';
  ctx.fillRect(8, 29, 3, 1);
  ctx.fillRect(33, 32, 3, 1);
  ctx.fillStyle = '#8de8e3';
  ctx.fillRect(10, 27, 2, 1);
  ctx.fillRect(31, 34, 2, 1);
}
