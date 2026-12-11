import Phaser from 'phaser';
import {
  sharedNatureSprites,
  type OffscreenSurface,
  type TreeStyle,
} from './battle/engine/natureSprites';

const PLAZA_TEXTURE_SIZE = 224;
const PLAZA_TEXTURE_CENTER = PLAZA_TEXTURE_SIZE / 2;

const PLAZA_BUSHES = [
  { x: 19, y: 7, variant: 'FLOWER_YELLOW' },
  { x: 0, y: 8, variant: 'FLOWER_WHITE' },
  { x: 18, y: 8, variant: 'FLOWER_YELLOW' },
  { x: 1, y: 9, variant: 'FLOWER_WHITE' },
  { x: 19, y: 9, variant: 'FLOWER_YELLOW' },
  { x: 0, y: 10, variant: 'FLOWER_WHITE' },
  { x: 3, y: 10, variant: 'FLOWER_YELLOW' },
  { x: 16, y: 10, variant: 'FLOWER_WHITE' },
  { x: 18, y: 10, variant: 'FLOWER_YELLOW' },
  { x: 3, y: 17, variant: 'FLOWER_WHITE' },
  { x: 4, y: 17, variant: 'FLOWER_YELLOW' },
  { x: 5, y: 17, variant: 'FLOWER_WHITE' },
  { x: 3, y: 18, variant: 'FLOWER_YELLOW' },
  { x: 4, y: 18, variant: 'FLOWER_WHITE' },
  { x: 5, y: 18, variant: 'FLOWER_YELLOW' },
] as const;

type PlazaTree = { x: number; y: number; style: TreeStyle };

const PLAZA_TREES: PlazaTree[] = [
  { x: 9, y: 10, style: 'PINE' },
  { x: 11, y: 16, style: 'BROADLEAF' },
  { x: 17, y: 9, style: 'WIDE' },
  { x: 18, y: 10, style: 'BROADLEAF_DEEP' },
  { x: 17, y: 16, style: 'BROADLEAF' },
  { x: 12, y: 17, style: 'CYPRESS' },
  { x: 9, y: 17, style: 'PINE' },
];

const PLAZA_BLOCKED_TILES = new Set([
  '13,12', '14,12', '15,12',
  '13,13', '14,13', '15,13',
  '13,14', '14,14', '15,14',
  '13,11', '14,11', '15,11',
  '13,15', '14,15', '15,15',
  '16,12', '16,13', '12,12', '12,13',
  ...PLAZA_TREES.map(({ x, y }) => `${x},${y}`),
]);

export function isLittlerootPlazaBlocked(x: number, y: number): boolean {
  return PLAZA_BLOCKED_TILES.has(`${x},${y}`);
}

