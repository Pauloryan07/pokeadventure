import { ArenaTheme, ObstacleVariant } from './types';

export type OffscreenSurface = OffscreenCanvas | HTMLCanvasElement;
export type OffscreenCtx2D = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

export interface SplitTreeSprite {
  trunk: OffscreenSurface;
  canopy: OffscreenSurface;
  /** Offset Y da copa relativo à base do tronco (em pixels do sprite base) */
  canopyOffsetY: number;
  baseScale: number;
}

export function createOffscreenSurface(
  w: number,
  h: number,
  willReadFrequently = false
): [OffscreenSurface, OffscreenCtx2D] {
  const width = Math.max(1, Math.round(w));
  const height = Math.max(1, Math.round(h));
  if (typeof OffscreenCanvas !== 'undefined') {
    const c = new OffscreenCanvas(width, height);
    const ctx = c.getContext('2d', willReadFrequently ? { willReadFrequently: true } : undefined);
    if (ctx) {
      ctx.imageSmoothingEnabled = false;
      return [c, ctx];
    }
  }
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const ctx = c.getContext('2d', willReadFrequently ? { willReadFrequently: true } : undefined)!;
  ctx.imageSmoothingEnabled = false;
  return [c, ctx];
}

function drawPixelMatrix(
  ctx: OffscreenCtx2D,
  rows: string[],
  palette: Record<string, string>,
  ox = 0,
  oy = 0
): void {
  for (let y = 0; y < rows.length; y++) {
    const row = rows[y];
    for (let x = 0; x < row.length; x++) {
      const col = palette[row[x]];
      if (!col) continue;
      ctx.fillStyle = col;
      ctx.fillRect(ox + x, oy + y, 1, 1);
    }
  }
}

// Paletas coesas estilo Pokémon FireRed / Emerald + GBA RPG (contorno escuro definido)
const FOLIAGE_PALETTES = {
  emerald: {
    k: '#132418',
    y: '#b5e862',
    h: '#7ad151',
    l: '#47ab42',
    m: '#2c7d36',
    d: '#1b5228',
    s: '#143820',
  },
  deepForest: {
    k: '#102016',
    y: '#93d459',
    h: '#5cb84d',
    l: '#358f42',
    m: '#216934',
    d: '#154727',
    s: '#0f301d',
  },
  sunlitOlive: {
    k: '#182414',
    y: '#c8ec68',
    h: '#8fd452',
    l: '#5aad3e',
    m: '#387e30',
    d: '#235622',
    s: '#173a19',
  },
  pineVibrant: {
    k: '#101f15',
    y: '#c4e864',
    h: '#84cc4e',
    l: '#4ea843',
    m: '#288038',
    d: '#185c2d',
    s: '#113d20',
  },
};

const WOOD_PALETTE = {
  k: '#1b120c',
  h: '#b87640',
  t: '#96592d',
  b: '#703e1d',
  d: '#4a2611',
  g: '#47ab42',
  l: '#7ad151',
  c: '#e8cfa0',
  r: '#d4ab70',
  f: '#ef4444',
  w: '#f8fafc',
};

const ROCK_PALETTES: Record<ArenaTheme, Record<string, string>> = {
  GRASS: {
    k: '#16202a',
    h: '#d4e2ee',
    l: '#9fb4c7',
    m: '#6e8398',
    d: '#495b6e',
    s: '#313f4f',
    g: '#5bb849',
    y: '#95dc5f',
    e: '#2d7a36',
  },
  ROUTE: {
    k: '#1e1c1a',
    h: '#ded5c5',
    l: '#b3a794',
    m: '#827768',
    d: '#595046',
    s: '#3d362f',
    g: '#6cb84c',
    y: '#a2dc62',
    e: '#387d34',
  },
  CAVE: {
    k: '#140f17',
    h: '#8b7b8c',
    l: '#68596b',
    m: '#4d4052',
    d: '#362c3b',
    s: '#231b26',
    g: '#f97316',
    y: '#fde047',
    e: '#b45309',
  },
};

const BROADLEAF_TRUNK = [
  '......kkkkkk......',
  '......khtbdk......',
  '.....kkhtbddk.....',
  '.....khtbbddk.....',
  '....khtbbbdddk....',
  '...kgtbbbbdddgk...',
  '..klgttbbddttglk..',
  '..kggkkkkkkkkggk..',
];

