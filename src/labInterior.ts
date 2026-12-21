import Phaser from 'phaser';

export const LAB_GRID = { width: 12, height: 11 };
export const LAB_CARLOS_POS = { x: 5, y: 3 };
export const SLATEPORT_LAB_CHIEF_POS = { x: 5, y: 4 };
export const SLATEPORT_LAB_SCIENTIST_POSITIONS = [
  { x: 3, y: 4 },
  { x: 8, y: 4 },
  { x: 5, y: 7 },
] as const;
export const LAB_TABLE_TILES = { xMin: 7, xMax: 9, y: 3 };
export const LAB_EXIT_TILES = { xMin: 5, xMax: 6, y: 10 };

export type LabLayout = 'starter' | 'slateport';
export type LabInteractionTarget = 'EXIT' | 'CARLOS' | 'CHIEF' | 'SCIENTIST' | 'TABLE' | 'MACHINE' | 'PC' | 'BOOKSHELF' | 'NONE';

/**
 * Sprite pixel-art 16×34 (perspectiva top-down 3/4 estilo FireRed/Emerald) do cientista
 * Carlos Henrique: pardo, alto, usando óculos e jaleco branco de laboratório.
 */
const CARLOS_SPRITE_ROWS = [
  '.....kkkkkk.....',
  '....khhhhhhk....',
  '...khhddddhhk...',
  '...khddddddhk...',
  '...kdbbbbbddk...',
  '..kdbppbbppddk..',
  '..kkkgwkkwgkkk..',
  '..kkgcckkccgkk..',
  '..kdbppbbppddk..',
  '...kbppmmppbk...',
  '...kbbmmmmbbk...',
  '....kkbbbbkk....',
  '...kwwkttkwkk...',
  '..kwwwktykwwwk..',
  '..kwwwkttkwwwk..',
  '.kwwwwktykwwwwk.',
  '.kwwlwkttkwlwwk.',
  '.kwwlwkttkwlwwk.',
  '.kwwlwkcckwlwwk.',
  '.kwwlwkwwkwlwwk.',
  '.kbwlwkwwkwlwbk.',
  '.kbbwwkwwkwwbbk.',
  '..kkwwkwwkwwkk..',
  '..kwwwkwwkwwwk..',
  '..kwwwkwwkwwwk..',
  '..kwwlwkklwwwk..',
  '..kwwllkkllwwk..',
  '...kllk..kllk...',
  '...kppk..kppk...',
  '...kppk..kppk...',
  '...kppk..kppk...',
  '...kssk..kssk...',
  '..ksssk..ksssk..',
  '..kkkk....kkkk..',
];

const CARLOS_PALETTE: Record<string, string> = {
  k: '#161b24', // contorno escuro GBA
  h: '#231b18', // cabelo escuro
  d: '#3a2d27', // brilho cabelo / sombra rosto
  b: '#845030', // pele parda sombra
  m: '#9e643d', // pele parda tom médio
  p: '#b97e54', // pele parda iluminada
  g: '#1c2433', // armação dos óculos
  w: '#f4f7fb', // jaleco branco iluminado
  l: '#c4d1e0', // dobras/sombra do jaleco
  c: '#c8ecff', // lente reflexo dos óculos / detalhe camisa
  t: '#1f446b', // camisa azul-marinho sob o jaleco
  y: '#e09b2d', // gravata âmbar
  s: '#1b222e', // calça / sapatos escuros
};

export function ensureCarlosTexture(scene: Phaser.Scene): string {
  const key = 'npc-carlos-henrique';
  if (scene.textures.exists(key)) return key;

  if (scene.textures.exists('professor-carlos-sheet')) {
    const src = scene.textures.get('professor-carlos-sheet').getSourceImage() as HTMLImageElement;
    const cropW = Math.floor(src.width * 0.25);
    const cropH = src.height;
    if (cropW > 0 && cropH > 0) {
      const work = document.createElement('canvas');
      work.width = cropW;
      work.height = cropH;
      const wctx = work.getContext('2d');
      if (wctx) {
        wctx.drawImage(src, 0, 0, cropW, cropH, 0, 0, cropW, cropH);
        const imgData = wctx.getImageData(0, 0, cropW, cropH);
        const d = imgData.data;
        const visited = new Uint8Array(cropW * cropH);
        const isWhite = (idx: number) => {
          const p = idx * 4;
          return d[p] > 235 && d[p + 1] > 235 && d[p + 2] > 235;
        };
        const queue = new Int32Array(cropW * cropH);
        let head = 0, tail = 0;
        const enqueue = (x: number, y: number) => {
          const idx = y * cropW + x;
          if (visited[idx] || !isWhite(idx)) return;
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
        if (maxX >= minX && maxY >= minY) {
          const trimW = maxX - minX + 1;
          const trimH = maxY - minY + 1;
          const tex = scene.textures.createCanvas(key, trimW, trimH);
          if (tex) {
            tex.getContext().drawImage(work, minX, minY, trimW, trimH, 0, 0, trimW, trimH);
            tex.refresh();
            return key;
          }
        }
      }
    }
  }

  const w = CARLOS_SPRITE_ROWS[0].length;
  const h = CARLOS_SPRITE_ROWS.length;
  const canvasTex = scene.textures.createCanvas(key, w, h);
  if (!canvasTex) return key;

  const ctx = canvasTex.getContext();
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, w, h);

  for (let y = 0; y < h; y++) {
    const row = CARLOS_SPRITE_ROWS[y];
    for (let x = 0; x < row.length; x++) {
      const col = CARLOS_PALETTE[row[x]];
      if (!col) continue;
      ctx.fillStyle = col;
      ctx.fillRect(x, y, 1, 1);
    }
  }

  canvasTex.refresh();
  return key;
}

