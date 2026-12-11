import type Phaser from 'phaser';
import { sharedNatureSprites, type TreeStyle } from './battle/engine/natureSprites';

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
  const trees: Tree[] = [];
  const add = (x: number, y: number, style: TreeStyle = 'BROADLEAF') => trees.push({ x, y, style });
  for (const side of ['north', 'south'] as const) {
    const passage = STARTING_PORTALS[location]?.[side];
    const y = side === 'north' ? 0 : height - 1;
    for (let x = 0; x < (passage?.minX ?? width); x += 2) add(x, y);
    if (passage) for (let x = passage.maxX + 1; x < width; x += 2) add(x, y);
  }
  for (let y = 1; y < height - 1; y++) {
    const edgeTree = location === 'littleroot' || y % 4 !== 2;
    if (edgeTree) {
      add(-1, y, y % 2 === 0 ? 'BROADLEAF' : 'BROADLEAF_DEEP');
      add(width - 1, y, y % 2 === 0 ? 'BROADLEAF_DEEP' : 'BROADLEAF');
    } else {
      add(-1, y, 'PINE');
      add(width - 1, y, 'PINE');
    }
  }
  if (location === 'littleroot') {
    for (const x of [1, 3, 5, 7, 14, 16, 18]) add(x, 1, 'BROADLEAF_DEEP');
    add(1, 12);
    add(17, 15);
    add(5, 19, 'BROADLEAF_DEEP');
  } else {
    for (const [x, y] of [[1, 2], [3, 2], [15, 2], [17, 3], [1, 7], [0, 10], [2, 11],
      [17, 8], [16, 10], [17, 11], [1, 16], [3, 17], [6, 18], [15, 17], [17, 18]]) {
      add(x, y, y % 3 === 0 ? 'PINE' : 'BROADLEAF_DEEP');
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
  grassIndex: number,
): { art: Phaser.GameObjects.Image[]; grassLayer?: Phaser.Tilemaps.TilemapLayer } {
  const isTown = location === 'littleroot';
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

  if (!isTown && details) {
    for (const area of ROUTE_GRASS) {
      for (let y = area.y; y < area.y + area.height; y++) {
        for (let x = area.x; x < area.x + area.width; x++) {
          if (collision.getTileAt(x, y)?.index !== 1) details.putTileAt(grassIndex, x, y, false);
        }
      }
    }
  }

  const scale = tileSize / 16;
  const art: Phaser.GameObjects.Image[] = [];
  const addLayer = (key: string, depth: number, paint: Paint) => {
    art.push(pixelImage(scene, `${location}-${key}`, 0, 0, width * 16, height * 16, scale, depth, paint));
  };
  addLayer('ground', 0, (ctx) => {
    drawGrass(ctx, width, height);
    if (isTown) drawTownPaths(ctx);
    else drawTrail(ctx, [[0, 9.5], [4, 9.5], [8, 8.5], [11, 8.5], [16, 11.5], [20, 11.5]], 24);

    for (const area of buildings) {
      ctx.fillStyle = '#19362045';
      ctx.fillRect(area.x * 16 + 3, (area.y + area.height) * 16 - 4, area.width * 16, 7);
    }
    for (const prop of props) if (prop.kind === 'flowers') drawFlowers(ctx, prop.x * 16 + 3, prop.y * 16 + 3);
    for (const tree of trees) {
      const sprite = sharedNatureSprites.getTree(tree.style);
      const x = (tree.x + 1) * 16;
      const y = (tree.y + 1) * 16 - 2;
      fillPixelEllipse(ctx, x + 2, y, 15, 4, '#16331f69');
      ctx.drawImage(sprite.trunk, Math.round(x - sprite.trunk.width / 2), y - sprite.trunk.height);
    }
  });
  if (isTown && details) addLayer('buildings', 1, (ctx) => {
    const tileset = details.tileset[0];
    const atlas = scene.textures.get('hoenn-overworld').getSourceImage() as HTMLImageElement;
    for (const { x, y, index } of buildingTiles) {
      const source = tileset.getTileTextureCoordinates(index) as Cell | null;
      if (source) ctx.drawImage(atlas, source.x, source.y, 16, 16, x * 16, y * 16, 16, 16);
    }
  });
  addLayer('canopy', 6, (ctx) => {
    for (const tree of trees) {
      const sprite = sharedNatureSprites.getTree(tree.style);
      const x = (tree.x + 1) * 16;
      const y = (tree.y + 1) * 16 - 2 - sprite.canopyOffsetY;
      ctx.drawImage(sprite.canopy, Math.round(x - sprite.canopy.width / 2), y - sprite.canopy.height);
    }
  });
  for (const { x, y, kind } of props) {
    if (kind === 'flowers') continue;
    art.push(pixelImage(scene, `overworld-${kind}`, x * tileSize, (y - 0.5) * tileSize,
      16, 24, scale, 4 + y / height, (ctx) => drawProp(ctx, kind)));
  }
  if (isTown) {
    art.push(pixelImage(scene, 'town-fountain', (13.5 - 22 / 16) * tileSize, 12.25 * tileSize,
      44, 48, scale, 4 + 14 / height, drawFountain));
    for (const y of [11, 17]) {
      art.push(pixelImage(scene, `town-bench-${y}`, 12 * tileSize, (y - 0.25) * tileSize,
        48, 20, scale, 4 + y / height, (ctx) => drawBench(ctx, y === 11)));
    }
  }

  return { art, grassLayer: isTown ? undefined : details };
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

function drawGrass(ctx: CanvasRenderingContext2D, width: number, height: number) {
  const colors = ['#70ae49', '#72b14b', '#74b34d'];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const variant = ((x * 37 + y * 61) ^ (x * y * 13)) >>> 0;
      const px = x * 16;
      const py = y * 16;
      ctx.fillStyle = colors[variant % colors.length];
      ctx.fillRect(px, py, 16, 16);
      if (variant % 5 === 0) {
        const ox = px + 3 + variant % 8;
        const oy = py + 3 + (variant >>> 3) % 9;
        ctx.fillStyle = '#5c9b3e';
        ctx.fillRect(ox, oy, 1, 2);
        ctx.fillRect(ox + 1, oy + 2, 2, 1);
        ctx.fillStyle = '#88bf56';
        ctx.fillRect(ox + 3, oy, 1, 2);
      }
      if (variant % 47 === 7) drawFlowers(ctx, px + 5, py + 4);
    }
  }
}

