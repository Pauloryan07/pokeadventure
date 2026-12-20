import Phaser from 'phaser';

export const POKECENTER_GRID = { width: 12, height: 10 };
export const POKECENTER_EXIT_TILES = { xMin: 5, xMax: 6, y: 9 };

export type PokecenterInteractionTarget = 'EXIT' | 'JOY' | 'PC' | 'PLANT' | 'NONE';

const JOY_SOURCE_TEXTURE = 'nurse-joy-source';
const JOY_TEXTURE = 'nurse-joy-sprite-sheet';
const JOY_FRAME_WIDTH = 120;
const JOY_FRAME_HEIGHT = 116;
const JOY_SOURCE_Y = 178;

function drawFallbackPokeball(g: Phaser.GameObjects.Graphics, cx: number, cy: number, r: number): void {
  g.fillStyle(0x161c24).fillCircle(cx, cy, r + 1.5);
  g.fillStyle(0xe5483e).slice(cx, cy, r, Math.PI, Math.PI * 2, false).fillPath();
  g.fillStyle(0xf8fafc).slice(cx, cy, r, 0, Math.PI, false).fillPath();
  g.fillStyle(0x161c24).fillRect(cx - r, cy - 1, r * 2, 2);
  g.fillStyle(0x161c24).fillCircle(cx, cy, 2.6);
  g.fillStyle(0xffffff).fillCircle(cx, cy, 1.3);
}

export function drawPokemonPc(g: Phaser.GameObjects.Graphics, x: number, y: number, tile: number): void {
  const scale = tile / 48;
  const px = (value: number) => x + value * scale;
  const py = (value: number) => y + value * scale;
  const pw = tile * 2 - 12 * scale;
  const ph = tile * 1.65;
  const rect = (color: number, rx: number, ry: number, width: number, height: number, radius = 0) => {
    const xx = px(rx), yy = py(ry), ww = width * scale, hh = height * scale;
    if (radius) g.fillStyle(color).fillRoundedRect(xx, yy, ww, hh, radius * scale);
    else g.fillStyle(color).fillRect(xx, yy, ww, hh);
  };

  g.fillStyle(0x1b2622, 0.28).fillRect(px(4), py(ph / scale - 2), pw, 8 * scale);
  rect(0x18212b, 0, 28, pw / scale, ph / scale - 28, 5);
  rect(0xdce6f0, 3, 31, pw / scale - 6, 16);
  rect(0x7c90a6, 3, 47, pw / scale - 6, ph / scale - 50);
  rect(0x18212b, 6, 0, 46, 36, 4);
  rect(0xc6d5e3, 9, 3, 40, 30, 3);
  rect(0x133352, 12, 6, 34, 21);
  rect(0x38bdf8, 14, 8, 30, 17);
  rect(0xbae6fd, 16, 10, 14, 5);
  rect(0x4ade80, 41, 29, 5, 3);
  rect(0x18212b, 56, 6, 22, 38);
  rect(0xe2ebf2, 59, 9, 16, 32);
  rect(0x38bdf8, 62, 14, 10, 4);
  rect(0x22c55e, 68, 32, 4, 4);
}

/**
 * Vaso de planta top-down 3/4 com a mesma paleta esmeralda/contorno escuro da arena de batalha.
 */
const PLANT_SPRITE_ROWS = [
  '.....kkkkkk.....',
  '...kkyyhhllkk...',
  '..kyyhhhhllmmk..',
  '.khhhyyhlllmmmk.',
  'khhhllllllmmmddk',
  'khllllllmmmmdddk',
  'klllmmmmmmmddddk',
  '.kmmmmmmmddddsk.',
  '..kkmmmdddddkk..',
  '...ktttkkkkttk..',
  '...kthbbbbbbdk..',
  '...kthbbbbbbdk..',
  '....ktbbbbddk...',
  '....ktbbbbddk...',
  '....kttbbddtk...',
  '.....kkkkkkk....',
];

const PLANT_PALETTE: Record<string, string> = {
  k: '#132418',
  y: '#b5e862',
  h: '#7ad151',
  l: '#47ab42',
  m: '#2c7d36',
  d: '#1b5228',
  s: '#143820',
  t: '#c97b4b',
  b: '#a85a32',
};

