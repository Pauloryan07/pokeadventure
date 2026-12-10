import { ArenaTheme, ObstacleKind } from './types';

export interface TrimmedFrame {
  canvas: HTMLCanvasElement;
  flashCanvas: HTMLCanvasElement;
  width: number;
  height: number;
}

export interface SpriteAsset {
  status: 'loading' | 'ready' | 'missing';
  frames: TrimmedFrame[];
  aspectRatio: number; // width / height
}

function makeOffscreen(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = Math.max(1, w);
  c.height = Math.max(1, h);
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  return [c, ctx];
}

function drawPixelMatrix(
  ctx: CanvasRenderingContext2D,
  rows: string[],
  palette: Record<string, string>,
  scale = 1,
  ox = 0,
  oy = 0
): void {
  for (let y = 0; y < rows.length; y++) {
    const row = rows[y];
    for (let x = 0; x < row.length; x++) {
      const ch = row[x];
      const color = palette[ch];
      if (!color) continue;
      ctx.fillStyle = color;
      ctx.fillRect(ox + x * scale, oy + y * scale, scale, scale);
    }
  }
}

function createFlashSilhouette(src: HTMLCanvasElement, color = '#ffffff'): HTMLCanvasElement {
  const [c, ctx] = makeOffscreen(src.width, src.height);
  ctx.drawImage(src, 0, 0);
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, c.width, c.height);
  return c;
}

/**
 * Recorta bordas transparentes de um retângulo de imagem usando um canvas offscreen.
 * Retorna o frame recortado e uma silhueta branca para hit-flash limpo.
 */
function trimRegion(
  source: HTMLImageElement,
  sx: number,
  sy: number,
  sw: number,
  sh: number
): TrimmedFrame {
  const [tmp, tmpCtx] = makeOffscreen(sw, sh);
  tmpCtx.drawImage(source, sx, sy, sw, sh, 0, 0, sw, sh);

  try {
    const imgData = tmpCtx.getImageData(0, 0, sw, sh).data;
    let minX = sw;
    let minY = sh;
    let maxX = -1;
    let maxY = -1;

    for (let y = 0; y < sh; y++) {
      for (let x = 0; x < sw; x++) {
        const alpha = imgData[(y * sw + x) * 4 + 3];
        if (alpha > 16) {
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
        }
      }
    }

    if (maxX >= minX && maxY >= minY) {
      const cw = maxX - minX + 1;
      const ch = maxY - minY + 1;
      const [out, outCtx] = makeOffscreen(cw, ch);
      outCtx.drawImage(tmp, minX, minY, cw, ch, 0, 0, cw, ch);
      return {
        canvas: out,
        flashCanvas: createFlashSilhouette(out, '#ffffff'),
        width: cw,
        height: ch,
      };
    }
  } catch {
    // Fallback seguro caso CORS impeça leitura de pixels
  }

  return {
    canvas: tmp,
    flashCanvas: createFlashSilhouette(tmp, '#ffffff'),
    width: sw,
    height: sh,
  };
}

export class PixelArtAssets {
  private obstacleSprites = new Map<string, HTMLCanvasElement>();
  private trainerSheet: HTMLImageElement | null = null;
  private rivalTrainerSheet: HTMLCanvasElement | null = null;
  private animatedPokemonCache = new Map<number, SpriteAsset>();
  private staticSpriteCache = new Map<string, SpriteAsset>();

  constructor() {
    this.loadTrainerSheet();
  }

  private loadTrainerSheet(): void {
    const img = new Image();
    img.src = '/assets/brendan-walking-alpha.png';
    img.onload = () => {
      this.trainerSheet = img;
      this.rivalTrainerSheet = this.createRivalRecolor(img);
    };
  }

  public getPlayerTrainerSheet(): HTMLImageElement | null {
    return this.trainerSheet;
  }

  public getRivalTrainerSheet(): HTMLCanvasElement | HTMLImageElement | null {
    return this.rivalTrainerSheet ?? this.trainerSheet;
  }