export function isLabTileBlocked(x: number, y: number, layout: LabLayout = 'starter'): boolean {
  // Fora dos limites da sala
  if (x < 0 || x >= LAB_GRID.width || y < 0 || y >= LAB_GRID.height) return true;
  // Parede superior + bancadas de computadores e estantes do fundo
  if (y <= 1) return true;
  // Terminais azuis na parede esquerda
  if (x === 0 && (y === 2 || y === 3)) return true;
  // Máquina de laboratório de Pokébolas (esquerda)
  if ((x === 1 || x === 2) && (y === 3 || y === 4)) return true;
  if (layout === 'slateport') {
    if (x === SLATEPORT_LAB_CHIEF_POS.x && y === SLATEPORT_LAB_CHIEF_POS.y) return true;
    if (SLATEPORT_LAB_SCIENTIST_POSITIONS.some((scientist) => scientist.x === x && scientist.y === y)) return true;
  } else {
    // Cientista Carlos Henrique
    if (x === LAB_CARLOS_POS.x && y === LAB_CARLOS_POS.y) return true;
    // Mesa das Pokébolas (direita)
    if (x >= LAB_TABLE_TILES.xMin && x <= LAB_TABLE_TILES.xMax && y === LAB_TABLE_TILES.y) return true;
  }
  // Fileiras de estantes no meio-inferior (esquerda e direita, corredor central livre em x=4..7)
  if ((y === 6 || y === 7) && (x <= 3 || x >= 8)) return true;
  // Vasos de plantas nos cantos inferiores
  if ((x === 0 || x === 11) && y >= 9) return true;
  return false;
}

export function getLabInteractionTarget(
  gridX: number,
  gridY: number,
  facingFrame: number,
  flipX: boolean,
  layout: LabLayout = 'starter'
): LabInteractionTarget {
  // Tapete de saída ao sul
  if (gridY >= LAB_EXIT_TILES.y && gridX >= LAB_EXIT_TILES.xMin && gridX <= LAB_EXIT_TILES.xMax) {
    return 'EXIT';
  }

  let frontX = gridX;
  let frontY = gridY;
  if (facingFrame === 0) frontY++;
  else if (facingFrame === 1) frontY--;
  else frontX += flipX ? 1 : -1;

  const chief = layout === 'slateport' ? SLATEPORT_LAB_CHIEF_POS : LAB_CARLOS_POS;
  const facingChief = frontX === chief.x && frontY === chief.y;
  const nearChief = Math.abs(gridX - chief.x) + Math.abs(gridY - chief.y) === 1;
  if (facingChief) return layout === 'slateport' ? 'CHIEF' : 'CARLOS';

  if (layout === 'slateport') {
    const facingScientist = SLATEPORT_LAB_SCIENTIST_POSITIONS.some((scientist) =>
      frontX === scientist.x && frontY === scientist.y);
    const nearScientist = SLATEPORT_LAB_SCIENTIST_POSITIONS.some((scientist) =>
      Math.abs(gridX - scientist.x) + Math.abs(gridY - scientist.y) === 1);
    if (facingScientist || nearScientist) return 'SCIENTIST';
  }

  if (layout === 'starter') {
    // Mesa de escolha das Pokébolas
    const facingTable =
      frontY === LAB_TABLE_TILES.y && frontX >= LAB_TABLE_TILES.xMin && frontX <= LAB_TABLE_TILES.xMax;
    if (facingTable) return 'TABLE';
  }

  // Máquina de laboratório (esquerda)
  if ((frontX === 1 || frontX === 2) && (frontY === 3 || frontY === 4)) return 'MACHINE';

  // Computadores / equipamentos do fundo
  if (frontY <= 1 && frontX <= 5) return 'PC';

  // Estantes de livros
  if (
    (frontY <= 1 && frontX >= 8) ||
    ((frontY === 6 || frontY === 7) && (frontX <= 3 || frontX >= 8))
  ) {
    return 'BOOKSHELF';
  }

  // Fallback confortável: se estiver encostado no cientista e apertar Espaço.
  if (nearChief) return layout === 'slateport' ? 'CHIEF' : 'CARLOS';
  if (layout === 'starter') {
    const nearTable =
      (gridY === LAB_TABLE_TILES.y + 1 || gridY === LAB_TABLE_TILES.y - 1) &&
      gridX >= LAB_TABLE_TILES.xMin &&
      gridX <= LAB_TABLE_TILES.xMax;
    if (nearTable) return 'TABLE';
  }

  return 'NONE';
}

