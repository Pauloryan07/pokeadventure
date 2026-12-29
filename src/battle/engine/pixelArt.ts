import { getCharacter, loadTrainer } from '../../trainer';
import { createOffscreenSurface, OffscreenSurface } from './natureSprites';

export type DrawableImage = ImageBitmap | OffscreenSurface | HTMLImageElement;

export interface AtlasFrameRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  width: number;
  height: number;
  /** Offset do centro horizontal do frame recortado em relação ao pivô do pé */
  anchorOffsetX: number;
  /** Offset do rodapé do frame recortado em relação ao pé (positivo = acima do chão) */
  anchorLiftY: number;
}

export interface SpriteAsset {
  status: 'loading' | 'ready' | 'missing';
  sheet: DrawableImage | null;
  flashSheet: DrawableImage | null;
  frames: AtlasFrameRect[];
  aspectRatio: number;
}

export interface DirectionalClip {
  /** Atlas único da animação (1 textura GPU em vez de dezenas de canvases individuais) */
  sheet: DrawableImage;
  /** Silhueta branca única do atlas inteiro para hit-flash com 1 drawImage */
  flashSheet: DrawableImage;
  /** 8 direções PMD (0=S, 1=SE, 2=E, 3=NE, 4=N, 5=NW, 6=W, 7=SW), cada uma com N rects */
  directions: AtlasFrameRect[][];
  /** Duração de cada frame em segundos (convertido de ticks 60fps do AnimData.xml) */
  durations: number[];
  totalDuration: number;
  frameWidth: number;
  frameHeight: number;
}

export type DirectionalClipKey = 'idle' | 'walk' | 'attack' | 'hurt';

export interface DirectionalPokemonPack {
  status: 'loading' | 'ready' | 'missing';
  refContentHeight: number;
  drawScale: number;
  clips: Partial<Record<DirectionalClipKey, DirectionalClip>>;
}

interface ParsedAnimEntry {
  name: string;
  copyOf?: string;
  frameWidth: number;
  frameHeight: number;
  durations: number[];
}

const PMD_SPRITE_BASE = 'https://raw.githubusercontent.com/PMDCollab/SpriteCollab/master/sprite';

/**
 * Converte ângulo em radianos (atan2(dy, dx), 0=Leste, +PI/2=Sul) para o índice de linha
 * das spritesheets 8-direções Top-Down 3/4 (0=S, 1=SE, 2=E, 3=NE, 4=N, 5=NW, 6=W, 7=SW).
 */
export function angleToDir8(angle: number): number {
  const raw = (Math.PI * 0.5 - angle) / (Math.PI * 0.25);
  return ((Math.round(raw) % 8) + 8) % 8;
}

async function toFastBitmap(src: OffscreenSurface | HTMLImageElement): Promise<DrawableImage> {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(src);
    } catch {
      // Fallback seguro caso o browser recuse bitmap para este source
    }
  }
  return src;
}

function createTintedAtlas(src: DrawableImage, w: number, h: number, color: string): OffscreenSurface {
  const [c, ctx] = createOffscreenSurface(w, h);
  ctx.drawImage(src, 0, 0);
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = 'source-over';
  return c;
}

async function loadDecodedImage(url: string, withCors = true): Promise<HTMLImageElement> {
  const img = new Image();
  if (withCors) img.crossOrigin = 'anonymous';
  img.decoding = 'async';

  const loadPromise = new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error(`Falha ao carregar imagem: ${url}`));
  });
  img.src = url;
  await loadPromise;

  if (typeof img.decode === 'function') {
    try {
      await img.decode();
    } catch {
      // Alguns navegadores podem rejeitar decode em imagens já decodificadas; seguro ignorar
    }
  }
  return img;
}

function parseAnimDataXml(xmlText: string): Map<string, ParsedAnimEntry> {
  const map = new Map<string, ParsedAnimEntry>();
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'application/xml');
  const animNodes = doc.getElementsByTagName('Anim');

  for (let i = 0; i < animNodes.length; i++) {
    const node = animNodes[i];
    const name = node.getElementsByTagName('Name')[0]?.textContent?.trim();
    if (!name) continue;

    const copyOf = node.getElementsByTagName('CopyOf')[0]?.textContent?.trim() || undefined;
    const fw = Number(node.getElementsByTagName('FrameWidth')[0]?.textContent?.trim() || '0');
    const fh = Number(node.getElementsByTagName('FrameHeight')[0]?.textContent?.trim() || '0');
    const durNodes = node.getElementsByTagName('Duration');
    const durations: number[] = [];
    for (let j = 0; j < durNodes.length; j++) {
      const ticks = Number(durNodes[j].textContent?.trim() || '8');
      durations.push(Math.max(0.05, (Number.isFinite(ticks) ? ticks : 8) / 60));
    }

    map.set(name, {
      name,
      copyOf,
      frameWidth: fw,
      frameHeight: fh,
      durations,
    });
  }

  return map;
}

function resolveAnimEntry(
  entries: Map<string, ParsedAnimEntry>,
  preferredNames: string[]
): ParsedAnimEntry | null {
  for (const name of preferredNames) {
    let cur = entries.get(name);
    let hops = 0;
    while (cur && cur.copyOf && hops < 6) {
      cur = entries.get(cur.copyOf);
      hops++;
    }
    if (cur && cur.frameWidth > 0 && cur.frameHeight > 0) {
      return cur;
    }
  }
  return null;
}