export function buildOldaleApproach(scene: Phaser.Scene, tileSize: number, mapWidth: number, mapHeight: number) {
  return pixelImage(scene, 'oldale-south-trail', 0, (mapHeight - 2) * tileSize, mapWidth * 16, 32,
    tileSize / 16, 1.5, (ctx) => {
      drawTrail(ctx, [[0, 9.5], [2, 9.5]], 24);
      // Let the Oldale ground show through at the start of the short approach.
      for (let y = 0; y < 10; y++) {
        for (let x = 0; x < mapWidth * 16; x++) {
          if ((x * 7 + y * 11) % 10 >= y) ctx.clearRect(x, y, 1, 1);
        }
      }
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

function drawTrail(ctx: CanvasRenderingContext2D, knots: readonly [number, number][], halfWidth: number) {
  drawDirt(ctx, (row) => trailRows(knots, halfWidth, row));
}

function drawTownPaths(ctx: CanvasRenderingContext2D) {
  drawDirt(ctx, (row) => {
    trailRows([[0, 11.5], [7, 11.5], [11, 12]], 24, row);
    for (let y = 162; y < 297; y++) {
      const corner = Math.max(0, 8 - (y - 162), 8 - (296 - y));
      row(y, 145 + corner, 282 - corner);
    }
    for (let y = 270; y < 289; y++) row(y, 112, 154);
    for (let y = 137; y < 153; y++) row(y, 80, 249);
  });
}

function drawDirt(ctx: CanvasRenderingContext2D, outline: (row: (y: number, left: number, right: number) => void) => void) {
  const { width, height } = ctx.canvas;
  const mask = new Uint8Array(width * height);
  outline((y, left, right) => mask.fill(1, y * width + left, y * width + right));
  for (let y = 0; y < height; y++) {
    const soil = (x: number, dy: number) => mask[Math.max(0, Math.min(height - 1, y + dy)) * width + x];
    for (let x = 0; x < width; x++) {
      if (!soil(x, 0)) continue;
      if (!soil(x - 1, 0) || !soil(x + 1, 0) || !soil(x, -1) || !soil(x, 1)) ctx.fillStyle = '#a7804c';
      else if (!soil(x - 3, 0) || !soil(x + 3, 0) || !soil(x, -3) || !soil(x, 3)) ctx.fillStyle = '#c49a5e';
      else ctx.fillStyle = ((x + y * 23) ^ (x * y)) % 127 === 10 ? '#e3c487' : '#d9b575';
      ctx.fillRect(x, y, 1, 1);
    }
  }
}

function drawFlowers(ctx: CanvasRenderingContext2D, x: number, y: number) {
  for (const [dx, dy, color] of [[0, 0, '#f5da84'], [5, 4, '#f6eee0'], [9, 0, '#eab0ae']] as const) {
    ctx.fillStyle = '#326837';
    ctx.fillRect(x + dx + 1, y + dy + 2, 1, 4);
    ctx.fillRect(x + dx + 2, y + dy + 4, 2, 1);
    ctx.fillStyle = color;
    ctx.fillRect(x + dx, y + dy, 3, 3);
    ctx.fillStyle = '#c68150';
    ctx.fillRect(x + dx + 1, y + dy + 1, 1, 1);
  }
}

function drawBench(ctx: CanvasRenderingContext2D, north: boolean) {
  fillPixelEllipse(ctx, 24, 16, 21, 3, '#263f3070');
  ctx.fillStyle = '#563726';
  ctx.fillRect(6, 9, 4, 8);
  ctx.fillRect(38, 9, 4, 8);
  const back = north ? 4 : 11;
  const seat = north ? 10 : 6;
  ctx.fillStyle = '#613d2c';
  ctx.fillRect(3, seat, 42, 6);
  ctx.fillStyle = '#ba8350';
  ctx.fillRect(4, seat, 40, 3);
  ctx.fillStyle = '#65432f';
  ctx.fillRect(2, back, 44, 5);
  ctx.fillStyle = '#e1ad66';
  ctx.fillRect(3, back, 42, 2);
  ctx.fillStyle = '#996440';
  ctx.fillRect(3, back + 2, 42, 2);
}

function drawProp(ctx: CanvasRenderingContext2D, kind: Exclude<Prop['kind'], 'flowers'>) {
  fillPixelEllipse(ctx, 9, 20, 6, 2, '#263f306c');
  if (kind === 'rock') {
    fillPixelEllipse(ctx, 8, 16, 7, 5, '#394b54');
    fillPixelEllipse(ctx, 7, 15, 5, 3, '#83959b');
    ctx.fillStyle = '#b8c7c5';
    ctx.fillRect(4, 13, 5, 1);
    return;
  }
  ctx.fillStyle = '#493326';
  ctx.fillRect(6, 10, 4, 10);
  if (kind === 'fence') {
    ctx.fillRect(0, 11, 16, 7);
    ctx.fillStyle = '#d5ae74';
    ctx.fillRect(0, 11, 16, 2);
    ctx.fillRect(0, 16, 16, 1);
  } else {
    ctx.fillRect(1, 6, 14, 8);
    ctx.fillStyle = kind === 'mail' ? '#a45d42' : '#bf965f';
    ctx.fillRect(2, 6, 12, 6);
    ctx.fillStyle = '#f2d795';
    ctx.fillRect(4, 8, 8, 1);
    if (kind === 'sign') ctx.fillRect(4, 10, 6, 1);
  }
}
function drawFountain(ctx: CanvasRenderingContext2D): void {
  fillPixelEllipse(ctx, 22, 37, 20, 9, '#12251f');
  fillPixelEllipse(ctx, 22, 35, 19, 9, '#253a35');
  fillPixelEllipse(ctx, 22, 33, 18, 8, '#7d8f91');
  fillPixelEllipse(ctx, 22, 32, 15, 6, '#344b4a');
  fillPixelEllipse(ctx, 22, 31, 13, 5, '#1599a4');
  fillPixelEllipse(ctx, 22, 30, 10, 3, '#25c3c2');

  ctx.fillStyle = '#1c3434';
  ctx.fillRect(17, 18, 10, 13);
  ctx.fillStyle = '#315a62';
  ctx.fillRect(18, 19, 8, 11);
  ctx.fillStyle = '#4894a0';
  ctx.fillRect(19, 20, 2, 9);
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

function fillPixelEllipse(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  color: string,
): void {
  ctx.fillStyle = color;
  for (let y = Math.ceil(cy - ry); y <= cy + ry; y++) {
    for (let x = Math.ceil(cx - rx); x <= cx + rx; x++) {
      const dx = (x - cx) / rx;
      const dy = (y - cy) / ry;
      if (dx * dx + dy * dy <= 1) ctx.fillRect(x, y, 1, 1);
    }
  }
}