export interface LabInteriorHandles {
  room: Phaser.GameObjects.Container;
  tableBallsLayer?: Phaser.GameObjects.Container;
  carlosBadge?: Phaser.GameObjects.Container;
  tableHint?: Phaser.GameObjects.Container;
  updateStarterTakenVisual: (taken: boolean) => void;
}

function drawPokeballIcon(g: Phaser.GameObjects.Graphics, cx: number, cy: number, r: number): void {
  g.fillStyle(0x1b222c).fillCircle(cx, cy, r + 2);
  g.fillStyle(0xe5483e).slice(cx, cy, r, Math.PI, Math.PI * 2, false).fillPath();
  g.fillStyle(0xf8fafc).slice(cx, cy, r, 0, Math.PI, false).fillPath();
  g.fillStyle(0x1b222c).fillRect(cx - r, cy - 1.5, r * 2, 3);
  g.fillStyle(0x1b222c).fillCircle(cx, cy, 3.8);
  g.fillStyle(0xffffff).fillCircle(cx, cy, 2);
  g.fillStyle(0xff9b93).fillRect(cx - r * 0.55, cy - r * 0.65, 3, 2);
}

function drawBookshelfUnit(
  g: Phaser.GameObjects.Graphics,
  bx: number,
  by: number,
  width: number,
  height: number
): void {
  // Sombra no chão
  g.fillStyle(0x7c8696, 0.32).fillRect(bx + 3, by + height - 2, width, 7);
  // Corpo metálico/claro estilo laboratório da referência
  g.fillStyle(0x303946).fillRect(bx, by, width, height);
  g.fillStyle(0xf3f5f8).fillRect(bx + 3, by + 3, width - 6, Math.round(height * 0.36));
  g.fillStyle(0xc8d2de).fillRect(bx + 3, by + Math.round(height * 0.36), width - 6, 4);
  // Prateleiras escuras com livros coloridos
  const shelfTop = by + Math.round(height * 0.42);
  const shelfH = Math.floor((height - Math.round(height * 0.42) - 8) / 2);
  const bookColors = [0xd94848, 0x3b82f6, 0x34a853, 0xf59e0b, 0x8b5cf6, 0x0ea5e9, 0xe11d48, 0x65a30d];

  for (let row = 0; row < 2; row++) {
    const sy = shelfTop + row * (shelfH + 3);
    g.fillStyle(0x434d5c).fillRect(bx + 4, sy, width - 8, shelfH);
    let cursor = bx + 6;
    let bi = row * 5;
    while (cursor < bx + width - 10) {
      const bw = 5 + ((bi * 3) % 3);
      const bh = shelfH - 3 - (bi % 3);
      g.fillStyle(bookColors[bi % bookColors.length]).fillRect(cursor, sy + shelfH - bh - 1, bw, bh);
      g.fillStyle(0xffffff, 0.25).fillRect(cursor + 1, sy + shelfH - bh, 1, bh - 2);
      cursor += bw + 1;
      bi++;
    }
    g.fillStyle(0x9aa5b4).fillRect(bx + 3, sy + shelfH, width - 6, 3);
  }
  // Rodapé metálico da estante
  g.fillStyle(0x747f8f).fillRect(bx + 3, by + height - 6, width - 6, 4);
}

function drawPottedPlant(g: Phaser.GameObjects.Graphics, px: number, py: number, tile: number): void {
  const cx = px + tile / 2;
  const baseY = py + tile - 6;
  // Sombra
  g.fillStyle(0x7c8696, 0.35).fillEllipse(cx, baseY + 3, 28, 10);
  // Vaso cerâmico branco/bege
  g.fillStyle(0x2d343d).fillRect(cx - 12, baseY - 17, 24, 18);
  g.fillStyle(0xe8edf2).fillRect(cx - 10, baseY - 15, 20, 14);
  g.fillStyle(0xb9c4d1).fillRect(cx + 3, baseY - 15, 7, 14);
  g.fillStyle(0x6e4e35).fillRect(cx - 8, baseY - 15, 16, 4);
  // Folhagem pixel art
  g.fillStyle(0x1c4a24).fillCircle(cx, baseY - 29, 15);
  g.fillStyle(0x3a8d40).fillCircle(cx - 2, baseY - 31, 12);
  g.fillStyle(0x62be58).fillCircle(cx - 5, baseY - 34, 7);
  g.fillStyle(0x62be58).fillCircle(cx + 5, baseY - 29, 6);
  g.fillStyle(0x9ce279).fillRect(cx - 7, baseY - 38, 5, 4);
}

