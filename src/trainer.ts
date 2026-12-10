import type Phaser from 'phaser';

/* Fichas usam spritesheets reais em public/assets/characters. */
export type CharacterDef = {
  id: string;
  name: string;
  tagline: string;
  gender: 'M' | 'F';
  walkFile: string;
  runFile: string;
  frames: { down: number[]; up: number[]; side: number[] };
  /** Grid for the supplied overworld sheets; rows correspond to facing directions. */
  sheet?: { columns: number; rows: number; downRow: number; sideRow: number; upRow: number };
};

const BRENDAN_FRAMES = { down: [0, 3, 4], up: [1, 5, 6], side: [2, 7, 8] };
// As folhas 3x3 de Hoenn seguem a ordem do Brendan: parados (frente,
// costas, lado) e depois os dois passos de cada direção. Manter essa
// ordem evita que a animação troque a orientação do personagem ao andar.
const NPC_FRAMES = BRENDAN_FRAMES;

export const CHARACTERS: CharacterDef[] = [
  { id: 'brendan', name: 'Brendan', tagline: 'Treinador de Hoenn', gender: 'M', walkFile: '/assets/brendan-walking-alpha.png', runFile: '/assets/brendan-running-alpha.png', frames: BRENDAN_FRAMES },
  { id: 'may', name: 'May', tagline: 'Treinadora de Hoenn', gender: 'F', walkFile: '/assets/characters/may-walking.png', runFile: '/assets/characters/may-running.png', frames: NPC_FRAMES },
  { id: 'youngster', name: 'Jovem', tagline: 'Treinador de Hoenn', gender: 'M', walkFile: '/assets/characters/youngster.png', runFile: '/assets/characters/youngster.png', frames: NPC_FRAMES },
  { id: 'lass', name: 'Moça', tagline: 'Treinadora de Hoenn', gender: 'F', walkFile: '/assets/characters/lass.png', runFile: '/assets/characters/lass.png', frames: NPC_FRAMES },
  { id: 'npc-male-01', name: 'Treinador', tagline: 'Aventureiro de Hoenn', gender: 'M', walkFile: '/assets/characters/trainer-select/npc-male-01.png', runFile: '/assets/characters/trainer-select/npc-male-01.png', frames: { down: [0, 1, 2], side: [4, 5, 6], up: [12, 13, 14] }, sheet: { columns: 4, rows: 4, downRow: 0, sideRow: 1, upRow: 3 } },
  { id: 'npc-female-01', name: 'Treinadora', tagline: 'Aventureira de Hoenn', gender: 'F', walkFile: '/assets/characters/trainer-select/npc-female-01.png', runFile: '/assets/characters/trainer-select/npc-female-01.png', frames: { down: [0, 1, 2], side: [4, 5, 6], up: [12, 13, 14] }, sheet: { columns: 4, rows: 4, downRow: 0, sideRow: 1, upRow: 3 } },
  { id: 'npc-male-02', name: 'Aventureiro', tagline: 'Treinador de Hoenn', gender: 'M', walkFile: '/assets/characters/trainer-select/npc-male-02.png', runFile: '/assets/characters/trainer-select/npc-male-02.png', frames: { down: [0, 1, 2], side: [3, 4, 5], up: [9, 10, 11] }, sheet: { columns: 3, rows: 4, downRow: 0, sideRow: 1, upRow: 3 } },
  { id: 'npc-female-02', name: 'Moça', tagline: 'Treinadora de Hoenn', gender: 'F', walkFile: '/assets/characters/trainer-select/npc-female-02.png', runFile: '/assets/characters/trainer-select/npc-female-02.png', frames: { down: [0, 1, 2], side: [4, 5, 6], up: [12, 13, 14] }, sheet: { columns: 4, rows: 4, downRow: 0, sideRow: 1, upRow: 3 } },
  { id: 'npc-male-03', name: 'Jovem', tagline: 'Treinador de Hoenn', gender: 'M', walkFile: '/assets/characters/trainer-select/npc-male-03.png', runFile: '/assets/characters/trainer-select/npc-male-03.png', frames: { down: [0, 1, 2], side: [3, 4, 5], up: [9, 10, 11] }, sheet: { columns: 3, rows: 4, downRow: 0, sideRow: 1, upRow: 3 } },
  { id: 'npc-female-03', name: 'Treinadora', tagline: 'Aventureira de Hoenn', gender: 'F', walkFile: '/assets/characters/trainer-select/npc-female-03.png', runFile: '/assets/characters/trainer-select/npc-female-03.png', frames: { down: [0, 1, 2], side: [4, 5, 6], up: [8, 9, 10] }, sheet: { columns: 4, rows: 3, downRow: 0, sideRow: 1, upRow: 2 } },
  { id: 'npc-female-04', name: 'Aventureira', tagline: 'Treinadora de Hoenn', gender: 'F', walkFile: '/assets/characters/trainer-select/npc-female-04.png', runFile: '/assets/characters/trainer-select/npc-female-04.png', frames: { down: [0, 1, 2], side: [4, 5, 6], up: [12, 13, 14] }, sheet: { columns: 4, rows: 4, downRow: 0, sideRow: 1, upRow: 3 } },
  { id: 'npc-male-04', name: 'Treinador', tagline: 'Aventureiro de Hoenn', gender: 'M', walkFile: '/assets/characters/trainer-select/npc-male-04.png', runFile: '/assets/characters/trainer-select/npc-male-04.png', frames: { down: [0, 1, 2], side: [4, 5, 6], up: [8, 9, 10] }, sheet: { columns: 4, rows: 3, downRow: 0, sideRow: 1, upRow: 2 } },
  { id: 'npc-male-05', name: 'Aventureiro', tagline: 'Treinador de Hoenn', gender: 'M', walkFile: '/assets/characters/trainer-select/npc-male-05.png', runFile: '/assets/characters/trainer-select/npc-male-05.png', frames: { down: [0, 1, 2], side: [3, 4, 5], up: [9, 10, 11] }, sheet: { columns: 3, rows: 4, downRow: 0, sideRow: 1, upRow: 3 } },
];

