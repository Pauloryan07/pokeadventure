export interface TrimmedFrame {
  canvas: HTMLCanvasElement;
  flashCanvas: HTMLCanvasElement;
  width: number;
  height: number;
  /** Offset do centro horizontal do frame recortado em relação ao pivô do pé */
  anchorOffsetX: number;
  /** Offset do rodapé do frame recortado em relação ao pé (positivo = acima do chão) */
  anchorLiftY: number;
}

export interface SpriteAsset {
  status: 'loading' | 'ready' | 'missing';
  frames: TrimmedFrame[];
  aspectRatio: number; // width / height
}

export interface DirectionalClip {
  /** 8 direções PMD (0=S, 1=SE, 2=E, 3=NE, 4=N, 5=NW, 6=W, 7=SW), cada uma com N frames */
  directions: TrimmedFrame[][];
  /** Duração de cada frame em segundos (convertido de ticks 60fps do AnimData.xml) */
  durations: number[];
  totalDuration: number;
  frameWidth: number;
  frameHeight: number;
}

export type DirectionalClipKey = 'idle' | 'walk' | 'attack' | 'hurt';

export interface DirectionalPokemonPack {
  status: 'loading' | 'ready' | 'missing';
  /** Altura de referência do conteúdo visível no Walk/Idle para manter escala 100% consistente */
  refContentHeight: number;
  /** Escala ideal de desenho em pixels na arena (coerente com o treinador 28x56) */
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

function makeOffscreen(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  return [c, ctx];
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
 * Converte ângulo em radianos (atan2(dy, dx), 0=Leste, +PI/2=Sul) para o índice de linha
 * das spritesheets 8-direções Top-Down 3/4 (0=S, 1=SE, 2=E, 3=NE, 4=N, 5=NW, 6=W, 7=SW).
 */
export function angleToDir8(angle: number): number {
  const raw = (Math.PI * 0.5 - angle) / (Math.PI * 0.25);
  return ((Math.round(raw) % 8) + 8) % 8;
}

/**
 * Recorta bordas transparentes de um retângulo e preserva o pivô relativo ao pé.
 */
function trimRegion(
  source: HTMLImageElement,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  sharedFootY?: number
): TrimmedFrame & { rawBottomY: number; rawContentH: number } {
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

      const centerX = minX + cw * 0.5;
      const anchorOffsetX = centerX - sw * 0.5;
      const footRef = sharedFootY !== undefined ? sharedFootY : maxY + 1;
      const anchorLiftY = footRef - (maxY + 1);

      return {
        canvas: out,
        flashCanvas: createFlashSilhouette(out, '#ffffff'),
        width: cw,
        height: ch,
        anchorOffsetX,
        anchorLiftY,
        rawBottomY: maxY + 1,
        rawContentH: ch,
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
    anchorOffsetX: 0,
    anchorLiftY: 0,
    rawBottomY: sh,
    rawContentH: sh,
  };
}

function loadCorsImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Falha ao carregar imagem: ${url}`));
    img.src = url;
  });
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

function sliceDirectionalSheet(
  img: HTMLImageElement,
  entry: ParsedAnimEntry
): { clip: DirectionalClip; medianHeight: number } {
  const fw = entry.frameWidth;
  const fh = entry.frameHeight;
  const cols = Math.max(1, Math.floor(img.naturalWidth / fw));
  const rows = Math.max(1, Math.floor(img.naturalHeight / fh));

  // Primeiro passe: encontra o footY consistente por linha e a altura real do Pokémon
  const rawGrid: Array<Array<TrimmedFrame & { rawBottomY: number; rawContentH: number }>> = [];
  const heights: number[] = [];

  for (let r = 0; r < rows; r++) {
    const rowFrames: Array<TrimmedFrame & { rawBottomY: number; rawContentH: number }> = [];
    let maxBottomInRow = 0;
    for (let c = 0; c < cols; c++) {
      const fr = trimRegion(img, c * fw, r * fh, fw, fh);
      rowFrames.push(fr);
      if (fr.rawBottomY > maxBottomInRow) maxBottomInRow = fr.rawBottomY;
      if (fr.rawContentH > 4) heights.push(fr.rawContentH);
    }
    // Reajusta anchorLiftY relativo ao pé mais baixo da linha (pés firmes no chão, pulos preservados!)
    for (const fr of rowFrames) {
      fr.anchorLiftY = maxBottomInRow - fr.rawBottomY;
    }
    rawGrid.push(rowFrames);
  }

  // Garante sempre 8 direções (se a sheet tiver apenas 1 linha, replica para as 8)
  const directions: TrimmedFrame[][] = [];
  for (let d = 0; d < 8; d++) {
    const srcRow = rows >= 8 ? rawGrid[d] : rawGrid[d % rows];
    directions.push(srcRow);
  }

  const durations: number[] = [];
  for (let c = 0; c < cols; c++) {
    durations.push(entry.durations[c] ?? entry.durations[0] ?? 0.14);
  }
  const totalDuration = durations.reduce((acc, v) => acc + v, 0) || 0.5;

  heights.sort((a, b) => a - b);
  const medianHeight = heights.length > 0 ? heights[Math.floor(heights.length * 0.65)] : fh * 0.7;

  return {
    clip: {
      directions,
      durations,
      totalDuration,
      frameWidth: fw,
      frameHeight: fh,
    },
    medianHeight,
  };
}

/**
 * Seleciona o frame exato de um DirectionalClip respeitando as durações originais do AnimData.xml.
 */
export function sampleDirectionalFrame(
  clip: DirectionalClip,
  dirIndex: number,
  timeSeconds: number,
  speedMultiplier = 1,
  loop = true
): { frame: TrimmedFrame; frameIdx: number } {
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
  private trainerSheet: HTMLImageElement | null = null;
  private rivalTrainerSheet: HTMLCanvasElement | null = null;
  private directionalCache = new Map<number, DirectionalPokemonPack>();
  private animatedPokemonCache = new Map<number, SpriteAsset>();
  private staticSpriteCache = new Map<string, SpriteAsset>();
  private tintedSilhouetteCache = new WeakMap<HTMLCanvasElement, Map<string, HTMLCanvasElement>>();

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
   * Retorna (e armazena em cache) uma silhueta colorida na cor do tipo para rastro de Dash.
   */
  public getTintedSilhouette(src: HTMLCanvasElement, color: string): HTMLCanvasElement {
    let byColor = this.tintedSilhouetteCache.get(src);
    if (!byColor) {
      byColor = new Map<string, HTMLCanvasElement>();
      this.tintedSilhouetteCache.set(src, byColor);
    }
    let tinted = byColor.get(color);
    if (!tinted) {
      tinted = createFlashSilhouette(src, color);
      byColor.set(color, tinted);
    }
    return tinted;
  }

  /**
   * Pré-carrega o pacote Top-Down 3/4 (8 direções + Idle/Walk/Attack/Hurt) para um Pokémon.
   */
  public preloadPokemon(pokedexNumber: number): void {
    if (pokedexNumber > 0) {
      this.getDirectionalPokemon(pokedexNumber);
    }
  }

  /**
   * Carrega spritesheets Top-Down 3/4 lateralizados em 8 direções (estilo GBA/DS 16-bit/32-bit
   * compatível com FireRed/Emerald e com a câmera da arena e o sprite do treinador).
   */
  public getDirectionalPokemon(pokedexNumber: number): DirectionalPokemonPack {
    let pack = this.directionalCache.get(pokedexNumber);
    if (pack) return pack;

    pack = {
      status: 'loading',
      refContentHeight: 24,
      drawScale: 2.0,
      clips: {},
    };
    this.directionalCache.set(pokedexNumber, pack);

    if (pokedexNumber <= 0 || pokedexNumber > 1025) {
      pack.status = 'missing';
      return pack;
    }

    const padded = String(pokedexNumber).padStart(4, '0');
    const baseUrl = `${PMD_SPRITE_BASE}/${padded}`;

    void this.loadDirectionalPackAsync(pack, baseUrl);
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

      // Evita baixar a mesma sheet duas vezes quando Idle/Attack/Hurt compartilham CopyOf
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
            const img = await loadCorsImage(`${baseUrl}/${name}-Anim.png`);
            loadedClips.set(name, sliceDirectionalSheet(img, entry));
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

      // Calcula escala nítida e proporcional ao treinador (28x56) preservando leitura em 16-bit/32-bit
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
   * Fallback 1: Carrega spritesheet animado local (/assets/pokemon/animated/{id}.png, 96x96).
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
   * Fallback 2: Carrega sprite pixel art estático FireRed/Emerald com auto-trim.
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
      const fallbackImg = new Image();
      fallbackImg.onload = () => {
        const [c, ctx] = makeOffscreen(fallbackImg.naturalWidth, fallbackImg.naturalHeight);
        ctx.drawImage(fallbackImg, 0, 0);
        asset!.frames = [
          {
            canvas: c,
            flashCanvas: createFlashSilhouette(c, '#ffffff'),
            width: c.width,
            height: c.height,
            anchorOffsetX: 0,
            anchorLiftY: 0,
          },
        ];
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
   * Fallback estático em estilo Pokémon Emerald/FireRed (Gen III) quando offline/sem PMD.
   */
  public getCleanPixelSpriteUrl(pokedexNumber: number, back: boolean, fallbackUrl: string): string {
    if (pokedexNumber > 0 && pokedexNumber <= 386) {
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