const BROADLEAF_CANOPY = [
  '.........kkkkkkkkkk.........',
  '......kkkyyhhhhhlllkk.......',
  '....kkyyyhhhhhhlllllmkk.....',
  '...kyyhhhhyyhhhhllllmmmk....',
  '..khhhyyhhllllllhhlmmmmmk...',
  '.khhhllllhhyyhllllmmmmddmk..',
  '.khhllllhhhyhhhlllmmmmddmmk.',
  'khhllllhllllllhllmmmmddddmk.',
  'khllllllmmllllllmmmmmddddmmk',
  'kllllmmmmmmllllmmmmmmdddddmk',
  'klllmmllhllmmmmmmmmdddddddmk',
  'kllmmllhhllmmmmmmmddddddddmk',
  'kmmmmllllmmmmmmmmdddddddddk.',
  '.kmmmmmmmmmmmmmmddddddddssk.',
  '.kkmmmmmmmmmmmddddddddddsk..',
  '..kkmmddddddmddddddddddkk...',
  '....kkddddddddddddddddkk....',
  '.....kkddssddddddssddkk.....',
  '.......kkkkkkkkkkkkkk.......',
];

const PINE_TRUNK = [
  '.....kkkkkk.....',
  '.....khtbdk.....',
  '.....khtbdk.....',
  '....khtbbddk....',
  '...kghtbbddgk...',
  '..klgttbbddglk..',
  '..kkkkkkkkkkkk..',
];

const PINE_CANOPY = [
  '..........kk..........',
  '.........kyyk.........',
  '........kyyyhk........',
  '........kyyhhk........',
  '.......kyyyhhhk.......',
  '.......khhhyhlk.......',
  '......khhhhhllmk......',
  '......khllllmmmk......',
  '.....kkllmmmmddkk.....',
  '....khhllmmmmmddmk....',
  '....khyyhhhllmmddk....',
  '...khyyhhhhhlllmmmk...',
  '...khllllllmmmmddmk...',
  '..kkllmmmmmmmmddddkk..',
  '..khhllmmmmmmddddmmk..',
  '.khyyhhhhhllllmmdddmk.',
  '.khyyyhhhhhllllmmmddk.',
  'khhhllllllllmmmmddddmk',
  'kllllllmmmmmmmmddddddk',
  'kllmmmmmmmmmmmddddssdk',
  '.kmmmmmmmddddddddssdk.',
  '.kkmmmddddddddddssdk..',
  '...kkddddddddddddkk...',
  '.....kkkkkkkkkkkk.....',
];

const WIDE_TRUNK = [
  '........kkkkkk........',
  '.......khtbbdk........',
  '......khtbbddk........',
  '.....khtbbbddkk.......',
  '....khtbbbbdddtk......',
  '...kgtbbbbbddttgk.....',
  '..klgtbbbbdddttglk....',
  '..kkkkkkkkkkkkkkkk....',
];

const WIDE_CANOPY = [
  '..........kkkkkkkkkk..........',
  '.......kkkyyhhhhhlllkk........',
  '.....kkyyhhhhhhhlllllmmk......',
  '...kkhyyhhhhllllllmmmmmmkk....',
  '..khyyhhhlllyyhhhlllmmmmddk...',
  '.khhhllllllhyyhhhhlllmmmddmk..',
  'khhlllllllhhhllllllmmmmddddmk.',
  'khllllmmmmllllllmmmmmmmdddddmk',
  'klllmmmmmmmmlllmmmmmmmddddddmk',
  'kllmmmmhllmmmmmmmmmmmddddddssk',
  '.kmmmmllllmmmmmmmmddddddddssk.',
  '.kkmmmmmmmmmmmmmddddddddddkk..',
  '...kkmmmddddddddddddddddkk....',
  '.....kkkkkkkkkkkkkkkkkkkk.....',
];

const CYPRESS_TRUNK = [
  '....kkkk....',
  '....ktbk....',
  '...kgtbgk...',
  '..klgttglk..',
  '..kkkkkkkk..',
];

const CYPRESS_CANOPY = [
  '......kkkk......',
  '.....kyyhhk.....',
  '....kyyhhllk....',
  '....khhllmmk....',
  '...kkhllmmddk...',
  '..kyyhhllmmddk..',
  '..khhllllmmddk..',
  '...kllmmmmddk...',
  '..khhllmmddmmk..',
  '.khyyhhlllmmddk.',
  '.khhllllmmmmddk.',
  '..kllmmmmddddk..',
  '.khhllmmmmddmmk.',
  'khyyhhllllmmddmk',
  'khhllllmmmmddddk',
  'kllmmmmmmmddddsk',
  '.kmmmmmmmddddsk.',
  '..kkmmmmddddkk..',
  '....kkkkkkkk....',
];