export type Trainer = { name: string; character: string; gender: 'M' | 'F'; id: string };

const STORAGE_KEY = 'pokeadventure:trainer';
const NAME_FILTER = /[^\p{L}\p{N} ._-]/gu;

export function getCharacter(id: string): CharacterDef {
  const legacyIds: Record<string, string> = { rubi: 'may', safira: 'lass' };
  const resolvedId = legacyIds[id] ?? id;
  return CHARACTERS.find((character) => character.id === resolvedId) ?? CHARACTERS[0];
}

export function sanitizeName(value: string): string {
  return value.replace(NAME_FILTER, '').replace(/\s+/g, ' ').trim().slice(0, 10);
}

export function randomId(): string {
  return String(Math.floor(10000 + Math.random() * 90000));
}

const RANDOM_NAMES = ['Ash', 'Rubi', 'Safira', 'Lucas', 'Aiko', 'Nina', 'Theo', 'Luna', 'Kai', 'Maya', 'Bruno', 'Íris', 'Leo', 'Sol'];
export function randomName(): string {
  return RANDOM_NAMES[Math.floor(Math.random() * RANDOM_NAMES.length)];
}

export function loadTrainer(): Trainer | undefined {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return undefined;
    const data = JSON.parse(raw) as Partial<Trainer>;
    const name = sanitizeName(String(data.name ?? ''));
    if (!name) return undefined;
    return {
      name,
      character: getCharacter(String(data.character)).id,
      gender: data.gender === 'F' || data.gender === 'M' ? data.gender : getCharacter(String(data.character)).gender,
      id: /^\d{5}$/.test(String(data.id)) ? String(data.id) : randomId(),
    };
  } catch {
    return undefined;
  }
}

export function saveTrainer(trainer: Trainer) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(trainer)); } catch { /* armazenamento indisponível */ }
}

/** Decide quais texturas usar: as próprias do personagem ou o Brendan colorido. */
export function resolveSprites(textures: Phaser.Textures.TextureManager, character: CharacterDef) {
  const own = textures.exists(`player-${character.id}`) && textures.exists(`player-${character.id}-running`);
  return own
    ? { walk: `player-${character.id}`, run: `player-${character.id}-running`, tint: undefined as number | undefined }
    : { walk: 'player-brendan', run: 'player-brendan-running', tint: undefined as number | undefined };
}

/** Desenha o frame 0 (16x32) do spritesheet num canvas, com tint opcional. */
export function drawSprite(canvas: HTMLCanvasElement, image: CanvasImageSource, tint?: number) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  canvas.width = 16;
  canvas.height = 32;
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, 16, 32);
  ctx.drawImage(image, 0, 0, 16, 32, 0, 0, 16, 32);
  if (tint !== undefined) {
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = `#${tint.toString(16).padStart(6, '0')}`;
    ctx.fillRect(0, 0, 16, 32);
    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(image, 0, 0, 16, 32, 0, 0, 16, 32);
    ctx.globalCompositeOperation = 'source-over';
  }
}

