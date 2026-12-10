import { NatureSpriteBank, SplitTreeSprite, TreeStyle } from './natureSprites';
import { ArenaBounds, ArenaTheme, ObstacleVariant } from './types';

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

function fbm(x: number, y: number, seed: number): number {
  return (
    valueNoise(x, y, seed) * 0.54 +
    valueNoise(x * 2.07, y * 2.07, seed + 17) * 0.31 +
    valueNoise(x * 4.19, y * 4.19, seed + 53) * 0.15
  );
}

// Matriz Bayer 4x4 normalizada (0..1) para dithering orgânico estilo GBA/16-bit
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

function makeOffscreen(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  return [c, ctx];
}

interface PerimeterProp {
  kind: 'TREE' | 'GNARLED' | 'BUSH' | 'ROCK' | 'LOG' | 'STUMP' | 'GRASS_CLUMP';
  x: number;
  y: number;
  scale: number;
  treeStyle?: TreeStyle;
  bushVariant?: 'ROUND' | 'FLOWER_YELLOW' | 'FLOWER_WHITE' | 'DEEP';
  rockVariant?: 'ROCK_CLUSTER_TALL' | 'ROCK_BOULDER_WIDE' | 'ROCK_OUTCROP_LOW' | 'ROCK_SPLIT_LARGE';
  logVariant?: 'LOG_HOLLOW' | 'LOG_SPLIT' | 'STUMP';
  flipX?: boolean;
}

const GRASS_COLORS = {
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
  forestDeep: hexToAbgr('#163a1e'),
  leafLitter: hexToAbgr('#6d4c2c'),
};

const ROUTE_COLORS = {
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
  forestDeep: hexToAbgr('#183b1f'),
  leafLitter: hexToAbgr('#7d5a34'),
};

const CAVE_COLORS = {
  centerLight: hexToAbgr('#5f5063'),
  centerMid: hexToAbgr('#504254'),
  stoneMid: hexToAbgr('#413546'),
  stoneDark: hexToAbgr('#322837'),
  edgeDark: hexToAbgr('#241c29'),
  edgeDeep: hexToAbgr('#19121e'),
  lavaCore: hexToAbgr('#fb923c'),
  lavaGlow: hexToAbgr('#ea580c'),
};

/**
 * Gerador e cache do cenário natural estilo Pokémon FireRed/Emerald + RPG 16-bit/GBA:
 * - Solo orgânico com domain-warping + Bayer dithering 2x2 (sem blocos quadrados)
 * - Perímetro irregular de bosques mistos (árvores frondosas, pinheiros, ciprestes, arbustos, pedras e troncos)
 * - Pré-renderizado em offscreen canvas (60 FPS estáveis!)
 */
export class ArenaThemeRenderer {
  private sprites = new NatureSpriteBank();
  private cachedBgKey = '';
  private cachedBgCanvas: HTMLCanvasElement | null = null;
  private cachedFgCanvas: HTMLCanvasElement | null = null;

  public getTerrainCanvas(
    theme: ArenaTheme,
    width: number,
    height: number,
    bounds: ArenaBounds
  ): HTMLCanvasElement {
    const key = `${theme}:${Math.round(width)}x${Math.round(height)}:${Math.round(bounds.left)},${Math.round(bounds.top)}`;
    if (this.cachedBgCanvas && this.cachedBgKey === key) {
      return this.cachedBgCanvas;
    }

    const [bgCanvas, bgCtx] = makeOffscreen(width, height);
    const [fgCanvas, fgCtx] = makeOffscreen(width, height);

    this.paintOrganicGround(bgCtx, theme, width, height, bounds);
    this.paintOrganicPerimeter(bgCtx, fgCtx, theme, width, height, bounds);

    this.cachedBgKey = key;
    this.cachedBgCanvas = bgCanvas;
    this.cachedFgCanvas = fgCanvas;
    return bgCanvas;
  }

  /**
   * Camada sutil de primeiro plano (pontas de copas e arbustos abaixo da área jogável)
   * desenhada após as entidades para reforçar profundidade 2.5D sem atrapalhar a leitura.
   */
  public getForegroundCanvas(): HTMLCanvasElement | null {
    return this.cachedFgCanvas;
  }

