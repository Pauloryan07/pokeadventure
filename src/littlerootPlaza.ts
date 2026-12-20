import type Phaser from 'phaser';
import { sharedNatureSprites, type TreeStyle } from './battle/engine/natureSprites';
import type { ArenaTheme } from './battle/engine/types';
import {
  drawBattleFlowerCluster,
  drawBattleGroundShadow,
  drawMirroredTreePart,
  drawOrganicTallGrassCell,
  fillPixelEllipse,
  hash2d,
  locationSeed,
  paintOrganicBaseGround,
  paintOrganicDirtMask,
  pickVariedTreeStyle,
  valueNoise,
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
export const LITTLEROOT_LAB_DOOR: Cell = { x: 8, y: 15 };
const LAB_COLLISION_LEFT = 5;
const LAB_COLLISION_RIGHT = 10;
// A fachada ocupa exatamente a largura da colisão; a entrada é feita por interação.
const LAB_COLLISION_ROWS: { y: number; left: number; right: number }[] = [
  { y: 12, left: LAB_COLLISION_LEFT, right: LAB_COLLISION_RIGHT },
  { y: 13, left: LAB_COLLISION_LEFT, right: LAB_COLLISION_RIGHT },
  { y: 14, left: LAB_COLLISION_LEFT, right: LAB_COLLISION_RIGHT },
  { y: 15, left: LAB_COLLISION_LEFT, right: LAB_COLLISION_RIGHT },
];
const LAB_VISUAL_SCALE_X = (LAB_COLLISION_RIGHT - LAB_COLLISION_LEFT + 1) / LAB.width;
const LAB_VISUAL_SCALE_Y = 0.8;
const LAB_VISUAL_X = LAB_COLLISION_LEFT;
const LAB_VISUAL_Y = LAB.y;
const HOMES: Footprint[] = [
  { x: 2, y: 4, width: 5, height: 5 },
  { x: 13, y: 4, width: 5, height: 5 },
];
const TOWN_PROPS: Prop[] = [
  { x: 7, y: 9, kind: 'mail' }, { x: 18, y: 7, kind: 'mail' },
  { x: 8, y: 4, kind: 'fence' }, { x: 9, y: 4, kind: 'fence' },
  { x: 15, y: 3, kind: 'fence' }, { x: 16, y: 3, kind: 'fence' },
  { x: 8, y: 6, kind: 'sign' },
  { x: 3, y: 17, kind: 'flowers' }, { x: 4, y: 17, kind: 'flowers' },
  { x: 5, y: 17, kind: 'flowers' }, { x: 14, y: 10, kind: 'flowers' },
  { x: 15, y: 10, kind: 'flowers' }, { x: 16, y: 10, kind: 'flowers' },
  { x: 3, y: 9, kind: 'flowers' }, { x: 17, y: 9, kind: 'flowers' },
];
const ROUTE_PROPS: Prop[] = [
  { x: 6, y: 3, kind: 'sign' }, { x: 14, y: 3, kind: 'rock' },
  { x: 4, y: 7, kind: 'rock' }, { x: 15, y: 13, kind: 'rock' },
  { x: 6, y: 15, kind: 'rock' }, { x: 13, y: 17, kind: 'sign' },
  { x: 10, y: 3, kind: 'flowers' }, { x: 5, y: 13, kind: 'flowers' },
  { x: 13, y: 7, kind: 'flowers' }, { x: 15, y: 16, kind: 'flowers' },
];

const RIVER_TOP = 8;
const RIVER_BOTTOM = 13;
const BRIDGE_LEFT = 7;
const BRIDGE_WIDTH = 5;
const BRIDGE_TOP = 7;
const BRIDGE_BOTTOM = 14;

function riverBoundsAtPixel(x: number, mapPixelWidth: number, seed: number) {
  const progress = (x / mapPixelWidth) * Math.PI * 2;
  const phase = (seed % 31) * 0.08;
  const center = Math.sin(progress * 1.35 + phase) * 7 + Math.sin(progress * 3.1 - phase) * 3;
  const width = Math.sin(progress * 1.1 + phase + 2.2) * 4 + Math.sin(progress * 2.7 + phase) * 2;
  return {
    top: Math.round(RIVER_TOP * 16 + center - width),
    bottom: Math.round(RIVER_BOTTOM * 16 + center + width),
  };
}

const isRiverCell = (x: number, y: number, mapWidth: number, seed: number) => {
  const bounds = riverBoundsAtPixel(x * 16 + 8, mapWidth * 16, seed);
  return (y + 1) * 16 > bounds.top && y * 16 < bounds.bottom;
};

function groupFenceRuns(props: Prop[]): { x: number; y: number; length: number }[] {
  const rows = new Map<number, number[]>();
  for (const prop of props) {
    if (prop.kind !== 'fence') continue;
    const row = rows.get(prop.y) ?? [];
    row.push(prop.x);
    rows.set(prop.y, row);
  }

  const runs: { x: number; y: number; length: number }[] = [];
  for (const [y, cells] of rows) {
    const sorted = [...new Set(cells)].sort((a, b) => a - b);
    for (const x of sorted) {
      const previous = runs[runs.length - 1];
      if (previous && previous.y === y && previous.x + previous.length === x) previous.length++;
      else runs.push({ x, y, length: 1 });
    }
  }
  return runs;
}
const ROUTE_GRASS: Footprint[] = [
  { x: 3, y: 4, width: 3, height: 2 }, { x: 4, y: 6, width: 3, height: 1 },
  { x: 12, y: 5, width: 4, height: 2 }, { x: 13, y: 7, width: 3, height: 1 },
  { x: 2, y: 12, width: 3, height: 2 }, { x: 3, y: 14, width: 2, height: 1 },
  { x: 14, y: 13, width: 3, height: 2 }, { x: 14, y: 15, width: 2, height: 1 },
];
const PLAZA_FIXTURES: Footprint[] = [
  // Os bancos e a fonte bloqueiam apenas a fileira que coincide com a base marcada.
  { x: 12, y: 10, width: 3, height: 1 },
  { x: 13, y: 14, width: 4, height: 1 },
  { x: 12, y: 16, width: 3, height: 1 },
];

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
  art: (Phaser.GameObjects.Image | Phaser.GameObjects.Sprite)[];
  grassLayer?: Phaser.Tilemaps.TilemapLayer;
  tallGrassCells: Set<string>;
} {
  const isTown = location === 'littleroot';
  const theme: ArenaTheme = isTown ? 'GRASS' : 'ROUTE';
  const seed = locationSeed(location);
  sharedNatureSprites.warmUp(theme);

  const buildingSources = isTown ? [...HOMES, LAB] : [];
  const buildings = isTown ? HOMES : [];
  const props = isTown ? TOWN_PROPS : ROUTE_PROPS;
  const trees = forest(location, width, height).filter((tree) =>
    isTown || tree.y < RIVER_TOP - 1 || tree.y >= RIVER_BOTTOM + 2,
  );
  const details = layers.find((layer) => layer.layer.name === '2');
  const buildingTiles: (Cell & { index: number })[] = [];
  const block = (x: number, y: number) => {
    if (x >= 0 && y >= 0 && x < width && y < height) collision.putTileAt(1, x, y, false);
  };

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const buildingSource = buildingSources.some((area) => contains(area, x, y));
      for (const layer of layers) {
        if (layer === collision) continue;
        const tile = layer.removeTileAt(x, y, true, false);
        if (layer === details && buildingSource && tile && tile.index > 0) {
          // Copy the neighboring roof tiles over the original vent.
          const vent = x >= 4 && x <= 5;
          const index = vent && y === 12 ? 476 : vent && y === 13 ? 589 : tile.index;
          buildingTiles.push({ x, y, index });
        }
      }
      collision.removeTileAt(x, y, true, false);
      if (buildings.some((area) => contains(area, x, y)) || (isTown && PLAZA_FIXTURES.some((area) => contains(area, x, y)))) block(x, y);
    }
  }
  if (isTown) {
    for (const row of LAB_COLLISION_ROWS) {
      for (let x = row.left; x <= row.right; x++) block(x, row.y);
    }
  }
  for (const { x, y } of trees) {
    block(x, y);
    block(x + 1, y);
  }
  for (const { x, y, kind } of props) if (kind !== 'flowers') block(x, y);

  if (!isTown) {
    for (let y = RIVER_TOP - 1; y <= RIVER_BOTTOM; y++) {
      for (let x = 0; x < width; x++) {
        const tile = collision.getTileAt(x, y);
        const onBridge = x >= BRIDGE_LEFT && x < BRIDGE_LEFT + BRIDGE_WIDTH;
        if (!isRiverCell(x, y, width, seed)) {
          if (tile?.index === 2) collision.removeTileAt(x, y, true, false);
        } else if (onBridge) {
          if (tile?.index === 2) collision.removeTileAt(x, y, true, false);
        } else if (tile?.index !== 1) {
          collision.putTileAt(2, x, y, false);
        }
      }
    }
  }

  // Coleta as células de grama alta da Rota 101 para encontros e renderização orgânica da arena
  const tallGrassCells = new Set<string>();
  if (!isTown) {
    for (const area of ROUTE_GRASS) {
      for (let y = area.y; y < area.y + area.height; y++) {
        for (let x = area.x; x < area.x + area.width; x++) {
          if (!isRiverCell(x, y, width, seed) && collision.getTileAt(x, y)?.index !== 1) {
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
  const authoredGrass = scene.textures.get('authored-overworld-grass').getSourceImage() as CanvasImageSource;
  const authoredDirt = scene.textures.get('authored-overworld-dirt').getSourceImage() as CanvasImageSource;
  const authoredPlaza = scene.textures.get('authored-overworld-plaza').getSourceImage() as CanvasImageSource;
  const authoredTree = scene.textures.get('authored-overworld-tree').getSourceImage() as CanvasImageSource;
  const authoredTreeSlim = scene.textures.get('authored-overworld-tree-slim').getSourceImage() as CanvasImageSource;
  const art: (Phaser.GameObjects.Image | Phaser.GameObjects.Sprite)[] = [];
  const addLayer = (key: string, depth: number, paint: Paint) => {
    art.push(pixelImage(scene, `ow-${location}-${key}`, 0, 0, width * 16, height * 16, scale, depth, paint));
  };

  // A chave separada evita reutilizar a textura antiga da rota no cache do Phaser.
  addLayer(isTown ? 'ground' : 'ground-riverbed', 0, (ctx) => {
    // Terreno orgânico dithered (idêntico à arena de batalha)
    paintOrganicBaseGround(ctx, width, height, theme, seed, undefined, canopyShade, authoredGrass);

    // Trilhas e praça de terra com bordas arredondadas e dithering orgânico
    if (isTown) drawTownPlazaGround(ctx, authoredPlaza);
    else drawTrail(ctx, [[0, 9.5], [4, 9.5], [8, 8.5], [11, 8.5], [16, 11.5], [20, 11.5]], 24, theme, seed, authoredDirt);
    if (!isTown) drawRouteRiverBanks(ctx, width * 16, seed);
    // Sombras de contato suaves sob casas e laboratório
    for (const area of buildings) {
      ctx.fillStyle = 'rgba(10, 26, 14, 0.30)';
      ctx.fillRect(area.x * 16 + 2, (area.y + area.height) * 16 - 4, area.width * 16 + 1, 5);
      ctx.fillStyle = 'rgba(10, 26, 14, 0.14)';
      ctx.fillRect(area.x * 16 + 4, (area.y + area.height) * 16 + 1, area.width * 16 - 2, 3);
    }
    if (isTown) {
      // Sombra oval curta centrada sob a base da fachada transformada.
      drawBattleGroundShadow(ctx, (LAB_VISUAL_X + LAB.width * LAB_VISUAL_SCALE_X / 2) * 16,
        (LAB_VISUAL_Y + LAB.height * LAB_VISUAL_SCALE_Y) * 16, 48, 5);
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

  if (!isTown) {
    art.push(routeRiverFlowSprite(scene, width * 16, tileSize / 16, (RIVER_TOP - 1) * tileSize, seed));
    art.push(pixelImage(scene, 'ow-route101-river-bridge', BRIDGE_LEFT * tileSize, BRIDGE_TOP * tileSize,
      BRIDGE_WIDTH * 16, (BRIDGE_BOTTOM - BRIDGE_TOP) * 16, scale, 2.5, drawRouteBridge));
  }

  if (isTown && details) {
    addLayer('buildings', 1, (ctx) => {
      const tileset = details.tileset[0];
      const atlas = scene.textures.get('hoenn-overworld').getSourceImage() as HTMLImageElement;
      const drawTile = (x: number, y: number, index: number, destX = x * 16, destY = y * 16) => {
        const source = tileset.getTileTextureCoordinates(index) as Cell | null;
        if (source) ctx.drawImage(atlas, source.x, source.y, 16, 16, destX, destY, 16, 16);
      };
      for (const { x, y, index } of buildingTiles) {
        if (!contains(LAB, x, y)) drawTile(x, y, index);
      }

      ctx.save();
      ctx.translate(LAB_VISUAL_X * 16, LAB_VISUAL_Y * 16);
      ctx.scale(LAB_VISUAL_SCALE_X, LAB_VISUAL_SCALE_Y);
      for (const { x, y, index } of buildingTiles) {
        if (contains(LAB, x, y)) drawTile(x, y, index, (x - LAB.x) * 16, (y - LAB.y) * 16);
      }
      ctx.restore();
    });
  }

  addLayer('canopy', 6.2, (ctx) => {
    for (const tree of trees) {
      const x = (tree.x + 1) * 16;
      const baseY = (tree.y + 1) * 16 - 2;
      const mirrored = hash2d(tree.x, tree.y, seed + 907) > 0.5;
      const treeSprite = hash2d(tree.x, tree.y, seed + 1103) > 0.55 ? authoredTreeSlim : authoredTree;
      drawMirroredTreePart(ctx, treeSprite, x - 24, baseY - 43, mirrored);
    }
  });

  for (const { x, y, kind } of props) {
    if (kind === 'flowers') continue;
    if (kind === 'fence') continue;
    art.push(pixelImage(scene, `ow-prop-${kind}-${theme}`, x * tileSize - 2 * scale, (y - 0.5) * tileSize,
      20, 24, scale, 4 + y / height, (ctx) => drawProp(ctx, kind, theme)));
  }

  for (const run of groupFenceRuns(props)) {
    const width = run.length * 16 + 4;
    art.push(pixelImage(scene, `ow-prop-fence-${theme}-${run.length}`, run.x * tileSize - 2 * scale,
      (run.y - 0.5) * tileSize, width, 24, scale, 4 + run.y / height,
      (ctx) => drawFence(ctx, run.length)));
  }

  if (isTown) {
    const fountainScale = scale * 0.9;
    art.push(fountainSprite(scene, 15 * tileSize, 12 * tileSize + 52 * scale,
      fountainScale, 4 + 14 / height));
    for (const y of [11, 17]) {
      art.push(pixelImage(scene, `ow-town-bench-${y}`, 12 * tileSize, (y - 0.5) * tileSize,
        48, 24, scale, 4 + y / height, (ctx) => drawBench(ctx, y === 11)));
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

function fountainSprite(scene: Phaser.Scene, centerX: number, bottomY: number, scale: number, depth: number) {
  const textureKey = 'ow-town-fountain-frames';
  const animationKey = 'ow-town-fountain-flow';
  if (!scene.textures.exists(textureKey)) {
    const texture = scene.textures.createCanvas(textureKey, 128, 76);
    if (!texture) throw new Error('Não foi possível criar a textura da fonte.');
    const ctx = texture.getContext();
    ctx.imageSmoothingEnabled = false;
    ctx.save();
    drawFountain(ctx, 0);
    ctx.restore();
    ctx.save();
    ctx.translate(64, 0);
    drawFountain(ctx, 1);
    ctx.restore();
    texture.add('flow-0', 0, 0, 0, 64, 76);
    texture.add('flow-1', 0, 64, 0, 64, 76);
    texture.refresh();
  }
  if (!scene.anims.exists(animationKey)) {
    scene.anims.create({
      key: animationKey,
      frames: [
        { key: textureKey, frame: 'flow-0' },
        { key: textureKey, frame: 'flow-1' },
      ],
      frameRate: 3,
      repeat: -1,
    });
  }
  return scene.add.sprite(centerX, bottomY, textureKey, 'flow-0')
    .setOrigin(0.5, 1).setScale(scale).setDepth(depth).play(animationKey);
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
  authoredDirt?: CanvasImageSource,
) {
  const { width, height } = ctx.canvas;
  const mask = new Uint8Array(width * height);
  trailRows(knots, halfWidth, (y, left, right) => {
    const clampedL = Math.max(0, left);
    const clampedR = Math.min(width, right);
    if (y >= 0 && y < height && clampedR > clampedL) mask.fill(1, y * width + clampedL, y * width + clampedR);
  });
  paintOrganicDirtMask(ctx, mask, width, height, theme, seed + 17, false, authoredDirt);
}

function drawTownPlazaGround(ctx: CanvasRenderingContext2D, authoredPlaza: CanvasImageSource) {
  // Sprite completo do Aseprite, desenhado no tamanho original.
  ctx.drawImage(authoredPlaza, 0, 0, 160, 112, 144, 160, 160, 112);
}

function routeRiverFlowSprite(
  scene: Phaser.Scene,
  width: number,
  scale: number,
  y: number,
  seed: number,
): Phaser.GameObjects.Sprite {
  const frameHeight = (RIVER_BOTTOM - RIVER_TOP + 2) * 16;
  const frameCount = 8;
  const textureKey = `ow-route101-native-river-frames-${width}`;
  const animationKey = 'ow-route101-native-river-flow';
  if (!scene.textures.exists(textureKey)) {
    const texture = scene.textures.createCanvas(textureKey, width, frameHeight * frameCount);
    if (!texture) throw new Error('Não foi possível criar os quadros do rio.');
    const ctx = texture.getContext();
    ctx.imageSmoothingEnabled = false;
    const atlas = scene.textures.get('hoenn-overworld').getSourceImage() as HTMLImageElement;
    for (let frame = 0; frame < frameCount; frame++) {
      const tileId = 2374 + frame;
      const sourceX = 2 + (tileId % 113) * 18;
      const sourceY = 2 + Math.floor(tileId / 113) * 18;
      const targetY = frame * frameHeight;
      ctx.save();
      ctx.beginPath();
      for (let x = 0; x <= width; x++) {
        const bounds = riverBoundsAtPixel(x % width, width, seed);
        const top = bounds.top - (RIVER_TOP - 1) * 16;
        if (x === 0) ctx.moveTo(x, targetY + top);
        else ctx.lineTo(x, targetY + top);
      }
      for (let x = width; x >= 0; x--) {
        const bounds = riverBoundsAtPixel(x % width, width, seed);
        ctx.lineTo(x, targetY + bounds.bottom - (RIVER_TOP - 1) * 16);
      }
      ctx.closePath();
      ctx.clip();
      for (let y = 0; y < frameHeight / 16; y++) {
        for (let x = 0; x < width / 16; x++) {
          ctx.drawImage(atlas, sourceX, sourceY, 16, 16, x * 16, targetY + y * 16, 16, 16);
        }
      }
      ctx.restore();
      texture.add(`water-${frame}`, 0, 0, targetY, width, frameHeight);
    }
    texture.refresh();
  }

  if (!scene.anims.exists(animationKey)) {
    scene.anims.create({
      key: animationKey,
      frames: Array.from({ length: frameCount }, (_, frame) => ({ key: textureKey, frame: `water-${frame}` })),
      frameRate: 6,
      repeat: -1,
    });
  }
  return scene.add.sprite(0, y, textureKey, 'water-0')
    .setOrigin(0)
    .setScale(scale)
    .setDepth(0.5)
    .play(animationKey);
}

function drawRouteRiverBanks(ctx: CanvasRenderingContext2D, width: number, seed: number) {
  const bank = '#806646';
  const sand = '#d2ad6b';

  for (let x = 0; x < width; x++) {
    const { top, bottom } = riverBoundsAtPixel(x, width, seed);
    ctx.fillStyle = bank;
    ctx.fillRect(x, top - 2, 1, 1);
    ctx.fillRect(x, bottom + 1, 1, 1);
    ctx.fillStyle = sand;
    ctx.fillRect(x, top - 1, 1, 1);
    ctx.fillRect(x, bottom, 1, 1);
  }
}

function drawRouteBridge(ctx: CanvasRenderingContext2D) {
  const width = ctx.canvas.width;
  const height = ctx.canvas.height;

  // Vigas de apoio e tábuas largas formam um tabuleiro legível por cima da água.
  ctx.fillStyle = '#493321';
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#95613a';
  ctx.fillRect(5, 0, width - 10, height);

  for (let y = 4, row = 0; y < height - 4; y += 6, row++) {
    ctx.fillStyle = '#68442b';
    ctx.fillRect(5, y, width - 10, 5);
    ctx.fillStyle = row % 2 === 0 ? '#bd8248' : '#ad7340';
    ctx.fillRect(6, y, width - 12, 4);
    ctx.fillStyle = '#e0b16e';
    ctx.fillRect(6, y, width - 12, 1);
    ctx.fillStyle = '#805334';
    ctx.fillRect(6, y + 3, width - 12, 1);
    ctx.fillStyle = '#e8c58a';
    ctx.fillRect(8, y + 1, 1, 1);
    ctx.fillRect(width - 9, y + 1, 1, 1);
  }

  // Guardas laterais contínuas com postes espaçados ao longo da travessia.
  for (const x of [0, width - 5]) {
    ctx.fillStyle = '#503724';
    ctx.fillRect(x, 0, 5, height);
    ctx.fillStyle = '#a36b3d';
    ctx.fillRect(x + 1, 0, 3, height);
    ctx.fillStyle = '#d7a565';
    ctx.fillRect(x + 1, 0, 1, height);
    for (let y = 5; y < height - 3; y += 16) {
      ctx.fillStyle = '#503724';
      ctx.fillRect(x - 1, y, 7, 5);
      ctx.fillStyle = '#bd8248';
      ctx.fillRect(x, y + 1, 5, 2);
      ctx.fillStyle = '#e0b16e';
      ctx.fillRect(x, y + 1, 1, 1);
    }
  }

  // Travessas de pedra e madeira amarram as duas margens.
  ctx.fillStyle = '#493321';
  ctx.fillRect(0, 0, width, 4);
  ctx.fillRect(0, height - 4, width, 4);
  ctx.fillStyle = '#c29b63';
  ctx.fillRect(5, 1, width - 10, 2);
  ctx.fillRect(5, height - 3, width - 10, 2);
  ctx.fillStyle = '#e0b16e';
  ctx.fillRect(6, 1, width - 12, 1);
  ctx.fillRect(6, height - 2, width - 12, 1);
}

function drawBench(ctx: CanvasRenderingContext2D, north: boolean) {
  const backY = north ? 1 : 14;
  const seatY = north ? 10 : 7;
  const frontLegY = north ? 15 : 2;
  drawBattleGroundShadow(ctx, 24, 22, 17, 2);

  // Pés dianteiros e montantes que sustentam o encosto, desenhados atrás do assento.
  for (const x of [7, 37]) {
    ctx.fillStyle = '#503b2a';
    ctx.fillRect(x, frontLegY, 4, 6);
    ctx.fillStyle = '#a46f43';
    ctx.fillRect(x + 1, frontLegY + 1, 2, 4);
    ctx.fillStyle = '#d2a16a';
    ctx.fillRect(x + 1, frontLegY + 1, 1, 2);
  }
  const supportY = north ? backY + 4 : seatY + 2;
  const supportHeight = north ? seatY - supportY + 5 : backY + 6 - supportY;
  for (const x of [7, 37]) {
    ctx.fillStyle = '#503b2a';
    ctx.fillRect(x, supportY, 4, supportHeight);
    ctx.fillStyle = '#a46f43';
    ctx.fillRect(x + 1, supportY + 1, 2, supportHeight - 2);
    ctx.fillStyle = '#d2a16a';
    ctx.fillRect(x + 1, supportY + 1, 1, Math.max(1, supportHeight - 4));
  }

  // Encosto emoldurado, com ripas verticais visíveis entre os trilhos.
  ctx.fillStyle = '#59412d';
  ctx.fillRect(3, backY, 42, 9);
  ctx.fillStyle = '#a46f43';
  ctx.fillRect(4, backY + 1, 40, 7);
  ctx.fillStyle = '#d2a16a';
  ctx.fillRect(4, backY + 1, 40, 1);
  ctx.fillStyle = '#805438';
  ctx.fillRect(4, backY + 7, 40, 1);
  for (const x of [9, 16, 23, 30, 37]) {
    ctx.fillStyle = '#59412d';
    ctx.fillRect(x, backY + 3, 3, 4);
    ctx.fillStyle = '#c18a54';
    ctx.fillRect(x + 1, backY + 3, 1, 3);
    ctx.fillStyle = '#e0b979';
    ctx.fillRect(x + 1, backY + 3, 1, 1);
  }

  // Assento separado do encosto: duas tábuas largas e uma saia frontal marcada.
  ctx.fillStyle = '#59412d';
  ctx.fillRect(2, seatY, 44, 7);
  ctx.fillStyle = '#b47c4a';
  ctx.fillRect(3, seatY + 1, 42, 2);
  ctx.fillRect(3, seatY + 4, 42, 2);
  ctx.fillStyle = '#d9ac73';
  ctx.fillRect(3, seatY + 1, 42, 1);
  ctx.fillRect(3, seatY + 4, 42, 1);
  ctx.fillStyle = '#805438';
  ctx.fillRect(3, seatY + 3, 42, 1);
  ctx.fillRect(3, seatY + 6, 42, 1);
  for (const x of [11, 22, 33]) {
    ctx.fillStyle = '#9a683f';
    ctx.fillRect(x, seatY + 2, 1, 1);
    ctx.fillRect(x + 4, seatY + 5, 1, 1);
  }

  // Apoios laterais curtos dão ao contorno a forma de um banco de praça.
  const armY = north ? seatY + 1 : seatY + 4;
  for (const x of [4, 38]) {
    ctx.fillStyle = '#59412d';
    ctx.fillRect(x, armY, 6, 3);
    ctx.fillStyle = '#c18a54';
    ctx.fillRect(x + 1, armY, 4, 1);
    ctx.fillStyle = '#805438';
    ctx.fillRect(x + 1, armY + 2, 4, 1);
  }
}

function drawFence(ctx: CanvasRenderingContext2D, segments: number) {
  const railWidth = segments * 16 + 4;
  const postX = Array.from({ length: segments + 1 }, (_, index) => index * 16);

  // Sombras verdes curtas mantêm a cerca ancorada sem formar uma faixa escura na grama.
  for (const x of postX) drawBattleGroundShadow(ctx, x + 2, 19, 5, 2);

  // Duas travessas estreitas com borda macia e variação de madeira em cada pixel.
  ctx.fillStyle = '#59412d';
  ctx.fillRect(0, 9, railWidth, 4);
  ctx.fillRect(0, 14, railWidth, 4);
  ctx.fillStyle = '#a46f43';
  ctx.fillRect(1, 9, railWidth - 2, 3);
  ctx.fillRect(1, 14, railWidth - 2, 3);
  ctx.fillStyle = '#d2a16a';
  ctx.fillRect(1, 9, railWidth - 2, 1);
  ctx.fillRect(1, 14, railWidth - 2, 1);
  ctx.fillStyle = '#805438';
  ctx.fillRect(1, 12, railWidth - 2, 1);
  ctx.fillRect(1, 17, railWidth - 2, 1);

  // Postes com topo iluminado e uma lateral sombreada, repetidos nas junções dos trechos.
  for (const x of postX) {
    ctx.fillStyle = '#503b2a';
    ctx.fillRect(x, 6, 4, 14);
    ctx.fillStyle = '#b47c4a';
    ctx.fillRect(x + 1, 7, 2, 11);
    ctx.fillStyle = '#d9ac73';
    ctx.fillRect(x + 1, 7, 1, 2);
    ctx.fillStyle = '#795137';
    ctx.fillRect(x + 3, 8, 1, 10);
    ctx.fillStyle = '#d9ac73';
    ctx.fillRect(x, 6, 4, 1);
    ctx.fillStyle = '#8f613c';
    ctx.fillRect(x + 3, 7, 1, 1);
  }

  // Veios curtos dão leitura de madeira sem poluir a escala do cenário.
  for (let x = 7; x < railWidth - 5; x += 16) {
    ctx.fillStyle = '#c18a54';
    ctx.fillRect(x, 10, 3, 1);
    ctx.fillStyle = '#bc8450';
    ctx.fillRect(x + 5, 15, 2, 1);
  }
}

function drawProp(
  ctx: CanvasRenderingContext2D,
  kind: 'mail' | 'sign' | 'rock',
  theme: ArenaTheme,
) {
  if (kind === 'rock') {
    // Usa o sprite exato de pedra musgosa da arena de batalha!
    const rock = sharedNatureSprites.getRock(theme, 'ROCK_OUTCROP_LOW');
    drawBattleGroundShadow(ctx, 10, 19, 8, 3);
    ctx.drawImage(rock, Math.round(10 - rock.width / 2), Math.round(20 - rock.height));
    return;
  }

  drawPlaque(ctx, kind === 'mail');
}

function drawPlaque(ctx: CanvasRenderingContext2D, painted: boolean) {
  drawBattleGroundShadow(ctx, 10, 20, 6, 2);

  // Poste e moldura entalhados, com silhueta chanfrada para não parecer uma caixa.
  ctx.fillStyle = '#59412d';
  ctx.fillRect(8, 11, 5, 10);
  ctx.fillStyle = '#a46f43';
  ctx.fillRect(9, 12, 3, 8);
  ctx.fillStyle = '#d2a16a';
  ctx.fillRect(9, 12, 1, 7);
  ctx.fillStyle = '#805438';
  ctx.fillRect(12, 12, 1, 8);

  ctx.fillStyle = '#59412d';
  ctx.fillRect(5, 3, 10, 1);
  ctx.fillRect(3, 4, 14, 1);
  ctx.fillRect(2, 5, 16, 7);
  ctx.fillRect(3, 12, 14, 1);
  ctx.fillRect(5, 13, 10, 1);

  ctx.fillStyle = '#a46f43';
  ctx.fillRect(3, 5, 14, 7);
  ctx.fillStyle = '#d2a16a';
  ctx.fillRect(4, 5, 12, 1);
  ctx.fillRect(3, 6, 1, 5);
  ctx.fillStyle = painted ? '#a44b3c' : '#c5965e';
  ctx.fillRect(4, 6, 12, 5);
  ctx.fillStyle = painted ? '#c87554' : '#e0b979';
  ctx.fillRect(4, 6, 12, 1);
  ctx.fillStyle = painted ? '#783c32' : '#a46f43';
  ctx.fillRect(4, 10, 12, 1);
  ctx.fillStyle = painted ? '#f0d39a' : '#6b4b30';
  ctx.fillRect(6, 8, painted ? 6 : 7, 1);
  ctx.fillRect(5, 9, painted ? 8 : 9, 1);
}

function drawFountain(ctx: CanvasRenderingContext2D, flowFrame: 0 | 1): void {
  const reverseFlow: 0 | 1 = flowFrame === 0 ? 1 : 0;
  drawBattleGroundShadow(ctx, 32, 71, 31, 5);

  // A broad carved-stone island grounds the fountain like the reference.
  fillPixelEllipse(ctx, 32, 71, 31, 5, '#252323');
  fillPixelEllipse(ctx, 32, 69, 29, 5, '#4c413d');
  fillPixelEllipse(ctx, 32, 67, 27, 5, '#78665a');
  fillPixelEllipse(ctx, 32, 65, 24, 4, '#b8a18d');
  fillPixelEllipse(ctx, 32, 64, 22, 3, '#75645a');

  drawFountainBasin(ctx, 32, 55, 30, 22, '#c5ad96');
  drawFountainPillar(ctx, 32, 46, 55, 13);
  drawFountainBasin(ctx, 32, 38, 23, 17, '#c9b39e');
  drawFountainPillar(ctx, 32, 29, 38, 10);
  drawFountainBasin(ctx, 32, 20, 15, 10, '#d0bca8');

  // Water falls over the bowl edges in broken, animated pixel streams.
  drawFountainWaterfall(ctx, 18, 26, 37, flowFrame);
  drawFountainWaterfall(ctx, 23, 27, 36, reverseFlow);
  drawFountainWaterfall(ctx, 39, 26, 37, reverseFlow);
  drawFountainWaterfall(ctx, 45, 26, 37, flowFrame);
  drawFountainWaterfall(ctx, 10, 45, 54, reverseFlow);
  drawFountainWaterfall(ctx, 17, 46, 54, flowFrame);
  drawFountainWaterfall(ctx, 47, 46, 54, flowFrame);
  drawFountainWaterfall(ctx, 50, 45, 54, reverseFlow);

  // Small dark stone nozzle and a bright jet at the top.
  ctx.fillStyle = '#29262a';
  ctx.fillRect(28, 14, 8, 7);
  ctx.fillRect(29, 11, 6, 5);
  ctx.fillStyle = '#635d5d';
  ctx.fillRect(29, 15, 5, 5);
  ctx.fillRect(30, 12, 4, 3);
  ctx.fillStyle = '#b9aa9f';
  ctx.fillRect(29, 15, 2, 4);
  ctx.fillRect(30, 12, 1, 2);
  ctx.fillStyle = '#56d9cd';
  ctx.fillRect(33, 16, 1, 3);

  // Moss grows along the lower stone; water stays inside the fountain.
  ctx.fillStyle = '#45502d';
  ctx.fillRect(3, 67, 7, 2);
  ctx.fillRect(5, 65, 4, 1);
  ctx.fillRect(54, 67, 7, 2);
  ctx.fillRect(55, 65, 4, 1);
  ctx.fillStyle = '#87914b';
  ctx.fillRect(5, 66, 2, 1);
  ctx.fillRect(57, 66, 2, 1);
  ctx.fillStyle = '#b7fff0';
  ctx.fillRect(11, 56 + flowFrame, 3, 1);
  ctx.fillRect(49, 56 + flowFrame, 3, 1);
  ctx.fillRect(18, 53 + reverseFlow, 3, 1);
  ctx.fillRect(24, 55 - flowFrame, 4, 1);
  ctx.fillRect(40, 53 + flowFrame, 3, 1);
  ctx.fillRect(21, 36 + flowFrame, 3, 1);
  ctx.fillRect(40, 36 + reverseFlow, 3, 1);
  ctx.fillRect(27, 19 + flowFrame, 3, 1);
  ctx.fillRect(35, 19 + reverseFlow, 3, 1);

  // Chipped blocks and seams give each stone lip a hand-cut pixel-art edge.
  ctx.fillStyle = '#b7a18b';
  ctx.fillRect(10, 61, 3, 1);
  ctx.fillRect(17, 63, 2, 1);
  ctx.fillRect(44, 63, 3, 1);
  ctx.fillRect(52, 60, 2, 1);
  ctx.fillRect(14, 44, 3, 1);
  ctx.fillRect(47, 44, 3, 1);
  ctx.fillRect(22, 27, 2, 1);
  ctx.fillRect(41, 27, 3, 1);
  ctx.fillStyle = '#403b39';
  ctx.fillRect(15, 62, 1, 2);
  ctx.fillRect(49, 61, 1, 2);
  ctx.fillRect(20, 45, 1, 2);
  ctx.fillRect(44, 44, 1, 2);
  ctx.fillRect(25, 28, 1, 2);
  ctx.fillRect(39, 28, 1, 2);
}

function drawFountainBasin(
  ctx: CanvasRenderingContext2D,
  centerX: number,
  waterY: number,
  outerRadius: number,
  waterRadius: number,
  rimColor: string,
): void {
  const sideHeight = Math.max(4, Math.round(outerRadius * 0.23));
  fillPixelEllipse(ctx, centerX, waterY + 6, outerRadius, sideHeight + 1, '#292526');
  fillPixelEllipse(ctx, centerX, waterY + 4, outerRadius - 1, sideHeight, '#544944');
  fillPixelEllipse(ctx, centerX, waterY + 2, outerRadius - 3, sideHeight - 1, '#897667');
  fillPixelEllipse(ctx, centerX, waterY + 1, outerRadius - 4, sideHeight - 2, rimColor);
  fillPixelEllipse(ctx, centerX, waterY, outerRadius - 6, sideHeight - 2, '#494442');
  fillPixelEllipse(ctx, centerX, waterY - 1, waterRadius, Math.max(2, Math.round(sideHeight * 0.58)), '#14575e');
  fillPixelEllipse(ctx, centerX, waterY - 2, waterRadius - 4, Math.max(1, Math.round(sideHeight * 0.35)), '#23878a');
  fillPixelEllipse(ctx, centerX, waterY - 2, Math.max(3, waterRadius - 9), 1, '#4fc1b3');
}

function drawFountainPillar(
  ctx: CanvasRenderingContext2D,
  centerX: number,
  top: number,
  bottom: number,
  width: number,
): void {
  ctx.fillStyle = '#292526';
  const left = centerX - Math.floor(width / 2);
  ctx.fillRect(left, top, width, bottom - top);
  ctx.fillStyle = '#76665d';
  ctx.fillRect(left + 1, top + 1, width - 2, bottom - top - 2);
  ctx.fillStyle = '#bca48f';
  ctx.fillRect(left + 1, top + 1, 2, bottom - top - 2);
  ctx.fillStyle = '#514743';
  ctx.fillRect(left + width - 2, top + 1, 1, bottom - top - 2);
  ctx.fillStyle = '#d0b8a0';
  ctx.fillRect(left - 2, top, width + 4, 2);
}

function drawFountainWaterfall(
  ctx: CanvasRenderingContext2D,
  x: number,
  top: number,
  bottom: number,
  flowFrame: 0 | 1,
): void {
  const end = Math.max(top + 5, bottom);
  const fallLength = end - top;

  // Taper at the lip, widen into a sheet, and break into ripples at the pool.
  ctx.fillStyle = '#103f48';
  ctx.fillRect(x + 1, top, 3, 2);
  ctx.fillRect(x, top + 2, 5, 3);
  ctx.fillRect(x + 1, top + 5, 4, Math.max(1, fallLength - 7));
  ctx.fillRect(x + 2, end - 2, 3, 2);

  ctx.fillStyle = '#16818a';
  ctx.fillRect(x + 1, top + 2 + flowFrame, 3, Math.max(2, fallLength - 4));
  ctx.fillRect(x + 3, top + 5 + (1 - flowFrame), 1, Math.max(2, fallLength - 7));

  ctx.fillStyle = '#51c8ba';
  ctx.fillRect(x + 1, top + 3 + flowFrame, 1, 2);
  ctx.fillRect(x + 2, top + 8 - flowFrame, 1, 3);
  ctx.fillRect(x + 3, end - 5 + flowFrame, 1, 3);
  ctx.fillRect(x + 1, end - 1, 4, 1);

  ctx.fillStyle = '#b7fff0';
  ctx.fillRect(x + 2, top + 3 + flowFrame, 1, 1);
  ctx.fillRect(x + 3, end - 3 + flowFrame, 1, 1);
}