export function buildLittlerootPlaza(
  scene: Phaser.Scene,
  tileSize: number,
  mapWidth: number,
  mapHeight: number,
  centerTileX = 14,
  centerTileY = 13,
): Phaser.GameObjects.GameObject[] {
  const art: Phaser.GameObjects.GameObject[] = [];
  const centerX = (centerTileX + 0.5) * tileSize;
  const centerY = (centerTileY + 0.5) * tileSize;
  const displayScale = tileSize / 16;

  const mapPixelWidth = mapWidth * tileSize;
  const mapPixelHeight = mapHeight * tileSize;
  addCanvasTexture(scene, 'littleroot-battle-grass', mapPixelWidth, mapPixelHeight, drawBattleGrass);
  art.push(scene.add.image(0, 0, 'littleroot-battle-grass').setOrigin(0).setDepth(0));

  addCanvasTexture(scene, 'littleroot-plaza-ground', PLAZA_TEXTURE_SIZE, PLAZA_TEXTURE_SIZE, drawPlazaGround);
  const ground = scene.add.image(centerX, centerY, 'littleroot-plaza-ground')
    .setScale(displayScale)
    .setDepth(0.5);
  art.push(ground);

  addCanvasTexture(scene, 'littleroot-plaza-fountain', 44, 48, drawFountain);
  const fountain = scene.add.image(centerX, centerY - 8 * displayScale, 'littleroot-plaza-fountain')
    .setScale(displayScale)
    .setDepth(4 + (centerTileY + 0.5) / Math.max(1, mapHeight));
  art.push(fountain);

  addCanvasTexture(scene, 'littleroot-plaza-bench', 32, 20, drawBench);
  const benchOffset = tileSize * 2;
  const benchScale = 2.25;
  const benches = [
    { x: centerX, y: centerY - benchOffset, angle: 0 },
    { x: centerX + benchOffset, y: centerY, angle: 90 },
    { x: centerX, y: centerY + benchOffset, angle: 180 },
    { x: centerX - benchOffset, y: centerY, angle: -90 },
  ];
  for (const bench of benches) {
    const tileY = Math.floor(bench.y / tileSize);
    const depth = 4 + tileY / Math.max(1, mapHeight);
    art.push(scene.add.ellipse(bench.x + 4, bench.y + 8, 78, 22, 0x10251c, 0.35).setDepth(depth - 0.01));
    art.push(scene.add.image(bench.x, bench.y, 'littleroot-plaza-bench')
      .setScale(benchScale)
      .setAngle(bench.angle)
      .setDepth(depth));
  }

  sharedNatureSprites.warmUp('GRASS');
  for (const [index, bush] of PLAZA_BUSHES.entries()) {
    const sprite = sharedNatureSprites.getBush(bush.variant);
    const scale = 2.35;
    const groundX = (bush.x + 0.5) * tileSize;
    const groundY = (bush.y + 1) * tileSize;
    const depth = 4 + bush.y / Math.max(1, mapHeight);
    const key = `littleroot-battle-flower-${bush.variant.toLowerCase()}`;
    addSurfaceTexture(scene, key, sprite);
    art.push(scene.add.ellipse(groundX + 3, groundY + 3, 40, 14, 0x0b2014, 0.24).setDepth(depth - 0.02));
    art.push(scene.add.image(groundX, groundY + 7 * scale, key)
      .setOrigin(0.5, 1)
      .setDisplaySize(sprite.width * scale, sprite.height * scale)
      .setDepth(depth + index * 0.0001));
  }

  for (const [index, tree] of PLAZA_TREES.entries()) {
    const sprite = sharedNatureSprites.getTree(tree.style);
    const groundX = (tree.x + 0.5) * tileSize;
    const groundY = (tree.y + 1) * tileSize;
    const baseScale = sprite.baseScale;
    const tileY = Math.floor(tree.y);
    const depth = 4 + tileY / Math.max(1, mapHeight);
    const texturePrefix = `littleroot-plaza-tree-${tree.style.toLowerCase()}`;
    addSurfaceTexture(scene, `${texturePrefix}-trunk`, sprite.trunk);
    addSurfaceTexture(scene, `${texturePrefix}-canopy`, sprite.canopy);

    art.push(scene.add.ellipse(groundX + 5, groundY + 4, 60, 26, 0x0a1a11, 0.24).setDepth(depth - 0.02));
    art.push(scene.add.ellipse(groundX + 3, groundY + 3, 40, 18, 0x08150d, 0.22).setDepth(depth - 0.015));
    art.push(scene.add.image(groundX, groundY + 6 * baseScale, `${texturePrefix}-trunk`)
      .setOrigin(0.5, 1)
      .setDisplaySize(sprite.trunk.width * baseScale, sprite.trunk.height * baseScale)
      .setDepth(depth));
    art.push(scene.add.image(groundX, groundY + 6 * baseScale - sprite.canopyOffsetY * baseScale, `${texturePrefix}-canopy`)
      .setOrigin(0.5, 1)
      .setDisplaySize(sprite.canopy.width * baseScale, sprite.canopy.height * baseScale)
      .setDepth(6.2 + index * 0.001));
  }

  return art;
}

function addCanvasTexture(
  scene: Phaser.Scene,
  key: string,
  width: number,
  height: number,
  paint: (context: CanvasRenderingContext2D, width: number, height: number) => void,
): void {
  if (scene.textures.exists(key)) return;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Não foi possível criar a arte pixel da praça.');
  context.imageSmoothingEnabled = false;
  paint(context, width, height);
  scene.textures.addCanvas(key, canvas);
}

function addSurfaceTexture(scene: Phaser.Scene, key: string, surface: OffscreenSurface): void {
  if (scene.textures.exists(key)) return;
  const canvas = document.createElement('canvas');
  canvas.width = surface.width;
  canvas.height = surface.height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Não foi possível copiar as árvores da arena.');
  context.imageSmoothingEnabled = false;
  context.drawImage(surface, 0, 0);
  scene.textures.addCanvas(key, canvas);
}

const BATTLE_GRASS_PALETTE = [
  '#78c44e', '#64b243', '#4f9c39', '#3b8233', '#2b662d', '#1f4e25', '#163a1e', '#6d4c2c',
].map((hex) => ({
  r: parseInt(hex.slice(1, 3), 16),
  g: parseInt(hex.slice(3, 5), 16),
  b: parseInt(hex.slice(5, 7), 16),
}));

const GRASS_BAYER4 = [
  [0 / 16, 8 / 16, 2 / 16, 10 / 16],
  [12 / 16, 4 / 16, 14 / 16, 6 / 16],
  [3 / 16, 11 / 16, 1 / 16, 9 / 16],
  [15 / 16, 7 / 16, 13 / 16, 5 / 16],
];