const GNARLED_TREE = [
  '.....kk..........kk.....',
  '....khtk...kk...kthk....',
  '...khtbk..kthk..kbtk....',
  '....kbtk..kbtk.kbtk.....',
  '.....kbtkkbbtkkbtk..kk..',
  '..kk..kbtbbbttbbk..kthk.',
  '.khtk..kttbbbbdk..kbtk..',
  '..kbtkk.kttbbddk.kbtk...',
  '...kbbtkktbbbddkkbtk....',
  '....kbbttbbbbddbbtk.....',
  '.....kkttbbbbddtkk......',
  '.......khtbbbddk........',
  '.......khtbbbddk........',
  '......khtbbbbdddk.......',
  '.....kghtbbbbdddgk......',
  '....klgttbbbbddtglk.....',
  '...kgggttbbbbddtgggk....',
  '...kkkkkkkkkkkkkkkkk....',
];

const ROCK_CLUSTER_TALL = [
  '.........kkkk...........',
  '........khhllk..........',
  '.......khhlllmk.........',
  '......khllllmmmk........',
  '......klllmmmmddk.......',
  '.....kkllmmmmdddk.......',
  '...kkhhllmmmmddddkk.....',
  '..khhlllmmmmmddddmmk....',
  '.khllllmmmmmddddmmmmk...',
  '.kllllmmmmddddmmmdddk...',
  'kllmmmmmdddddmmmdddddk..',
  'kmmmmmmddddmmmmddddddsk.',
  'kmmmddddddddddssddddddsk',
  '.kgddddssssddssssddddgk.',
  '.kgygddssssssssssddgygk.',
  '..kkkkkkkkkkkkkkkkkkkk..',
];

const ROCK_BOULDER_WIDE = [
  '.......kkkkkkkkkk.........',
  '.....kkhhllllllllkk.......',
  '....khhllllllllllmmk......',
  '...khhllllllmmmmmmddk.....',
  '..khlllllmmmmmmmmmdddk....',
  '.kllllmmmmmmmmmmddddkk....',
  '.klllmmmmmmmmmdddddhhllk..',
  'kllmmmmmmmmmddddddhlllmmk.',
  'kmmmmmmmmmdddddddmmmddddk.',
  'kmmmddddddddddddmmmmddddsk',
  'kgddddddddsssssddddddssdgk',
  '.kgyggddssssssssssddggykk.',
  '..kkkkkkkkkkkkkkkkkkkkk...',
];

const ROCK_OUTCROP_LOW = [
  '.............kkkkkkk........',
  '...........kkhhlllllk.......',
  '.....kkkk.khhllllllmmk......',
  '...kkhhllkkhllllmmmmddk.....',
  '..khhllllmkkllmmmmmmdddk....',
  '.khhllllmmmkmmmmmmmddddmk...',
  'khllllmmmmmmmmmmmmdddddddk..',
  'klllmmmmddddmmmmddddddddsk..',
  'kmmmmddddddddddddddssssddsk.',
  'kgddddssssddddddssssssddggk.',
  '.kggssssssssssssssssssgggk..',
  '..kkkkkkkkkkkkkkkkkkkkkkk...',
];

const ROCK_SPLIT_LARGE = [
  '....kkkkkkk....kkkkkk.....',
  '...khhllllkk..khhllllk....',
  '..khhlllllmmkkhllllllmk...',
  '.khhllllmmmmkkllllmmmmmk..',
  '.khllllmmmmmkklmmmmmmdddk.',
  'kllllmmmmmmmkkmmmmmdddddk.',
  'klllmmmmmmddkkmmmmdddddddk',
  'kmmmmmmmddddkkmmmdddddddsk',
  'kmmmmdddddddkkmmddddddsssk',
  'kmmdddddddds..kddddssssssk',
  'kgddddsssssskkssssssdddggk',
  '.kgygssssssssssssssddgygk.',
  '..kkkkkkkkkkkkkkkkkkkkkk..',
];

const LOG_HOLLOW = [
  '........kffk................',
  '.......kfwwfk...............',
  '....kkkkkwwkkkkkkkkkkkk.....',
  '..kkggttthhhhttttttttrck....',
  '.klgttthhtttthhbbbbbrccrk...',
  'kggttttttttggttbbbbbrcrck...',
  'kttbbbbtttlggbbbbbbbrccrk...',
  'kbbbbbbbbbbggbbbbddbrccrk...',
  'kdddbbbbbbbbbddddddbrcck....',
  '.kddddddddddddddddddrrk.....',
  '..kggdddddddddddddddgk......',
  '...kkkkkkkkkkkkkkkkkk.......',
];

