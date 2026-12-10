import type Phaser from 'phaser';

/* Fichas usam spritesheets reais em public/assets/characters. */
export type CharacterDef = {
  id: string;
  name: string;
  tagline: string;
  walkFile: string;
  runFile: string;
  frames: { down: number[]; up: number[]; side: number[] };
};

const BRENDAN_FRAMES = { down: [0, 3, 4], up: [1, 5, 6], side: [2, 7, 8] };
// As folhas 3x3 de Hoenn seguem a ordem do Brendan: parados (frente,
// costas, lado) e depois os dois passos de cada direção. Manter essa
// ordem evita que a animação troque a orientação do personagem ao andar.
const NPC_FRAMES = BRENDAN_FRAMES;

export const CHARACTERS: CharacterDef[] = [
  { id: 'brendan', name: 'Brendan', tagline: 'Treinador de Hoenn', walkFile: '/assets/brendan-walking-alpha.png', runFile: '/assets/brendan-running-alpha.png', frames: BRENDAN_FRAMES },
  { id: 'may', name: 'May', tagline: 'Treinadora de Hoenn', walkFile: '/assets/characters/may-walking.png', runFile: '/assets/characters/may-running.png', frames: NPC_FRAMES },
  { id: 'youngster', name: 'Jovem', tagline: 'Treinador de Hoenn', walkFile: '/assets/characters/youngster.png', runFile: '/assets/characters/youngster.png', frames: NPC_FRAMES },
  { id: 'lass', name: 'Moça', tagline: 'Treinadora de Hoenn', walkFile: '/assets/characters/lass.png', runFile: '/assets/characters/lass.png', frames: NPC_FRAMES },
];

export type Trainer = { name: string; character: string; id: string };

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