/**
 * Escaneia os bounds opacos de uma célula diretamente no buffer Uint8ClampedArray
 * (ZERO chamadas extras de getImageData por frame!).
 */
function scanCellBounds(
  data: Uint8ClampedArray,
  imgW: number,
  cellX: number,
  cellY: number,
  cellW: number,
  cellH: number
): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = cellW;
  let minY = cellH;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < cellH; y++) {
    const rowOff = ((cellY + y) * imgW + cellX) * 4 + 3;
    for (let x = 0; x < cellW; x++) {
      if (data[rowOff + x * 4] > 16) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }

  return { minX, minY, maxX, maxY };
}

/**
 * Processa uma spritesheet inteira com APENAS 1 getImageData + 1 flashSheet + 1 ImageBitmap,
 * eliminando centenas de alocações de canvas e travamentos na inicialização!
 */
async function buildDirectionalClipFromAtlas(
  img: HTMLImageElement,
  entry: ParsedAnimEntry
): Promise<{ clip: DirectionalClip; medianHeight: number }> {
  const imgW = img.naturalWidth;
  const imgH = img.naturalHeight;
  const fw = entry.frameWidth;
  const fh = entry.frameHeight;
  const cols = Math.max(1, Math.floor(imgW / fw));
  const rows = Math.max(1, Math.floor(imgH / fh));

  // Leitura única de pixels para toda a spritesheet
  const [scratch, scratchCtx] = createOffscreenSurface(imgW, imgH, true);
  scratchCtx.drawImage(img, 0, 0);
  let pixelData: Uint8ClampedArray | null = null;
  try {
    pixelData = scratchCtx.getImageData(0, 0, imgW, imgH).data;
  } catch {
    pixelData = null;
  }

  const rawGrid: AtlasFrameRect[][] = [];
  const heights: number[] = [];

  for (let r = 0; r < rows; r++) {
    const rowFrames: AtlasFrameRect[] = [];
    const rawBottoms: number[] = [];
    let maxBottomInRow = 0;

    for (let c = 0; c < cols; c++) {
      const cx = c * fw;
      const cy = r * fh;
      let rect: AtlasFrameRect;
      let rawBottomY = fh;

      if (pixelData) {
        const { minX, minY, maxX, maxY } = scanCellBounds(pixelData, imgW, cx, cy, fw, fh);
        if (maxX >= minX && maxY >= minY) {
          const cw = maxX - minX + 1;
          const ch = maxY - minY + 1;
          rawBottomY = maxY + 1;
          rect = {
            sx: cx + minX,
            sy: cy + minY,
            sw: cw,
            sh: ch,
            width: cw,
            height: ch,
            anchorOffsetX: minX + cw * 0.5 - fw * 0.5,
            anchorLiftY: 0,
          };
          if (ch > 4) heights.push(ch);
        } else {
          rect = { sx: cx, sy: cy, sw: fw, sh: fh, width: fw, height: fh, anchorOffsetX: 0, anchorLiftY: 0 };
        }
      } else {
        rect = { sx: cx, sy: cy, sw: fw, sh: fh, width: fw, height: fh, anchorOffsetX: 0, anchorLiftY: 0 };
      }

      rawBottoms.push(rawBottomY);
      if (rawBottomY > maxBottomInRow) maxBottomInRow = rawBottomY;
      rowFrames.push(rect);
    }

    for (let c = 0; c < cols; c++) {
      rowFrames[c].anchorLiftY = maxBottomInRow - rawBottoms[c];
    }
    rawGrid.push(rowFrames);
  }

  const directions: AtlasFrameRect[][] = [];
  for (let d = 0; d < 8; d++) {
    directions.push(rows >= 8 ? rawGrid[d] : rawGrid[d % rows]);
  }

  const durations: number[] = [];
  for (let c = 0; c < cols; c++) {
    durations.push(entry.durations[c] ?? entry.durations[0] ?? 0.14);
  }
  const totalDuration = durations.reduce((acc, v) => acc + v, 0) || 0.5;

  heights.sort((a, b) => a - b);
  const medianHeight = heights.length > 0 ? heights[Math.floor(heights.length * 0.65)] : fh * 0.7;

  // Apenas 1 flashSheet e 1 ImageBitmap GPU para o atlas inteiro!
  const flashSurface = createTintedAtlas(scratch, imgW, imgH, '#ffffff');
  const [sheetBitmap, flashBitmap] = await Promise.all([
    toFastBitmap(img),
    toFastBitmap(flashSurface),
  ]);

  return {
    clip: {
      sheet: sheetBitmap,
      flashSheet: flashBitmap,
      directions,
      durations,
      totalDuration,
      frameWidth: fw,
      frameHeight: fh,
    },
    medianHeight,
  };
}