const LOG_SPLIT = [
  '............kk..........',
  '...........khtk.........',
  '...kkkkkkkkkbtkkkkkkk...',
  '..krcrtthhhttttthhtggk..',
  '.krcrcttttttbbbtttggglk.',
  '.krcrctbbbbbbbbbbbddggk.',
  '.krcrbbbbbdddddddddddgk.',
  '..krrddddddddddddddddk..',
  '...kggddddddddddddggk...',
  '....kkkkkkkkkkkkkkkk....',
];

const TREE_STUMP = [
  '.....kkkkkkkkkk.....',
  '...kkccrrrrrrcckk...',
  '..kccrrccrrccrrcck..',
  '..krrrccrrrrccrrrk..',
  '...kkkkkkkkkkkkkk...',
  '...khtbbbbbbbdddk...',
  '...khtbggbbbbdddk...',
  '..khtbbglbbbbddddk..',
  '.khtbbbbbbbbbdddddk.',
  'kgtbbbbbbbddddddttgk',
  'klgttbbddddddttggglk',
  '.kkkkkkkkkkkkkkkkkk.',
];

const BUSH_ROUND = [
  '......kkkkkkkkkk......',
  '....kkhyyhhhhlllkk....',
  '..kkhyyhhhhhlllllmkk..',
  '.khhhyyhllllhhlmmmmmk.',
  '.khhllllllhhllllmmmddk',
  'khhllllmmllllllmmmmddk',
  'klllmmmmmmmlllmmmmdddk',
  'kmmmmmmmmmmmmmmmddddsk',
  '.kmmmmmmmmmmmmdddddsk.',
  '..kkmmmdddddddddddkk..',
  '....kkkkkkkkkkkkkk....',
];

const BUSH_FLOWER = [
  '......kkkkkkkkkk......',
  '....kkhyyhhhhlllkk....',
  '..kkhyyhffhhlllllmkk..',
  '.khhhyyhffllhhlmmffmk.',
  '.khhllllllhhllllmffddk',
  'khhllffmmllllllmmmmddk',
  'klllffmmmmmlllmmmmdddk',
  'kmmmmmmmmmmffmmmddddsk',
  '.kmmmmmmmmmffmdddddsk.',
  '..kkmmmdddddddddddkk..',
  '....kkkkkkkkkkkkkk....',
];

const TALL_GRASS_CLUMP = [
  '....k.....k.....',
  '...khk...khk..k.',
  '.k.klk.k.klk.khk',
  'khkklkkhkklk.klk',
  'klkklmklkklmkklk',
  'klmmlmklmmlmmklk',
  'kmmmmmmkmmmmmmmk',
  '.kddmmddddmmddk.',
  '..kkkkkkkkkkkk..',
];

const PILLAR_INTACT = [
  '..kkkkkkkkkkk...',
  '.khhhhhhhhhhhk..',
  'khhllgglllllhhk.',
  'kllmmmmmmmmmllk.',
  '.kkkkkkkkkkkkk..',
  '..kllmmmmdddk...',
  '..kllggmmdddk...',
  '..kllmmmmdddk...',
  '..kllmmssdddk...',
  '..kllmmmmdddk...',
  '..kllmmmmdddk...',
  '..kllmmggdddk...',
  '.klllmmmmddddk..',
  'kllllmmmmdddddk.',
  'kkkkkkkkkkkkkkk.',
];

const PILLAR_CRACKED = [
  '....kkkkkkkk....',
  '...khhhhllllk...',
  '..khhllggmmmlk..',
  '..kllmmkkmmddk..',
  '..kllmmkmmmddk..',
  '..kllmmmmggddk..',
  '..kllmmmmmmddk..',
  '..kllggmmmmddk..',
  '..kllmmmmssddk..',
  '.klllmmmmddddk..',
  'kllllmmmmdddddk.',
  'kkkkkkkkkkkkkkk.',
];

export type TreeStyle = 'BROADLEAF' | 'BROADLEAF_DEEP' | 'PINE' | 'WIDE' | 'CYPRESS';