  public getTreeSprites(variant?: ObstacleVariant): SplitTreeSprite {
    return this.sprites.getTree(this.sprites.resolveTreeStyle(variant));
  }

  public getMossyRockSprite(theme: ArenaTheme, variant?: ObstacleVariant): HTMLCanvasElement {
    const resolved =
      variant === 'ROCK_BOULDER_WIDE' ||
      variant === 'ROCK_OUTCROP_LOW' ||
      variant === 'ROCK_SPLIT_LARGE' ||
      variant === 'ROCK_CLUSTER_TALL'
        ? variant
        : 'ROCK_CLUSTER_TALL';
    return this.sprites.getRock(theme, resolved);
  }

  public getDetailedLogSprite(variant?: ObstacleVariant): HTMLCanvasElement {
    const resolved =
      variant === 'LOG_SPLIT' || variant === 'STUMP' || variant === 'LOG_HOLLOW'
        ? variant
        : 'LOG_HOLLOW';
    return this.sprites.getLog(resolved);
  }

  public getPillarSprite(theme: ArenaTheme, variant?: ObstacleVariant): HTMLCanvasElement {
    return this.sprites.getPillar(theme, variant === 'PILLAR_CRACKED');
  }

  private sampleField(
    x: number,
    y: number,
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    seed: number
  ): { radial: number; clearingField: number; canopyField: number; texture: number } {
    // Domain-warping orgânico para quebrar qualquer formato oval ou retangular rígido
    const warpX = (fbm(x * 0.0055, y * 0.0055, seed + 11) - 0.5) * 95;
    const warpY = (fbm(x * 0.0055, y * 0.0055, seed + 29) - 0.5) * 76;
    const nx = (x + warpX - cx) / Math.max(1, rx);
    const ny = (y + warpY - cy) / Math.max(1, ry);
    const radial = Math.hypot(nx, ny);

    // Lóbulos suaves que criam uma clareira natural de RPG 16-bit
    const angle = Math.atan2(ny, nx);
    const lobe = Math.sin(angle * 3 + 0.7) * 0.065 + Math.cos(angle * 2 - 0.4) * 0.055;
    const macroNoise = fbm(x * 0.0085, y * 0.0085, seed);
    const microTexture = fbm(x * 0.032, y * 0.032, seed + 73);

    const clearingField = radial + lobe + (macroNoise - 0.5) * 0.38;
    const canopyField = radial + (macroNoise - 0.5) * 0.28;

    return { radial, clearingField, canopyField, texture: microTexture };
  }