export function sampleDirectionalFrame(
  clip: DirectionalClip,
  dirIndex: number,
  timeSeconds: number,
  speedMultiplier = 1,
  loop = true
): { frame: AtlasFrameRect; frameIdx: number } {
  const dirFrames = clip.directions[dirIndex & 7] ?? clip.directions[0];
  if (!dirFrames || dirFrames.length === 0) {
    throw new Error('DirectionalClip sem frames.');
  }
  if (dirFrames.length === 1) {
    return { frame: dirFrames[0], frameIdx: 0 };
  }

  const total = Math.max(0.05, clip.totalDuration);
  const scaled = Math.max(0, timeSeconds * speedMultiplier);
  const t = loop ? scaled % total : Math.min(total - 0.001, scaled);

  let acc = 0;
  for (let i = 0; i < dirFrames.length; i++) {
    acc += clip.durations[i] ?? 0.14;
    if (t <= acc || i === dirFrames.length - 1) {
      return { frame: dirFrames[i], frameIdx: i };
    }
  }

  return { frame: dirFrames[0], frameIdx: 0 };
}

export class PixelArtAssets {
  private trainerSheet: DrawableImage | null = null;
  private playerCharacterSheets = new Map<string, DrawableImage>();
  private playerCharacterPromises = new Map<string, Promise<void>>();
  private rivalTrainerSheet: DrawableImage | null = null;
  private yumiTrainerSheet: DrawableImage | null = null;
  private leeTrainerSheet: DrawableImage | null = null;
  private magnusTrainerSheet: DrawableImage | null = null;
  private drZeroTrainerSheet: DrawableImage | null = null;
  private route110GuardSheet: DrawableImage | null = null;
  private trainerLoadPromise: Promise<void> | null = null;

  private directionalCache = new Map<number | string, DirectionalPokemonPack>();
  private directionalPromises = new Map<number | string, Promise<void>>();
  private animatedPokemonCache = new Map<number, SpriteAsset>();
  private animatedPokemonPromises = new Map<number, Promise<void>>();
  private staticSpriteCache = new Map<string, SpriteAsset>();
  private staticSpritePromises = new Map<string, Promise<void>>();
  private tintedAtlasCache = new WeakMap<DrawableImage, Map<string, OffscreenSurface>>();

  public preloadTrainerSheets(): Promise<void> {
    if (this.trainerSheet && this.rivalTrainerSheet) return Promise.resolve();
    if (this.trainerLoadPromise) return this.trainerLoadPromise;

    this.trainerLoadPromise = (async () => {
      try {
        const img = await loadDecodedImage('/assets/brendan-walking-alpha.png', false);
        const rivalSurface = this.createRivalRecolor(img);
        const [playerBmp, rivalBmp] = await Promise.all([
          toFastBitmap(img),
          toFastBitmap(rivalSurface),
        ]);
        this.trainerSheet = playerBmp;
        this.rivalTrainerSheet = rivalBmp;
        await Promise.all([
          this.preloadYumiTrainerSheet(),
          this.preloadLeeTrainerSheet(),
          this.preloadMagnusTrainerSheet(),
          this.preloadDrZeroTrainerSheet(),
          this.preloadRoute110GuardSheet(),
        ]);
        const activeCharacter = loadTrainer()?.character;
        if (activeCharacter) {
          this.getPlayerTrainerSheet(activeCharacter);
          await this.playerCharacterPromises.get(getCharacter(activeCharacter).id);
        }
      } catch {
        // Fallback silencioso
      }
    })();

    return this.trainerLoadPromise;
  }

  public async preloadYumiTrainerSheet(): Promise<void> {
    if (this.yumiTrainerSheet) return;
    try {
      const yumiImg = await loadDecodedImage('/assets/characters/yumi-gym-leader.jpg', false);
      const halfX = Math.floor(yumiImg.naturalWidth * 0.5);
      const cropW = yumiImg.naturalWidth - halfX;
      const cropH = yumiImg.naturalHeight;
      if (cropW <= 0 || cropH <= 0) return;

      const [work, wctx] = createOffscreenSurface(cropW, cropH, true);
      wctx.drawImage(yumiImg, halfX, 0, cropW, cropH, 0, 0, cropW, cropH);
      const imgData = wctx.getImageData(0, 0, cropW, cropH);
      const d = imgData.data;
      const visited = new Uint8Array(cropW * cropH);
      const isBackdrop = (idx: number) => {
        const p = idx * 4;
        const r = d[p], g = d[p + 1], b = d[p + 2];
        return r > 185 && g > 185 && b > 185 && Math.max(r, g, b) - Math.min(r, g, b) < 28;
      };
      const queue = new Int32Array(cropW * cropH);
      let head = 0, tail = 0;
      const enqueue = (x: number, y: number) => {
        const idx = y * cropW + x;
        if (visited[idx] || !isBackdrop(idx)) return;
        visited[idx] = 1;
        queue[tail++] = idx;
      };
      for (let x = 0; x < cropW; x++) { enqueue(x, 0); enqueue(x, cropH - 1); }
      for (let y = 0; y < cropH; y++) { enqueue(0, y); enqueue(cropW - 1, y); }
      while (head < tail) {
        const idx = queue[head++];
        d[idx * 4 + 3] = 0;
        const x = idx % cropW;
        const y = (idx / cropW) | 0;
        if (x > 0) enqueue(x - 1, y);
        if (x + 1 < cropW) enqueue(x + 1, y);
        if (y > 0) enqueue(x, y - 1);
        if (y + 1 < cropH) enqueue(x, y + 1);
      }
      wctx.putImageData(imgData, 0, 0);

      let minX = cropW, minY = cropH, maxX = -1, maxY = -1;
      for (let y = 0; y < cropH; y++) {
        for (let x = 0; x < cropW; x++) {
          if (d[(y * cropW + x) * 4 + 3] > 20) {
            if (x < minX) minX = x;
            if (y < minY) minY = y;
            if (x > maxX) maxX = x;
            if (y > maxY) maxY = y;
          }
        }
      }
      if (maxX < minX || maxY < minY) return;
      const trimW = maxX - minX + 1;
      const trimH = maxY - minY + 1;
      const [trimmed, tctx] = createOffscreenSurface(trimW, trimH, true);
      tctx.drawImage(work, minX, minY, trimW, trimH, 0, 0, trimW, trimH);
      this.yumiTrainerSheet = await toFastBitmap(trimmed);
    } catch {
      // Fallback silencioso
    }
  }