const ALL_TREE_STYLES: TreeStyle[] = ['BROADLEAF', 'BROADLEAF_DEEP', 'PINE', 'WIDE', 'CYPRESS'];
const ALL_ROCK_VARIANTS: Array<'ROCK_CLUSTER_TALL' | 'ROCK_BOULDER_WIDE' | 'ROCK_OUTCROP_LOW' | 'ROCK_SPLIT_LARGE'> = [
  'ROCK_CLUSTER_TALL',
  'ROCK_BOULDER_WIDE',
  'ROCK_OUTCROP_LOW',
  'ROCK_SPLIT_LARGE',
];
const ALL_LOG_VARIANTS: Array<'LOG_HOLLOW' | 'LOG_SPLIT' | 'STUMP'> = ['LOG_HOLLOW', 'LOG_SPLIT', 'STUMP'];
const ALL_BUSH_VARIANTS: Array<'ROUND' | 'FLOWER_YELLOW' | 'FLOWER_WHITE' | 'DEEP'> = [
  'ROUND',
  'FLOWER_YELLOW',
  'FLOWER_WHITE',
  'DEEP',
];

export class NatureSpriteBank {
  private treeCache = new Map<TreeStyle, SplitTreeSprite>();
  private gnarledTree: OffscreenSurface | null = null;
  private rockCache = new Map<string, OffscreenSurface>();
  private logCache = new Map<string, OffscreenSurface>();
  private bushCache = new Map<string, OffscreenSurface>();
  private grassClumpCache = new Map<string, OffscreenSurface>();
  private pillarCache = new Map<string, OffscreenSurface>();
  private warmedThemes = new Set<ArenaTheme>();

  /** Pré-aquecimento rápido de todos os sprites do tema em cache global de módulo */
  public warmUp(theme: ArenaTheme): void {
    if (this.warmedThemes.has(theme)) return;
    this.warmedThemes.add(theme);

    for (const style of ALL_TREE_STYLES) this.getTree(style);
    this.getGnarledTree();
    for (const rv of ALL_ROCK_VARIANTS) this.getRock(theme, rv);
    for (const lv of ALL_LOG_VARIANTS) this.getLog(lv);
    for (const bv of ALL_BUSH_VARIANTS) this.getBush(bv);
    this.getTallGrassClump('bright');
    this.getTallGrassClump('deep');
    this.getPillar(theme, false);
    this.getPillar(theme, true);
  }

  public getTree(style: TreeStyle): SplitTreeSprite {
    const cached = this.treeCache.get(style);
    if (cached) return cached;

    let trunkRows = BROADLEAF_TRUNK;
    let canopyRows = BROADLEAF_CANOPY;
    let foliage = FOLIAGE_PALETTES.emerald;
    let canopyOffsetY = 5;
    let baseScale = 2.65;

    if (style === 'BROADLEAF_DEEP') {
      foliage = FOLIAGE_PALETTES.deepForest;
      baseScale = 2.55;
    } else if (style === 'PINE') {
      trunkRows = PINE_TRUNK;
      canopyRows = PINE_CANOPY;
      foliage = FOLIAGE_PALETTES.pineVibrant;
      canopyOffsetY = 4;
      baseScale = 2.55;
    } else if (style === 'WIDE') {
      trunkRows = WIDE_TRUNK;
      canopyRows = WIDE_CANOPY;
      foliage = FOLIAGE_PALETTES.sunlitOlive;
      canopyOffsetY = 5;
      baseScale = 2.6;
    } else if (style === 'CYPRESS') {
      trunkRows = CYPRESS_TRUNK;
      canopyRows = CYPRESS_CANOPY;
      foliage = FOLIAGE_PALETTES.deepForest;
      canopyOffsetY = 3;
      baseScale = 2.55;
    }

    const [trunk, tCtx] = createOffscreenSurface(trunkRows[0].length, trunkRows.length);
    drawPixelMatrix(tCtx, trunkRows, WOOD_PALETTE);

    const [canopy, cCtx] = createOffscreenSurface(canopyRows[0].length, canopyRows.length);
    drawPixelMatrix(cCtx, canopyRows, foliage);

    const sprite: SplitTreeSprite = { trunk, canopy, canopyOffsetY, baseScale };
    this.treeCache.set(style, sprite);
    return sprite;
  }

  public getGnarledTree(): OffscreenSurface {
    if (this.gnarledTree) return this.gnarledTree;
    const [c, ctx] = createOffscreenSurface(GNARLED_TREE[0].length, GNARLED_TREE.length);
    drawPixelMatrix(ctx, GNARLED_TREE, WOOD_PALETTE);
    this.gnarledTree = c;
    return c;
  }

