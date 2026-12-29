import type Phaser from 'phaser';
import { sharedNatureSprites, type TreeStyle } from './battle/engine/natureSprites';
import type { ArenaTheme } from './battle/engine/types';

// Matriz Bayer 4x4 normalizada (idêntica a src/battle/engine/arenaTheme.ts)
const BAYER4 = [
  [0 / 16, 8 / 16, 2 / 16, 10 / 16],
  [12 / 16, 4 / 16, 14 / 16, 6 / 16],
  [3 / 16, 11 / 16, 1 / 16, 9 / 16],
  [15 / 16, 7 / 16, 13 / 16, 5 / 16],
];

function hexToAbgr(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;
}

export function hash2d(x: number, y: number, seed: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

export function drawMirroredTreePart(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  x: number,
  y: number,
  mirrored: boolean,
): void {
  const left = Math.round(x);
  const top = Math.round(y);
  ctx.save();
  if (mirrored) {
    ctx.translate(left * 2 + 48, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(source, left, top);
  ctx.restore();
}

export function valueNoise(x: number, y: number, seed: number): number {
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

function fbm2(x: number, y: number, seed: number): number {
  return (
    valueNoise(x, y, seed) * 0.62 +
    valueNoise(x * 2.13, y * 2.13, seed + 19) * 0.38
  );
}

// Paletas EXATAS da arena de batalha (src/battle/engine/arenaTheme.ts)
export const OVERWORLD_PALETTES = {
  GRASS: {
    dirtLight: hexToAbgr('#dfc383'),
    dirtMid: hexToAbgr('#d0ae6f'),
    dirtWarm: hexToAbgr('#be985b'),
    dirtRim: hexToAbgr('#9d814b'),
    grassSun: hexToAbgr('#78c44e'),
    grassBright: hexToAbgr('#64b243'),
    grassMid: hexToAbgr('#4f9c39'),
    grassDeep: hexToAbgr('#3b8233'),
    forestMid: hexToAbgr('#2b662d'),
    forestDark: hexToAbgr('#1f4e25'),
    leafLitter: hexToAbgr('#6d4c2c'),
  },
  ROUTE: {
    dirtLight: hexToAbgr('#e5ca8e'),
    dirtMid: hexToAbgr('#d6b678'),
    dirtWarm: hexToAbgr('#c29f64'),
    dirtRim: hexToAbgr('#a68b52'),
    grassSun: hexToAbgr('#86cc56'),
    grassBright: hexToAbgr('#6eb847'),
    grassMid: hexToAbgr('#579f3c'),
    grassDeep: hexToAbgr('#428434'),
    forestMid: hexToAbgr('#2f692f'),
    forestDark: hexToAbgr('#225026'),
    leafLitter: hexToAbgr('#7d5a34'),
  },
} as const;

const ASH_COLORS = {
  light: hexToAbgr('#96908b'),
  mid: hexToAbgr('#7d7772'),
  deep: hexToAbgr('#655f5b'),
  dark: hexToAbgr('#504b48'),
};

const SAND_COLORS = {
  light: hexToAbgr('#ebd395'),
  mid: hexToAbgr('#dec07c'),
  warm: hexToAbgr('#cba964'),
  rim: hexToAbgr('#b3904f'),
};

const EARTH_COLORS = {
  light: hexToAbgr('#c9a86e'),
  mid: hexToAbgr('#b49059'),
  deep: hexToAbgr('#9a7846'),
  dark: hexToAbgr('#7f6037'),
};

const WATER_COLORS = {
  foam: hexToAbgr('#7ad5f5'),
  light: hexToAbgr('#3ca3d6'),
  mid: hexToAbgr('#2b87bc'),
  deep: hexToAbgr('#206d9e'),
};

// GIDs do tileset Gracidea Hoenn (stride 113) substituídos por arte orgânica da arena
const BASE_GRASS_GIDS = new Set([114]);
const BASE_EARTH_GIDS = new Set([116]);
const BASE_ASH_GIDS = new Set([125]);
const BASE_SAND_GIDS = new Set([2605, 4187]);

const DIRT_PATH_GIDS = new Set([
  2488, 2489, 2490, 2601, 2602, 2603, 2714, 2715, 2716,
  2491, 2492, 2493, 2604, 2605, 2606, 2717, 2718, 2719,
]);

const WATER_SHORE_GIDS = new Set([
  4409, 4410, 4411, 4522, 4524, 4635, 4636, 4637,
]);

const WATER_GIDS = new Set([
  4061, 4184, 4865, 4866, 4977, 4978, 4979,
  4409, 4410, 4411, 4522, 4523, 4524, 4635, 4636, 4637,
]);

const BROADLEAF_LEFT_BASES = new Set([325, 329, 438, 551]);
const BROADLEAF_LEFT_MIDS = new Set([212, 216]);
const BROADLEAF_LEFT_CAPS = new Set([99]);
const PINE_BASES = new Set([331]);
const PINE_MIDS = new Set([219]);
const PINE_CAPS = new Set([218]);
const ALL_TREE_GIDS = new Set([
  99, 100, 212, 213, 216, 217, 325, 326, 329, 330, 438, 439, 551, 552,
  218, 219, 331,
]);

const FLOWER_GIDS = new Set([659]);
const LAND_ROCK_SINGLE_GIDS = new Set([907]);
const BOULDER_TL_GID = 202;
const BOULDER_TR_GID = 203;
const BOULDER_BL_GID = 315;
const BOULDER_BR_GID = 316;
const BOULDER_TL_SET = new Set([BOULDER_TL_GID]);
const BOULDER_TR_SET = new Set([BOULDER_TR_GID]);
const BOULDER_BL_SET = new Set([BOULDER_BL_GID]);
const BOULDER_BR_SET = new Set([BOULDER_BR_GID]);

type TerrainKind = 0 | 1 | 2 | 3 | 4; // 0: grass, 1: earth, 2: ash, 3: sand, 4: water channel

interface TreeAnchor {
  x: number; // pixel em escala 16px/tile
  y: number; // base do tronco em escala 16px/tile
  style: TreeStyle;
  tileX: number;
  tileY: number;
}

interface LandRockAnchor {
  x: number;
  y: number;
  variant: 'ROCK_CLUSTER_TALL' | 'ROCK_BOULDER_WIDE' | 'ROCK_OUTCROP_LOW' | 'ROCK_SPLIT_LARGE';
}

interface ExtraPropAnchor {
  kind: 'BUSH' | 'LOG' | 'ROCK';
  x: number;
  y: number;
  seed: number;
}

export function locationSeed(locationId: string): number {
  let h = 2166136261;
  for (let i = 0; i < locationId.length; i++) {
    h ^= locationId.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % 9973 + 101;
}

export function resolveOverworldTheme(locationId: string): ArenaTheme {
  const lower = locationId.toLowerCase();
  if (lower.includes('lavaridge') || lower.includes('cave') || lower.includes('route112') || lower.includes('route113')) {
    return 'ROUTE';
  }
  if (lower.startsWith('route')) return 'ROUTE';
  return 'GRASS';
}

/**
 * Sombra elíptica de 2 camadas idêntica à arena de batalha (src/battle/engine/renderer.ts).
 */
export function drawBattleGroundShadow(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number
): void {
  fillPixelEllipse(ctx, cx + 1, cy + 1, rx, ry, 'rgba(10, 26, 14, 0.22)');
  fillPixelEllipse(ctx, cx, cy, Math.max(2, Math.round(rx * 0.72)), Math.max(1, Math.round(ry * 0.7)), 'rgba(8, 20, 12, 0.34)');
}

export function fillPixelEllipse(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  color: string
): void {
  if (rx <= 0 || ry <= 0) return;
  ctx.fillStyle = color;
  const x0 = Math.ceil(cx - rx);
  const x1 = Math.floor(cx + rx);
  const y0 = Math.ceil(cy - ry);
  const y1 = Math.floor(cy + ry);
  const invRx = 1 / rx;
  const invRy = 1 / ry;
  for (let y = y0; y <= y1; y++) {
    const dy = (y - cy) * invRy;
    const dy2 = dy * dy;
    if (dy2 > 1) continue;
    for (let x = x0; x <= x1; x++) {
      const dx = (x - cx) * invRx;
      if (dx * dx + dy2 <= 1) ctx.fillRect(x, y, 1, 1);
    }
  }
}

export function drawBattlePebble(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  dark: string,
  mid: string,
  light: string
): void {
  ctx.fillStyle = dark;
  ctx.fillRect(x, y + 1, 3, 2);
  ctx.fillStyle = mid;
  ctx.fillRect(x, y, 3, 1);
  ctx.fillStyle = light;
  ctx.fillRect(x, y, 1, 1);
}

export function drawBattleGrassTuft(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  bright = false
): void {
  ctx.fillStyle = '#1b4724';
  ctx.fillRect(x, y + 2, 4, 1);
  ctx.fillStyle = bright ? '#4fa83c' : '#357b33';
  ctx.fillRect(x, y + 1, 1, 1);
  ctx.fillRect(x + 2, y, 1, 2);
  ctx.fillRect(x + 3, y + 1, 1, 1);
  ctx.fillStyle = bright ? '#9ae05e' : '#73bf4b';
  ctx.fillRect(x + 1, y, 1, 1);
  ctx.fillRect(x + 2, y - 1, 1, 1);
}

export function drawBattleFlowerCluster(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  seed: number
): void {
  const palettes = [
    ['#fff7d6', '#fde047', '#ca8a04'],
    ['#ffe4e6', '#fb7185', '#be123c'],
    ['#e0f2fe', '#7dd3fc', '#0284c7'],
    ['#fef9c3', '#facc15', '#a16207'],
  ];
  const pal = palettes[Math.abs(seed) % palettes.length];
  ctx.fillStyle = '#255c2b';
  ctx.fillRect(x + 1, y + 2, 1, 3);
  ctx.fillRect(x + 2, y + 3, 2, 1);
  ctx.fillStyle = pal[1];
  ctx.fillRect(x, y + 1, 3, 2);
  ctx.fillRect(x + 1, y, 1, 3);
  ctx.fillStyle = pal[0];
  ctx.fillRect(x + 1, y, 1, 1);
  ctx.fillStyle = pal[2];
  ctx.fillRect(x + 1, y + 1, 1, 1);

  // Segunda florzinha menor ao lado
  const pal2 = palettes[(Math.abs(seed) + 1) % palettes.length];
  ctx.fillStyle = '#255c2b';
  ctx.fillRect(x + 6, y + 4, 1, 2);
  ctx.fillStyle = pal2[1];
  ctx.fillRect(x + 5, y + 3, 3, 2);
  ctx.fillStyle = pal2[0];
  ctx.fillRect(x + 6, y + 3, 1, 1);
}

/**
 * Pinta terreno orgânico com Bayer 4x4 dithering, variação de tons, manchas de sol/copa,
 * tufos de grama e flores no mesmo padrão visual da arena de batalha.
 */
export function paintOrganicBaseGround(
  ctx: CanvasRenderingContext2D,
  tileW: number,
  tileH: number,
  theme: ArenaTheme,
  seed: number,
  terrainByTile?: Uint8Array,
  canopyShadeByTile?: Float32Array,
  authoredGrass?: CanvasImageSource
): void {
  const w = tileW * 16;
  const h = tileH * 16;
  const imgData = ctx.createImageData(w, h);
  const pixels = new Uint32Array(imgData.data.buffer);
  const pal = theme === 'ROUTE' ? OVERWORLD_PALETTES.ROUTE : OVERWORLD_PALETTES.GRASS;

  // Grade grossa de ruído orgânico (passo 4 = 4px lógicos) com interpolação bilinear
  const step = 4;
  const cgW = Math.ceil(w / step) + 2;
  const cgH = Math.ceil(h / step) + 2;
  const macroGrid = new Float32Array(cgW * cgH);
  const fineGrid = new Float32Array(cgW * cgH);

  for (let cy = 0; cy < cgH; cy++) {
    const wy = cy * step;
    const rowOff = cy * cgW;
    for (let cx = 0; cx < cgW; cx++) {
      const wx = cx * step;
      macroGrid[rowOff + cx] = fbm2(wx * 0.022, wy * 0.022, seed);
      fineGrid[rowOff + cx] = valueNoise(wx * 0.075, wy * 0.075, seed + 73);
    }
  }

  const invStep = 1 / step;
  const detailSeed = seed + 191;

  for (let y = 0; y < h; y++) {
    const bayerRow = BAYER4[y & 3];
    const cy0 = (y * invStep) | 0;
    const fy = y * invStep - cy0;
    const r0 = cy0 * cgW;
    const r1 = r0 + cgW;
    const pixRow = y * w;

    // Coordenadas bilineares na grade de sombra de copas (elimina quinas de 16x16)
    const syf = Math.max(0, Math.min(tileH - 1.001, (y - 8) / 16));
    const sy0 = syf | 0;
    const sy1 = Math.min(tileH - 1, sy0 + 1);
    const sfy = syf - sy0;
    const sRow0 = sy0 * tileW;
    const sRow1 = sy1 * tileW;

    for (let x = 0; x < w; x++) {
      const bayer = bayerRow[x & 3];
      const cx0 = (x * invStep) | 0;
      const fx = x * invStep - cx0;
      const i00 = r0 + cx0;
      const i10 = i00 + 1;
      const i01 = r1 + cx0;
      const i11 = i01 + 1;

      const mTop = macroGrid[i00] + (macroGrid[i10] - macroGrid[i00]) * fx;
      const mBot = macroGrid[i01] + (macroGrid[i11] - macroGrid[i01]) * fx;
      const macro = mTop + (mBot - mTop) * fy;

      const fTop = fineGrid[i00] + (fineGrid[i10] - fineGrid[i00]) * fx;
      const fBot = fineGrid[i01] + (fineGrid[i11] - fineGrid[i01]) * fx;
      const fine = fTop + (fBot - fTop) * fy;

      let kind: TerrainKind = 0;
      if (terrainByTile) {
        const baseKind = terrainByTile[(y >> 4) * tileW + (x >> 4)] as TerrainKind;
        if (baseKind === 4) {
          kind = 4;
        } else {
          const jx = Math.max(0, Math.min(w - 1, x + Math.round((fine - 0.5) * 6)));
          const jy = Math.max(0, Math.min(h - 1, y + Math.round((macro - 0.5) * 6)));
          const candKind = terrainByTile[(jy >> 4) * tileW + (jx >> 4)] as TerrainKind;
          kind = candKind === 4 ? baseKind : candKind;
        }
      }

      let shade = 0;
      if (canopyShadeByTile) {
        const sxf = Math.max(0, Math.min(tileW - 1.001, (x - 8) / 16));
        const sx0 = sxf | 0;
        const sx1 = Math.min(tileW - 1, sx0 + 1);
        const sfx = sxf - sx0;
        const sTop = canopyShadeByTile[sRow0 + sx0] + (canopyShadeByTile[sRow0 + sx1] - canopyShadeByTile[sRow0 + sx0]) * sfx;
        const sBot = canopyShadeByTile[sRow1 + sx0] + (canopyShadeByTile[sRow1 + sx1] - canopyShadeByTile[sRow1 + sx0]) * sfx;
        shade = sTop + (sBot - sTop) * sfy;
      }

      const tex = macro * 0.65 + fine * 0.35;
      let col: number;

      if (kind === 4) {
        // Canal de água/rio/porto orgânico com ondulação Bayer estilo GBA
        const wave = Math.sin(x * 0.22 + y * 0.14 + macro * 4.5) * 0.5 + 0.5;
        const wVal = wave * 0.55 + fine * 0.45;
        if (wVal > 0.84 && (y & 3) === 0 && bayer < 0.35) col = WATER_COLORS.foam;
        else if (wVal > 0.58 + bayer * 0.22) col = WATER_COLORS.light;
        else if (wVal > 0.32 + bayer * 0.22) col = WATER_COLORS.mid;
        else col = WATER_COLORS.deep;
      } else if (kind === 3) {
        // Areia de deserto / praia orgânica
        if (tex > 0.64 + bayer * 0.22) col = SAND_COLORS.light;
        else if (tex > 0.42 + bayer * 0.22) col = SAND_COLORS.mid;
        else if (tex > 0.24 + bayer * 0.2) col = SAND_COLORS.warm;
        else col = SAND_COLORS.rim;
      } else if (kind === 2) {
        // Cinza vulcânica (Lavaridge / Rota 113)
        if (tex > 0.62 + bayer * 0.22) col = ASH_COLORS.light;
        else if (tex > 0.40 + bayer * 0.22) col = ASH_COLORS.mid;
        else if (tex > 0.22 + bayer * 0.2) col = ASH_COLORS.deep;
        else col = ASH_COLORS.dark;
      } else if (kind === 1) {
        // Solo terroso/montanhoso
        if (tex > 0.62 + bayer * 0.22) col = EARTH_COLORS.light;
        else if (tex > 0.40 + bayer * 0.22) col = EARTH_COLORS.mid;
        else if (tex > 0.22 + bayer * 0.2) col = EARTH_COLORS.deep;
        else col = EARTH_COLORS.dark;
      } else {
        // Grama orgânica padrão da arena de batalha
        const sunVal = tex - shade * 0.34;
        if (shade > 0.55) {
          if (sunVal > 0.36 + bayer * 0.2) col = pal.grassDeep;
          else if (sunVal > 0.16 + bayer * 0.2) col = pal.forestMid;
          else col = pal.forestDark;
          if (hash2d(x, y, detailSeed) > 0.985) col = pal.leafLitter;
        } else if (sunVal > 0.62 + bayer * 0.22) {
          col = pal.grassSun;
        } else if (sunVal > 0.43 + bayer * 0.22) {
          col = pal.grassBright;
        } else if (sunVal > 0.26 + bayer * 0.22) {
          col = pal.grassMid;
        } else {
          col = pal.grassDeep;
        }
      }

      pixels[pixRow + x] = col;
    }
  }

  ctx.putImageData(imgData, 0, 0);

  // Repetimos a textura feita à mão apenas sobre as células de grama.
  if (authoredGrass) {
    for (let ty = 0; ty < tileH; ty++) {
      for (let tx = 0; tx < tileW; tx++) {
        if (terrainByTile && terrainByTile[ty * tileW + tx] !== 0) continue;
        ctx.drawImage(authoredGrass, 0, 0, 16, 16, tx * 16, ty * 16, 16, 16);
      }
    }
  }

  // Manchas suaves de luz solar e sombra de copas (mesma direção de arte da arena)
  const dappleCount = Math.min(72, Math.max(12, Math.floor((tileW * tileH) / 36)));
  for (let i = 0; i < dappleCount; i++) {
    const sx = hash2d(i, 3, seed) * w;
    const sy = hash2d(i, 9, seed) * h;
    const sr = 18 + hash2d(i, 15, seed) * 26;
    const isSun = i % 3 === 0;
    ctx.fillStyle = isSun ? 'rgba(218, 245, 130, 0.08)' : 'rgba(16, 46, 22, 0.09)';
    ctx.beginPath();
    ctx.ellipse(sx, sy, sr, sr * 0.56, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Microdetalhes GBA distribuídos organicamente (tufos de grama, pedrinhas, flores sutis)
  const microCount = Math.min(480, Math.max(40, Math.floor((tileW * tileH) / 4)));
  for (let i = 0; i < microCount; i++) {
    const dx = Math.floor(hash2d(i, 21, seed) * (w - 8)) + 4;
    const dy = Math.floor(hash2d(i, 37, seed) * (h - 8)) + 4;
    const tx = dx >> 4;
    const ty = dy >> 4;
    const tIdx = ty * tileW + tx;
    const kind: TerrainKind = terrainByTile ? (terrainByTile[tIdx] as TerrainKind) : 0;
    const shade = canopyShadeByTile ? canopyShadeByTile[tIdx] : 0;
    if (shade > 0.5 || kind === 4) continue;

    const roll = hash2d(i, 53, seed);
    if (kind === 3 || kind === 1) {
      if (roll < 0.6) drawBattlePebble(ctx, dx, dy, '#6b5332', '#b89f74', '#e8d5ad');
    } else if (kind === 2) {
      if (roll < 0.55) drawBattlePebble(ctx, dx, dy, '#2d3328', '#68735e', '#9ba690');
    } else {
      if (roll < 0.72) {
        drawBattleGrassTuft(ctx, dx, dy, roll < 0.36);
      } else if (roll < 0.88) {
        drawBattlePebble(ctx, dx, dy, '#3c5236', '#8ca089', '#cad9c6');
      } else {
        drawBattleFlowerCluster(ctx, dx, dy, i + seed);
      }
    }
  }
}

/**
 * Pinta trilhas/caminhos de terra orgânicos a partir de uma máscara pixel a pixel (16px/tile),
 * suavizando bordas com ruído orgânico + Bayer 4x4 dithering + bordas arredondadas e pedrinhas.
 */
export function paintOrganicDirtMask(
  ctx: CanvasRenderingContext2D,
  mask: Uint8Array,
  w: number,
  h: number,
  theme: ArenaTheme,
  seed: number,
  transparentOutside = false,
  authoredDirt?: CanvasImageSource
): void {
  const pal = theme === 'ROUTE' ? OVERWORLD_PALETTES.ROUTE : OVERWORLD_PALETTES.GRASS;

  // Calcula distância suave para a borda usando 2 passagens de blur box (rápido e arredonda cantos!)
  const temp = new Float32Array(w * h);
  const smooth = new Float32Array(w * h);
  const rad = 3;
  const invSpan = 1 / (rad * 2 + 1);

  for (let y = 0; y < h; y++) {
    const row = y * w;
    let sum = 0;
    for (let k = -rad; k <= rad; k++) {
      sum += mask[row + Math.max(0, Math.min(w - 1, k))];
    }
    for (let x = 0; x < w; x++) {
      temp[row + x] = sum * invSpan;
      const removeX = Math.max(0, x - rad);
      const addX = Math.min(w - 1, x + rad + 1);
      sum += mask[row + addX] - mask[row + removeX];
    }
  }

  for (let x = 0; x < w; x++) {
    let sum = 0;
    for (let k = -rad; k <= rad; k++) {
      sum += temp[Math.max(0, Math.min(h - 1, k)) * w + x];
    }
    for (let y = 0; y < h; y++) {
      smooth[y * w + x] = sum * invSpan;
      const removeY = Math.max(0, y - rad);
      const addY = Math.min(h - 1, y + rad + 1);
      sum += temp[addY * w + x] - temp[removeY * w + x];
    }
  }

  const imgData = transparentOutside ? ctx.createImageData(w, h) : ctx.getImageData(0, 0, w, h);
  const pixels = new Uint32Array(imgData.data.buffer);

  const edgeTufts: Array<{ x: number; y: number; i: number }> = [];
  const dirtPebbles: Array<{ x: number; y: number }> = [];

  for (let y = 0; y < h; y++) {
    const bayerRow = BAYER4[y & 3];
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const idx = row + x;
      const s = smooth[idx];
      if (s <= 0.16) continue;

      const warp = (valueNoise(x * 0.11, y * 0.11, seed + 31) - 0.5) * 0.24;
      const field = s + warp;
      if (field < 0.36) continue;

      const bayer = bayerRow[x & 3];
      const tex =
        valueNoise(x * 0.09, y * 0.09, seed + 79) * 0.65 +
        valueNoise(x * 0.21, y * 0.21, seed + 137) * 0.35;

      let col: number | null = null;

      if (field > 0.72) {
        // Miolo da trilha de terra
        if (tex > 0.58 + bayer * 0.26) col = pal.dirtLight;
        else if (tex > 0.28 + bayer * 0.28) col = pal.dirtMid;
        else col = pal.dirtWarm;

        if (((x * 37 + y * 59) ^ (x * y * 11)) % 311 === 17) {
          dirtPebbles.push({ x, y });
        }
      } else if (field > 0.52) {
        // Transição interna (dirtWarm <-> dirtRim com Bayer)
        const blend = (0.72 - field) / 0.2;
        col = blend > bayer ? pal.dirtRim : pal.dirtWarm;
      } else {
        // Borda orgânica dithered mesclando na grama
        const blend = (field - 0.36) / 0.16;
        if (blend > bayer) {
          col = pal.dirtRim;
        } else if (!transparentOutside && blend > bayer * 0.75) {
          col = pal.grassBright;
        }
        if (((x * 19 + y * 43) ^ (x * y)) % 173 === 9) {
          edgeTufts.push({ x, y, i: x + y * 31 });
        }
      }

      if (col !== null) {
        pixels[idx] = col;
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);

  // No miolo das trilhas, usa o padrão de terra desenhado pelo usuário;
  // as bordas continuam com a transição orgânica acima.
  if (authoredDirt) {
    for (let ty = 0; ty < Math.ceil(h / 16); ty++) {
      for (let tx = 0; tx < Math.ceil(w / 16); tx++) {
        let solid = 0;
        let area = 0;
        const x0 = tx * 16, y0 = ty * 16;
        for (let y = y0; y < Math.min(h, y0 + 16); y++) {
          for (let x = x0; x < Math.min(w, x0 + 16); x++) {
            area++;
            if (mask[y * w + x] && smooth[y * w + x] > 0.72) solid++;
          }
        }
        if (area && solid / area > 0.78) {
          ctx.drawImage(authoredDirt, 0, 0, 16, 16, x0, y0, Math.min(16, w - x0), Math.min(16, h - y0));
        }
      }
    }
  }

  for (const p of dirtPebbles) {
    drawBattlePebble(ctx, p.x, p.y, '#6b5332', '#b89f74', '#e8d5ad');
  }
  for (const t of edgeTufts) {
    if (t.i % 7 === 0) drawBattleFlowerCluster(ctx, t.x, t.y, t.i);
    else drawBattleGrassTuft(ctx, t.x, t.y, true);
  }
}

/**
 * Desenha grama alta orgânica em camadas usando o sprite `getTallGrassClump` da arena de batalha.
 */
const tallGrassPatternCache = new WeakMap<object, CanvasPattern>();

export function drawOrganicTallGrassCell(
  ctx: CanvasRenderingContext2D,
  tileX: number,
  tileY: number,
  seed: number,
  spriteSheet?: CanvasImageSource,
): void {
  const px = tileX * 16;
  const py = tileY * 16;
  if (spriteSheet) {
    const source = spriteSheet as HTMLImageElement | HTMLCanvasElement;
    let pattern = tallGrassPatternCache.get(source);
    if (!pattern) {
      pattern = ctx.createPattern(spriteSheet, 'repeat') ?? undefined;
      if (pattern) {
        // Scale the whole reference strip uniformly, rather than stretching small crops per tile.
        pattern.setTransform(new DOMMatrix().scale(16 / 36));
        tallGrassPatternCache.set(source, pattern);
      }
    }
    if (pattern) {
      ctx.fillStyle = pattern;
      ctx.fillRect(px, py, 16, 16);
      return;
    }
  }
  const deep = sharedNatureSprites.getTallGrassClump('deep');
  const bright = sharedNatureSprites.getTallGrassClump('bright');

  // Sombra suave da base da touceira
  fillPixelEllipse(ctx, px + 8, py + 13, 7, 3, 'rgba(12, 34, 17, 0.26)');

  // Alterna espelhamento e altura para quebrar o padrão repetido em quadrados.
  const flip = hash2d(tileX, tileY, seed + 31) > 0.5;
  const lift = Math.floor(hash2d(tileX, tileY, seed + 41) * 3) - 1;
  const drawClump = (sprite: typeof deep, x: number, y: number) => {
    if (!flip) {
      ctx.drawImage(sprite, x, y);
      return;
    }
    ctx.save();
    ctx.translate(x * 2 + sprite.width, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(sprite, x, y);
    ctx.restore();
  };

  // Camada de fundo (mais densa e escura)
  const jx1 = Math.round((hash2d(tileX, tileY, seed + 5) - 0.5) * 3);
  drawClump(deep, px + 1 + jx1, py + 1 + lift);

  // Camada frontal luminosa com leve deslocamento orgânico
  const jx2 = Math.round((hash2d(tileX, tileY, seed + 17) - 0.5) * 3);
  drawClump(bright, px + 2 + jx2, py + 3 + lift);
}

/**
 * Seleciona estilo de árvore variado (pinheiros, copas arredondadas, largas, ciprestes)
 * para eliminar o visual repetitivo em bloco.
 */
export function pickVariedTreeStyle(tx: number, ty: number, seed: number, preferPine = false): TreeStyle {
  const r = hash2d(tx, ty, seed + 409);
  if (preferPine) {
    if (r < 0.48) return 'PINE';
    if (r < 0.72) return 'CYPRESS';
    if (r < 0.88) return 'BROADLEAF_DEEP';
    return 'BROADLEAF';
  }
  if (r < 0.34) return 'BROADLEAF';
  if (r < 0.62) return 'BROADLEAF_DEEP';
  if (r < 0.80) return 'PINE';
  if (r < 0.91) return 'WIDE';
  return 'CYPRESS';
}

/** Desenha as árvores grandes de Rustboro usando os sprites variados do overworld. */
export function createRustboroCityTrees(
  scene: Phaser.Scene,
  tileSize: number,
  mapWidth: number,
  mapHeight: number,
  spots: Array<[number, number]>,
): Phaser.GameObjects.Image[] {
  const scale = tileSize / 16;
  const anchors = spots.map(([tileX, tileY]) => ({
    x: (tileX + 1) * 16,
    y: (tileY + 2) * 16 - 2,
    style: pickVariedTreeStyle(tileX, tileY, 781, true),
  }));
  const width = mapWidth * 16;
  const height = mapHeight * 16;
  const treeScale = 1.25;

  const trunks = getOrCreatePixelImage(scene, 'ow-rustboro-city-large-tree-trunks-v2', width, height, scale, 3.5, (ctx) => {
    for (const tree of anchors) {
      const sprite = sharedNatureSprites.getTree(tree.style);
      drawBattleGroundShadow(ctx, tree.x, tree.y, Math.round(sprite.trunk.width * 0.72), 4);
      const trunkWidth = sprite.trunk.width * treeScale;
      const trunkHeight = sprite.trunk.height * treeScale;
      ctx.drawImage(sprite.trunk, Math.round(tree.x - trunkWidth / 2), Math.round(tree.y - trunkHeight), trunkWidth, trunkHeight);
    }
  });
  const canopies = getOrCreatePixelImage(scene, 'ow-rustboro-city-large-tree-canopies-v2', width, height, scale, 6.2, (ctx) => {
    for (const tree of anchors) {
      const sprite = sharedNatureSprites.getTree(tree.style);
      const canopyY = tree.y - sprite.canopyOffsetY;
      const canopyWidth = sprite.canopy.width * treeScale;
      const canopyHeight = sprite.canopy.height * treeScale;
      ctx.drawImage(sprite.canopy, Math.round(tree.x - canopyWidth / 2), Math.round(canopyY - canopyHeight), canopyWidth, canopyHeight);
    }
  });
  return [trunks, canopies];
}

export function createRustboroCityProps(
  scene: Phaser.Scene,
  tileSize: number,
  mapWidth: number,
  mapHeight: number,
  props: Array<{ x: number; y: number; kind: 'bush' | 'rock' | 'log'; seed: number }>,
): Phaser.GameObjects.Image {
  return getOrCreatePixelImage(scene, 'ow-rustboro-city-natural-props-v2', mapWidth * 16, mapHeight * 16, tileSize / 16, 3.45, (ctx) => {
    const bushVariants = ['ROUND', 'FLOWER_YELLOW', 'FLOWER_WHITE', 'DEEP'] as const;
    const logVariants = ['STUMP', 'LOG_HOLLOW', 'LOG_SPLIT'] as const;
    const rockVariants = ['ROCK_OUTCROP_LOW', 'ROCK_BOULDER_WIDE', 'ROCK_SPLIT_LARGE'] as const;
    for (const prop of props) {
      const px = prop.x * 16 + 8;
      const py = (prop.y + 1) * 16;
      if (prop.kind === 'bush') {
        const sprite = sharedNatureSprites.getBush(bushVariants[prop.seed % bushVariants.length]);
        drawBattleGroundShadow(ctx, px, py, 8, 3);
        ctx.drawImage(sprite, Math.round(px - sprite.width / 2), Math.round(py - sprite.height + 2));
      } else if (prop.kind === 'log') {
        const sprite = sharedNatureSprites.getLog(logVariants[prop.seed % logVariants.length]);
        drawBattleGroundShadow(ctx, px, py, Math.round(sprite.width * 0.48), 3);
        ctx.drawImage(sprite, Math.round(px - sprite.width / 2), Math.round(py - sprite.height + 2));
      } else {
        const sprite = sharedNatureSprites.getRock('GRASS', rockVariants[prop.seed % rockVariants.length]);
        drawBattleGroundShadow(ctx, px, py, Math.round(sprite.width * 0.48), 3);
        ctx.drawImage(sprite, Math.round(px - sprite.width / 2), Math.round(py - sprite.height + 2));
      }
    }
  });
}

function getOrCreatePixelImage(
  scene: Phaser.Scene,
  key: string,
  width: number,
  height: number,
  scale: number,
  depth: number,
  paint: (ctx: CanvasRenderingContext2D) => void
): Phaser.GameObjects.Image {
  if (!scene.textures.exists(key)) {
    const tex = scene.textures.createCanvas(key, width, height);
    if (!tex) throw new Error(`Não foi possível criar textura overworld ${key}.`);
    const ctx = tex.getContext();
    ctx.imageSmoothingEnabled = false;
    paint(ctx);
    tex.refresh();
  }
  return scene.add.image(0, 0, key).setOrigin(0).setScale(scale).setDepth(depth);
}

export interface StylizeHoennResult {
  art: Phaser.GameObjects.Image[];
  tallGrassCells: Set<string>;
}

/**
 * Padroniza qualquer mapa Tiled de Hoenn (cidades e rotas) com a mesma direção de arte
 * orgânica da arena de batalha:
 * - Substitui grama/terra/areia/cinza chapadas por terreno dithered orgânico;
 * - Arredonda trilhas de terra com bordas mescladas;
 * - Substitui árvores repetitivas em bloco por árvores variadas (pinheiros + copas arredondadas)
 *   com sombra elíptica projetada e copas em camada superior;
 * - Substitui grama alta e flores por sprites naturais da batalha preservando 100% das colisões,
 *   portas, prédios, portais e encontros selvagens.
 */
export function stylizeHoennMap(params: {
  locationId: string;
  scene: Phaser.Scene;
  tileSize: number;
  mapWidth: number;
  mapHeight: number;
  layersByGroup: Record<string, Phaser.Tilemaps.TilemapLayer[]>;
  collisionLayer: Phaser.Tilemaps.TilemapLayer;
  grassIndex: number;
  skipOrganicBaseGround?: boolean;
  hideNaturalDecorations?: boolean;
  authoredGrass?: CanvasImageSource;
  authoredDirt?: CanvasImageSource;
  authoredTree?: CanvasImageSource;
  authoredTreeSlim?: CanvasImageSource;
  deadTrees?: CanvasImageSource[];
  extraDirtRects?: Array<{ x: number; y: number; w: number; h: number }>;
}): StylizeHoennResult {
  const {
    locationId,
    scene,
    tileSize,
    mapWidth,
    mapHeight,
    layersByGroup,
    collisionLayer,
    grassIndex,
    skipOrganicBaseGround = false,
    hideNaturalDecorations = false,
    authoredGrass,
    authoredDirt,
    authoredTree,
    authoredTreeSlim,
    deadTrees,
    extraDirtRects,
  } = params;

  const theme = resolveOverworldTheme(locationId);
  const seed = locationSeed(locationId);
  sharedNatureSprites.warmUp(theme);

  const l1 = layersByGroup['1'] ?? [];
  const l2 = layersByGroup['2'] ?? [];
  const l3 = layersByGroup['3'] ?? [];
  const l4 = layersByGroup['4'] ?? [];
  const l234 = [...l2, ...l3, ...l4];
  const allVisualLayers = [...l1, ...l2, ...l3, ...l4];
  const buildingLayers = l3.length > 0 || l4.length > 0 ? [...l3, ...l4] : l2;

  const terrainByTile = new Uint8Array(mapWidth * mapHeight);
  const layer1Empty = new Uint8Array(mapWidth * mapHeight);
  const dirtCells = new Uint8Array(mapWidth * mapHeight);
  const canopyShadeByTile = new Float32Array(mapWidth * mapHeight);
  const tallGrassCells = new Set<string>();
  const flowerCells: Array<{ x: number; y: number }> = [];
  const landRocks: LandRockAnchor[] = [];
  const trees: TreeAnchor[] = [];
  const treeTileOccupied = new Uint8Array(mapWidth * mapHeight);
  const buildingFootprint = new Uint8Array(mapWidth * mapHeight);
  const waterCells = new Uint8Array(mapWidth * mapHeight);

  let hasDirt = false;

  // 1. Escaneia Layer 1: identifica terreno base, células vazias, água e remove APENAS base plana
  for (let y = 0; y < mapHeight; y++) {
    for (let x = 0; x < mapWidth; x++) {
      const idx = y * mapWidth + x;
      let anyL1Tile = false;
      for (const layer of l1) {
        const tile = layer.getTileAt(x, y);
        if (!tile || tile.index <= 0) continue;
        anyL1Tile = true;
        const gid = tile.index;
        if (WATER_GIDS.has(gid)) {
          waterCells[idx] = 1;
        } else if (BASE_GRASS_GIDS.has(gid)) {
          terrainByTile[idx] = 0;
          layer.removeTileAt(x, y, true, false);
        } else if (BASE_EARTH_GIDS.has(gid)) {
          terrainByTile[idx] = 1;
          layer.removeTileAt(x, y, true, false);
        } else if (BASE_ASH_GIDS.has(gid)) {
          terrainByTile[idx] = 2;
          layer.removeTileAt(x, y, true, false);
        } else if (BASE_SAND_GIDS.has(gid)) {
          terrainByTile[idx] = 3;
          layer.removeTileAt(x, y, true, false);
        } else if (DIRT_PATH_GIDS.has(gid)) {
          dirtCells[idx] = 1;
          hasDirt = true;
          layer.removeTileAt(x, y, true, false);
        } else if (FLOWER_GIDS.has(gid)) {
          flowerCells.push({ x, y });
          layer.removeTileAt(x, y, true, false);
        }
      }
      if (!anyL1Tile) layer1Empty[idx] = 1;
      if (collisionLayer.getTileAt(x, y)?.index === 2) waterCells[idx] = 1;
    }
  }

  // 1B. Flood-fill controlado de canais de água/porto vazios na Layer 1 (ex.: Rota 103, Slateport)
  const waterQueue: number[] = [];
  for (let y = 0; y < mapHeight; y++) {
    for (let x = 0; x < mapWidth; x++) {
      const idx = y * mapWidth + x;
      if (!layer1Empty[idx]) continue;
      let touchesShoreOrWater = waterCells[idx] === 1;
      if (!touchesShoreOrWater) {
        for (const layer of l2) {
          const gid = layer.getTileAt(x, y)?.index ?? 0;
          if (WATER_SHORE_GIDS.has(gid) || WATER_GIDS.has(gid)) {
            touchesShoreOrWater = true;
            break;
          }
        }
      }
      if (touchesShoreOrWater) {
        waterCells[idx] = 1;
        terrainByTile[idx] = 4;
        waterQueue.push(idx);
      }
    }
  }
  let wHead = 0;
  while (wHead < waterQueue.length) {
    const cur = waterQueue[wHead++];
    const cx = cur % mapWidth;
    const cy = (cur / mapWidth) | 0;
    const neighbors = [
      cx > 0 ? cur - 1 : -1,
      cx + 1 < mapWidth ? cur + 1 : -1,
      cy > 0 ? cur - mapWidth : -1,
      cy + 1 < mapHeight ? cur + mapWidth : -1,
    ];
    for (const nIdx of neighbors) {
      if (nIdx < 0 || !layer1Empty[nIdx] || terrainByTile[nIdx] === 4) continue;
      waterCells[nIdx] = 1;
      terrainByTile[nIdx] = 4;
      waterQueue.push(nIdx);
    }
  }

  // 2. Detecta âncoras de árvores em bloco, trilhas de terra, grama alta, flores e rochas ANTES de limpar
  const hasGidAt = (layers: Phaser.Tilemaps.TilemapLayer[], x: number, y: number, set: Set<number>): boolean => {
    if (x < 0 || y < 0 || x >= mapWidth || y >= mapHeight) return false;
    for (const layer of layers) {
      const gid = layer.getTileAt(x, y)?.index ?? 0;
      if (set.has(gid)) return true;
    }
    return false;
  };

  for (let y = 0; y < mapHeight; y++) {
    for (let x = 0; x < mapWidth; x++) {
      const idx = y * mapWidth + x;

      // Trilhas de terra e grama alta em Layer 2; flores (659) e pedras solitárias (907) em todas as camadas
      for (const layer of allVisualLayers) {
        const gid = layer.getTileAt(x, y)?.index ?? 0;
        if (gid <= 0) continue;
        if (l2.includes(layer) && DIRT_PATH_GIDS.has(gid)) {
          dirtCells[idx] = 1;
          hasDirt = true;
          layer.removeTileAt(x, y, true, false);
        } else if (l2.includes(layer) && gid === grassIndex) {
          tallGrassCells.add(`${x},${y}`);
          layer.removeTileAt(x, y, true, false);
        } else if (FLOWER_GIDS.has(gid)) {
          flowerCells.push({ x, y });
          layer.removeTileAt(x, y, true, false);
        } else if (LAND_ROCK_SINGLE_GIDS.has(gid) && !waterCells[idx]) {
          const variants: LandRockAnchor['variant'][] = [
            'ROCK_CLUSTER_TALL',
            'ROCK_BOULDER_WIDE',
            'ROCK_OUTCROP_LOW',
          ];
          const v = variants[Math.floor(hash2d(x, y, seed + 88) * variants.length)];
          landRocks.push({ x: x * 16 + 8, y: y * 16 + 13, variant: v });
          layer.removeTileAt(x, y, true, false);
        }
      }

      // Pedregulhos 2x2 em terra firme (nunca substituir pedras no mar)
      if (
        !waterCells[idx] &&
        hasGidAt(l234, x, y, BOULDER_TL_SET) &&
        hasGidAt(l234, x + 1, y, BOULDER_TR_SET) &&
        hasGidAt(l234, x, y + 1, BOULDER_BL_SET) &&
        hasGidAt(l234, x + 1, y + 1, BOULDER_BR_SET)
      ) {
        landRocks.push({
          x: (x + 1) * 16,
          y: (y + 2) * 16 - 4,
          variant: (x + y) % 2 === 0 ? 'ROCK_SPLIT_LARGE' : 'ROCK_BOULDER_WIDE',
        });
        for (const layer of l234) {
          if (layer.getTileAt(x, y)?.index === BOULDER_TL_GID) layer.removeTileAt(x, y, true, false);
          if (layer.getTileAt(x + 1, y)?.index === BOULDER_TR_GID) layer.removeTileAt(x + 1, y, true, false);
          if (layer.getTileAt(x, y + 1)?.index === BOULDER_BL_GID) layer.removeTileAt(x, y + 1, true, false);
          if (layer.getTileAt(x + 1, y + 1)?.index === BOULDER_BR_GID) layer.removeTileAt(x + 1, y + 1, true, false);
        }
      }

      // Árvores 2x2 Hoenn (base 325/438/551, mid órfão 212 ou topo 99 cortado na borda sul)
      const isBroadBase = hasGidAt(l234, x, y, BROADLEAF_LEFT_BASES);
      const isBroadMidOrphan =
        !isBroadBase &&
        hasGidAt(l234, x, y, BROADLEAF_LEFT_MIDS) &&
        !hasGidAt(l234, x, y + 1, BROADLEAF_LEFT_BASES);
      const isBroadCapOrphan =
        !isBroadBase &&
        !isBroadMidOrphan &&
        hasGidAt(l234, x, y, BROADLEAF_LEFT_CAPS) &&
        !hasGidAt(l234, x, y + 1, BROADLEAF_LEFT_MIDS) &&
        !hasGidAt(l234, x, y + 1, BROADLEAF_LEFT_BASES);

      if (isBroadBase || isBroadMidOrphan || isBroadCapOrphan) {
        const jitterX = Math.round((hash2d(x, y, seed + 13) - 0.5) * 4);
        const jitterY = Math.round((hash2d(x, y, seed + 29) - 0.5) * 3);
        const anchorY = isBroadBase
          ? (y + 1) * 16 - 2
          : isBroadMidOrphan
          ? (y + 2) * 16 - 4
          : (y + 2) * 16 + 6;
        trees.push({
          x: (x + 1) * 16 + jitterX,
          y: anchorY + jitterY,
          style: pickVariedTreeStyle(x, y, seed, false),
          tileX: x,
          tileY: y,
        });
        treeTileOccupied[idx] = 1;
        if (x + 1 < mapWidth) treeTileOccupied[idx + 1] = 1;
      }

      // Árvores 1-col Pinheiro/Floresta Densa (base 331, mid 219 intercalado ou topo 218 na borda sul)
      const isPineBase = hasGidAt(l234, x, y, PINE_BASES);
      const hasPineMidBelow = hasGidAt(l234, x, y + 1, PINE_MIDS);
      const isPineMidOrphan =
        !isPineBase &&
        hasGidAt(l234, x, y, PINE_MIDS) &&
        !hasGidAt(l234, x, y + 1, PINE_BASES) &&
        (!hasPineMidBelow || (y % 2 === 0 && (x + (y >> 1)) % 2 === 0));
      const isPineCapOrphan =
        !isPineBase &&
        !isPineMidOrphan &&
        hasGidAt(l234, x, y, PINE_CAPS) &&
        !hasPineMidBelow &&
        !hasGidAt(l234, x, y + 1, PINE_BASES);

      if ((isPineBase || isPineMidOrphan || isPineCapOrphan) && !treeTileOccupied[idx]) {
        // Evita empilhar 2 pinheiros em células imediatamente vizinhas na mesma linha
        const hasLeftNeighbor = x > 0 && treeTileOccupied[idx - 1] === 2;
        if (!hasLeftNeighbor || hash2d(x, y, seed + 67) > 0.45) {
          const jitterX = Math.round((hash2d(x, y, seed + 41) - 0.5) * 4);
          const jitterY = Math.round((hash2d(x, y, seed + 59) - 0.5) * 3);
          const anchorY = isPineBase
            ? (y + 1) * 16 - 2
            : isPineMidOrphan
            ? (y + 2) * 16 - 4
            : (y + 2) * 16 + 6;
          trees.push({
            x: x * 16 + 8 + jitterX,
            y: anchorY + jitterY,
            style: pickVariedTreeStyle(x, y, seed, true),
            tileX: x,
            tileY: y,
          });
          treeTileOccupied[idx] = 2;
        }
      }

      // Mapeia fachadas/prédios (não-árvores, não-água) para projetar sombra de contato no chão
      for (const layer of buildingLayers) {
        const gid = layer.getTileAt(x, y)?.index ?? 0;
        if (gid > 0 && !ALL_TREE_GIDS.has(gid) && !WATER_GIDS.has(gid) && !DIRT_PATH_GIDS.has(gid)) {
          buildingFootprint[idx] = 1;
        }
      }
    }
  }

  // 3. Remove APENAS os GIDs das árvores em bloco (preservando 100% de prédios, portas, pontes e falésias)
  for (let y = 0; y < mapHeight; y++) {
    for (let x = 0; x < mapWidth; x++) {
      for (const layer of l234) {
        const gid = layer.getTileAt(x, y)?.index ?? 0;
        if (ALL_TREE_GIDS.has(gid)) {
          layer.removeTileAt(x, y, true, false);
        }
      }
    }
  }

  // Adiciona trilhas extras de conexão entre mapas (ex.: chegada sul de Oldale)
  if (extraDirtRects?.length) {
    hasDirt = true;
    for (const r of extraDirtRects) {
      for (let ry = Math.max(0, r.y); ry < Math.min(mapHeight, r.y + r.h); ry++) {
        for (let rx = Math.max(0, r.x); rx < Math.min(mapWidth, r.x + r.w); rx++) {
          dirtCells[ry * mapWidth + rx] = 1;
        }
      }
    }
  }

  // Sombra de bosque ao redor de células ocupadas por árvores (dá profundidade igual à arena)
  for (const tree of trees) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 2; dx++) {
        const nx = tree.tileX + dx;
        const ny = tree.tileY + dy;
        if (nx < 0 || ny < 0 || nx >= mapWidth || ny >= mapHeight) continue;
        const dist = Math.hypot(dx - 0.4, dy);
        const add = Math.max(0, 0.72 - dist * 0.34);
        const nIdx = ny * mapWidth + nx;
        if (add > canopyShadeByTile[nIdx]) canopyShadeByTile[nIdx] = add;
      }
    }
  }

  // Props naturais sutis nas bordas de floresta (arbustos, troncos e pedras em células já bloqueadas)
  const extraProps: ExtraPropAnchor[] = [];
  for (let y = 1; y < mapHeight - 1; y++) {
    for (let x = 1; x < mapWidth - 1; x++) {
      const idx = y * mapWidth + x;
      if (!treeTileOccupied[idx]) continue;
      // Verifica se há célula caminhável imediatamente ao sul (borda visível da floresta)
      const southBlocked = collisionLayer.getTileAt(x, y + 1)?.index === 1;
      if (southBlocked) continue;
      const roll = hash2d(x, y, seed + 521);
      if (roll < 0.14) {
        extraProps.push({ kind: 'BUSH', x: x * 16 + 8, y: (y + 1) * 16 + 1, seed: x * 31 + y * 17 });
      } else if (roll < 0.19) {
        extraProps.push({ kind: 'LOG', x: x * 16 + 8, y: (y + 1) * 16, seed: x * 19 + y * 43 });
      } else if (roll < 0.23) {
        extraProps.push({ kind: 'ROCK', x: x * 16 + 8, y: (y + 1) * 16, seed: x * 23 + y * 37 });
      }
    }
  }

  if (locationId === 'lavaridge') {
    // The town's second ground layer contains grass-edge autotiles around
    // buildings. Remove those overlays so the ash ground shows underneath.
    const grassEdges = new Set([12, 13, 125, 126, 237, 238, 239, 350, 351, 352]);
    for (const layer of l1) {
      for (let y = 0; y < mapHeight; y++) {
        for (let x = 0; x < mapWidth; x++) {
          if (grassEdges.has(layer.getTileAt(x, y)?.index ?? 0)) layer.removeTileAt(x, y, true, false);
        }
      }
    }
    for (let i = 0; i < terrainByTile.length; i++) {
      if (!waterCells[i]) terrainByTile[i] = 2;
    }
    tallGrassCells.clear();
    flowerCells.length = 0;
    extraProps.length = 0;
    dirtCells.fill(0);
    hasDirt = false;
    canopyShadeByTile.fill(0);
  }
  if (hideNaturalDecorations) {
    trees.length = 0;
    landRocks.length = 0;
    extraProps.length = 0;
    flowerCells.length = 0;
    tallGrassCells.clear();
    canopyShadeByTile.fill(0);
  }

  trees.sort((a, b) => a.y - b.y);

  const scale = tileSize / 16;
  const pxW = mapWidth * 16;
  const pxH = mapHeight * 16;
  const art: Phaser.GameObjects.Image[] = [];

  // Camada A (depth -0.2): Terreno orgânico dithered sob Layer 1 (água/pontes/cidades ficam intactos acima)
  if (!skipOrganicBaseGround) {
    art.push(
      getOrCreatePixelImage(scene, `ow-${locationId}-ground`, pxW, pxH, scale, -0.2, (ctx) => {
        paintOrganicBaseGround(ctx, mapWidth, mapHeight, theme, seed, terrainByTile, canopyShadeByTile, authoredGrass);
      })
    );
  }

  // Camada B (depth 0.5): Trilhas de terra orgânicas arredondadas (acima de Layer 1, abaixo de cercas/escadas Layer 2)
  if (hasDirt) {
    art.push(
      getOrCreatePixelImage(scene, `ow-${locationId}-trails`, pxW, pxH, scale, 0.5, (ctx) => {
        const mask = new Uint8Array(pxW * pxH);
        for (let ty = 0; ty < mapHeight; ty++) {
          for (let tx = 0; tx < mapWidth; tx++) {
            if (!dirtCells[ty * mapWidth + tx]) continue;
            for (let py = ty * 16; py < (ty + 1) * 16; py++) {
              mask.fill(1, py * pxW + tx * 16, py * pxW + (tx + 1) * 16);
            }
          }
        }
        paintOrganicDirtMask(ctx, mask, pxW, pxH, theme, seed + 17, true, authoredDirt);
      })
    );
  }

  // Camada C (depth 1.5): Grama alta orgânica, flores, pedras, arbustos, sombras de prédios e troncos
  const hasDetails =
    tallGrassCells.size > 0 ||
    flowerCells.length > 0 ||
    landRocks.length > 0 ||
    extraProps.length > 0 ||
    trees.length > 0 ||
    buildingFootprint.some((v) => v === 1);

  if (hasDetails) {
    art.push(
      getOrCreatePixelImage(scene, `ow-${locationId}-details`, pxW, pxH, scale, 1.5, (ctx) => {
        // Sombra de contato orgânica sob fachadas de prédios (Layer 3)
        for (let y = 0; y < mapHeight - 1; y++) {
          for (let x = 0; x < mapWidth; x++) {
            const idx = y * mapWidth + x;
            if (!buildingFootprint[idx]) continue;
            const belowIdx = (y + 1) * mapWidth + x;
            if (buildingFootprint[belowIdx] || waterCells[belowIdx]) continue;
            const colHere = collisionLayer.getTileAt(x, y)?.index === 1;
            if (!colHere) continue;
            ctx.fillStyle = 'rgba(10, 26, 14, 0.28)';
            ctx.fillRect(x * 16, (y + 1) * 16 - 2, 16, 4);
            ctx.fillStyle = 'rgba(10, 26, 14, 0.14)';
            ctx.fillRect(x * 16 + 1, (y + 1) * 16 + 2, 14, 2);
          }
        }

        // Flores orgânicas
        for (const f of flowerCells) {
          drawBattleFlowerCluster(ctx, f.x * 16 + 4, f.y * 16 + 4, f.x * 29 + f.y * 53 + seed);
        }

        // Touceiras de grama alta (padrão batalha)
        for (const cellKey of tallGrassCells) {
          const [sx, sy] = cellKey.split(',').map(Number);
          drawOrganicTallGrassCell(ctx, sx, sy, seed);
        }

        // Pedregulhos e afloramentos rochosos
        for (const rock of landRocks) {
          const sprite = sharedNatureSprites.getRock(theme, rock.variant);
          drawBattleGroundShadow(ctx, rock.x, rock.y, Math.round(sprite.width * 0.48), Math.max(3, Math.round(sprite.height * 0.22)));
          ctx.drawImage(sprite, Math.round(rock.x - sprite.width / 2), Math.round(rock.y - sprite.height + 2));
        }

        // Sombras elípticas duplas e troncos das árvores
        for (const tree of trees) {
          const sprite = sharedNatureSprites.getTree(tree.style);
          const shadowRx = tree.style === 'WIDE' ? 18 : tree.style === 'CYPRESS' ? 11 : 15;
          drawBattleGroundShadow(ctx, tree.x + 1, tree.y, shadowRx, 5);
        }

        // Arbustos, troncos caídos e pedrinhas na borda da mata
        for (const prop of extraProps) {
          if (prop.kind === 'BUSH') {
            const bushVariants = ['ROUND', 'FLOWER_WHITE', 'FLOWER_YELLOW', 'DEEP'] as const;
            const sprite = sharedNatureSprites.getBush(bushVariants[prop.seed % bushVariants.length]);
            drawBattleGroundShadow(ctx, prop.x, prop.y, 7, 3);
            ctx.drawImage(sprite, Math.round(prop.x - sprite.width / 2), Math.round(prop.y - sprite.height + 2));
          } else if (prop.kind === 'LOG') {
            const logVariants = ['STUMP', 'LOG_HOLLOW', 'LOG_SPLIT'] as const;
            const sprite = sharedNatureSprites.getLog(logVariants[prop.seed % logVariants.length]);
            drawBattleGroundShadow(ctx, prop.x, prop.y, Math.round(sprite.width * 0.44), 3);
            ctx.drawImage(sprite, Math.round(prop.x - sprite.width / 2), Math.round(prop.y - sprite.height + 2));
          } else {
            const sprite = sharedNatureSprites.getRock(theme, 'ROCK_OUTCROP_LOW');
            drawBattleGroundShadow(ctx, prop.x, prop.y, 7, 3);
            ctx.drawImage(sprite, Math.round(prop.x - sprite.width / 2), Math.round(prop.y - sprite.height + 2));
          }
        }
      })
    );
  }

  // Camada D (depth 6.2): Copas variadas das árvores acima do jogador e dos Pokémon selvagens
  if (trees.length > 0) {
    art.push(
      getOrCreatePixelImage(scene, `ow-${locationId}-canopy`, pxW, pxH, scale, 6.2, (ctx) => {
        for (const tree of trees) {
          const sprite = sharedNatureSprites.getTree(tree.style);
          if (deadTrees?.length) {
            const variant = Math.floor(hash2d(Math.round(tree.x), Math.round(tree.y), seed) * deadTrees.length);
            const sprite = deadTrees[variant];
            ctx.drawImage(sprite, Math.round(tree.x - 24), Math.round(tree.y - 54), 48, 56);
          } else if (authoredTree) {
            const mirrored = hash2d(Math.round(tree.x / 16), Math.round(tree.y / 16), seed + 907) > 0.5;
            const treeSprite = authoredTreeSlim && hash2d(Math.round(tree.x / 16), Math.round(tree.y / 16), seed + 1103) > 0.55
              ? authoredTreeSlim : authoredTree;
            drawMirroredTreePart(ctx, treeSprite, tree.x - 24, tree.y - 43, mirrored);
          } else {
            const cy = tree.y - sprite.canopyOffsetY;
            ctx.drawImage(sprite.canopy, Math.round(tree.x - sprite.canopy.width / 2), cy - sprite.canopy.height);
          }
        }
      })
    );
  }

  return { art, tallGrassCells };
}

/**
 * Renders a dark/trevas-themed pixel-art replacement for the 6x5 Petalburg Gym
 * (source tiles x=12..17, y=4..8 -> 96x80 px) so other maps sharing the tileset are unaffected.
 */
export function createDarkPetalburgGym(scene: Phaser.Scene, tileSize: number): Phaser.GameObjects.Image {
  const scale = tileSize / 16;
  const img = getOrCreatePixelImage(scene, 'ow-petalburg-dark-gym', 96, 80, scale, 3.1, (ctx) => {
    const px = (x: number, y: number, w: number, h: number, color: string) => {
      ctx.fillStyle = color;
      ctx.fillRect(x, y, w, h);
    };

    // Ground shadow mist under the building
    px(1, 75, 94, 4, 'rgba(8, 4, 16, 0.45)');
    px(40, 77, 28, 3, 'rgba(28, 12, 48, 0.45)');

    // --- Main facade walls (left & right wings) ---
    // Outer dark outline
    px(1, 40, 94, 34, '#09070e');
    // Left wing wall (x: 2..40, y: 41..72)
    px(2, 41, 38, 31, '#1c1728');
    px(2, 41, 38, 4, '#120e1a'); // eaves shadow
    px(2, 68, 38, 4, '#13101d'); // base plinth
    px(2, 71, 38, 1, '#2d2440');
    // Right wing wall (x: 68..93, y: 41..72)
    px(68, 41, 26, 31, '#1c1728');
    px(68, 41, 26, 4, '#120e1a');
    px(68, 68, 26, 4, '#13101d');
    px(68, 71, 26, 1, '#2d2440');

    // Stone brick texture & side pillars
    for (let y = 45; y < 68; y += 4) {
      px(3, y, 4, 1, '#0e0b15');
      px(3, y + 1, 4, 1, '#2c243d');
      px(89, y, 4, 1, '#0e0b15');
      px(89, y + 1, 4, 1, '#2c243d');
    }
    px(7, 42, 1, 29, '#120f1c');
    px(88, 42, 1, 29, '#120f1c');
    // Subtle stone masonry seams
    for (let y = 46; y <= 66; y += 5) {
      px(9, y, 30, 1, '#161221');
      px(69, y, 18, 1, '#161221');
    }

    // --- Windows with eerie violet/amethyst glow ---
    const drawDarkWindow = (wx: number, wy: number, ww: number) => {
      px(wx, wy, ww, 7, '#09070e');
      px(wx + 1, wy + 1, ww - 2, 5, '#2b124c');
      px(wx + 2, wy + 2, ww - 4, 3, '#5b21b6');
      // Diagonal spectral glint
      px(wx + 2, wy + 2, 2, 1, '#a855f7');
      px(wx + 3, wy + 3, 2, 1, '#c084fc');
      px(wx + ww - 4, wy + 2, 1, 2, '#7c3aed');
      // Window sill
      px(wx, wy + 7, ww, 1, '#3b3054');
    };
    drawDarkWindow(11, 46, 11);
    drawDarkWindow(25, 46, 11);
    drawDarkWindow(73, 46, 12);

    // --- Dark-type crescent/shadow emblem (left wing) ---
    px(9, 57, 9, 9, '#09070e');
    px(10, 58, 7, 7, '#241b38');
    px(11, 59, 5, 5, '#581c87');
    px(12, 60, 3, 3, '#a855f7');
    px(13, 61, 2, 2, '#0b0812'); // crescent cutout
    px(11, 60, 1, 2, '#e9d5ff');

    // --- "GYM" dark slate & crimson/violet plaque ---
    px(20, 58, 19, 8, '#09070e');
    px(21, 59, 17, 6, '#14101f');
    px(21, 59, 17, 1, '#3b3054');
    // Pixel 'G'
    px(23, 60, 3, 1, '#e11d48');
    px(22, 61, 1, 2, '#e11d48');
    px(23, 63, 3, 1, '#e11d48');
    px(25, 62, 1, 1, '#fb7185');
    // Pixel 'Y'
    px(27, 60, 1, 2, '#e11d48');
    px(29, 60, 1, 2, '#e11d48');
    px(28, 62, 1, 2, '#fb7185');
    // Pixel 'M'
    px(31, 60, 1, 4, '#e11d48');
    px(32, 61, 1, 1, '#fb7185');
    px(33, 60, 1, 4, '#e11d48');
    // Decorative dots
    px(35, 62, 1, 1, '#7c3aed');
    px(37, 62, 1, 1, '#7c3aed');

    // --- Projecting central entrance bay (x: 40..67, y: 45..78) ---
    px(40, 45, 28, 34, '#09070e');
    // Angled side pillars
    px(41, 46, 4, 30, '#231d33');
    px(42, 47, 2, 28, '#322947');
    px(63, 46, 4, 30, '#231d33');
    px(64, 47, 2, 28, '#322947');
    // Central header above door
    px(45, 46, 18, 10, '#191426');
    px(45, 46, 18, 3, '#100c18');
    px(46, 51, 16, 1, '#581c87');
    px(52, 50, 4, 3, '#7c3aed'); // glowing keystone gem
    px(53, 51, 2, 1, '#e9d5ff');

    // Double smoked-glass doors (x: 46..61, y: 56..77)
    px(45, 55, 18, 23, '#07050c');
    px(46, 56, 7, 20, '#150d26');
    px(55, 56, 7, 20, '#150d26');
    // Door inner reflection & dark frame
    px(47, 57, 5, 16, '#23143d');
    px(56, 57, 5, 16, '#23143d');
    px(48, 59, 1, 9, '#4c1d95');
    px(57, 59, 1, 9, '#4c1d95');
    px(53, 56, 2, 20, '#09070e'); // center mullion
    px(52, 65, 1, 3, '#a855f7'); // handles
    px(55, 65, 1, 3, '#a855f7');
    // Threshold step
    px(44, 76, 20, 2, '#2d2440');
    px(43, 78, 22, 1, '#14101f');

    // Flanking shadow-flame sconces
    for (const tx of [42, 65]) {
      px(tx, 61, 2, 4, '#09070e');
      px(tx, 62, 2, 2, '#6b21a8');
      px(tx, 60, 2, 2, '#a855f7');
      px(tx, 59, 1, 1, '#f3e8ff');
    }

    // --- Obsidian / Gothic Roof (y: 1..47) ---
    // Roof main body & overhang
    px(1, 2, 94, 40, '#09070e');
    px(2, 3, 92, 37, '#1b1626');
    // Central roof overhang extension
    px(41, 38, 26, 9, '#09070e');
    px(42, 38, 24, 7, '#1b1626');

    // Roof top rim & gothic ridge highlights
    px(2, 2, 92, 2, '#3d3357');
    px(3, 3, 90, 1, '#544675');
    px(2, 38, 39, 2, '#2d2540');
    px(67, 38, 27, 2, '#2d2540');
    px(42, 44, 24, 2, '#3b3054');
    // Side bevels
    px(2, 3, 2, 36, '#2b233d');
    px(92, 3, 2, 36, '#130f1c');

    // Dark-violet / slate shingle dither pattern across roof
    for (let y = 5; y < 37; y++) {
      for (let x = 4; x < 92; x++) {
        const checker = ((x >> 1) + (y >> 1)) % 2 === 0;
        if (y % 4 === 0) {
          px(x, y, 1, 1, '#120e1b');
        } else if (checker && x % 2 === 0) {
          px(x, y, 1, 1, '#251e35');
        } else if (!checker && y % 4 === 2) {
          px(x, y, 1, 1, '#161221');
        }
      }
    }
    // Shingle dither on central overhang
    for (let y = 38; y < 44; y++) {
      for (let x = 43; x < 65; x++) {
        if (y % 3 === 0) px(x, y, 1, 1, '#120e1b');
        else if ((x + y) % 2 === 0) px(x, y, 1, 1, '#251e35');
      }
    }

    // Subtle gothic corner spires & violet crest on roof
    px(1, 0, 4, 4, '#09070e');
    px(2, 1, 2, 2, '#4c1d95');
    px(91, 0, 4, 4, '#09070e');
    px(92, 1, 2, 2, '#4c1d95');
    // Center roof dark crest
    px(49, 10, 10, 10, '#120e1c');
    px(50, 11, 8, 8, '#261c3d');
    px(52, 13, 4, 4, '#6b21a8');
    px(53, 14, 2, 2, '#c084fc');
    px(54, 15, 1, 1, '#120e1c');
  });
  img.setPosition(12 * tileSize, 4 * tileSize);
  return img;
}

export function createLeafGymExterior(
  scene: Phaser.Scene,
  tileSize: number,
  buildingXTile: number,
  buildingYTile: number,
  buildingWidthTiles: number,
  textureKey = 'petalburg-gym-exterior',
  sourceWidth = 1448,
  sourceHeight = 1086,
  depth = 3.1,
): Phaser.GameObjects.Image {
  const renderedWidth = tileSize * buildingWidthTiles;
  const renderedHeight = renderedWidth * sourceHeight / sourceWidth;
  const image = scene.add.image(0, 0, textureKey)
    .setOrigin(0)
    .setDisplaySize(renderedWidth, renderedHeight)
    .setPosition(
      buildingXTile * tileSize - renderedWidth * 180 / sourceWidth,
      buildingYTile * tileSize - renderedHeight * 50 / sourceHeight,
    )
    .setDepth(depth);
  return image;
}