  public getYumiTrainerSheet(): DrawableImage | null {
    if (!this.yumiTrainerSheet && !this.trainerLoadPromise) {
      void this.preloadYumiTrainerSheet();
    }
    return this.yumiTrainerSheet;
  }

  public async preloadLeeTrainerSheet(): Promise<void> {
    if (this.leeTrainerSheet) return;
    try {
      const leeImg = await loadDecodedImage('/assets/characters/lee-gym-leader.png', false);
      const totalW = leeImg.naturalWidth;
      const cropH = leeImg.naturalHeight;
      if (totalW <= 0 || cropH <= 0) return;

      // O spritesheet tem 3 sprites lado a lado (frente, perfil direito, costas) com espaçamento irregular.
      // Detecta as ilhas horizontais não-transparentes por coluna e recorta APENAS o sprite do meio (índice 1).
      const [probe, pctx] = createOffscreenSurface(totalW, cropH, true);
      pctx.drawImage(leeImg, 0, 0, totalW, cropH);
      const probeData = pctx.getImageData(0, 0, totalW, cropH).data;
      const colHasPixel = new Uint8Array(totalW);
      for (let x = 0; x < totalW; x++) {
        for (let y = 0; y < cropH; y++) {
          if (probeData[(y * totalW + x) * 4 + 3] > 20) {
            colHasPixel[x] = 1;
            break;
          }
        }
      }
      const islands: Array<{ startX: number; endX: number }> = [];
      let inIsland = false;
      let startX = 0;
      for (let x = 0; x < totalW; x++) {
        if (colHasPixel[x] && !inIsland) {
          inIsland = true;
          startX = x;
        } else if (!colHasPixel[x] && inIsland) {
          inIsland = false;
          if (x - 1 - startX >= 4) {
            islands.push({ startX, endX: x - 1 });
          }
        }
      }
      if (inIsland && totalW - 1 - startX >= 4) {
        islands.push({ startX, endX: totalW - 1 });
      }

      const targetIsland = islands.length >= 2 ? islands[1] : islands[0];
      if (!targetIsland) return;
      const srcX = targetIsland.startX;
      const cropW = targetIsland.endX - targetIsland.startX + 1;
      if (cropW <= 0) return;

      const [work, wctx] = createOffscreenSurface(cropW, cropH, true);
      wctx.drawImage(probe, srcX, 0, cropW, cropH, 0, 0, cropW, cropH);
      const imgData = wctx.getImageData(0, 0, cropW, cropH);
      const d = imgData.data;

      let minX = cropW, minY = cropH, maxX = -1, maxY = -1;
      for (let y = 0; y < cropH; y++) {
        for (let x = 0; x < cropW; x++) {
          if (d[(y * cropW + x) * 4 + 3] > 20) {
            if (x < minX) minX = x;
            if (y < minY) minY = y;
            if (x > maxX) maxX = x;
            if (y > maxY) maxY = y;
          }
        }
      }
      if (maxX < minX || maxY < minY) return;
      const trimW = maxX - minX + 1;
      const trimH = maxY - minY + 1;
      const [trimmed, tctx] = createOffscreenSurface(trimW, trimH, true);
      tctx.drawImage(work, minX, minY, trimW, trimH, 0, 0, trimW, trimH);
      this.leeTrainerSheet = await toFastBitmap(trimmed);
    } catch {
      // Fallback silencioso
    }
  }

  public getLeeTrainerSheet(): DrawableImage | null {
    if (!this.leeTrainerSheet && !this.trainerLoadPromise) {
      void this.preloadLeeTrainerSheet();
    }
    return this.leeTrainerSheet;
  }