function ensureMatrixTexture(
  scene: Phaser.Scene,
  key: string,
  rows: string[],
  palette: Record<string, string>
): string {
  if (scene.textures.exists(key)) return key;
  const w = rows[0].length;
  const h = rows.length;
  const canvasTex = scene.textures.createCanvas(key, w, h);
  if (!canvasTex) return key;

  const ctx = canvasTex.getContext();
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, w, h);

  for (let y = 0; y < h; y++) {
    const row = rows[y];
    for (let x = 0; x < row.length; x++) {
      const col = palette[row[x]];
      if (!col) continue;
      ctx.fillStyle = col;
      ctx.fillRect(x, y, 1, 1);
    }
  }
  canvasTex.refresh();
  return key;
}

function ensureJoySpritesheet(scene: Phaser.Scene): string | undefined {
  if (scene.textures.exists(JOY_TEXTURE)) return JOY_TEXTURE;
  if (!scene.textures.exists(JOY_SOURCE_TEXTURE)) return undefined;

  const source = scene.textures.get(JOY_SOURCE_TEXTURE).getSourceImage() as HTMLImageElement;
  const width = JOY_FRAME_WIDTH * 4;
  const texture = scene.textures.createCanvas(JOY_TEXTURE, width, JOY_FRAME_HEIGHT);
  if (!texture) return undefined;

  const context = texture.getContext();
  context.imageSmoothingEnabled = false;
  context.drawImage(source, 0, JOY_SOURCE_Y, width, JOY_FRAME_HEIGHT, 0, 0, width, JOY_FRAME_HEIGHT);

  // Remove o fundo e os pixels quase pretos conectados à borda de cada quadro.
  // Assim saem as sobras do fundo e o contorno preto externo, sem apagar olhos e detalhes internos.
  const pixels = context.getImageData(0, 0, width, JOY_FRAME_HEIGHT);
  const isNearBlack = (x: number, y: number) => {
    const i = (y * width + x) * 4;
    return pixels.data[i] < 44 && pixels.data[i + 1] < 44 && pixels.data[i + 2] < 50;
  };
  for (let frame = 0; frame < 4; frame++) {
    const frameStart = frame * JOY_FRAME_WIDTH;
    const seen = new Uint8Array(JOY_FRAME_WIDTH * JOY_FRAME_HEIGHT);
    const queue = new Int32Array(JOY_FRAME_WIDTH * JOY_FRAME_HEIGHT);
    let head = 0;
    let tail = 0;
    const enqueue = (x: number, y: number) => {
      const localIndex = y * JOY_FRAME_WIDTH + x;
      if (seen[localIndex] || !isNearBlack(frameStart + x, y)) return;
      seen[localIndex] = 1;
      queue[tail++] = localIndex;
    };
    for (let x = 0; x < JOY_FRAME_WIDTH; x++) {
      enqueue(x, 0);
      enqueue(x, JOY_FRAME_HEIGHT - 1);
    }
    for (let y = 0; y < JOY_FRAME_HEIGHT; y++) {
      enqueue(0, y);
      enqueue(JOY_FRAME_WIDTH - 1, y);
    }
    while (head < tail) {
      const localIndex = queue[head++];
      const x = localIndex % JOY_FRAME_WIDTH;
      const y = Math.floor(localIndex / JOY_FRAME_WIDTH);
      const pixelIndex = (y * width + frameStart + x) * 4;
      pixels.data[pixelIndex + 3] = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = x + dx, ny = y + dy;
        if (nx >= 0 && nx < JOY_FRAME_WIDTH && ny >= 0 && ny < JOY_FRAME_HEIGHT) enqueue(nx, ny);
      }
    }
  }
  context.putImageData(pixels, 0, 0);
  texture.refresh();

  const joyTexture = scene.textures.get(JOY_TEXTURE);
  for (let frame = 0; frame < 4; frame++) {
    joyTexture.add(`idle-${frame}`, 0, frame * JOY_FRAME_WIDTH, 0, JOY_FRAME_WIDTH, JOY_FRAME_HEIGHT);
  }
  return JOY_TEXTURE;
}

