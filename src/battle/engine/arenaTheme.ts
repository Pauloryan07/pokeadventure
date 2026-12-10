import { ArenaBounds, ArenaTheme } from './types';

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
    valueNoise(x, y, seed) * 0.55 +
    valueNoise(x * 2.1, y * 2.1, seed + 17) * 0.3 +
    valueNoise(x * 4.3, y * 4.3, seed + 53) * 0.15
  );
}

function drawPixelMatrix(
  ctx: CanvasRenderingContext2D,
  rows: string[],
  palette: Record<string, string>,
  scale: number,
  ox: number,
  oy: number
): void {
  for (let y = 0; y < rows.length; y++) {
    const row = rows[y];
    for (let x = 0; x < row.length; x++) {
      const col = palette[row[x]];
      if (!col) continue;
      ctx.fillStyle = col;
      ctx.fillRect(ox + x * scale, oy + y * scale, scale, scale);
    }
  }
}

function makeOffscreen(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  return [c, ctx];
}

export interface TreeObstacleSprites {
  trunk: HTMLCanvasElement;
  canopy: HTMLCanvasElement;
}

/**
 * Gerador e cache do cenário natural em 2D Pixel Art (clareira orgânica de floresta,
 * caverna natural ou trilha campestre) + moldura densa de árvores/arbustos nas bordas.
 */
export class ArenaThemeRenderer {
  private cachedBgKey = '';
  private cachedBgCanvas: HTMLCanvasElement | null = null;
  private treeParts: TreeObstacleSprites | null = null;
  private bushSprite: HTMLCanvasElement | null = null;
  private mossyRockCache = new Map<ArenaTheme, HTMLCanvasElement>();
  private detailedLogCanvas: HTMLCanvasElement | null = null;
  private pillarCache = new Map<ArenaTheme, HTMLCanvasElement>();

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

    const [canvas, ctx] = makeOffscreen(width, height);
    this.paintOrganicGround(ctx, theme, width, height, bounds);
    this.paintPerimeterFrame(ctx, theme, width, height, bounds);

