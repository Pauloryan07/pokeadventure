import Phaser from 'phaser';
import {
  sharedNatureSprites,
  type OffscreenSurface,
  type TreeStyle,
} from './battle/engine/natureSprites';

const PLAZA_TEXTURE_SIZE = 224;
const PLAZA_TEXTURE_CENTER = PLAZA_TEXTURE_SIZE / 2;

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
  mapHeight: number,
  centerTileX = 14,
  centerTileY = 13,
): Phaser.GameObjects.GameObject[] {
  const art: Phaser.GameObjects.GameObject[] = [];
  const centerX = (centerTileX + 0.5) * tileSize;
  const centerY = (centerTileY + 0.5) * tileSize;
  const displayScale = tileSize / 16;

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

    art.push(scene.add.ellipse(groundX + 5, groundY + 3, 76, 28, 0x12251a, 0.32).setDepth(depth - 0.02));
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

function drawPlazaGround(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  const cx = PLAZA_TEXTURE_CENTER;
  const cy = PLAZA_TEXTURE_CENTER;
  const path = '#c9a96b';
  const pathShadow = '#5c5038';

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

  for (let y = 4; y < height; y += 9) {
    ctx.fillStyle = y % 2 ? '#e4c98c' : '#ad8c55';
    ctx.fillRect(cx - 1, y, 2, 1);
  }
  for (let x = 3; x < width; x += 10) {
    ctx.fillStyle = x % 2 ? '#e4c98c' : '#ad8c55';
    ctx.fillRect(x, cy - 1, 1, 2);
  }

  const rx = 64;
  const ry = 56;
  for (let y = Math.max(0, cy - ry - 2); y <= Math.min(height - 1, cy + ry + 2); y++) {
    for (let x = Math.max(0, cx - rx - 2); x <= Math.min(width - 1, cx + rx + 2); x++) {
      const dx = (x - cx) / rx;
      const dy = (y - cy) / ry;
      const distance = dx * dx + dy * dy;
      if (distance > 1) continue;

      let color: string;
      if (distance > 0.93) {
        color = ((x + y) % 3 === 0) ? '#182a25' : '#314238';
      } else if (distance > 0.84) {
        color = ((Math.floor(x / 4) + Math.floor(y / 4)) % 2 === 0) ? '#b19b72' : '#899184';
      } else {
        const tileX = Math.floor((x - cx + rx) / 10);
        const tileY = Math.floor((y - cy + ry) / 8);
        const localX = (x - cx + rx) % 10;
        const localY = (y - cy + ry) % 8;
        const variation = Math.abs((tileX * 17 + tileY * 29 + tileX * tileY * 7) % 5);
        const stones = ['#82918d', '#93a099', '#738582', '#a0a698', '#899890'];
        color = localX === 0 || localY === 0 ? '#53655f' : stones[variation];
        if ((localX + localY * 2 + tileX) % 19 === 0) color = '#c3c0a0';
      }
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