/**
 * Renderiza o laboratório de Hoenn. O modo inicial mantém Carlos e a mesa de iniciais;
 * o modo Slateport usa pesquisadores espalhados e o cientista-chefe no centro.
 */
export function buildLabInterior(
  scene: Phaser.Scene,
  originX: number,
  originY: number,
  tile: number,
  hasChosenStarter: boolean,
  layout: LabLayout = 'starter'
): LabInteriorHandles {
  const slateportLayout = layout === 'slateport';
  const room = scene.add.container(0, 0).setDepth(6).setScrollFactor(0);
  const g = scene.add.graphics();
  room.add(g);

  const width = LAB_GRID.width * tile;
  const height = LAB_GRID.height * tile;

  // Fundo escuro externo ao redor da sala
  g.fillStyle(0x111c26).fillRect(0, 0, scene.scale.width, scene.scale.height);

  // Moldura externa da parede do laboratório
  g.fillStyle(0x28323e).fillRect(originX - 6, originY - 6, width + 12, height + 12);

  // 1. PISO CLARO COM PADRÃO DIAGONAL (fiel à imagem de referência)
  g.fillStyle(0xeff2f6).fillRect(originX, originY + tile, width, height - tile);
  g.lineStyle(2, 0xdce3ec, 0.9);
  for (let d = -height; d < width + height; d += 24) {
    const x1 = Math.max(originX, originX + d);
    const y1 = originY + tile + Math.max(0, -d);
    const x2 = Math.min(originX + width, originX + d + (height - tile));
    const y2 = originY + tile + Math.min(height - tile, width - d);
    if (x2 > x1 && y2 > y1) g.lineBetween(x1, y1, x2, y2);
  }
  // Pontilhado sutil cruzado para textura de piso laboratorial GBA
  g.fillStyle(0xd5dde8);
  for (let gy = originY + tile + 12; gy < originY + height - 6; gy += 24) {
    for (let gx = originX + 12; gx < originX + width - 6; gx += 24) {
      g.fillRect(gx, gy, 3, 3);
    }
  }

  // 2. PAREDE SUPERIOR (creme claro + rodapé de madeira + sombra projetada no piso)
  g.fillStyle(0xe6e5ce).fillRect(originX, originY, width, tile * 1.45);
  g.fillStyle(0xd7d5b8).fillRect(originX, originY, width, 10);
  g.fillStyle(0xb7b08e).fillRect(originX, originY + tile * 1.15, width, tile * 0.3);
  g.fillStyle(0x3a4048).fillRect(originX, originY + tile * 1.45, width, 4);
  g.fillStyle(0x94a0b2, 0.28).fillRect(originX, originY + tile * 1.45 + 4, width, 10);

  // 3. EQUIPAMENTOS DO FUNDO (esquerda -> direita, igual à referência)
  // 3a. Servidores / mainframe metálico (x = 0..1)
  const srvX = originX + 4;
  const srvY = originY + 10;
  g.fillStyle(0x28313d).fillRect(srvX, srvY, 42, tile * 1.75);
  g.fillStyle(0xe8eef5).fillRect(srvX + 3, srvY + 3, 36, tile * 1.75 - 6);
  g.fillStyle(0x475569).fillRect(srvX + 6, srvY + 32, 30, 44);
  g.fillStyle(0x94a3b8).fillRect(srvX + 9, srvY + 36, 24, 6);
  g.fillStyle(0x38bdf8).fillRect(srvX + 10, srvY + 48, 8, 4);
  g.fillStyle(0x22c55e).fillRect(srvX + 22, srvY + 48, 6, 4);
  g.fillStyle(0xf59e0b).fillRect(srvX + 10, srvY + 56, 18, 3);

  const srv2X = originX + 48;
  g.fillStyle(0x28313d).fillRect(srv2X, srvY + 14, 40, tile * 1.45);
  g.fillStyle(0xdce5ef).fillRect(srv2X + 3, srvY + 17, 34, tile * 1.45 - 6);
  g.fillStyle(0x1e293b).fillRect(srv2X + 7, srvY + 24, 26, 22);
  g.fillStyle(0x4ade80).fillRect(srv2X + 10, srvY + 32, 6, 4);
  g.fillStyle(0x38bdf8).fillRect(srv2X + 18, srvY + 29, 10, 3);
  g.fillStyle(0x64748b).fillRect(srv2X + 7, srvY + 52, 26, 24);

  // 3b. Bancada com Computador (x = 2..3)
  const desk1X = originX + tile * 2 - 4;
  const deskY = originY + tile * 0.9;
  g.fillStyle(0x2d333b).fillRect(desk1X, deskY, tile * 2, tile * 1.05);
  g.fillStyle(0xe7de9d).fillRect(desk1X + 3, deskY + 3, tile * 2 - 6, 24);
  g.fillStyle(0x9c8256).fillRect(desk1X + 3, deskY + 27, tile * 2 - 6, tile * 1.05 - 30);
  // Monitor CRT + Gabinete
  g.fillStyle(0x28313d).fillRect(desk1X + 8, deskY - 22, 34, 30);
  g.fillStyle(0xcbd5e1).fillRect(desk1X + 11, deskY - 19, 28, 24);
  g.fillStyle(0x3b4d63).fillRect(desk1X + 14, deskY - 16, 22, 16);
  g.fillStyle(0x7dd3fc).fillRect(desk1X + 16, deskY - 14, 14, 4);
  g.fillStyle(0x28313d).fillRect(desk1X + 48, deskY - 30, 22, 42);
  g.fillStyle(0xe2e8f0).fillRect(desk1X + 51, deskY - 27, 16, 36);
  g.fillStyle(0x22c55e).fillRect(desk1X + 55, deskY - 21, 4, 4);

  // 3c. Bancada com 2 Fichários / Pokédex Vermelhos (x = 4..5)
  const desk2X = originX + tile * 4;
  g.fillStyle(0x2d333b).fillRect(desk2X, deskY, tile * 2 - 4, tile * 1.05);
  g.fillStyle(0xe7de9d).fillRect(desk2X + 3, deskY + 3, tile * 2 - 10, 24);
  g.fillStyle(0x9c8256).fillRect(desk2X + 3, deskY + 27, tile * 2 - 10, tile * 1.05 - 30);
  for (let i = 0; i < 2; i++) {
    const px = desk2X + 10 + i * 38;
    g.fillStyle(0x282124).fillRect(px, deskY - 10, 30, 26);
    g.fillStyle(0xe04f36).fillRect(px + 3, deskY - 7, 24, 20);
    g.fillStyle(0xff8a65).fillRect(px + 6, deskY - 4, 18, 6);
    g.fillStyle(0x38bdf8).fillRect(px + 7, deskY + 5, 7, 5);
  }

  // 3d. Quadros / Diplomas de Física na parede + Janela azul (x = 6..7)
  for (let i = 0; i < 2; i++) {
    const fx = originX + tile * 6 + 4 + i * 32;
    const fy = originY + 12;
    g.fillStyle(0x524632).fillRect(fx, fy, 26, 34);
    g.fillStyle(0xfefce8).fillRect(fx + 3, fy + 3, 20, 28);
    g.fillStyle(0x9ca3af).fillRect(fx + 6, fy + 8, 14, 3);
    g.fillStyle(0x9ca3af).fillRect(fx + 6, fy + 14, 11, 3);
    g.fillStyle(0x9ca3af).fillRect(fx + 6, fy + 20, 13, 3);
  }
  const winX = originX + tile * 7 + 22;
  const winY = originY + 12;
  g.fillStyle(0x475569).fillRect(winX, winY, 26, 36);
  g.fillStyle(0x7dd3fc).fillRect(winX + 3, winY + 3, 20, 30);
  g.fillStyle(0xe0f2fe).fillRect(winX + 5, winY + 5, 16, 8);
  g.fillStyle(0x475569).fillRect(winX + 3, winY + 17, 20, 3);

  // 3e. Duas Estantes Grandes no fundo direito (x = 8..11)
  drawBookshelfUnit(g, originX + tile * 8 + 4, originY + 8, tile * 2 - 6, tile * 1.85);
  drawBookshelfUnit(g, originX + tile * 10 + 2, originY + 8, tile * 2 - 6, tile * 1.85);

  // 4. TERMINAIS PEQUENOS NA PAREDE ESQUERDA (x = 0, y = 2..3)
  for (let i = 0; i < 2; i++) {
    const tx = originX + 4;
    const ty = originY + tile * (2 + i) + 4;
    g.fillStyle(0x28313d).fillRect(tx, ty, 36, 40);
    g.fillStyle(0xb96a48).fillRect(tx + 3, ty + 20, 30, 17);
    g.fillStyle(0x526478).fillRect(tx + 5, ty + 3, 26, 19);
    g.fillStyle(0x7dd3fc).fillRect(tx + 8, ty + 6, 20, 13);
    g.fillStyle(0xe0f2fe).fillRect(tx + 10, ty + 8, 9, 4);
  }

  // 5. MÁQUINA DE LABORATÓRIO À ESQUERDA (x = 1..2, y = 3..4, fiel à referência)
  const machCx = originX + tile * 2;
  const machTopY = originY + tile * 2.55;
  // Sombra
  g.fillStyle(0x7c8696, 0.38).fillEllipse(machCx, machTopY + 102, 82, 26);
  // Pernas metálicas
  g.fillStyle(0x2a3340).fillRect(machCx - 38, machTopY + 82, 16, 22);
  g.fillStyle(0x2a3340).fillRect(machCx + 22, machTopY + 82, 16, 22);
  g.fillStyle(0xdce5f0).fillRect(machCx - 35, machTopY + 84, 10, 17);
  g.fillStyle(0xdce5f0).fillRect(machCx + 25, machTopY + 84, 10, 17);
  // Corpo cilíndrico branco
  g.fillStyle(0x2a3340).fillRoundedRect(machCx - 34, machTopY + 18, 68, 82, 18);
  g.fillStyle(0xeef3f8).fillRoundedRect(machCx - 31, machTopY + 21, 62, 76, 15);
  g.fillStyle(0xc5d1e0).fillRoundedRect(machCx + 4, machTopY + 25, 24, 68, 10);
  // Visor cilíndrico azul central
  g.fillStyle(0x2c4866).fillRoundedRect(machCx - 24, machTopY + 46, 48, 26, 8);
  g.fillStyle(0x60a5fa).fillRoundedRect(machCx - 21, machTopY + 49, 42, 20, 6);
  g.fillStyle(0xbae6fd).fillRect(machCx - 16, machTopY + 52, 14, 6);
  // Painel frontal inferior
  g.fillStyle(0x475569).fillRect(machCx - 16, machTopY + 76, 32, 15);
  g.fillStyle(0xf8fafc).fillRect(machCx - 13, machTopY + 79, 26, 9);
  g.fillStyle(0x22c55e).fillRect(machCx - 9, machTopY + 82, 4, 3);
  g.fillStyle(0xef4444).fillRect(machCx - 2, machTopY + 82, 4, 3);
  g.fillStyle(0x38bdf8).fillRect(machCx + 5, machTopY + 82, 4, 3);
  // Cúpula superior branca + tampa laranja-avermelhada (ícone de Pokébola gigante!)
  g.fillStyle(0x2a3340).fillEllipse(machCx, machTopY + 22, 68, 42);
  g.fillStyle(0xf8fafc).fillEllipse(machCx, machTopY + 22, 62, 36);
  g.fillStyle(0xe55c40).fillEllipse(machCx, machTopY + 20, 44, 24);
  g.fillStyle(0xff8e72).fillEllipse(machCx - 6, machTopY + 16, 20, 9);

  let tableBallsLayer: Phaser.GameObjects.Container | undefined;
  let tableHint: Phaser.GameObjects.Container | undefined;
  let paintTableBalls: ((taken: boolean) => void) | undefined;
  if (!slateportLayout) {
    // 6. MESA DE ESCOLHA DAS POKÉBOLAS À DIREITA (somente no laboratório inicial)
    const tableX = originX + LAB_TABLE_TILES.xMin * tile - 2;
    const tableY = originY + LAB_TABLE_TILES.y * tile - 6;
    const tableW = (LAB_TABLE_TILES.xMax - LAB_TABLE_TILES.xMin + 1) * tile + 4;
    const tableH = tile + 12;
  // Sombra da mesa
  g.fillStyle(0x7c8696, 0.35).fillRect(tableX + 5, tableY + tableH - 2, tableW - 4, 10);
  // Pés metálicos da mesa
  g.fillStyle(0x2c3440).fillRect(tableX + 6, tableY + tableH - 6, 12, 12);
  g.fillStyle(0x2c3440).fillRect(tableX + tableW - 18, tableY + tableH - 6, 12, 12);
  g.fillStyle(0x9aa6b5).fillRect(tableX + 9, tableY + tableH - 4, 6, 8);
  g.fillStyle(0x9aa6b5).fillRect(tableX + tableW - 15, tableY + tableH - 4, 6, 8);
  // Borda branca e tampo verde da mesa (fiel à imagem de referência!)
  g.fillStyle(0x2c3440).fillRect(tableX, tableY, tableW, tableH - 4);
  g.fillStyle(0xf2f6fa).fillRect(tableX + 3, tableY + 3, tableW - 6, tableH - 16);
  g.fillStyle(0x8bb88c).fillRect(tableX + 9, tableY + 8, tableW - 18, tableH - 26);
  g.fillStyle(0x6e9d72).fillRect(tableX + 9, tableY + tableH - 22, tableW - 18, 4);
  g.fillStyle(0xa8b4c4).fillRect(tableX + 3, tableY + tableH - 13, tableW - 6, 7);

  // Camada dinâmica das Pokébolas sobre a mesa
    tableBallsLayer = scene.add.container(0, 0);
    const ballsGfx = scene.add.graphics();
    tableBallsLayer.add(ballsGfx);
    room.add(tableBallsLayer);

    paintTableBalls = (taken: boolean) => {
      ballsGfx.clear();
      const cy = tableY + 23;
      const xs = [tableX + 34, tableX + tableW / 2, tableX + tableW - 34];
      xs.forEach((bx, idx) => {
        if (taken && idx === 1) {
          // Espaço vazio onde o jogador pegou seu inicial
          ballsGfx.fillStyle(0x527a57, 0.7).fillEllipse(bx, cy + 4, 18, 8);
          return;
        }
        ballsGfx.fillStyle(0x476b4c, 0.55).fillEllipse(bx, cy + 9, 20, 7);
        drawPokeballIcon(ballsGfx, bx, cy, 10);
      });
    };
    paintTableBalls(hasChosenStarter);

  // Indicador sutil acima da mesa antes da escolha
    tableHint = scene.add.container(tableX + tableW / 2, tableY - 16);
    const hintBg = scene.add.rectangle(0, 0, 120, 20, 0x10264a, 0.92).setStrokeStyle(2, 0xffc626);
    const hintTxt = scene.add.text(0, 0, 'POKÉBOLAS · ESPAÇO', {
      fontFamily: 'monospace',
      fontSize: '9px',
      fontStyle: 'bold',
      color: '#ffe57f',
    }).setOrigin(0.5);
    tableHint.add([hintBg, hintTxt]);
    tableHint.setVisible(!hasChosenStarter);
    room.add(tableHint);
    scene.tweens.add({
      targets: tableHint,
      y: tableY - 22,
      duration: 720,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.inOut',
    });
  }

  // 7. FILEIRAS DE ESTANTES NO MEIO-INFERIOR (y = 6..7, esquerda e direita)
  drawBookshelfUnit(g, originX + 4, originY + tile * 6, tile * 2 - 4, tile * 1.9);
  drawBookshelfUnit(g, originX + tile * 2 + 2, originY + tile * 6, tile * 2 - 4, tile * 1.9);
  drawBookshelfUnit(g, originX + tile * 8 + 2, originY + tile * 6, tile * 2 - 4, tile * 1.9);
  drawBookshelfUnit(g, originX + tile * 10, originY + tile * 6, tile * 2 - 4, tile * 1.9);

  // 8. VASOS DE PLANTA NOS CANTOS INFERIORES (x = 0 e x = 11, y = 9..10)
  drawPottedPlant(g, originX, originY + tile * 9 + 18, tile);
  drawPottedPlant(g, originX + tile * 11, originY + tile * 9 + 18, tile);

  // 9. TAPETE VERMELHO DE SAÍDA NO CENTRO INFERIOR (x = 5..6, y = 10)
  const matX = originX + LAB_EXIT_TILES.xMin * tile + 8;
  const matY = originY + LAB_EXIT_TILES.y * tile + 14;
  const matW = tile * 2 - 16;
  const matH = 30;
  g.fillStyle(0x6d2c28).fillRect(matX - 3, matY - 3, matW + 6, matH + 6);
  g.fillStyle(0xc94d42).fillRect(matX, matY, matW, matH);
  g.lineStyle(2, 0xf2d4c2).strokeRect(matX + 3, matY + 3, matW - 6, matH - 6);

  let carlosBadge: Phaser.GameObjects.Container | undefined;
  if (slateportLayout) {
    // Keep the NPCs on the scene display list instead of inside the room
    // container, so their world depth can sort correctly against the player.
    const scientistActors: Phaser.GameObjects.Container[] = [];
    room.once('destroy', () => scientistActors.forEach((actor) => actor.destroy()));
    // Cientistas de pesquisa espalhados pela sala, sem a mesa de iniciais.
    const researchers = [
      { ...SLATEPORT_LAB_SCIENTIST_POSITIONS[0], texture: 'slateport-scientist', flipX: false },
      { ...SLATEPORT_LAB_SCIENTIST_POSITIONS[1], texture: 'slateport-tm-case-scientist', flipX: true },
      { ...SLATEPORT_LAB_SCIENTIST_POSITIONS[2], texture: 'slateport-boxstore-scientist', flipX: false },
    ];
    for (const researcher of researchers) {
      if (!scene.textures.exists(researcher.texture)) continue;
      const footX = originX + researcher.x * tile + tile / 2;
      const footY = originY + (researcher.y + 1) * tile;
      const spriteFootY = footY;
      const spriteWidth = tile * 2.3;
      const spriteHeight = tile * 2.2;
      const depth = 7 + researcher.y / 100;
      const actor = scene.add.container(0, 0).setDepth(depth).setScrollFactor(0);
      const shadow = scene.add.ellipse(footX, spriteFootY - 3, tile * 1.05, tile * 0.28, 0x263442, 0.38);
      const sprite = scene.add.image(footX, spriteFootY, researcher.texture)
        .setDisplaySize(spriteWidth, spriteHeight)
        .setOrigin(0.5, 0.8)
        .setFlipX(researcher.flipX);
      const tag = scene.add.text(footX, spriteFootY - spriteHeight * 0.65 - 4, 'Cientista', {
        fontFamily: "'Montserrat', system-ui, -apple-system, sans-serif",
        fontSize: '9px',
        fontStyle: 'bold',
        color: '#ffffff',
        backgroundColor: '#111714',
        padding: { x: 5, y: 3 },
        align: 'center',
        shadow: { offsetX: 1, offsetY: 1, color: '#000000', blur: 0, fill: true },
      }).setOrigin(0.5, 1);
      actor.add([shadow.setDepth(-0.01), sprite, tag.setDepth(0.02)]);
      scientistActors.push(actor);
    }

    const chiefKey = scene.textures.exists('slateport-chief-scientist')
      ? 'slateport-chief-scientist'
      : ensureCarlosTexture(scene);
    const chiefX = originX + SLATEPORT_LAB_CHIEF_POS.x * tile + tile / 2;
    const chiefY = originY + (SLATEPORT_LAB_CHIEF_POS.y + 1) * tile;
    const chiefH = Math.round(tile * 1.5);
    const chiefDepth = 7 + SLATEPORT_LAB_CHIEF_POS.y / 100;
    const chiefActor = scene.add.container(0, 0).setDepth(chiefDepth).setScrollFactor(0);
    const chiefSprite = scene.add.image(chiefX, chiefY, chiefKey)
      .setDisplaySize(Math.round(chiefH * 0.647), chiefH)
      .setOrigin(0.5, 1);
    const chiefShadow = scene.add.ellipse(chiefX, chiefY - 4, tile * 0.7, tile * 0.22, 0x263442, 0.38);
    const chiefTag = scene.add.text(chiefX, chiefY - chiefH - 5, 'Cientista-chefe', {
      fontFamily: "'Montserrat', system-ui, -apple-system, sans-serif",
      fontSize: '10px',
      fontStyle: 'bold',
      color: '#ffffff',
      backgroundColor: '#111714',
      padding: { x: 5, y: 3 },
      align: 'center',
      shadow: { offsetX: 1, offsetY: 1, color: '#000000', blur: 0, fill: true },
    }).setOrigin(0.5, 1);
    chiefActor.add([chiefShadow.setDepth(-0.01), chiefSprite, chiefTag.setDepth(0.02)]);
    scientistActors.push(chiefActor);
  } else {
    // Carlos e o indicador de iniciais ficam somente no laboratório inicial.
    const carlosKey = ensureCarlosTexture(scene);
    const carlosX = originX + LAB_CARLOS_POS.x * tile + tile / 2;
    const carlosY = originY + (LAB_CARLOS_POS.y + 1) * tile;
    const carlosShadow = scene.add.ellipse(carlosX, carlosY - 6, 30, 10, 0x263442, 0.35);
    const carlosTex = scene.textures.get(carlosKey).getSourceImage() as HTMLCanvasElement;
    const carlosH = Math.round(tile * 1.45);
    const carlosW = carlosTex.height > 0 ? Math.round(carlosH * (carlosTex.width / carlosTex.height)) : Math.round(tile * 1.15);
    const carlosSprite = scene.add.image(carlosX, carlosY, carlosKey)
      .setDisplaySize(carlosW, carlosH)
      .setOrigin(0.5, 1);
    const carlosNameTag = scene.add.text(carlosX, carlosY - carlosH - 5, 'Professor Carlos', {
      fontFamily: "'Montserrat', system-ui, -apple-system, sans-serif",
      fontSize: '10px',
      fontStyle: 'bold',
      color: '#ffffff',
      backgroundColor: '#111714',
      padding: { x: 5, y: 3 },
      align: 'center',
      shadow: { offsetX: 1, offsetY: 1, color: '#000000', blur: 0, fill: true },
    }).setOrigin(0.5, 1);
    room.add([carlosShadow, carlosSprite, carlosNameTag]);

    scene.tweens.add({
      targets: carlosSprite,
      scaleY: carlosSprite.scaleY * 1.025,
      duration: 950,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.inOut',
    });

    // Balão "!" sobre Carlos enquanto o jogador ainda não escolheu o inicial.
    carlosBadge = scene.add.container(carlosX, carlosY - tile * 2.2 - 8);
    const badgeCircle = scene.add.circle(0, 0, 11, 0xffc626, 0.96).setStrokeStyle(2, 0x091832);
    const badgeExcl = scene.add.text(0, 0, '!', {
      fontFamily: 'monospace',
      fontSize: '14px',
      fontStyle: 'bold',
      color: '#091832',
    }).setOrigin(0.5);
    carlosBadge.add([badgeCircle, badgeExcl]);
    carlosBadge.setVisible(!hasChosenStarter);
    room.add(carlosBadge);
    scene.tweens.add({
      targets: carlosBadge,
      y: carlosY - tile * 2.2 - 14,
      duration: 650,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.inOut',
    });
  }

  return {
    room,
    tableBallsLayer,
    carlosBadge,
    tableHint,
    updateStarterTakenVisual: (taken: boolean) => {
      paintTableBalls?.(taken);
      carlosBadge?.setVisible(!taken);
      tableHint?.setVisible(!taken);
    },
  };
}