  private paintOrganicGround(
    ctx: CanvasRenderingContext2D,
    theme: ArenaTheme,
    w: number,
    h: number,
    bounds: ArenaBounds
  ): void {
    // Renderiza solo em resolução GBA nativa (pixels nítidos 2x2) via ImageData
    const pxScale = 2;
    const gw = Math.ceil(w / pxScale);
    const gh = Math.ceil(h / pxScale);
    const [lowCanvas, lowCtx] = makeOffscreen(gw, gh);
    const imgData = lowCtx.createImageData(gw, gh);
    const pixels = new Uint32Array(imgData.data.buffer);

    const cx = bounds.left + bounds.width * 0.5;
    const cy = bounds.top + bounds.height * 0.5;
    const rx = bounds.width * 0.52;
    const ry = bounds.height * 0.52;
    const seed = theme === 'GRASS' ? 101 : theme === 'CAVE' ? 202 : 303;
    const pal = theme === 'ROUTE' ? ROUTE_COLORS : GRASS_COLORS;

    const dirtRadius = theme === 'ROUTE' ? 0.56 : 0.47;

    for (let gy = 0; gy < gh; gy++) {
      const wy = gy * pxScale;
      const bayerRow = BAYER4[gy & 3];
      for (let gx = 0; gx < gw; gx++) {
        const wx = gx * pxScale;
        const bayer = bayerRow[gx & 3];
        const { clearingField, canopyField, texture } = this.sampleField(wx, wy, cx, cy, rx, ry, seed);
        const bladeNoise = hash2d(gx, gy, seed + 131);

        let col: number;

        if (theme === 'CAVE') {
          if (clearingField < 0.46) {
            const t = (texture - 0.35) / 0.35;
            col = t > bayer ? CAVE_COLORS.centerLight : CAVE_COLORS.centerMid;
          } else if (clearingField < 0.62) {
            const blend = (clearingField - 0.46) / 0.16;
            col = blend > bayer ? CAVE_COLORS.stoneMid : CAVE_COLORS.centerMid;
          } else if (canopyField < 0.96) {
            const t = (texture - 0.38) / 0.35;
            col = t > bayer ? CAVE_COLORS.stoneMid : CAVE_COLORS.stoneDark;
          } else if (canopyField < 1.12) {
            const blend = (canopyField - 0.96) / 0.16;
            col = blend > bayer ? CAVE_COLORS.edgeDark : CAVE_COLORS.stoneDark;
          } else {
            col = texture > 0.52 ? CAVE_COLORS.edgeDark : CAVE_COLORS.edgeDeep;
          }

          // Fissuras orgânicas de magma sutil fora do centro
          if (texture > 0.78 && clearingField > 0.56 && canopyField < 0.98) {
            col = bladeNoise > 0.42 ? CAVE_COLORS.lavaGlow : CAVE_COLORS.lavaCore;
          }
        } else {
          // GRASS & ROUTE — Transição suave com Bayer dithering em 5 faixas naturais
          if (clearingField < dirtRadius - 0.08) {
            // Miolo de terra batida arenosa estilo GBA
            const t = (texture - 0.34) / 0.38;
            if (t > 0.55 + bayer * 0.3) col = pal.dirtLight;
            else if (t > 0.22 + bayer * 0.32) col = pal.dirtMid;
            else col = pal.dirtWarm;
          } else if (clearingField < dirtRadius) {
            // Margem terrosa suavemente sombreada
            const blend = (clearingField - (dirtRadius - 0.08)) / 0.08;
            col = blend > bayer ? pal.dirtRim : pal.dirtWarm;
          } else if (clearingField < dirtRadius + 0.085) {
            // Transição terra -> grama com dithering pixel art orgânico
            const blend = (clearingField - dirtRadius) / 0.085;
            col = blend > bayer ? pal.grassBright : pal.dirtRim;
          } else if (canopyField < 0.88) {
            // Grama ensolarada da clareira com patches macios
            const sunVal = texture + (0.88 - canopyField) * 0.22;
            if (sunVal > 0.66 + bayer * 0.22) col = pal.grassSun;
            else if (sunVal > 0.46 + bayer * 0.22) col = pal.grassBright;
            else if (sunVal > 0.28 + bayer * 0.22) col = pal.grassMid;
            else col = pal.grassDeep;
          } else if (canopyField < 1.04) {
            // Transição suave clareira -> sombra do bosque
            const blend = (canopyField - 0.88) / 0.16;
            if (blend > bayer) {
              col = texture > 0.48 + bayer * 0.18 ? pal.grassDeep : pal.forestMid;
            } else {
              col = texture > 0.45 ? pal.grassMid : pal.grassDeep;
            }
          } else if (canopyField < 1.2) {
            const blend = (canopyField - 1.04) / 0.16;
            col = blend > bayer ? pal.forestDark : pal.forestMid;
            if (bladeNoise > 0.965) col = pal.leafLitter;
          } else {
            col = texture > 0.52 + bayer * 0.16 ? pal.forestDark : pal.forestDeep;
            if (bladeNoise > 0.955) col = pal.leafLitter;
          }
        }

        pixels[gy * gw + gx] = col;
      }
    }

    lowCtx.putImageData(imgData, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(lowCanvas, 0, 0, w, h);

    // Manchas sutis de luz solar e sombra de copas (dappled light estilo referência 2)
    ctx.save();
    for (let i = 0; i < 14; i++) {
      const sx = bounds.left + hash2d(i, 3, seed) * bounds.width;
      const sy = bounds.top + hash2d(i, 9, seed) * bounds.height;
      const sr = 34 + hash2d(i, 15, seed) * 52;
      const isSun = i % 3 === 0 && theme !== 'CAVE';
      ctx.fillStyle = isSun
        ? 'rgba(218, 245, 130, 0.08)'
        : theme === 'CAVE'
        ? 'rgba(10, 6, 16, 0.16)'
        : 'rgba(16, 46, 22, 0.10)';
      ctx.beginPath();
      ctx.ellipse(sx, sy, sr, sr * 0.56, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Microdetalhes GBA: tufos de grama na borda da terra, flores em grupinhos e pedrinhas
    const detailCount = 190;
    for (let i = 0; i < detailCount; i++) {
      const dx = Math.round(bounds.left - 18 + hash2d(i, 21, seed) * (bounds.width + 36));
      const dy = Math.round(bounds.top - 12 + hash2d(i, 37, seed) * (bounds.height + 24));
      const roll = hash2d(i, 51, seed);
      const { clearingField, canopyField } = this.sampleField(dx, dy, cx, cy, rx, ry, seed);

      if (theme === 'CAVE') {
        if (roll < 0.7) {
          this.drawPebble(ctx, dx, dy, '#1b1420', '#6e5e73', '#928196');
        } else {
          ctx.fillStyle = '#ea580c';
          ctx.fillRect(dx, dy, 4, 2);
          ctx.fillStyle = '#fde047';
          ctx.fillRect(dx + 1, dy, 2, 2);
        }
        continue;
      }

      const nearDirtRim = Math.abs(clearingField - dirtRadius) < 0.11;
      const onDirt = clearingField < dirtRadius - 0.04;
      const inGrass = clearingField >= dirtRadius - 0.02 && canopyField < 1.08;

      if (onDirt) {
        // Na terra central: apenas pedrinhas pequenas e poucos fiapos de capim seco
        if (roll < 0.42) {
          this.drawPebble(ctx, dx, dy, '#6b5332', '#b89f74', '#e8d5ad');
        } else if (roll < 0.56) {
          ctx.fillStyle = '#8b6f3e';
          ctx.fillRect(dx, dy, 4, 2);
          ctx.fillRect(dx + 2, dy - 2, 2, 2);
        }
      } else if (nearDirtRim) {
        // Borda terra -> grama: tufos de grama e pedrinhas para quebrar totalmente o contorno!
        if (roll < 0.68) {
          this.drawGrassTuft(ctx, dx, dy, true);
        } else if (roll < 0.86) {
          this.drawPebble(ctx, dx, dy, '#4d5d42', '#9fb09c', '#d8e3d5');
        } else {
          this.drawFlowerCluster(ctx, dx, dy, i);
        }
      } else if (inGrass) {
        if (roll < 0.46) {
          this.drawGrassTuft(ctx, dx, dy, canopyField < 0.85);
        } else if (roll < 0.7) {
          this.drawFlowerCluster(ctx, dx, dy, i);
        } else if (roll < 0.84) {
          this.drawPebble(ctx, dx, dy, '#2b3e38', '#8ba0ad', '#cbd5e1');
        } else {
          // Folhinha caída ou trevo
          ctx.fillStyle = i % 2 === 0 ? '#b45309' : '#d97706';
          ctx.fillRect(dx, dy, 4, 2);
          ctx.fillStyle = '#fbbf24';
          ctx.fillRect(dx + 1, dy, 2, 2);
        }
      } else {
        // Borda sombreada: tufos escuros e folhas caídas
        if (roll < 0.55) {
          this.drawGrassTuft(ctx, dx, dy, false);
        } else {
          ctx.fillStyle = '#854d1e';
          ctx.fillRect(dx, dy, 5, 3);
          ctx.fillStyle = '#ca8a2e';
          ctx.fillRect(dx + 1, dy, 2, 2);
        }
      }
    }
  }

  private drawGrassTuft(ctx: CanvasRenderingContext2D, x: number, y: number, sunlit: boolean): void {
    const base = sunlit ? '#2d6d2e' : '#1b4722';
    const mid = sunlit ? '#4fa83c' : '#2f7331';
    const tip = sunlit ? '#94dc5b' : '#5aa643';
    ctx.fillStyle = base;
    ctx.fillRect(x, y + 4, 10, 2);
    ctx.fillStyle = mid;
    ctx.fillRect(x, y + 1, 2, 3);
    ctx.fillRect(x + 4, y - 1, 2, 5);
    ctx.fillRect(x + 8, y + 1, 2, 3);
    ctx.fillStyle = tip;
    ctx.fillRect(x, y, 2, 2);
    ctx.fillRect(x + 4, y - 2, 2, 2);
    ctx.fillRect(x + 8, y, 2, 2);
  }

  private drawFlowerCluster(ctx: CanvasRenderingContext2D, x: number, y: number, seedIdx: number): void {
    // Grupinhos de 2-3 florzinhas delicadas estilo RPG 16-bit (referência 2)
    const petalPalette = ['#ffffff', '#fff7cc', '#bae6fd', '#fbcfe8'];
    const petal = petalPalette[seedIdx % petalPalette.length];
    const center = seedIdx % 3 === 0 ? '#f59e0b' : '#fde047';
    const offsets = [
      [0, 0],
      [7, 3],
      [-5, 4],
    ];
    const count = seedIdx % 2 === 0 ? 3 : 2;
    for (let k = 0; k < count; k++) {
      const fx = x + offsets[k][0];
      const fy = y + offsets[k][1];
      ctx.fillStyle = '#27642d';
      ctx.fillRect(fx, fy + 2, 4, 2);
      ctx.fillStyle = petal;
      ctx.fillRect(fx + 1, fy - 1, 2, 4);
      ctx.fillRect(fx, fy, 4, 2);
      ctx.fillStyle = center;
      ctx.fillRect(fx + 1, fy, 2, 2);
    }
  }

  private drawPebble(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    dark: string,
    mid: string,
    light: string
  ): void {
    ctx.fillStyle = dark;
    ctx.fillRect(x, y + 2, 6, 3);
    ctx.fillStyle = mid;
    ctx.fillRect(x + 1, y, 4, 3);
    ctx.fillStyle = light;
    ctx.fillRect(x + 1, y, 2, 2);
  }

  private paintOrganicPerimeter(
    bgCtx: CanvasRenderingContext2D,
    fgCtx: CanvasRenderingContext2D,
    theme: ArenaTheme,
    w: number,
    h: number,
    bounds: ArenaBounds
  ): void {
    const seed = theme === 'GRASS' ? 401 : theme === 'CAVE' ? 502 : 603;
    const props: PerimeterProp[] = [];
    const fgProps: PerimeterProp[] = [];

    const treeStyles: TreeStyle[] =
      theme === 'ROUTE'
        ? ['BROADLEAF', 'PINE', 'WIDE', 'BROADLEAF_DEEP', 'PINE']
        : ['BROADLEAF', 'PINE', 'WIDE', 'BROADLEAF_DEEP', 'CYPRESS'];
    const rockVariants: Array<NonNullable<PerimeterProp['rockVariant']>> = [
      'ROCK_CLUSTER_TALL',
      'ROCK_BOULDER_WIDE',
      'ROCK_OUTCROP_LOW',
      'ROCK_SPLIT_LARGE',
    ];
    const bushVariants: Array<NonNullable<PerimeterProp['bushVariant']>> = [
      'ROUND',
      'FLOWER_WHITE',
      'DEEP',
      'FLOWER_YELLOW',
    ];

    const pickTree = (idx: number, x: number, y: number, scaleBase: number): PerimeterProp => ({
      kind: theme === 'CAVE' ? 'ROCK' : 'TREE',
      x,
      y,
      scale: scaleBase * (0.88 + hash2d(idx, 11, seed) * 0.26),
      treeStyle: treeStyles[idx % treeStyles.length],
      rockVariant: rockVariants[idx % rockVariants.length],
      flipX: hash2d(idx, 19, seed) > 0.5,
    });

    let id = 0;

    // 1. Camada de fundo densa nos 4 cantos (arredondando o formato retangular em bosques orgânicos!)
    const corners = [
      { cx: bounds.left - 34, cy: bounds.top - 10, dx: 1, dy: 1 },
      { cx: bounds.right + 34, cy: bounds.top - 10, dx: -1, dy: 1 },
      { cx: bounds.left - 34, cy: bounds.bottom + 14, dx: 1, dy: -1 },
      { cx: bounds.right + 34, cy: bounds.bottom + 14, dx: -1, dy: -1 },
    ];

    for (const c of corners) {
      // Bosque curvo de 5 elementos sobrepostos em cada canto
      const offsets = [
        [0, 0, 1.12],
        [c.dx * 42, -c.dy * 12, 1.02],
        [c.dx * 14, c.dy * 34, 0.96],
        [-c.dx * 30, c.dy * 18, 1.08],
        [c.dx * 54, c.dy * 12, 0.85],
      ];
      for (let k = 0; k < offsets.length; k++) {
        const px = c.cx + offsets[k][0] + (hash2d(id, 3, seed) - 0.5) * 14;
        const py = c.cy + offsets[k][1] + (hash2d(id, 7, seed) - 0.5) * 12;
        const target = py > bounds.bottom + 8 ? fgProps : props;
        if (k === 4 && theme !== 'CAVE') {
          props.push({
            kind: id % 2 === 0 ? 'BUSH' : 'ROCK',
            x: px,
            y: py,
            scale: 0.92 + hash2d(id, 23, seed) * 0.2,
            bushVariant: bushVariants[id % bushVariants.length],
            rockVariant: rockVariants[id % rockVariants.length],
          });
        } else {
          target.push(pickTree(id, px, py, offsets[k][2]));
        }
        id++;
      }
    }

    // 2. Borda superior orgânica (duas fileiras onduladas e irregulares, nunca retas!)
    for (let x = -12; x <= w + 16; x += 48) {
      const wave = Math.sin(x * 0.013 + 0.8) * 18 + Math.cos(x * 0.029) * 10;
      const jitterX = (hash2d(id, 5, seed) - 0.5) * 24;
      const backY = bounds.top - 48 + wave * 0.55 + (hash2d(id, 9, seed) - 0.5) * 16;
      props.push(pickTree(id++, x + jitterX, backY, 1.06));

      const roll = hash2d(id, 13, seed);
      const frontX = x + 22 + (hash2d(id, 17, seed) - 0.5) * 26;
      const frontY = bounds.top - 16 + wave * 0.72 + (hash2d(id, 21, seed) - 0.5) * 14;

      if (theme === 'CAVE') {
        props.push({
          kind: 'ROCK',
          x: frontX,
          y: frontY,
          scale: 0.9 + roll * 0.35,
          rockVariant: rockVariants[id % rockVariants.length],
        });
      } else if (roll < 0.54) {
        props.push(pickTree(id, frontX, frontY, 0.95));
      } else if (roll < 0.76) {
        props.push({
          kind: 'BUSH',
          x: frontX,
          y: frontY + 8,
          scale: 0.92 + hash2d(id, 27, seed) * 0.28,
          bushVariant: bushVariants[id % bushVariants.length],
        });
      } else if (roll < 0.88) {
        props.push({
          kind: 'ROCK',
          x: frontX,
          y: frontY + 10,
          scale: 0.82 + hash2d(id, 31, seed) * 0.24,
          rockVariant: rockVariants[id % rockVariants.length],
        });
      } else if (roll < 0.94) {
        props.push({
          kind: 'STUMP',
          x: frontX,
          y: frontY + 12,
          scale: 0.85,
          logVariant: 'STUMP',
        });
      } else {
        props.push({
          kind: 'GNARLED',
          x: frontX,
          y: frontY + 2,
          scale: 0.92,
        });
      }
      id++;

      // Tufos de mato alto saindo suavemente para dentro da clareira
      if (theme !== 'CAVE' && hash2d(id, 41, seed) > 0.55) {
        props.push({
          kind: 'GRASS_CLUMP',
          x: frontX + (hash2d(id, 43, seed) - 0.5) * 28,
          y: bounds.top - 2 + wave * 0.35,
          scale: 0.85 + hash2d(id, 47, seed) * 0.3,
        });
      }
    }

    // 3. Laterais esquerda e direita (clusters orgânicos + alcova natural para os treinadores)
    const playerTrainerY = bounds.top + bounds.height * 0.52;
    const oppTrainerY = bounds.top + bounds.height * 0.48;

    for (let y = bounds.top + 8; y <= bounds.bottom - 4; y += 44) {
      const waveL = Math.sin(y * 0.022 + 1.1) * 16;
      const waveR = Math.cos(y * 0.021 + 0.4) * 16;

      // Lado esquerdo
      const distPlayerTrainer = Math.abs(y - playerTrainerY);
      if (distPlayerTrainer > 66) {
        props.push(pickTree(id++, bounds.left - 78 + waveL * 0.5, y - 6, 1.05));
        const rL = hash2d(id, 61, seed);
        if (theme !== 'CAVE' && rL > 0.65) {
          props.push({
            kind: rL > 0.82 ? 'ROCK' : 'BUSH',
            x: bounds.left - 34 + waveL,
            y: y + 6,
            scale: 0.92,
            bushVariant: bushVariants[id % bushVariants.length],
            rockVariant: rockVariants[id % rockVariants.length],
          });
        } else {
          props.push(pickTree(id, bounds.left - 44 + waveL, y + (hash2d(id, 63, seed) - 0.5) * 16, 0.95));
        }
        id++;
      } else if (distPlayerTrainer > 42 && theme !== 'CAVE') {
        // Moldura baixa natural (arbusto florido / mato alto) em volta do treinador
        props.push({
          kind: 'BUSH',
          x: bounds.left - 54,
          y: y,
          scale: 0.82,
          bushVariant: 'FLOWER_WHITE',
        });
        props.push({
          kind: 'GRASS_CLUMP',
          x: bounds.left - 24,
          y: y + 4,
          scale: 0.85,
        });
      }

      // Lado direito
      const distOppTrainer = Math.abs(y - oppTrainerY);
      if (distOppTrainer > 66) {
        props.push(pickTree(id++, bounds.right + 78 + waveR * 0.5, y - 6, 1.05));
        const rR = hash2d(id, 71, seed);
        if (theme !== 'CAVE' && rR > 0.65) {
          props.push({
            kind: rR > 0.82 ? 'ROCK' : 'BUSH',
            x: bounds.right + 34 + waveR,
            y: y + 6,
            scale: 0.92,
            bushVariant: bushVariants[id % bushVariants.length],
            rockVariant: rockVariants[id % rockVariants.length],
          });
        } else {
          props.push(pickTree(id, bounds.right + 44 + waveR, y + (hash2d(id, 73, seed) - 0.5) * 16, 0.95));
        }
        id++;
      } else if (distOppTrainer > 42 && theme !== 'CAVE') {
        props.push({
          kind: 'BUSH',
          x: bounds.right + 54,
          y: y,
          scale: 0.82,
          bushVariant: 'FLOWER_YELLOW',
        });
        props.push({
          kind: 'GRASS_CLUMP',
          x: bounds.right + 24,
          y: y + 4,
          scale: 0.85,
        });
      }
    }

    // 4. Borda inferior orgânica (agrupamentos ondulados + detalhes de primeiro plano)
    for (let x = -12; x <= w + 16; x += 52) {
      const wave = Math.sin(x * 0.015 + 2.1) * 16 + Math.cos(x * 0.031) * 8;
      const jitterX = (hash2d(id, 81, seed) - 0.5) * 24;
      const roll = hash2d(id, 83, seed);
      const px = x + jitterX;
      const py = bounds.bottom + 36 + wave * 0.65 + (hash2d(id, 87, seed) - 0.5) * 12;

      if (theme === 'CAVE') {
        fgProps.push({
          kind: 'ROCK',
          x: px,
          y: py,
          scale: 0.95 + roll * 0.3,
          rockVariant: rockVariants[id % rockVariants.length],
        });
      } else if (roll < 0.56) {
        fgProps.push(pickTree(id, px, py + 14, 1.0));
      } else if (roll < 0.8) {
        fgProps.push({
          kind: 'BUSH',
          x: px,
          y: py - 2,
          scale: 0.98 + hash2d(id, 91, seed) * 0.24,
          bushVariant: bushVariants[id % bushVariants.length],
        });
      } else if (roll < 0.92) {
        fgProps.push({
          kind: 'ROCK',
          x: px,
          y: py,
          scale: 0.9,
          rockVariant: rockVariants[id % rockVariants.length],
        });
      } else {
        fgProps.push({
          kind: 'LOG',
          x: px,
          y: py - 2,
          scale: 0.88,
          logVariant: id % 2 === 0 ? 'LOG_SPLIT' : 'STUMP',
        });
      }
      id++;

      // Segunda fileira profunda no rodapé para preencher toda a margem inferior
      fgProps.push(pickTree(id++, px + 24, bounds.bottom + 72 + wave * 0.4, 1.12));

      // Tufos de grama na borda interna inferior (ficam no chão atrás dos lutadores)
      if (theme !== 'CAVE' && hash2d(id, 97, seed) > 0.5) {
        props.push({
          kind: 'GRASS_CLUMP',
          x: px + 10,
          y: bounds.bottom + 4 + wave * 0.25,
          scale: 0.85,
        });
      }
    }

    // Ordena por Y para sobreposição 2.5D natural
    props.sort((a, b) => a.y - b.y);
    fgProps.sort((a, b) => a.y - b.y);

    for (const prop of props) {
      this.drawPerimeterProp(bgCtx, prop, theme);
    }

    // Sombras de chão dos elementos do rodapé ficam no bg; sprites vão para fg (profundidade real)
    for (const prop of fgProps) {
      this.drawPropShadow(bgCtx, prop);
      this.drawPerimeterProp(fgCtx, prop, theme, false);
    }
  }

  private drawPropShadow(ctx: CanvasRenderingContext2D, prop: PerimeterProp): void {
    const s = prop.scale;
    const rx =
      prop.kind === 'TREE'
        ? 30 * s
        : prop.kind === 'GRASS_CLUMP'
        ? 14 * s
        : 22 * s;
    const ry = rx * 0.44;
    ctx.fillStyle = 'rgba(10, 26, 14, 0.24)';
    ctx.beginPath();
    ctx.ellipse(prop.x + 5, prop.y + 4, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(8, 20, 12, 0.22)';
    ctx.beginPath();
    ctx.ellipse(prop.x + 3, prop.y + 3, rx * 0.68, ry * 0.68, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  private drawPerimeterProp(
    ctx: CanvasRenderingContext2D,
    prop: PerimeterProp,
    theme: ArenaTheme,
    withShadow = true
  ): void {
    if (withShadow) {
      this.drawPropShadow(ctx, prop);
    }

    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.translate(Math.round(prop.x), Math.round(prop.y));
    if (prop.flipX) ctx.scale(-1, 1);

    if (prop.kind === 'TREE') {
      const tree = this.sprites.getTree(prop.treeStyle ?? 'BROADLEAF');
      const sc = tree.baseScale * prop.scale;
      const tw = tree.trunk.width * sc;
      const th = tree.trunk.height * sc;
      const cw = tree.canopy.width * sc;
      const ch = tree.canopy.height * sc;
      ctx.drawImage(tree.trunk, -tw * 0.5, -th + 6 * prop.scale, tw, th);
      ctx.drawImage(tree.canopy, -cw * 0.5, -ch - tree.canopyOffsetY * sc + 6 * prop.scale, cw, ch);
    } else if (prop.kind === 'GNARLED') {
      const spr = this.sprites.getGnarledTree();
      const sc = 2.4 * prop.scale;
      const sw = spr.width * sc;
      const sh = spr.height * sc;
      ctx.drawImage(spr, -sw * 0.5, -sh + 6 * prop.scale, sw, sh);
    } else if (prop.kind === 'BUSH') {
      const spr = this.sprites.getBush(prop.bushVariant ?? 'ROUND');
      const sc = 2.35 * prop.scale;
      const sw = spr.width * sc;
      const sh = spr.height * sc;
      ctx.drawImage(spr, -sw * 0.5, -sh + 7 * prop.scale, sw, sh);
    } else if (prop.kind === 'ROCK') {
      const spr = this.sprites.getRock(theme, prop.rockVariant ?? 'ROCK_CLUSTER_TALL');
      const sc = 2.35 * prop.scale;
      const sw = spr.width * sc;
      const sh = spr.height * sc;
      ctx.drawImage(spr, -sw * 0.5, -sh + 7 * prop.scale, sw, sh);
    } else if (prop.kind === 'LOG' || prop.kind === 'STUMP') {
      const spr = this.sprites.getLog(prop.logVariant ?? (prop.kind === 'STUMP' ? 'STUMP' : 'LOG_SPLIT'));
      const sc = 2.3 * prop.scale;
      const sw = spr.width * sc;
      const sh = spr.height * sc;
      ctx.drawImage(spr, -sw * 0.5, -sh + 7 * prop.scale, sw, sh);
    } else if (prop.kind === 'GRASS_CLUMP') {
      const spr = this.sprites.getTallGrassClump(prop.x % 2 > 1 ? 'deep' : 'bright');
      const sc = 2.15 * prop.scale;
      const sw = spr.width * sc;
      const sh = spr.height * sc;
      ctx.drawImage(spr, -sw * 0.5, -sh + 5 * prop.scale, sw, sh);
    }

    ctx.restore();
  }
}