/** Remove only lime pixels connected to the frame edge so green clothing stays intact. */
function clearConnectedLime(ctx: CanvasRenderingContext2D, width: number, height: number) {
  const pixels = ctx.getImageData(0, 0, width, height);
  const data = pixels.data;
  const visited = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  let head = 0, tail = 0;
  const isLime = (index: number) => {
    const offset = index * 4;
    const [r, g, b] = [data[offset], data[offset + 1], data[offset + 2]];
    return g > 205 && r > 85 && r < 205 && b > 45 && b < 165 && g - r > 45 && g - b > 55;
  };
  const add = (index: number) => {
    if (!visited[index] && isLime(index)) { visited[index] = 1; queue[tail++] = index; }
  };
  for (let x = 0; x < width; x++) { add(x); add((height - 1) * width + x); }
  for (let y = 0; y < height; y++) { add(y * width); add(y * width + width - 1); }
  while (head < tail) {
    const index = queue[head++];
    data[index * 4 + 3] = 0;
    const x = index % width, y = Math.floor(index / width);
    if (x > 0) add(index - 1);
    if (x + 1 < width) add(index + 1);
    if (y > 0) add(index - width);
    if (y + 1 < height) add(index + width);
  }
  ctx.putImageData(pixels, 0, 0);
}

/** Draws one forward-facing frame from the user's sprite sheet, keyed to transparency. */
export function drawCharacterPortrait(canvas: HTMLCanvasElement, image: HTMLImageElement, character: CharacterDef) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const width = 16, height = 32;
  canvas.width = width; canvas.height = height;
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, width, height);
  if (character.sheet) {
    const { columns, downRow } = character.sheet;
    const sourceWidth = image.naturalWidth / columns;
    const sourceHeight = image.naturalHeight / character.sheet.rows;
    ctx.drawImage(image, 0, downRow * sourceHeight, sourceWidth, sourceHeight, 0, 0, width, height);
    clearConnectedLime(ctx, width, height);
  } else {
    drawSprite(canvas, image);
  }
}

/** Normalize the uploaded sheets to the game's 16×32 frame size and remove their green backdrop. */
export function normalizeCharacterSheet(character: CharacterDef, image: HTMLImageElement): HTMLCanvasElement | undefined {
  const sheet = character.sheet;
  if (!sheet) return undefined;
  const width = 16, height = 32;
  const output = document.createElement('canvas');
  output.width = sheet.columns * width;
  output.height = sheet.rows * height;
  const outputContext = output.getContext('2d');
  if (!outputContext) return undefined;
  outputContext.imageSmoothingEnabled = false;
  const sourceWidth = image.naturalWidth / sheet.columns;
  const sourceHeight = image.naturalHeight / sheet.rows;
  for (let row = 0; row < sheet.rows; row++) for (let column = 0; column < sheet.columns; column++) {
    const frame = document.createElement('canvas');
    frame.width = width; frame.height = height;
    const frameContext = frame.getContext('2d');
    if (!frameContext) continue;
    frameContext.imageSmoothingEnabled = false;
    frameContext.drawImage(image, column * sourceWidth, row * sourceHeight, sourceWidth, sourceHeight, 0, 0, width, height);
    clearConnectedLime(frameContext, width, height);
    outputContext.drawImage(frame, column * width, row * height);
  }
  return output;
}

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char] as string));
}

/* ------------------------------------------------------------------ */
/*  Dados da mochila e insígnias                                       */
/* ------------------------------------------------------------------ */
export type BagItem = { name: string; qty: number; desc: string };
export type BagPocket = { name: string; icon: 'ball' | 'potion' | 'key' | 'disc'; items: BagItem[] };

export const BAG_POCKETS: BagPocket[] = [
  { name: 'POKÉ BOLAS', icon: 'ball', items: [
    { name: 'Poké Bola', qty: 5, desc: 'Uma bola comum para capturar Pokémon selvagens.' },
  ] },
  { name: 'ITENS', icon: 'potion', items: [
    { name: 'Poção', qty: 3, desc: 'Restaura 20 PS de um Pokémon.' },
    { name: 'Antídoto', qty: 1, desc: 'Cura um Pokémon envenenado.' },
  ] },
  { name: 'ITENS-CHAVE', icon: 'key', items: [
    { name: 'Tênis de Corrida', qty: 1, desc: 'Permite correr. Aperte SHIFT para ligar ou desligar.' },
    { name: 'Mapa de Hoenn', qty: 1, desc: 'Mostra por onde você já passou. Abra na aba MAPA.' },
  ] },
  { name: 'TMs E HMs', icon: 'disc', items: [] },
];

export const BADGES = ['Pedra', 'Punho', 'Dínamo', 'Calor', 'Equilíbrio', 'Pena', 'Mente', 'Chuva'];