export function isPokecenterTileBlocked(x: number, y: number): boolean {
  if (x < 0 || x >= POKECENTER_GRID.width || y < 0 || y >= POKECENTER_GRID.height) return true;
  // Parede superior + PC no canto superior direito
  if (y <= 1) return true;
  if (y === 2 && x >= 10) return true;
  // Balcão central + vasos nas extremidades (x = 2..9, y = 2..3)
  if (y >= 2 && y <= 3 && x >= 2 && x <= 9) return true;
  // Bancos de espera discretos nas paredes laterais inferiores
  if ((x === 0 || x === 11) && (y === 6 || y === 7)) return true;
  return false;
}

export function getPokecenterInteractionTarget(
  gridX: number,
  gridY: number,
  facingFrame: number,
  flipX: boolean
): PokecenterInteractionTarget {
  if (
    gridY >= POKECENTER_EXIT_TILES.y &&
    gridX >= POKECENTER_EXIT_TILES.xMin &&
    gridX <= POKECENTER_EXIT_TILES.xMax
  ) {
    return 'EXIT';
  }

  let frontX = gridX;
  let frontY = gridY;
  if (facingFrame === 0) frontY++;
  else if (facingFrame === 1) frontY--;
  else frontX += flipX ? 1 : -1;

  // Balcão da Enfermeira Joy (interage de frente em x=4..7, y=4 olhando para cima)
  if (frontY === 3 && frontX >= 3 && frontX <= 8) return 'JOY';
  // PC no canto superior direito (x=10..11, y=2)
  if (frontY <= 2 && frontX >= 10) return 'PC';
  // Vasos de plantas nas pontas do balcão
  if ((frontX === 2 || frontX === 9) && (frontY === 2 || frontY === 3)) return 'PLANT';

  // Fallback confortável se o jogador estiver bem na frente da Enfermeira Joy
  if (gridY === 4 && gridX >= 4 && gridX <= 7) return 'JOY';

  return 'NONE';
}

export interface PokecenterInteriorHandles {
  room: Phaser.GameObjects.Container;
  playHealAnimation: (pokemonIds: number[]) => Promise<void>;
}

/**
 * Constrói o interior do Pokémon Center em pixel art top-down 3/4 com a mesma direção
 * de arte da arena de batalha (contornos escuros, sombreamento rico, cores vibrantes):
 * balcão vermelho centralizado, Enfermeira Joy, máquina de cura à esquerda dela,
 * PC no canto superior direito, vasos de plantas nas pontas, piso claro com emblema
 * sutil de Pokébola no centro e tapete vermelho na saída.
 */