  public async preloadMagnusTrainerSheet(): Promise<void> {
    if (this.magnusTrainerSheet) return;
    try {
      const magnusImg = await loadDecodedImage('/assets/characters/magnus-gym-leader.png', false);
      const w = magnusImg.naturalWidth;
      const h = magnusImg.naturalHeight;
      if (w <= 0 || h <= 0) return;

      // Célula do meio à esquerda (linha 1, coluna 0) olha para a esquerda, de frente para a arena.
      const cellX = 0;
      const cellY = Math.floor(h / 3);
      const cellW = Math.floor(w / 2);
      const cellH = Math.floor(h * 0.28);
      if (cellW <= 0 || cellH <= 0) return;

      const [work, wctx] = createOffscreenSurface(cellW, cellH, true);
      wctx.drawImage(magnusImg, cellX, cellY, cellW, cellH, 0, 0, cellW, cellH);
      const d = wctx.getImageData(0, 0, cellW, cellH).data;

      let minX = cellW, minY = cellH, maxX = -1, maxY = -1;
      for (let y = 0; y < cellH; y++) {
        for (let x = 0; x < cellW; x++) {
          if (d[(y * cellW + x) * 4 + 3] > 20) {
            if (x < minX) minX = x;
            if (y < minY) minY = y;
            if (x > maxX) maxX = x;
            if (y > maxY) maxY = y;
          }
        }
      }
      if (maxX < minX || maxY < minY) return;
      const trimW = maxX - minX + 1;
      const trimH = maxY - minY + 1;
      const [trimmed, tctx] = createOffscreenSurface(trimW, trimH, true);
      tctx.drawImage(work, minX, minY, trimW, trimH, 0, 0, trimW, trimH);
      this.magnusTrainerSheet = await toFastBitmap(trimmed);
    } catch {
      // Fallback silencioso
    }
  }

  public getMagnusTrainerSheet(): DrawableImage | null {
    if (!this.magnusTrainerSheet && !this.trainerLoadPromise) {
      void this.preloadMagnusTrainerSheet();
    }
    return this.magnusTrainerSheet;
  }

  public async preloadDrZeroTrainerSheet(): Promise<void> {
    if (this.drZeroTrainerSheet) return;
    try {
      this.drZeroTrainerSheet = await loadDecodedImage('/assets/characters/dr-zero-battle.png', false);
    } catch { /* usa o retrato padrão se a imagem não carregar */ }
  }

  public getDrZeroTrainerSheet(): DrawableImage | null {
    return this.drZeroTrainerSheet;
  }

  private async preloadRoute110GuardSheet(): Promise<void> {
    try {
      this.route110GuardSheet = await loadDecodedImage('/assets/characters/route110-guard.png', false);
    } catch { /* usa o sprite padrão */ }
  }

  public getRoute110GuardSheet(): DrawableImage | null {
    return this.route110GuardSheet;
  }

  public getPlayerTrainerSheet(characterId?: string): DrawableImage | null {
    const resolvedId = getCharacter(characterId ?? loadTrainer()?.character ?? 'brendan').id;
    const cached = this.playerCharacterSheets.get(resolvedId);
    if (cached) return cached;

    if (!this.playerCharacterPromises.has(resolvedId)) {
      const charDef = getCharacter(resolvedId);
      const promise = (async () => {
        try {
          const img = await loadDecodedImage(charDef.walkFile, false);
          const w = img.naturalWidth;
          const h = img.naturalHeight;
          if (w <= 0 || h <= 0) return;

          const [work, wctx] = createOffscreenSurface(w, h, true);
          wctx.drawImage(img, 0, 0, w, h);
          const imgData = wctx.getImageData(0, 0, w, h);
          const d = imgData.data;

          // Se o pixel do canto superior esquerdo for opaco, remove a cor de fundo sólida via flood-fill pelas bordas
          const a0 = d[3];
          if (a0 > 200) {
            const r0 = d[0], g0 = d[1], b0 = d[2];
            const visited = new Uint8Array(w * h);
            const queue = new Int32Array(w * h);
            let head = 0, tail = 0;
            const isBg = (idx: number) => {
              const p = idx * 4;
              return d[p + 3] > 20 &&
                Math.abs(d[p] - r0) <= 14 &&
                Math.abs(d[p + 1] - g0) <= 14 &&
                Math.abs(d[p + 2] - b0) <= 14;
            };
            const enqueue = (x: number, y: number) => {
              const idx = y * w + x;
              if (visited[idx] || !isBg(idx)) return;
              visited[idx] = 1;
              queue[tail++] = idx;
            };
            for (let x = 0; x < w; x++) { enqueue(x, 0); enqueue(x, h - 1); }
            for (let y = 0; y < h; y++) { enqueue(0, y); enqueue(w - 1, y); }
            while (head < tail) {
              const idx = queue[head++];
              d[idx * 4 + 3] = 0;
              const x = idx % w;
              const y = (idx / w) | 0;
              if (x > 0) enqueue(x - 1, y);
              if (x + 1 < w) enqueue(x + 1, y);
              if (y > 0) enqueue(x, y - 1);
              if (y + 1 < h) enqueue(x, y + 1);
            }
            wctx.putImageData(imgData, 0, 0);
          }

          const bmp = await toFastBitmap(work);
          this.playerCharacterSheets.set(resolvedId, bmp);
        } catch {
          // Fallback silencioso para Brendan
        }
      })();
      this.playerCharacterPromises.set(resolvedId, promise);
    }

    if (!this.trainerSheet && !this.trainerLoadPromise) {
      void this.preloadTrainerSheets();
    }
    return this.trainerSheet;
  }

  public getRivalTrainerSheet(): DrawableImage | null {
    if (!this.rivalTrainerSheet && !this.trainerLoadPromise) {
      void this.preloadTrainerSheets();
    }
    return this.rivalTrainerSheet ?? this.trainerSheet;
  }