  private createRivalRecolor(img: HTMLImageElement): HTMLCanvasElement {
    const [c, ctx] = makeOffscreen(img.naturalWidth, img.naturalHeight);
    ctx.drawImage(img, 0, 0);
    const data = ctx.getImageData(0, 0, c.width, c.height);
    const d = data.data;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 20) continue;
      const r = d[i];
      const g = d[i + 1];
      const b = d[i + 2];
      if (r > 130 && r > g * 1.35 && r > b * 1.25) {
        d[i] = Math.min(255, Math.round(r * 0.62));
        d[i + 1] = Math.min(255, Math.round(g * 0.55));
        d[i + 2] = Math.min(255, Math.round(r * 0.95));
      }
    }
    ctx.putImageData(data, 0, 0);
    return c;
  }

  /**
   * Carrega e faz auto-trim do spritesheet animado local (/assets/pokemon/animated/{id}.png, 96x96).
   * Todos os frames ficam com tamanho visual consistente e sem bordas transparentes gigantes!
   */
  public getAnimatedPokemon(pokedexNumber: number): SpriteAsset {
    let asset = this.animatedPokemonCache.get(pokedexNumber);
    if (asset) return asset;

    asset = { status: 'loading', frames: [], aspectRatio: 1 };
    this.animatedPokemonCache.set(pokedexNumber, asset);

    const img = new Image();
    img.onload = () => {
      if (img.naturalWidth >= 96 && img.naturalHeight >= 96) {
        const count = Math.max(1, Math.floor(img.naturalWidth / 96));
        const frames: TrimmedFrame[] = [];
        for (let i = 0; i < count; i++) {
          frames.push(trimRegion(img, i * 96, 0, 96, 96));
        }
        const ref = frames[0];
        asset!.frames = frames;
        asset!.aspectRatio = ref.width / Math.max(1, ref.height);
        asset!.status = 'ready';
      } else {
        asset!.status = 'missing';
      }
    };
    img.onerror = () => {
      asset!.status = 'missing';
    };
    img.src = `/assets/pokemon/animated/${pokedexNumber}.png`;

    return asset;
  }

  /**
   * Carrega sprite pixel art estático (preferindo pixel art nítida da Gen V / PokéAPI)
   * e aplica auto-trim de bordas transparentes para padronizar a altura visual.
   */
  public getTrimmedStaticSprite(url: string): SpriteAsset {
    let asset = this.staticSpriteCache.get(url);
    if (asset) return asset;

    asset = { status: 'loading', frames: [], aspectRatio: 1 };
    this.staticSpriteCache.set(url, asset);

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const frame = trimRegion(img, 0, 0, img.naturalWidth, img.naturalHeight);
      asset!.frames = [frame];
      asset!.aspectRatio = frame.width / Math.max(1, frame.height);
      asset!.status = 'ready';
    };
    img.onerror = () => {
      // Retry sem crossOrigin se o host não enviar header CORS
      const fallbackImg = new Image();
      fallbackImg.onload = () => {
        const [c, ctx] = makeOffscreen(fallbackImg.naturalWidth, fallbackImg.naturalHeight);
        ctx.drawImage(fallbackImg, 0, 0);
        asset!.frames = [{ canvas: c, flashCanvas: createFlashSilhouette(c, '#ffffff'), width: c.width, height: c.height }];
        asset!.aspectRatio = c.width / Math.max(1, c.height);
        asset!.status = 'ready';
      };
      fallbackImg.onerror = () => {
        asset!.status = 'missing';
      };
      fallbackImg.src = url;
    };
    img.src = url;

    return asset;
  }

  /**
   * Retorna a URL de pixel art mais limpa (Gen V Black/White pixel sprite) para um número da Pokédex.
   */
  public getCleanPixelSpriteUrl(pokedexNumber: number, back: boolean, fallbackUrl: string): string {
    if (pokedexNumber > 0 && pokedexNumber <= 649) {
      return back
        ? `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/versions/generation-v/black-white/back/${pokedexNumber}.png`
        : `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/versions/generation-v/black-white/${pokedexNumber}.png`;
    }
    return fallbackUrl;
  }

  public getObstacleSprite(kind: ObstacleKind, theme: ArenaTheme): HTMLCanvasElement {
    const key = `${kind}:${theme}`;
    const cached = this.obstacleSprites.get(key);
    if (cached) return cached;

    let canvas: HTMLCanvasElement;

    if (kind === 'TREE') {
      const [c, ctx] = makeOffscreen(18, 22);
      const rows = [
        '......kkkkkk......',
        '....kkllllllkk....',
        '...kllhhlhhhhkk...',
        '..klhhhlhhhlllkk..',
        '.klhhlllllllmmllk.',
        '.klllllllllmmmmmk.',
        'kllhllllllmmmdmmmk',
        'kllllllmmmmmmddmmk',
        'klmmmmmmmmmmddddmk',
        'kmmmmmmmmmmdddddmk',
        '.kmmmmmddddddddmk.',
        '.kkmmddddddddddkk.',
        '...kkddddddddkk...',
        '.....kttbbttk.....',
        '.....ktbbddtk.....',
        '.....ktbbddtk.....',
        '.....ktbbddtk.....',
        '....kttbbddttk....',
        '....kkkkkkkkkk....',
      ];
      drawPixelMatrix(
        ctx,
        rows,
        {
          k: '#111c14',
          h: '#86efac',
          l: '#4ade80',
          m: '#22c55e',
          d: '#15803d',
          t: '#92400e',
          b: '#78350f',
        },
        1,
        0,
        2
      );
      canvas = c;
    } else if (kind === 'LOG') {
      const [c, ctx] = makeOffscreen(18, 10);
      const rows = [
        '..kkkkkkkkkkkkk...',
        '.kbbbbbbbbbbllck..',
        'kbbhbbbhbbbbllcck.',
        'kbbbbbbbbbbbllcck.',
        'kddddbbbbbddllcck.',
        'kdddddddddddllcck.',
        '.kddddddddddllck..',
        '..kkkkkkkkkkkkk...',
      ];
      drawPixelMatrix(
        ctx,
        rows,
        {
          k: '#1c120c',
          h: '#b45309',
          b: '#92400e',
          d: '#5c2d0c',
          l: '#e5c185',
          c: '#fef3c7',
        },
        1,
        0,
        1
      );
      canvas = c;
    } else if (kind === 'PILLAR') {
      const [c, ctx] = makeOffscreen(15, 20);
      const isCave = theme === 'CAVE';
      const rows = [
        '..kkkkkkkkkkk..',
        '.khhhhhhhhhhhk.',
        'khhlllllllllhhk',
        'kllmmmmmmmmmllk',
        '.kkkkkkkkkkkkk.',
        '..kllmmmmdddk..',
        '..kllmmmmdddk..',
        '..kllmmmmdddk..',
        '..kllmmkkdddk..',
        '..kllmmmmdddk..',
        '..kllmmmmdddk..',
        '..kllmmmmdddk..',
        '..kllmmmmdddk..',
        '..kllmmmmdddk..',
        '.klllmmmmddddk.',
        'kllllmmmmdddddk',
        'kkkkkkkkkkkkkkk',
      ];
      drawPixelMatrix(
        ctx,
        rows,
        isCave
          ? { k: '#160d1c', h: '#c084fc', l: '#7e5a8f', m: '#583d66', d: '#372442' }
          : { k: '#111827', h: '#f1f5f9', l: '#cbd5e1', m: '#94a3b8', d: '#64748b' },
        1,
        0,
        2
      );
      canvas = c;
    } else {
      const [c, ctx] = makeOffscreen(17, 13);
      const isCave = theme === 'CAVE';
      const rows = [
        '.....kkkkkkk.....',
        '...kkhhllllkk....',
        '..khhllllllmmk...',
        '.khllllllmmmmmk..',
        'khlllmmccmmmmddk.',
        'kllmmmmccmmmdddk.',
        'kmmmmmmcmdddddk..',
        'kmmmddddddddddk..',
        '.kddddddddddddk..',
        '..kkddddddddkk...',
        '....kkkkkkkk.....',
      ];
      drawPixelMatrix(
        ctx,
        rows,
        isCave
          ? { k: '#171219', h: '#786875', l: '#5c4e59', m: '#443842', d: '#2c222b', c: '#f97316' }
          : { k: '#111827', h: '#e2e8f0', l: '#94a3b8', m: '#64748b', d: '#475569', c: '#475569' },
        1,
        0,
        1
      );
      canvas = c;
    }

    this.obstacleSprites.set(key, canvas);
    return canvas;
  }
}