function hash2d(x: number, y: number, seed: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function valueNoise(x: number, y: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash2d(xi, yi, seed);
  const b = hash2d(xi + 1, yi, seed);
  const c = hash2d(xi, yi + 1, seed);
  const d = hash2d(xi + 1, yi + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function drawBattleGrass(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  const pixelScale = 2;
  const grassWidth = Math.ceil(width / pixelScale);
  const grassHeight = Math.ceil(height / pixelScale);
  const grassCanvas = document.createElement('canvas');
  grassCanvas.width = grassWidth;
  grassCanvas.height = grassHeight;
  const grassContext = grassCanvas.getContext('2d');
  if (!grassContext) throw new Error('Não foi possível criar a grama da praça.');

  const image = grassContext.createImageData(grassWidth, grassHeight);
  const pixels = image.data;
  for (let y = 0; y < grassHeight; y++) {
    const worldY = y * pixelScale;
    for (let x = 0; x < grassWidth; x++) {
      const worldX = x * pixelScale;
      const broadShade = valueNoise(worldX * 0.009, worldY * 0.009, 101);
      const fineTexture = valueNoise(worldX * 0.047, worldY * 0.047, 174);
      const dither = GRASS_BAYER4[y & 3][x & 3];
      let colorIndex: number;

      if (broadShade > 0.83) colorIndex = fineTexture > 0.48 ? 5 : 6;
      else if (broadShade > 0.68) colorIndex = fineTexture > 0.56 ? 4 : 5;
      else if (broadShade < 0.16) colorIndex = fineTexture > 0.5 ? 0 : 1;
      else if (fineTexture > 0.70 + dither * 0.1) colorIndex = 0;
      else if (fineTexture > 0.48 + dither * 0.1) colorIndex = 1;
      else if (fineTexture > 0.24) colorIndex = 2;
      else colorIndex = 3;

      const fleck = hash2d(x, y, 287);
      if (fleck > 0.997) colorIndex = 7;
      else if (fleck > 0.989) colorIndex = colorIndex < 3 ? 0 : 1;

      const offset = (y * grassWidth + x) * 4;
      const color = BATTLE_GRASS_PALETTE[colorIndex];
      pixels[offset] = color.r;
      pixels[offset + 1] = color.g;
      pixels[offset + 2] = color.b;
      pixels[offset + 3] = 255;
    }
  }
  grassContext.putImageData(image, 0, 0);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(grassCanvas, 0, 0, width, height);
}

function drawPlazaGround(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  const cx = PLAZA_TEXTURE_CENTER;
  const cy = PLAZA_TEXTURE_CENTER;
  const path = '#d0ae6f';
  const pathShadow = '#9d814b';

  ctx.fillStyle = pathShadow;
  ctx.fillRect(cx - 13, 0, 26, cy);
  ctx.fillRect(cx - 13, cy, width - cx, 26);
  ctx.fillRect(cx - 13, cy, 26, height - cy);
  ctx.fillRect(0, cy - 13, cx, 26);
  ctx.fillStyle = path;
  ctx.fillRect(cx - 11, 0, 22, cy);
  ctx.fillRect(cx - 11, cy, width - cx, 22);
  ctx.fillRect(cx - 11, cy, 22, height - cy);
  ctx.fillRect(0, cy - 11, cx, 22);

  const rx = 64;
  const ry = 56;
  for (let y = Math.max(0, cy - ry - 2); y <= Math.min(height - 1, cy + ry + 2); y++) {
    for (let x = Math.max(0, cx - rx - 2); x <= Math.min(width - 1, cx + rx + 2); x++) {
      const dx = (x - cx) / rx;
      const dy = (y - cy) / ry;
      const warpedDistance = Math.sqrt(dx * dx + dy * dy)
        + (valueNoise(x * 0.08, y * 0.08, 303) - 0.5) * 0.16;
      if (warpedDistance > 1) continue;

      const texture = valueNoise(x * 0.14, y * 0.14, 376);
      const dither = GRASS_BAYER4[y & 3][x & 3];
      let color: string;
      if (warpedDistance > 0.92) {
        color = texture > 0.52 ? '#9d814b' : '#be985b';
      } else if (warpedDistance > 0.84) {
        color = texture > 0.58 + dither * 0.12 ? '#d0ae6f' : '#be985b';
      } else if (texture > 0.69 + dither * 0.12) {
        color = '#dfc383';
      } else if (texture > 0.42 + dither * 0.1) {
        color = '#d0ae6f';
      } else if (texture > 0.2) {
        color = '#be985b';
      } else {
        color = '#a68b52';
      }
      if (hash2d(x, y, 409) > 0.996) color = '#e5ca8e';
      ctx.fillStyle = color;
      ctx.fillRect(x, y, 1, 1);
    }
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

function drawBench(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = '#172b24';
  ctx.fillRect(2, 2, 28, 5);
  ctx.fillRect(4, 7, 24, 8);
  ctx.fillRect(6, 14, 4, 4);
  ctx.fillRect(22, 14, 4, 4);
  ctx.fillStyle = '#9b5b32';
  ctx.fillRect(4, 3, 24, 3);
  ctx.fillRect(5, 8, 22, 2);
  ctx.fillRect(5, 11, 22, 2);
  ctx.fillStyle = '#d19b57';
  ctx.fillRect(6, 3, 20, 1);
  ctx.fillRect(6, 8, 19, 1);
  ctx.fillStyle = '#704126';
  ctx.fillRect(7, 10, 18, 1);
  ctx.fillRect(6, 14, 3, 3);
  ctx.fillRect(23, 14, 3, 3);
  ctx.fillStyle = '#472c1e';
  ctx.fillRect(5, 5, 2, 2);
  ctx.fillRect(25, 5, 2, 2);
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