    this.cachedBgKey = key;
    this.cachedBgCanvas = canvas;
    return canvas;
  }

  private paintOrganicGround(
    ctx: CanvasRenderingContext2D,
    theme: ArenaTheme,
    w: number,
    h: number,
    bounds: ArenaBounds
  ): void {
    // Renderiza patches orgânicos em texels de 6px (rápido e 100% pixel-art nítido!)
    const texel = 6;
    const cx = bounds.left + bounds.width * 0.5;
    const cy = bounds.top + bounds.height * 0.5;
    const rx = bounds.width * 0.48;
    const ry = bounds.height * 0.48;
    const seed = theme === 'GRASS' ? 101 : theme === 'CAVE' ? 202 : 303;

    for (let y = 0; y < h; y += texel) {
      for (let x = 0; x < w; x += texel) {
        const nx = (x - cx) / Math.max(1, rx);
        const ny = (y - cy) / Math.max(1, ry);
        const radial = Math.hypot(nx, ny);
        const n = fbm(x * 0.011, y * 0.011, seed);
        const micro = hash2d(x, y, seed + 99);
        const dirtFactor = radial + (n - 0.5) * 0.55;

        let color: string;
        if (theme === 'GRASS') {
          if (dirtFactor < 0.44) {
            // Terra batida orgânica no miolo da clareira
            color = n > 0.58 ? '#9a7a52' : n > 0.4 ? '#8a6b46' : '#7b5d3b';
          } else if (dirtFactor < 0.56) {
            // Transição terra -> grama musgo
            color = micro > 0.48 ? '#5d7c3f' : '#7d6844';
          } else if (radial > 1.02) {
            // Borda sombreada sob as árvores com folhas caídas
            color = micro > 0.88 ? '#7c4d2b' : n > 0.5 ? '#244d2b' : '#1d3e23';
          } else {
            // Patches orgânicos de grama musgo e grama clara ensolarada
            color = n > 0.63 ? '#59984c' : n > 0.48 ? '#468344' : n > 0.34 ? '#38703b' : '#2e5d33';
          }
        } else if (theme === 'CAVE') {
          if (dirtFactor < 0.46) {
            color = n > 0.55 ? '#524452' : '#453845';
          } else if (radial > 1.02) {
            color = n > 0.5 ? '#231a24' : '#1b141c';
          } else {
            color = n > 0.65 ? '#5c4b59' : n > 0.42 ? '#3e323f' : '#312633';
          }
          // Micro veios de lava natural na caverna
          if (n > 0.77 && radial > 0.55 && radial < 0.98) {
            color = micro > 0.5 ? '#ea580c' : '#f97316';
          }
        } else {
          // ROUTE (trilha campestre natural)
          if (dirtFactor < 0.52) {
            color = n > 0.56 ? '#b89867' : '#a68758';
          } else if (radial > 1.02) {
            color = n > 0.5 ? '#3b5e36' : '#2d4a2a';
          } else {
            color = n > 0.6 ? '#6ca252' : n > 0.42 ? '#558b46' : '#45763c';
          }
        }

        ctx.fillStyle = color;
        ctx.fillRect(x, y, texel, texel);
      }
    }

    // Manchas sutis de sombra de copas (dappled light)
    ctx.save();
    for (let i = 0; i < 12; i++) {
      const sx = bounds.left + hash2d(i, 3, seed) * bounds.width;
      const sy = bounds.top + hash2d(i, 9, seed) * bounds.height;
      const sr = 38 + hash2d(i, 15, seed) * 56;
      ctx.fillStyle = theme === 'CAVE' ? 'rgba(10, 6, 14, 0.16)' : 'rgba(14, 38, 18, 0.11)';
      ctx.beginPath();
      ctx.ellipse(sx, sy, sr, sr * 0.58, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Microdetalhes espalhados: tufos de mato, flores silvestres, pedrinhas, folhas caídas e raízes
    for (let i = 0; i < 120; i++) {
      const dx = Math.round(bounds.left + 16 + hash2d(i, 21, seed) * (bounds.width - 32));
      const dy = Math.round(bounds.top + 14 + hash2d(i, 37, seed) * (bounds.height - 28));
      const roll = hash2d(i, 51, seed);

      if (theme === 'GRASS' || theme === 'ROUTE') {
        if (roll < 0.48) {
          // Tufo de mato pixelado
          ctx.fillStyle = '#25502b';
          ctx.fillRect(dx, dy + 4, 8, 2);
          ctx.fillStyle = '#6ec45e';
          ctx.fillRect(dx, dy, 2, 4);
          ctx.fillRect(dx + 3, dy - 2, 2, 6);
          ctx.fillRect(dx + 6, dy + 1, 2, 3);
        } else if (roll < 0.68) {
          // Flor silvestre colorida
          const flowerColors = ['#fef08a', '#f8fafc', '#93c5fd', '#f9a8d4'];
          ctx.fillStyle = '#2e6632';
          ctx.fillRect(dx, dy + 2, 4, 2);
          ctx.fillStyle = flowerColors[i % flowerColors.length];
          ctx.fillRect(dx, dy, 4, 3);
          ctx.fillStyle = '#f59e0b';
          ctx.fillRect(dx + 1, dy + 1, 2, 1);
        } else if (roll < 0.84) {
          // Pedrinha natural
          ctx.fillStyle = '#334155';
          ctx.fillRect(dx, dy + 2, 6, 3);
          ctx.fillStyle = '#94a3b8';
          ctx.fillRect(dx + 1, dy, 4, 3);
        } else {
          // Folha caída no chão
          ctx.fillStyle = i % 2 === 0 ? '#b45309' : '#d97706';
          ctx.fillRect(dx, dy, 5, 3);
          ctx.fillStyle = '#fbbf24';
          ctx.fillRect(dx + 1, dy, 2, 1);
        }
      } else {
        // CAVE: pedrinhas e fragmentos de basalto
        ctx.fillStyle = '#1c151f';
        ctx.fillRect(dx, dy + 2, 7, 3);
        ctx.fillStyle = roll > 0.85 ? '#f97316' : '#6b5c6e';
        ctx.fillRect(dx + 1, dy, 5, 3);
      }
    }

    // Raízes discretas saindo das bordas da floresta
    if (theme === 'GRASS') {
      ctx.fillStyle = '#5c3a1e';
      for (let i = 0; i < 16; i++) {
        const topEdge = i % 2 === 0;
        const rxPos = Math.round(bounds.left + 40 + (i / 16) * (bounds.width - 80));
        const ryPos = Math.round(topEdge ? bounds.top + 4 : bounds.bottom - 12);
        ctx.fillRect(rxPos, ryPos, 14, 4);
        ctx.fillRect(rxPos + 6, ryPos + (topEdge ? 4 : -4), 8, 3);
      }
    }
  }

  private paintPerimeterFrame(
    ctx: CanvasRenderingContext2D,
    theme: ArenaTheme,
    w: number,
    h: number,
    bounds: ArenaBounds
  ): void {
    const bush = this.getBushSprite(theme);
    const tree = this.getTreeSprites();
    const rock = this.getMossyRockSprite(theme);

    const drawEdgeCluster = (x: number, y: number, idx: number) => {
      // Sombra projetada para dentro da clareira
      ctx.fillStyle = 'rgba(8, 22, 12, 0.34)';
      ctx.beginPath();
      ctx.ellipse(x, y + 16, 30, 14, 0, 0, Math.PI * 2);
      ctx.fill();

      if (theme === 'CAVE') {
        const rw = rock.width * 3.4;
        const rh = rock.height * 3.4;
        ctx.drawImage(rock, x - rw * 0.5, y - rh * 0.65, rw, rh);
      } else if (idx % 3 === 0) {
        const bw = bush.width * 3.2;
        const bh = bush.height * 3.2;
        ctx.drawImage(bush, x - bw * 0.5, y - bh * 0.65, bw, bh);
      } else {
        const scale = 3.2;
        const tw = tree.trunk.width * scale;
        const th = tree.trunk.height * scale;
        const cw = tree.canopy.width * scale;
        const ch = tree.canopy.height * scale;
        ctx.drawImage(tree.trunk, x - tw * 0.5, y - th * 0.5, tw, th);
        ctx.drawImage(tree.canopy, x - cw * 0.5, y - ch * 0.85, cw, ch);
      }
    };

    // Borda superior densa
    let idx = 0;
    for (let x = 20; x <= w - 20; x += 54) {
      const jitterY = ((idx * 17) % 16) - 8;
      drawEdgeCluster(x, bounds.top - 22 + jitterY, idx++);
    }

    // Laterais esquerda e direita (deixando vão sutil para os treinadores!)
    const trainerY = bounds.top + bounds.height * 0.5;
    for (let y = bounds.top + 10; y <= bounds.bottom - 10; y += 52) {
      if (Math.abs(y - trainerY) > 58) {
        drawEdgeCluster(bounds.left - 44, y, idx++);
        drawEdgeCluster(bounds.right + 44, y, idx++);
      }
    }

    // Borda inferior densa
    for (let x = 20; x <= w - 20; x += 56) {
      const jitterY = ((idx * 13) % 14) - 7;
      drawEdgeCluster(x, bounds.bottom + 26 + jitterY, idx++);
    }
  }

  public getTreeSprites(): TreeObstacleSprites {
    if (this.treeParts) return this.treeParts;

    // Tronco robusto com raízes e musgo
    const [trunk, tCtx] = makeOffscreen(14, 12);
    const trunkRows = [
      '....kkkkkk....',
      '....ktbbdk....',
      '....ktbbdk....',
      '...kttbbddk...',
      '...kmtbbddk...',
      '..kmmtbbddtk..',
      '.ktttbdddbttk.',
      '.kkkkkkkkkkkk.',
    ];
    drawPixelMatrix(
      tCtx,
      trunkRows,
      {
        k: '#16110c',
        t: '#8b5a2b',
        b: '#6b4220',
        d: '#4a2b13',
        m: '#3f8f3c',
      },
      1,
      0,
      2
    );

    // Copa frondosa em 3 camadas de sombra e luz
    const [canopy, cCtx] = makeOffscreen(22, 18);
    const canopyRows = [
      '.......kkkkkkkk.......',
      '.....kkhllllllhkk.....',
      '....khhllhhllllllk....',
      '..kkhllhhhhllllmmkk...',
      '.khllhhhhhllllmmmmmk..',
      '.kllhhhllllllmmmmmmk..',
      'kllllhllllmmmmmmddmmk.',
      'kllllllllmmmmmmddddmk.',
      'klllmmmmmmmmmmdddddmk.',
      'klmmmmmmmmmmmdddddddmk',
      'kmmmmmmmmmddddddddddmk',
      '.kmmmmmmdddddddddddmk.',
      '.kkmmmddddddddddddkk..',
      '...kkddddddddddddkk...',
      '.....kkkkkkkkkkkk.....',
    ];
    drawPixelMatrix(
      cCtx,
      canopyRows,
      {
        k: '#0e1f12',
        h: '#8ce06c',
        l: '#4eb849',
        m: '#2f8236',
        d: '#1c5726',
      },
      1,
      0,
      2
    );

    this.treeParts = { trunk, canopy };
    return this.treeParts;
  }

  private getBushSprite(theme: ArenaTheme): HTMLCanvasElement {
    if (this.bushSprite && theme !== 'CAVE') return this.bushSprite;
    const [c, ctx] = makeOffscreen(18, 12);
    const rows = [
      '....kkkkkkkkkk....',
      '..kkhhllllllmmkk..',
      '.khhlllffllllmmmk.',
      'khllllllllmmmmddmk',
      'kllllmmmmmmmddddmk',
      'kmmmmmmmffddddddmk',
      '.kmmmmddddddddddk.',
      '..kkkkkkkkkkkkkk..',
    ];
    drawPixelMatrix(
      ctx,
      rows,
      {
        k: '#0e1f12',
        h: '#7de06c',
        l: '#45a844',
        m: '#2b7832',
        d: '#194d23',
        f: '#fde047',
      },
      1,
      0,
      2
    );
    this.bushSprite = c;
    return c;
  }

  public getMossyRockSprite(theme: ArenaTheme): HTMLCanvasElement {
    const cached = this.mossyRockCache.get(theme);
    if (cached) return cached;

    const [c, ctx] = makeOffscreen(19, 15);
    const rows = [
      '.....kkkkkkkk......',
      '...kkggghllllkk....',
      '..kggghhllllllmk...',
      '.kgglllllllmmmmmk..',
      'kllgllmmccmmmmdddk.',
      'klllmmmmccmmmddddk.',
      'kmmmmmmmcmdddddddk.',
      'kmmmmddddddddddddk.',
      '.kddddddddddddddk..',
      '..kkddddddddddkk...',
      '....kkkkkkkkkk.....',
    ];
    drawPixelMatrix(
      ctx,
      rows,
      theme === 'CAVE'
        ? { k: '#161118', g: '#ea580c', h: '#786875', l: '#5c4e59', m: '#443842', d: '#2c222b', c: '#fb923c' }
        : { k: '#111a17', g: '#4eb849', h: '#cbd5e1', l: '#94a3b8', m: '#64748b', d: '#475569', c: '#334155' },
      1,
      0,
      2
    );
    this.mossyRockCache.set(theme, c);
    return c;
  }

  public getDetailedLogSprite(): HTMLCanvasElement {
    if (this.detailedLogCanvas) return this.detailedLogCanvas;
    const [c, ctx] = makeOffscreen(20, 12);
    const rows = [
      '....rr............',
      '..kkwwkkkkkkkkkk..',
      '.kggbbbbbbbbbllck.',
      'kggbhbbbhbbbbllcck',
      'kbbbbbbggbbbbllcck',
      'kddddbbbbbbddllcck',
      'kdddddddddddllcck.',
      '.kddddddddddllck..',
      '..kkkkkkkkkkkkk...',
    ];
    drawPixelMatrix(
      ctx,
      rows,
      {
        k: '#1c120c',
        h: '#a86432',
        b: '#854d27',
        d: '#572f14',
        l: '#dfba82',
        c: '#f7e1b5',
        g: '#4eb849',
        r: '#ef4444',
        w: '#f8fafc',
      },
      1,
      0,
      1
    );
    this.detailedLogCanvas = c;
    return c;
  }

  public getPillarSprite(theme: ArenaTheme): HTMLCanvasElement {
    const cached = this.pillarCache.get(theme);
    if (cached) return cached;
    const [c, ctx] = makeOffscreen(16, 20);
    const isCave = theme === 'CAVE';
    const rows = [
      '..kkkkkkkkkkk...',
      '.khhhhhhhhhhhk..',
      'khhllgglllllhhk.',
      'kllmmmmmmmmmllk.',
      '.kkkkkkkkkkkkk..',
      '..kllmmmmdddk...',
      '..kllggmmdddk...',
      '..kllmmmmdddk...',
      '..kllmmkkdddk...',
      '..kllmmmmdddk...',
      '..kllmmmmdddk...',
      '..kllmmmmdddk...',
      '..kllmmggdddk...',
      '.klllmmmmddddk..',
      'kllllmmmmdddddk.',
      'kkkkkkkkkkkkkkk.',
    ];
    drawPixelMatrix(
      ctx,
      rows,
      isCave
        ? { k: '#160d1c', h: '#c084fc', l: '#7e5a8f', m: '#583d66', d: '#372442', g: '#f97316' }
        : { k: '#111a17', h: '#e2e8f0', l: '#cbd5e1', m: '#94a3b8', d: '#64748b', g: '#4eb849' },
      1,
      0,
      2
    );
    this.pillarCache.set(theme, c);
    return c;
  }
}