export function buildPokecenterInterior(
  scene: Phaser.Scene,
  originX: number,
  originY: number,
  tile: number
): PokecenterInteriorHandles {
  const room = scene.add.container(0, 0).setDepth(6).setScrollFactor(0);
  const g = scene.add.graphics();
  room.add(g);

  const width = POKECENTER_GRID.width * tile;
  const height = POKECENTER_GRID.height * tile;

  // Fundo externo escuro
  g.fillStyle(0x101b19).fillRect(0, 0, scene.scale.width, scene.scale.height);

  // Moldura externa escura estilo 16-bit
  g.fillStyle(0x18212b).fillRect(originX - 6, originY - 6, width + 12, height + 12);

  // 1. PISO CLARO COM BEVEL 3/4 E SOMBREAMENTO SUAVE
  g.fillStyle(0xf2ead9).fillRect(originX, originY + tile * 1.6, width, height - tile * 1.6);
  for (let ty = 2; ty < POKECENTER_GRID.height; ty++) {
    for (let tx = 0; tx < POKECENTER_GRID.width; tx++) {
      const px = originX + tx * tile;
      const py = originY + ty * tile;
      const alt = (tx + ty) % 2 === 0;
      g.fillStyle(alt ? 0xf5eee0 : 0xebe1cc).fillRect(px + 1, py + 1, tile - 2, tile - 2);
      // Brilho sutil no topo-esquerdo do azulejo (iluminação 3/4 igual à arena)
      g.fillStyle(0xfdfaf2, 0.65).fillRect(px + 2, py + 2, tile - 5, 2);
      g.fillStyle(0xd5c7ab, 0.55).fillRect(px, py + tile - 1, tile, 1);
      g.fillStyle(0xd5c7ab, 0.45).fillRect(px + tile - 1, py, 1, tile);
    }
  }

  // 2. SÍMBOLO SUTIL DE POKÉBOLA CENTRALIZADO NO PISO
  const medCx = originX + width * 0.5;
  const medCy = originY + tile * 6.2;
  const medR = tile * 1.48;
  g.fillStyle(0xd4c5a9, 0.55).fillCircle(medCx, medCy, medR + 4);
  g.fillStyle(0xe8b5ab, 0.72).slice(medCx, medCy, medR, Math.PI, Math.PI * 2, false).fillPath();
  g.fillStyle(0xf9f5eb, 0.85).slice(medCx, medCy, medR, 0, Math.PI, false).fillPath();
  g.fillStyle(0xc9b99c, 0.75).fillRect(medCx - medR, medCy - 5, medR * 2, 10);
  g.fillStyle(0xc9b99c, 0.8).fillCircle(medCx, medCy, 19);
  g.fillStyle(0xfbf8f0, 0.92).fillCircle(medCx, medCy, 12);
  g.lineStyle(2, 0xd8c8ac, 0.7).strokeCircle(medCx, medCy, medR);

  // 3. PAREDE SUPERIOR CLÍNICA COM FAIXA VERMELHA POKÉCENTER E PAINÉIS
  const wallH = tile * 1.75;
  g.fillStyle(0xdfe9ef).fillRect(originX, originY, width, wallH);
  g.fillStyle(0xcadbe5).fillRect(originX, originY, width, 12);
  // Faixa vermelha vibrante característica do PokéCenter com destaque superior e sombra
  g.fillStyle(0x21151a).fillRect(originX, originY + 18, width, 18);
  g.fillStyle(0xd93d3f).fillRect(originX, originY + 20, width, 14);
  g.fillStyle(0xf4746c).fillRect(originX, originY + 20, width, 4);
  g.fillStyle(0xa32429).fillRect(originX, originY + 30, width, 4);
  // Rodapé de parede + sombra projetada no piso
  g.fillStyle(0xb6c7d4).fillRect(originX, originY + wallH - 14, width, 10);
  g.fillStyle(0x222c38).fillRect(originX, originY + wallH - 4, width, 4);
  g.fillStyle(0x24342e, 0.16).fillRect(originX, originY + wallH, width, 12);

  // Quadro / Monitor de Saúde à esquerda na parede + Janela luminosa ao centro-direito
  const boardX = originX + tile * 0.5;
  const boardY = originY + 40;
  g.fillStyle(0x1b2430).fillRect(boardX, boardY, 74, 34);
  g.fillStyle(0xeef6fa).fillRect(boardX + 3, boardY + 3, 68, 28);
  g.fillStyle(0xe54848).fillRect(boardX + 12, boardY + 9, 14, 4);
  g.fillStyle(0xe54848).fillRect(boardX + 17, boardY + 4, 4, 14);
  g.fillStyle(0x64748b).fillRect(boardX + 34, boardY + 9, 28, 3);
  g.fillStyle(0x64748b).fillRect(boardX + 34, boardY + 16, 22, 3);
  g.fillStyle(0x38bdf8).fillRect(boardX + 34, boardY + 22, 18, 3);

  const mapX = originX + tile * 7.8;
  const mapY = originY + 40;
  g.fillStyle(0x1b2430).fillRect(mapX, mapY, 64, 34);
  g.fillStyle(0x88c9f2).fillRect(mapX + 3, mapY + 3, 58, 28);
  g.fillStyle(0x55b846).fillRect(mapX + 10, mapY + 8, 18, 12);
  g.fillStyle(0x55b846).fillRect(mapX + 34, mapY + 13, 18, 11);
  g.fillStyle(0xfef08a).fillRect(mapX + 26, mapY + 11, 6, 4);

  // 4. ENFERMEIRA JOY ATRÁS DO BALCÃO (centralizada em x=6, y=2.7)
  const joyKey = ensureJoySpritesheet(scene);
  const joyX = originX + width * 0.5;
  const joyY = originY + tile * 3.18;
  const joyShadow = scene.add.ellipse(joyX, joyY - 6, 28, 10, 0x1e2a24, 0.32);
  if (joyKey) {
    const joySprite = scene.add.image(joyX, joyY, joyKey, 'idle-0')
      .setDisplaySize(tile * 1.5, tile * 1.6)
      .setOrigin(0.5, 1);
    room.add([joyShadow, joySprite]);
  } else {
    room.add(joyShadow);
  }
  const joyNameTag = scene.add.text(joyX, joyY - tile * 1.6 - 5, 'Enfermeira Joy', {
    fontFamily: "'Montserrat', system-ui, -apple-system, sans-serif",
    fontSize: '10px',
    fontStyle: 'bold',
    color: '#ffffff',
    backgroundColor: '#111714',
    padding: { x: 5, y: 3 },
    align: 'center',
    shadow: { offsetX: 1, offsetY: 1, color: '#000000', blur: 0, fill: true },
  }).setOrigin(0.5, 1);
  room.add(joyNameTag);

  // 5. MÁQUINA DE CURA À ESQUERDA DA ENFERMEIRA JOY (atrás do balcão, x = 3.5..4.8)
  const machX = originX + tile * 3.55;
  const machY = originY + tile * 1.55;
  const machW = 66;
  const machH = 62;
  // Corpo metálico 3/4 com contorno escuro e sombreamento limpo
  g.fillStyle(0x18212b).fillRoundedRect(machX, machY, machW, machH, 7);
  g.fillStyle(0xe8eff5).fillRoundedRect(machX + 3, machY + 3, machW - 6, machH - 6, 5);
  g.fillStyle(0xb9c7d6).fillRect(machX + 3, machY + machH - 16, machW - 6, 13);
  // Cabeçalho com visor digital
  g.fillStyle(0x283645).fillRect(machX + 8, machY + 7, machW - 16, 12);
  g.fillStyle(0x38bdf8).fillRect(machX + 11, machY + 10, 22, 6);
  g.fillStyle(0x4ade80).fillRect(machX + 38, machY + 10, 6, 6);
  g.fillStyle(0xfacc15).fillRect(machX + 47, machY + 10, 6, 6);
  // Bandeja escura com 6 encaixes de Pokébolas (2 colunas × 3 linhas ou 3×2)
  g.fillStyle(0x1d2833).fillRoundedRect(machX + 8, machY + 23, machW - 16, 26, 4);
  g.fillStyle(0x2e3f50).fillRoundedRect(machX + 10, machY + 25, machW - 20, 22, 3);
  const slotPositions: Array<{ x: number; y: number }> = [];
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 3; col++) {
      const sx = machX + 18 + col * 15;
      const sy = machY + 31 + row * 11;
      slotPositions.push({ x: sx, y: sy });
      g.fillStyle(0x141d26).fillCircle(sx, sy, 4.8);
      g.fillStyle(0x475c70).fillCircle(sx, sy, 3.2);
    }
  }

  // Camada animada das Pokébolas + brilhos de cura na máquina
  const healFxLayer = scene.add.container(0, 0);
  room.add(healFxLayer);

  // 6. BALCÃO VERMELHO CENTRALIZADO (em frente à Joy e à máquina, perspectiva 3/4)
  const counterGfx = scene.add.graphics();
  room.add(counterGfx);

  const cntX = originX + tile * 3;
  const cntY = originY + tile * 2.88;
  const cntW = tile * 6;
  const cntH = tile * 1.05;

  // Sombra projetada no piso 3/4
  counterGfx.fillStyle(0x1b2622, 0.28).fillRoundedRect(cntX + 6, cntY + cntH - 4, cntW - 2, 14, 5);
  // Abas laterais em U (conectando à parede traseira em x=3 e x=8)
  counterGfx.fillStyle(0x211419).fillRect(cntX, originY + wallH - 6, 18, cntY - (originY + wallH) + 18);
  counterGfx.fillStyle(0xf6efe0).fillRect(cntX + 3, originY + wallH - 4, 12, cntY - (originY + wallH) + 14);
  counterGfx.fillStyle(0x211419).fillRect(cntX + cntW - 18, originY + wallH - 6, 18, cntY - (originY + wallH) + 18);
  counterGfx.fillStyle(0xf6efe0).fillRect(cntX + cntW - 15, originY + wallH - 4, 12, cntY - (originY + wallH) + 14);

  // Corpo frontal vermelho vibrante com contorno escuro + tampo creme iluminado
  counterGfx.fillStyle(0x211419).fillRoundedRect(cntX, cntY, cntW, cntH, 6);
  // Tampo superior creme 3/4
  counterGfx.fillStyle(0xf8f1e2).fillRoundedRect(cntX + 3, cntY + 3, cntW - 6, 16, 4);
  counterGfx.fillStyle(0xffffff, 0.65).fillRect(cntX + 6, cntY + 4, cntW - 12, 4);
  counterGfx.fillStyle(0xd9ccb2).fillRect(cntX + 3, cntY + 17, cntW - 6, 3);
  // Painel frontal vermelho com brilho e sombra inferior
  counterGfx.fillStyle(0xd93e40).fillRect(cntX + 3, cntY + 20, cntW - 6, cntH - 23);
  counterGfx.fillStyle(0xf26f68).fillRect(cntX + 5, cntY + 21, cntW - 10, 4);
  counterGfx.fillStyle(0x9e2127).fillRect(cntX + 3, cntY + cntH - 9, cntW - 6, 6);
  // Emblema branco/dourado discreto no centro da frente do balcão
  counterGfx.fillStyle(0x211419).fillCircle(joyX, cntY + 34, 9);
  counterGfx.fillStyle(0xf8fafc).fillCircle(joyX, cntY + 34, 7);
  counterGfx.fillStyle(0xe54848).fillRect(joyX - 4, cntY + 32.5, 8, 3);
  counterGfx.fillStyle(0xe54848).fillRect(joyX - 1.5, cntY + 30, 3, 8);

  // Indicador discreto de interação acima da Enfermeira Joy
  const joyHint = scene.add.container(joyX, originY + tile * 0.95);
  const joyHintBg = scene.add.rectangle(0, 0, 122, 20, 0x101b19, 0.9).setStrokeStyle(2, 0xf26f68);
  const joyHintTxt = scene.add
    .text(0, 0, 'CURAR · ESPAÇO', {
      fontFamily: 'monospace',
      fontSize: '9px',
      fontStyle: 'bold',
      color: '#fde68a',
    })
    .setOrigin(0.5);
  joyHint.add([joyHintBg, joyHintTxt]);
  room.add(joyHint);
  scene.tweens.add({
    targets: joyHint,
    y: originY + tile * 0.85,
    duration: 780,
    yoyo: true,
    repeat: -1,
    ease: 'Sine.inOut',
  });

  // 7. VASOS DE PLANTAS NAS PONTAS DO BALCÃO (x = 2 e x = 9, y = 2.8..3.8)
  const plantKey = ensureMatrixTexture(scene, 'prop-pc-plant', PLANT_SPRITE_ROWS, PLANT_PALETTE);
  for (const pxTile of [2, 9]) {
    const px = originX + pxTile * tile + tile * 0.5;
    const py = originY + tile * 3.85;
    const sh = scene.add.ellipse(px + 2, py - 3, 34, 12, 0x16241a, 0.34);
    const spr = scene.add.image(px, py, plantKey).setDisplaySize(44, 44).setOrigin(0.5, 1);
    room.add([sh, spr]);
  }

  // 8. PC NO CANTO SUPERIOR DIREITO (x = 10..11, y = 1..2)
  const pcX = originX + tile * 10 + 4;
  const pcY = originY + tile * 1.15;
  drawPokemonPc(counterGfx, pcX, pcY, tile);

  // 9. BANCOS DE ESPERA LATERAIS DISCRETOS (x=0 e x=11, y=6..7)
  for (const bx of [originX + 4, originX + width - 38]) {
    const by = originY + tile * 6 + 4;
    const bw = 34;
    const bh = tile * 1.8;
    counterGfx.fillStyle(0x1b2622, 0.25).fillRect(bx + 3, by + bh - 2, bw, 7);
    counterGfx.fillStyle(0x211419).fillRoundedRect(bx, by, bw, bh, 5);
    counterGfx.fillStyle(0xd93e40).fillRoundedRect(bx + 3, by + 3, bw - 6, bh - 6, 3);
    counterGfx.fillStyle(0xf2746d).fillRect(bx + 5, by + 5, bw - 10, 6);
    counterGfx.fillStyle(0xa32429).fillRect(bx + 3, by + bh - 10, bw - 6, 7);
  }

  // 10. TAPETE VERMELHO DE SAÍDA NA BASE (x = 5..6, y = 9)
  const matX = originX + POKECENTER_EXIT_TILES.xMin * tile + 6;
  const matY = originY + POKECENTER_EXIT_TILES.y * tile + 14;
  const matW = tile * 2 - 12;
  const matH = 30;
  counterGfx.fillStyle(0x241316).fillRect(matX - 3, matY - 3, matW + 6, matH + 6);
  counterGfx.fillStyle(0xc93a3e).fillRect(matX, matY, matW, matH);
  counterGfx.fillStyle(0xf2716b).fillRect(matX + 2, matY + 2, matW - 4, 4);
  counterGfx.lineStyle(2, 0xf8e6c1).strokeRect(matX + 4, matY + 4, matW - 8, matH - 8);

  // Animação de cura na máquina: coloca Pokébolas, acende/pulsa com brilho dourado-esmeralda!
  const playHealAnimation = (pokemonIds: number[]): Promise<void> => {
    const teamIds = pokemonIds.slice(0, 6);
    const count = Math.max(1, teamIds.length);
    healFxLayer.removeAll(true);

    return new Promise((resolve) => {
      const halos: Phaser.GameObjects.Arc[] = [];
      const ballsGfx = scene.add.graphics();
      healFxLayer.add(ballsGfx);

      // Mostra os sprites do próprio time entrando na máquina em sequência.
      for (let i = 0; i < count; i++) {
        const slot = slotPositions[i];
        const pokemonId = teamIds[i];
        scene.time.delayedCall(i * 75, () => {
          if (!healFxLayer.active) return;
          const textureKey = pokemonId ? `pokemon-${pokemonId}` : '';
          if (textureKey && scene.textures.exists(textureKey)) {
            const sprite = scene.add.image(slot.x, slot.y, textureKey).setDisplaySize(14, 14).setAlpha(0);
            const targetScale = sprite.scaleX;
            sprite.setScale(targetScale * 0.35);
            healFxLayer.add(sprite);
            scene.tweens.add({
              targets: sprite,
              alpha: 1,
              scaleX: targetScale,
              scaleY: targetScale,
              duration: 180,
              ease: 'Back.out',
            });
          } else {
            drawFallbackPokeball(ballsGfx, slot.x, slot.y, 4.2);
          }
          const halo = scene.add.circle(slot.x, slot.y, 7, 0xfde047, 0.0);
          healFxLayer.add(halo);
          halos.push(halo);
        });
      }

      // 3 pulsos luminosos sincronizados + estrelinhas de cura
      const pulseStart = count * 75 + 90;
      const pulseTimes = [0, 260, 520];
      pulseTimes.forEach((offset, pIdx) => {
        scene.time.delayedCall(pulseStart + offset, () => {
          if (!healFxLayer.active) return;
          const color = pIdx === 2 ? 0x4ade80 : 0xfde047;
          for (const halo of halos) {
            halo.setFillStyle(color, 0.78).setScale(0.85);
            scene.tweens.add({
              targets: halo,
              alpha: 0.05,
              scale: 1.75,
              duration: 210,
              ease: 'Sine.out',
            });
          }
          // Brilhos desenhados como formas pixeladas, sem glifos de emoji.
          const star = scene.add.star(
            machX + machW * 0.5 + (pIdx - 1) * 14,
            machY + 26,
            4,
            2.5,
            7,
            pIdx === 2 ? 0x4ade80 : 0xfef08a,
            1,
          ).setOrigin(0.5);
          healFxLayer.add(star);
          scene.tweens.add({
            targets: star,
            y: star.y - 26,
            alpha: 0,
            duration: 420,
            ease: 'Cubic.out',
            onComplete: () => star.destroy(),
          });
        });
      });

      // Conclui animação e limpa a bandeja após devolver os Pokémon
      scene.time.delayedCall(pulseStart + 860, () => {
        if (healFxLayer.active) healFxLayer.removeAll(true);
        resolve();
      });
    });
  };

  return {
    room,
    playHealAnimation,
  };
}