  public getRock(
    theme: ArenaTheme,
    variant: 'ROCK_CLUSTER_TALL' | 'ROCK_BOULDER_WIDE' | 'ROCK_OUTCROP_LOW' | 'ROCK_SPLIT_LARGE' = 'ROCK_CLUSTER_TALL'
  ): OffscreenSurface {
    const key = `${theme}:${variant}`;
    const cached = this.rockCache.get(key);
    if (cached) return cached;

    const rows =
      variant === 'ROCK_BOULDER_WIDE'
        ? ROCK_BOULDER_WIDE
        : variant === 'ROCK_OUTCROP_LOW'
        ? ROCK_OUTCROP_LOW
        : variant === 'ROCK_SPLIT_LARGE'
        ? ROCK_SPLIT_LARGE
        : ROCK_CLUSTER_TALL;

    const [c, ctx] = createOffscreenSurface(rows[0].length, rows.length);
    drawPixelMatrix(ctx, rows, ROCK_PALETTES[theme]);
    this.rockCache.set(key, c);
    return c;
  }

  public getLog(variant: 'LOG_HOLLOW' | 'LOG_SPLIT' | 'STUMP' = 'LOG_HOLLOW'): OffscreenSurface {
    const cached = this.logCache.get(variant);
    if (cached) return cached;

    const rows =
      variant === 'LOG_SPLIT' ? LOG_SPLIT : variant === 'STUMP' ? TREE_STUMP : LOG_HOLLOW;
    const [c, ctx] = createOffscreenSurface(rows[0].length, rows.length);
    drawPixelMatrix(ctx, rows, WOOD_PALETTE);
    this.logCache.set(variant, c);
    return c;
  }

  public getBush(variant: 'ROUND' | 'FLOWER_YELLOW' | 'FLOWER_WHITE' | 'DEEP' = 'ROUND'): OffscreenSurface {
    const cached = this.bushCache.get(variant);
    if (cached) return cached;

    const isFlower = variant === 'FLOWER_YELLOW' || variant === 'FLOWER_WHITE';
    const rows = isFlower ? BUSH_FLOWER : BUSH_ROUND;
    const base = variant === 'DEEP' ? FOLIAGE_PALETTES.deepForest : FOLIAGE_PALETTES.emerald;
    const palette: Record<string, string> = {
      ...base,
      f: variant === 'FLOWER_WHITE' ? '#fff7d6' : '#fde047',
    };

    const [c, ctx] = createOffscreenSurface(rows[0].length, rows.length);
    drawPixelMatrix(ctx, rows, palette);
    this.bushCache.set(variant, c);
    return c;
  }

  public getTallGrassClump(tone: 'bright' | 'deep' = 'bright'): OffscreenSurface {
    const cached = this.grassClumpCache.get(tone);
    if (cached) return cached;

    const [c, ctx] = createOffscreenSurface(TALL_GRASS_CLUMP[0].length, TALL_GRASS_CLUMP.length);
    const pal =
      tone === 'bright'
        ? { k: '#16301b', h: '#9ce05d', l: '#5ab846', m: '#348736', d: '#1e5727' }
        : { k: '#112416', h: '#73bf4b', l: '#42943b', m: '#276b30', d: '#174522' };
    drawPixelMatrix(ctx, TALL_GRASS_CLUMP, pal);
    this.grassClumpCache.set(tone, c);
    return c;
  }

  public getPillar(theme: ArenaTheme, cracked = false): OffscreenSurface {
    const key = `${theme}:${cracked ? 'cracked' : 'intact'}`;
    const cached = this.pillarCache.get(key);
    if (cached) return cached;

    const rows = cracked ? PILLAR_CRACKED : PILLAR_INTACT;
    const [c, ctx] = createOffscreenSurface(rows[0].length, rows.length);
    drawPixelMatrix(ctx, rows, ROCK_PALETTES[theme]);
    this.pillarCache.set(key, c);
    return c;
  }

  public resolveTreeStyle(variant?: ObstacleVariant): TreeStyle {
    if (variant === 'TREE_PINE') return 'PINE';
    if (variant === 'TREE_WIDE') return 'WIDE';
    if (variant === 'TREE_CYPRESS') return 'CYPRESS';
    if (variant === 'TREE_BROADLEAF_DEEP') return 'BROADLEAF_DEEP';
    return 'BROADLEAF';
  }
}

/** Singleton global de módulo para evitar recriação de sprites entre batalhas */
export const sharedNatureSprites = new NatureSpriteBank();