  private createRivalRecolor(img: HTMLImageElement): OffscreenSurface {
    const [c, ctx] = createOffscreenSurface(img.naturalWidth, img.naturalHeight, true);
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
   * Retorna (e armazena em cache) um atlas inteiro tingido na cor do tipo para o rastro de Dash.
   */
  public getTintedAtlas(sheet: DrawableImage, color: string): OffscreenSurface {
    let byColor = this.tintedAtlasCache.get(sheet);
    if (!byColor) {
      byColor = new Map<string, OffscreenSurface>();
      this.tintedAtlasCache.set(sheet, byColor);
    }
    let tinted = byColor.get(color);
    if (!tinted) {
      const w = 'naturalWidth' in sheet ? sheet.naturalWidth : sheet.width;
      const h = 'naturalHeight' in sheet ? sheet.naturalHeight : sheet.height;
      tinted = createTintedAtlas(sheet, w, h, color);
      byColor.set(color, tinted);
    }
    return tinted;
  }

  public hasReadyPokemon(pokedexNumber: number): boolean {
    const pack = this.directionalCache.get(pokedexNumber);
    if (!pack || pack.status === 'loading') return false;
    if (pack.status === 'ready') return true;
    const anim = this.animatedPokemonCache.get(pokedexNumber);
    if (anim && anim.status === 'ready') return true;
    if (anim && anim.status === 'loading') return false;
    const frontUrl = this.getCleanPixelSpriteUrl(pokedexNumber, false, '');
    const stat = frontUrl ? this.staticSpriteCache.get(frontUrl) : undefined;
    return Boolean(stat && stat.status !== 'loading');
  }

  /**
   * Pré-aquece os atlases tingidos (cor do Dash + flash vermelho de Pokébola + cores extras de golpes)
   * em qualquer folha pronta (direcional ou fallback), evitando criação de OffscreenCanvas em combate.
   */
  public prewarmTints(pokedexNumber: number, colors: string[]): void {
    const sheets: DrawableImage[] = [];
    const pack = this.directionalCache.get(pokedexNumber);
    if (pack?.status === 'ready') {
      const walkSheet = pack.clips.walk?.sheet ?? pack.clips.idle?.sheet;
      if (walkSheet) sheets.push(walkSheet);
      if (pack.clips.idle?.sheet && pack.clips.idle.sheet !== walkSheet) sheets.push(pack.clips.idle.sheet);
      if (pack.clips.attack?.sheet && pack.clips.attack.sheet !== walkSheet) sheets.push(pack.clips.attack.sheet);
    } else {
      const anim = this.animatedPokemonCache.get(pokedexNumber);
      if (anim?.status === 'ready' && anim.sheet) sheets.push(anim.sheet);
    }

    for (const sheet of sheets) {
      this.getTintedAtlas(sheet, '#ef4444');
      for (const color of colors) {
        if (color) this.getTintedAtlas(sheet, color);
      }
    }
  }

  /**
   * Pré-carrega e decodifica o pacote Top-Down 3/4 de um Pokémon antes de iniciar a luta.
   * Caso não haja pacote direcional, pré-carrega os fallbacks animado/estático.
   * Também pré-aquece a silhueta tingida de Dash e flash de Pokébola para eliminar travamento no primeiro Dash!
   */
  public async preloadPokemonAsync(
    pokedexNumber: number,
    dashTintColor?: string,
    fallbackUrl?: string
  ): Promise<void> {
    if (pokedexNumber <= 0) return;

    this.getDirectionalPokemon(pokedexNumber);
    const pending = this.directionalPromises.get(pokedexNumber);
    if (pending) {
      await pending;
    }

    const pack = this.directionalCache.get(pokedexNumber);
    if (pack?.status === 'missing') {
      this.getAnimatedPokemon(pokedexNumber);
      const animPending = this.animatedPokemonPromises.get(pokedexNumber);
      if (animPending) await animPending;

      const anim = this.animatedPokemonCache.get(pokedexNumber);
      if (!anim || anim.status === 'missing') {
        const cleanFront = this.getCleanPixelSpriteUrl(pokedexNumber, false, fallbackUrl ?? '');
        const cleanBack = this.getCleanPixelSpriteUrl(pokedexNumber, true, fallbackUrl ?? '');
        const promises: Promise<void>[] = [];
        for (const url of [cleanFront, cleanBack]) {
          if (!url) continue;
          this.getTrimmedStaticSprite(url);
          const p = this.staticSpritePromises.get(url);
          if (p) promises.push(p);
        }
        if (promises.length > 0) await Promise.all(promises);
      }
    }

    this.prewarmTints(pokedexNumber, dashTintColor ? [dashTintColor] : []);
  }

  /**
   * Carrega o banco de reserva da equipe em segundo plano de forma escalonada (1 por vez),
   * evitando picos de CPU durante a batalha.
   */
  public preloadBenchBackground(
    entries: Array<{ pokedexNumber: number; dashTintColor?: string }>
  ): void {
    const queue = entries.filter((e) => e.pokedexNumber > 0 && !this.hasReadyPokemon(e.pokedexNumber));
    if (queue.length === 0) return;

    const step = async (idx: number): Promise<void> => {
      if (idx >= queue.length) return;
      const item = queue[idx];
      await this.preloadPokemonAsync(item.pokedexNumber, item.dashTintColor);
      window.setTimeout(() => void step(idx + 1), 60);
    };

    window.setTimeout(() => void step(0), 120);
  }

  public async preloadDirectionalForm(pokedexNumber: number, formId: number): Promise<void> {
    const key = `${String(pokedexNumber).padStart(4, '0')}/${String(formId).padStart(4, '0')}`;
    this.getDirectionalPokemon(pokedexNumber, formId);
    const pending = this.directionalPromises.get(key);
    if (pending) await pending;
  }

  public getDirectionalPokemon(pokedexNumber: number, formId?: number): DirectionalPokemonPack {
    const key = formId === undefined
      ? pokedexNumber
      : `${String(pokedexNumber).padStart(4, '0')}/${String(formId).padStart(4, '0')}`;
    let pack = this.directionalCache.get(key);
    if (pack) return pack;

    pack = {
      status: 'loading',
      refContentHeight: 24,
      drawScale: 2.0,
      clips: {},
    };
    this.directionalCache.set(key, pack);

    if (pokedexNumber <= 0 || pokedexNumber > 1025) {
      pack.status = 'missing';
      return pack;
    }

    const padded = String(pokedexNumber).padStart(4, '0');
    const baseUrl = `${PMD_SPRITE_BASE}/${padded}${formId === undefined ? '' : `/${String(formId).padStart(4, '0')}`}`;

    const promise = this.loadDirectionalPackAsync(pack, baseUrl).finally(() => {
      this.directionalPromises.delete(key);
    });
    this.directionalPromises.set(key, promise);
    return pack;
  }

  private async loadDirectionalPackAsync(
    pack: DirectionalPokemonPack,
    baseUrl: string
  ): Promise<void> {
    try {
      const res = await fetch(`${baseUrl}/AnimData.xml`);
      if (!res.ok) {
        pack.status = 'missing';
        return;
      }
      const xmlText = await res.text();
      const entries = parseAnimDataXml(xmlText);

      const walkEntry = resolveAnimEntry(entries, ['Walk', 'Idle', 'Hop']);
      const idleEntry = resolveAnimEntry(entries, ['Idle', 'Walk']);
      const attackEntry = resolveAnimEntry(entries, [
        'Attack',
        'Strike',
        'Shoot',
        'Swing',
        'Charge',
        'LeapForth',
        'QuickStrike',
        'Twirl',
        'Walk',
      ]);
      const hurtEntry = resolveAnimEntry(entries, ['Hurt', 'Flinch', 'Idle', 'Walk']);

      if (!walkEntry && !idleEntry) {
        pack.status = 'missing';
        return;
      }

      const uniqueNames = new Map<string, ParsedAnimEntry>();
      for (const e of [walkEntry, idleEntry, attackEntry, hurtEntry]) {
        if (e && !uniqueNames.has(e.name)) {
          uniqueNames.set(e.name, e);
        }
      }

      const loadedClips = new Map<string, { clip: DirectionalClip; medianHeight: number }>();
      await Promise.all(
        Array.from(uniqueNames.entries()).map(async ([name, entry]) => {
          try {
            const img = await loadDecodedImage(`${baseUrl}/${name}-Anim.png`, true);
            loadedClips.set(name, await buildDirectionalClipFromAtlas(img, entry));
          } catch {
            // Ignora animações secundárias ausentes
          }
        })
      );

      const walkLoaded = walkEntry ? loadedClips.get(walkEntry.name) : undefined;
      const idleLoaded = idleEntry ? loadedClips.get(idleEntry.name) : undefined;
      const attackLoaded = attackEntry ? loadedClips.get(attackEntry.name) : undefined;
      const hurtLoaded = hurtEntry ? loadedClips.get(hurtEntry.name) : undefined;

      const primary = walkLoaded ?? idleLoaded;
      if (!primary) {
        pack.status = 'missing';
        return;
      }

      pack.clips.walk = walkLoaded?.clip ?? primary.clip;
      pack.clips.idle = idleLoaded?.clip ?? walkLoaded?.clip ?? primary.clip;
      pack.clips.attack = attackLoaded?.clip ?? walkLoaded?.clip ?? primary.clip;
      pack.clips.hurt = hurtLoaded?.clip ?? idleLoaded?.clip ?? primary.clip;

      const refH = Math.max(14, primary.medianHeight);
      pack.refContentHeight = refH;
      const idealTargetH = refH >= 34 ? 58 : refH >= 26 ? 50 : 44;
      pack.drawScale = Math.max(1.5, Math.min(2.45, idealTargetH / refH));
      pack.status = 'ready';
    } catch {
      pack.status = 'missing';
    }
  }

  /**
   * Fallback 1: Spritesheet animado local (/assets/pokemon/animated/{id}.png, 96x96) em atlas único.
   */
  public getAnimatedPokemon(pokedexNumber: number): SpriteAsset {
    let asset = this.animatedPokemonCache.get(pokedexNumber);
    if (asset) return asset;

    asset = { status: 'loading', sheet: null, flashSheet: null, frames: [], aspectRatio: 1 };
    this.animatedPokemonCache.set(pokedexNumber, asset);

    const promise = (async () => {
      try {
        const img = await loadDecodedImage(`/assets/pokemon/animated/${pokedexNumber}.png`, false);
        const imgW = img.naturalWidth;
        const imgH = img.naturalHeight;
        if (imgW < 96 || imgH < 96) {
          asset!.status = 'missing';
          return;
        }
        const count = Math.max(1, Math.floor(imgW / 96));
        const [scratch, scratchCtx] = createOffscreenSurface(imgW, imgH, true);
        scratchCtx.drawImage(img, 0, 0);
        const data = scratchCtx.getImageData(0, 0, imgW, imgH).data;

        const frames: AtlasFrameRect[] = [];
        for (let i = 0; i < count; i++) {
          const cx = i * 96;
          const { minX, minY, maxX, maxY } = scanCellBounds(data, imgW, cx, 0, 96, 96);
          if (maxX >= minX && maxY >= minY) {
            const cw = maxX - minX + 1;
            const ch = maxY - minY + 1;
            frames.push({
              sx: cx + minX,
              sy: minY,
              sw: cw,
              sh: ch,
              width: cw,
              height: ch,
              anchorOffsetX: 0,
              anchorLiftY: 0,
            });
          } else {
            frames.push({ sx: cx, sy: 0, sw: 96, sh: 96, width: 96, height: 96, anchorOffsetX: 0, anchorLiftY: 0 });
          }
        }

        const flashSurface = createTintedAtlas(scratch, imgW, imgH, '#ffffff');
        const [sheetBmp, flashBmp] = await Promise.all([toFastBitmap(img), toFastBitmap(flashSurface)]);

        asset!.sheet = sheetBmp;
        asset!.flashSheet = flashBmp;
        asset!.frames = frames;
        asset!.aspectRatio = frames[0].width / Math.max(1, frames[0].height);
        asset!.status = 'ready';
      } catch {
        asset!.status = 'missing';
      } finally {
        this.animatedPokemonPromises.delete(pokedexNumber);
      }
    })();

    this.animatedPokemonPromises.set(pokedexNumber, promise);
    return asset;
  }

  /**
   * Fallback 2: Sprite estático Emerald/FireRed em atlas único.
   */
  public getTrimmedStaticSprite(url: string): SpriteAsset {
    let asset = this.staticSpriteCache.get(url);
    if (asset) return asset;

    asset = { status: 'loading', sheet: null, flashSheet: null, frames: [], aspectRatio: 1 };
    this.staticSpriteCache.set(url, asset);

    const promise = (async () => {
      try {
        let img: HTMLImageElement;
        try {
          img = await loadDecodedImage(url, true);
        } catch {
          img = await loadDecodedImage(url, false);
        }
        const imgW = img.naturalWidth;
        const imgH = img.naturalHeight;
        const [scratch, scratchCtx] = createOffscreenSurface(imgW, imgH, true);
        scratchCtx.drawImage(img, 0, 0);

        let frame: AtlasFrameRect = {
          sx: 0,
          sy: 0,
          sw: imgW,
          sh: imgH,
          width: imgW,
          height: imgH,
          anchorOffsetX: 0,
          anchorLiftY: 0,
        };

        try {
          const data = scratchCtx.getImageData(0, 0, imgW, imgH).data;
          const { minX, minY, maxX, maxY } = scanCellBounds(data, imgW, 0, 0, imgW, imgH);
          if (maxX >= minX && maxY >= minY) {
            const cw = maxX - minX + 1;
            const ch = maxY - minY + 1;
            frame = {
              sx: minX,
              sy: minY,
              sw: cw,
              sh: ch,
              width: cw,
              height: ch,
              anchorOffsetX: 0,
              anchorLiftY: 0,
            };
          }
        } catch {
          // CORS sem permissão de leitura
        }

        const flashSurface = createTintedAtlas(scratch, imgW, imgH, '#ffffff');
        const [sheetBmp, flashBmp] = await Promise.all([toFastBitmap(img), toFastBitmap(flashSurface)]);

        asset!.sheet = sheetBmp;
        asset!.flashSheet = flashBmp;
        asset!.frames = [frame];
        asset!.aspectRatio = frame.width / Math.max(1, frame.height);
        asset!.status = 'ready';
      } catch {
        asset!.status = 'missing';
      } finally {
        this.staticSpritePromises.delete(url);
      }
    })();

    this.staticSpritePromises.set(url, promise);
    return asset;
  }

  public getCleanPixelSpriteUrl(pokedexNumber: number, back: boolean, fallbackUrl: string): string {
    // Padrão FireRed/LeafGreen (Gen 1) + Emerald (Gen 2–3) com nitidez 64x64
    if (pokedexNumber > 0 && pokedexNumber <= 151) {
      return back
        ? `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/versions/generation-iii/firered-leafgreen/back/${pokedexNumber}.png`
        : `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/versions/generation-iii/firered-leafgreen/${pokedexNumber}.png`;
    }
    if (pokedexNumber > 151 && pokedexNumber <= 386) {
      return back
        ? `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/versions/generation-iii/emerald/back/${pokedexNumber}.png`
        : `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/versions/generation-iii/emerald/${pokedexNumber}.png`;
    }
    if (pokedexNumber > 386 && pokedexNumber <= 649) {
      return back
        ? `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/versions/generation-v/black-white/back/${pokedexNumber}.png`
        : `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/versions/generation-v/black-white/${pokedexNumber}.png`;
    }
    return fallbackUrl;
  }
}

/** Singleton global de módulo para manter todos os sprites e bitmaps decodificados entre batalhas */
export const sharedPixelAssets = new PixelArtAssets();
