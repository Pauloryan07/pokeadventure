import { sharedThemeRenderer } from './arenaTheme';
import {
  angleToDir8,
  DirectionalClip,
  DirectionalPokemonPack,
  sampleDirectionalFrame,
  sharedPixelAssets,
  SpriteAsset,
} from './pixelArt';
import {
  AnimState,
  ArenaState,
  ArenaTheme,
  AreaEffect,
  Fighter,
  GroundDecal,
  Obstacle,
  Projectile,
  SwitchTransition,
  Telegraph,
  TrainerReactState,
} from './types';
import type { BattleVfxManager } from './vfxManager';

const TARGET_POKEMON_HEIGHT = 44;
const MAX_POKEMON_WIDTH = 58;

// Constantes reutilizáveis para evitar alocações de arrays a cada frame
const DECAL_DASH = [6, 5];
const SLOW_DASH = [5, 4];
const TELEGRAPH_DASH = [7, 5];
const AIM_PHYS_DASH = [5, 4];
const AIM_SPEC_DASH = [8, 6];
const EMPTY_DASH: number[] = [];

interface CrosshairPalette {
  arm: string;
  core: string;
  outline: string;
}

// Paleta de alto contraste adaptada ao bioma da arena (sempre com contorno preto sólido 2px)
const CROSSHAIR_PALETTE_BY_THEME: Record<ArenaTheme, CrosshairPalette> = {
  GRASS: { arm: '#00E5FF', core: '#FFFFFF', outline: '#000000' },
  ROUTE: { arm: '#00E5FF', core: '#FFFFFF', outline: '#000000' },
  CAVE: { arm: '#FFFFFF', core: '#FFE600', outline: '#000000' },
  DARK_GYM: { arm: '#E879F9', core: '#FFFFFF', outline: '#000000' },
  GRASS_GYM: { arm: '#4ADE80', core: '#FFFFFF', outline: '#000000' },
  METAL_GYM: { arm: '#ffd36b', core: '#fff4cc', outline: '#171923' },
};

type RenderSlotKind = 'TRAINER_PLAYER' | 'TRAINER_OPPONENT' | 'OBSTACLE' | 'FIGHTER_PLAYER' | 'FIGHTER_OPPONENT' | 'PROJECTILE';

interface RenderSlot {
  kind: RenderSlotKind;
  sortY: number;
  x: number;
  y: number;
  obstacle: Obstacle | null;
  fighter: Fighter | null;
  projectile: Projectile | null;
}

function isFighterBehindTree(f: Fighter, obs: Obstacle, halfCanopyW: number, canopyH: number): boolean {
  return (
    f.hp > 0 &&
    f.y < obs.y &&
    Math.abs(f.x - obs.x) < halfCanopyW &&
    obs.y - f.y < canopyH
  );
}

export class ArenaRenderer {
  private pixelAssets = sharedPixelAssets;
  private visualOverrideImages = new Map<string, HTMLImageElement>();

  public preloadVisualOverride(url: string): void {
    if (this.visualOverrideImages.has(url)) return;
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.decoding = 'async';
    image.src = url;
    this.visualOverrideImages.set(url, image);
  }

  public preloadDirectionalForm(pokedexNumber: number, formId: number): Promise<void> {
    return this.pixelAssets.preloadDirectionalForm(pokedexNumber, formId);
  }
  private themeRenderer = sharedThemeRenderer;
  private metalGymBgCache: { key: string; canvas: HTMLCanvasElement } | null = null;

  // Pool reutilizável para Y-Sorting sem alocar arrays nem closures a cada frame
  private renderPool: RenderSlot[] = [];
  private renderCount = 0;

  private pushSlot(
    kind: RenderSlotKind,
    sortY: number,
    x: number,
    y: number,
    obstacle: Obstacle | null,
    fighter: Fighter | null,
    projectile: Projectile | null
  ): void {
    const idx = this.renderCount++;
    let slot = this.renderPool[idx];
    if (!slot) {
      slot = { kind, sortY, x, y, obstacle, fighter, projectile };
      this.renderPool[idx] = slot;
    } else {
      slot.kind = kind;
      slot.sortY = sortY;
      slot.x = x;
      slot.y = y;
      slot.obstacle = obstacle;
      slot.fighter = fighter;
      slot.projectile = projectile;
    }
  }

  private sortRenderSlots(): void {
    // Insertion sort in-place em ~10..25 itens: O(n) na prática e 0 alocações
    const pool = this.renderPool;
    const n = this.renderCount;
    for (let i = 1; i < n; i++) {
      const cur = pool[i];
      const curY = cur.sortY;
      let j = i - 1;
      while (j >= 0 && pool[j].sortY > curY) {
        pool[j + 1] = pool[j];
        j--;
      }
      pool[j + 1] = cur;
    }
  }

  public render(ctx: CanvasRenderingContext2D, state: ArenaState, vfx?: BattleVfxManager): void {
    const w = state.worldWidth;
    const h = state.worldHeight;
    ctx.imageSmoothingEnabled = false;

    const hasShake = state.screenShake > 0;
    if (hasShake) {
      ctx.save();
      const shakeX = (Math.random() - 0.5) * state.screenShake * 13;
      const shakeY = (Math.random() - 0.5) * state.screenShake * 13;
      ctx.translate(shakeX, shakeY);
    }

    // 1. Cenário estático pré-renderizado em OffscreenCanvas (único drawImage!)
    const isMetalGym = state.theme === 'METAL_GYM';
    let terrainPair: { bg: CanvasImageSource; fg: CanvasImageSource } | null = null;
    if (isMetalGym) {
      ctx.drawImage(this.getMetalGymBg(w, h, state.bounds), 0, 0);
    } else {
      terrainPair = this.themeRenderer.getTerrainPair(state.theme, w, h, state.bounds);
      ctx.drawImage(terrainPair.bg, 0, 0);
    }

    // 2. Marcas temporárias de batalha no solo (decals)
    if (state.decals.length > 0) {
      this.drawGroundDecals(ctx, state.decals);
    }

    // 3. Indicador visual de mira (alcance Físico perto + Especial longe), telegraphs de ataque e efeitos de chão
    if (
      state.status === 'ONGOING' &&
      !state.playerSwitchAnim &&
      state.player.hp > 0 &&
      state.player.anim.state !== 'FAINT'
    ) {
      this.drawAimIndicator(ctx, state);
    }
    if (state.telegraphs.length > 0) {
      this.drawTelegraphs(ctx, state.telegraphs);
    }
    if (
      state.status === 'ONGOING' &&
      !state.opponentSwitchAnim &&
      state.opponent.hp > 0 &&
      state.opponent.anim.state !== 'FAINT' &&
      state.enemyAi.state === 'ATTACKING' &&
      state.enemyAi.attackWindupTimer > 0 &&
      state.enemyAi.telegraphShape !== 'NONE'
    ) {
      this.drawEnemyAiTelegraph(ctx, state);
    }
    if (state.voidHoles.length > 0) {
      this.drawDarkVoidHoles(ctx, state.voidHoles, state.elapsed);
    }
    if (state.metalSmokeClouds.length > 0) {
      this.drawMetalSmokeClouds(ctx, state.metalSmokeClouds, state.elapsed);
    }
    if (state.areaEffects.length > 0) {
      this.drawAreaEffects(ctx, state.areaEffects);
    }
    if (vfx) {
      vfx.renderGroundLayer(ctx);
    }

    // 4. Y-Sorting 2.5D sem alocações por frame
    this.renderCount = 0;

    const playerOnLeft = state.pvpLocalSide !== 'GUEST';
    const playerTrainerX = playerOnLeft ? state.bounds.left - 44 : state.bounds.right + 56;
    const playerTrainerY = state.bounds.top + state.bounds.height * (playerOnLeft ? 0.52 : 0.48);
    this.pushSlot('TRAINER_PLAYER', playerTrainerY, playerTrainerX, playerTrainerY, null, null, null);

    if (state.opponentType === 'TRAINER' || state.opponentType === 'PVP') {
      const oppTrainerX = playerOnLeft ? state.bounds.right + 56 : state.bounds.left - 44;
      const oppTrainerY = state.bounds.top + state.bounds.height * (playerOnLeft ? 0.48 : 0.52);
      this.pushSlot('TRAINER_OPPONENT', oppTrainerY, oppTrainerX, oppTrainerY, null, null, null);
    }

    const obstacles = state.obstacles;
    for (let i = 0; i < obstacles.length; i++) {
      const obs = obstacles[i];
      this.pushSlot('OBSTACLE', obs.y, obs.x, obs.y, obs, null, null);
    }

    if (state.player.hp > 0 || state.player.anim.state === 'FAINT') {
      this.pushSlot('FIGHTER_PLAYER', state.player.y, state.player.x, state.player.y, null, state.player, null);
    }

    if (state.opponent.hp > 0 || state.opponent.anim.state === 'FAINT') {
      this.pushSlot('FIGHTER_OPPONENT', state.opponent.y, state.opponent.x, state.opponent.y, null, state.opponent, null);
    }

    const projectiles = state.projectiles;
    for (let i = 0; i < projectiles.length; i++) {
      const proj = projectiles[i];
      this.pushSlot('PROJECTILE', proj.y + 4, proj.x, proj.y, null, null, proj);
    }

    this.sortRenderSlots();
    for (let i = 0; i < this.renderCount; i++) {
      const slot = this.renderPool[i];
      switch (slot.kind) {
        case 'TRAINER_PLAYER':
          this.drawTrainer(ctx, slot.x, slot.y, 'PLAYER', playerOnLeft, state.elapsed, state.playerTrainerReact, state.trainerKey, state.playerCharacterId);
          break;
        case 'TRAINER_OPPONENT':
          this.drawTrainer(ctx, slot.x, slot.y, 'OPPONENT', !playerOnLeft, state.elapsed, state.opponentTrainerReact, state.trainerKey, state.playerCharacterId);
          break;
        case 'OBSTACLE':
          this.drawObstacle(ctx, slot.obstacle!, state);
          break;
        case 'FIGHTER_PLAYER':
          this.drawFighter(ctx, slot.fighter!, true, state.mouseWorld, state.playerSwitchAnim, playerOnLeft);
          break;
        case 'FIGHTER_OPPONENT':
          this.drawFighter(ctx, slot.fighter!, false, state.mouseWorld, state.opponentSwitchAnim, !playerOnLeft);
          break;
        case 'PROJECTILE':
          if (vfx) {
            vfx.renderProjectile(ctx, slot.projectile!);
          } else {
            this.drawProjectile(ctx, slot.projectile!);
          }
          break;
      }
    }

    // 4b. Moldura orgânica de primeiro plano na borda inferior (único drawImage!)
    if (terrainPair) {
      ctx.drawImage(terrainPair.fg, 0, 0);
    }

    // 4c. Camada superior de VFX de ataques em pixel art (cortes, mordidas, explosões, auras e partículas)
    if (vfx) {
      vfx.renderOverlayLayer(ctx);
    }

    // 5. Partículas de combate, atmosfera viva e números de dano
    if (state.particles.length > 0) {
      this.drawParticles(ctx, state);
    }
    this.drawAmbientAtmosphere(ctx, state, w, h);
    if (state.floatingTexts.length > 0) {
      this.drawFloatingTexts(ctx, state);
    }

    if (state.countdownTimer > 0 && state.status === 'ONGOING') {
      this.drawCountdown(ctx, state.countdownTimer, w, h);
    }

    if (hasShake) {
      ctx.restore();
    }

    // Última camada absoluta: cursor de alto contraste sempre acima de sprites, árvores, VFX e HUD do canvas
    if (state.status === 'ONGOING') {
      this.drawCrosshair(ctx, state.mouseWorld.x, state.mouseWorld.y, state.theme);
    }
  }

  private drawGroundDecals(ctx: CanvasRenderingContext2D, decals: GroundDecal[]): void {
    ctx.save();
    let dashActive = false;
    for (let i = 0; i < decals.length; i++) {
      const d = decals[i];
      ctx.globalAlpha = Math.min(1, d.life / 2.2) * 0.58;
      if (d.kind === 'SCORCH') {
        ctx.fillStyle = '#181412';
        ctx.beginPath();
        ctx.ellipse(d.x, d.y, d.radius, d.radius * 0.55, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#3b2618';
        ctx.beginPath();
        ctx.ellipse(d.x, d.y, d.radius * 0.65, d.radius * 0.35, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (d.kind === 'CRATER') {
        if (dashActive) {
          ctx.setLineDash(EMPTY_DASH);
          dashActive = false;
        }
        ctx.fillStyle = '#3e2d1d';
        ctx.beginPath();
        ctx.ellipse(d.x, d.y, d.radius, d.radius * 0.58, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#6b5138';
        ctx.lineWidth = 3;
        ctx.stroke();
      } else {
        if (!dashActive) {
          ctx.setLineDash(DECAL_DASH);
          dashActive = true;
        }
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.ellipse(d.x, d.y, d.radius, d.radius * 0.55, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  private drawTrainer(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    side: 'PLAYER' | 'OPPONENT',
    isLeftSide: boolean,
    elapsed: number,
    react: { state: TrainerReactState; timer: number },
    trainerKey?: string,
    playerCharacterId?: string
  ): void {
    ctx.fillStyle = 'rgba(10, 26, 14, 0.22)';
    ctx.beginPath();
    ctx.ellipse(x + 2, y + 6, 18, 7.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(8, 20, 12, 0.34)';
    ctx.beginPath();
    ctx.ellipse(x, y + 6, 13, 5.5, 0, 0, Math.PI * 2);
    ctx.fill();

    if (side === 'OPPONENT' && trainerKey === 'kaien-lavaridge-gym') {
      const sprite = getKaienBattleImage();
      if (sprite.complete && sprite.naturalWidth) {
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(sprite, x - 20, y - 56, 40, 56);
        return;
      }
    }
    const isYumi = side === 'OPPONENT' && trainerKey === 'yumi-petalburg-gym';
    const isLee = side === 'OPPONENT' && trainerKey === 'lee-rustboro-gym';
    const isMagnus = side === 'OPPONENT' && trainerKey === 'magnus-dewford-gym';
    const isDrZero = side === 'OPPONENT' && trainerKey === 'dr-zero-slateport';
    const isRoute110Guard = side === 'OPPONENT' && trainerKey === 'route110-passage-guard';
    const sheet =
      side === 'PLAYER'
        ? this.pixelAssets.getPlayerTrainerSheet(playerCharacterId)
        : isRoute110Guard
          ? this.pixelAssets.getRoute110GuardSheet() ?? this.pixelAssets.getRivalTrainerSheet()
        : isDrZero
          ? this.pixelAssets.getDrZeroTrainerSheet() ?? this.pixelAssets.getRivalTrainerSheet()
          : isMagnus
          ? this.pixelAssets.getMagnusTrainerSheet() ?? this.pixelAssets.getRivalTrainerSheet()
          : isYumi
            ? this.pixelAssets.getYumiTrainerSheet() ?? this.pixelAssets.getRivalTrainerSheet()
            : isLee
              ? this.pixelAssets.getLeeTrainerSheet() ?? this.pixelAssets.getRivalTrainerSheet()
              : this.pixelAssets.getRivalTrainerSheet();

    if (!sheet) return;

    const breath = Math.sin(elapsed * 3.4 + (side === 'PLAYER' ? 0 : 1.5));
    let rx = 0;
    let ry = breath * 1.3;
    let scaleY = 1 + breath * 0.025;
    let scaleX = 1 - breath * 0.018;

    if (react.state === 'COMMAND' && react.timer > 0) {
      const p = Math.sin((react.timer / 0.32) * Math.PI);
      rx = (isLeftSide ? 1 : -1) * p * 5;
      ry -= p * 4;
      scaleY = 1 + p * 0.06;
    } else if (react.state === 'FLINCH' && react.timer > 0) {
      const p = react.timer / 0.28;
      rx = (isLeftSide ? -1 : 1) * p * 4 + Math.sin(elapsed * 65) * 2 * p;
      scaleY = 0.93;
      scaleX = 1.06;
    }

    const drawH = 56;
    if (isRoute110Guard && sheet === this.pixelAssets.getRoute110GuardSheet()) {
      const drawW = Math.round(drawH * sheet.width / sheet.height);
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.translate(x + rx, y + 6 + ry);
      ctx.scale((isLeftSide ? -1 : 1) * scaleX, scaleY);
      ctx.drawImage(sheet, 0, 0, sheet.width, sheet.height, -drawW / 2, -drawH, drawW, drawH);
      ctx.restore();
      return;
    }
    if (isDrZero && sheet === this.pixelAssets.getDrZeroTrainerSheet()) {
      const drawW = Math.round(drawH * sheet.width / sheet.height);
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.translate(x + rx, y + 6 + ry);
      ctx.scale((isLeftSide ? -1 : 1) * scaleX, scaleY);
      ctx.drawImage(sheet, 0, 0, sheet.width, sheet.height, -drawW / 2, -drawH, drawW, drawH);
      ctx.restore();
      return;
    }
    if (isYumi && sheet === this.pixelAssets.getYumiTrainerSheet()) {
      const sw = sheet.width;
      const sh = sheet.height;
      const drawW = sh > 0 ? Math.round(drawH * (sw / sh)) : 32;
      ctx.save();
      ctx.translate(x + rx, y + 6 + ry);
      ctx.scale((isLeftSide ? -1 : 1) * scaleX, scaleY);
      ctx.drawImage(sheet, 0, 0, sw, sh, -drawW * 0.5, -drawH, drawW, drawH);
      ctx.restore();
      return;
    }

    if (isMagnus && sheet === this.pixelAssets.getMagnusTrainerSheet()) {
      const magnusDrawH = 62;
      const sw = sheet.width;
      const sh = sheet.height;
      const drawW = sh > 0 ? Math.round(magnusDrawH * (sw / sh)) : 36;
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.translate(x + rx, y + 6 + ry);
      // Sprite recortado já olha para a esquerda; espelha apenas se estiver no lado esquerdo.
      ctx.scale((isLeftSide ? -1 : 1) * scaleX, scaleY);
      ctx.drawImage(sheet, 0, 0, sw, sh, -drawW * 0.5, -magnusDrawH, drawW, magnusDrawH);
      ctx.restore();
      return;
    }

    if (isLee && sheet === this.pixelAssets.getLeeTrainerSheet()) {
      const leeDrawH = 56;
      const sw = sheet.width;
      const sh = sheet.height;
      const drawW = sh > 0 ? Math.round(leeDrawH * (sw / sh)) : 32;
      ctx.save();
      ctx.translate(x + rx, y + 6 + ry);
      // Frame do meio olha para a direita; no lado direito espelhamos para olhar para a esquerda.
      ctx.scale((isLeftSide ? 1 : -1) * scaleX, scaleY);
      ctx.drawImage(sheet, 0, 0, sw, sh, -drawW * 0.5, -leeDrawH, drawW, leeDrawH);
      ctx.restore();
      return;
    }

    const drawW = 28;
    ctx.save();
    ctx.translate(x + rx, y + 6 + ry);
    ctx.scale((isLeftSide ? -1 : 1) * scaleX, scaleY);
    ctx.drawImage(sheet, 32, 0, 16, 32, -drawW * 0.5, -drawH, drawW, drawH);
    ctx.restore();
  }

  private getMetalGymBg(width: number, height: number, bounds: ArenaState['bounds']): HTMLCanvasElement {
    const key = `${width}x${height}:${bounds.left},${bounds.top},${bounds.right},${bounds.bottom}`;
    if (this.metalGymBgCache?.key === key) {
      return this.metalGymBgCache.canvas;
    }
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const bgCtx = canvas.getContext('2d');
    if (bgCtx) {
      this.drawMetalGymArena(bgCtx, width, height, bounds);
    }
    this.metalGymBgCache = { key, canvas };
    return canvas;
  }

  private drawGearIcon(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    outerR: number,
    innerR: number,
    fill: string,
    outline: string,
    holeFill: string
  ): void {
    ctx.save();
    ctx.translate(cx, cy);
    const teeth = 8;
    const toothW = Math.max(4, outerR * 0.34);
    const toothH = Math.max(4, outerR * 0.34);

    // Outline pass
    ctx.fillStyle = outline;
    for (let i = 0; i < teeth; i++) {
      ctx.save();
      ctx.rotate((i * Math.PI) / 4);
      ctx.fillRect(-toothW * 0.5 - 2, -outerR - 2, toothW + 4, toothH + 4);
      ctx.restore();
    }
    ctx.beginPath();
    ctx.arc(0, 0, outerR * 0.78 + 2, 0, Math.PI * 2);
    ctx.fill();

    // Main silver body
    ctx.fillStyle = fill;
    for (let i = 0; i < teeth; i++) {
      ctx.save();
      ctx.rotate((i * Math.PI) / 4);
      ctx.fillRect(-toothW * 0.5, -outerR, toothW, toothH);
      ctx.restore();
    }
    ctx.beginPath();
    ctx.arc(0, 0, outerR * 0.78, 0, Math.PI * 2);
    ctx.fill();

    // Center hole
    ctx.fillStyle = outline;
    ctx.beginPath();
    ctx.arc(0, 0, innerR + 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = holeFill;
    ctx.beginPath();
    ctx.arc(0, 0, innerR, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawAmberLight(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    w: number,
    h: number,
    glowRadius: number
  ): void {
    const glow = ctx.createRadialGradient(cx, cy, 2, cx, cy, glowRadius);
    glow.addColorStop(0, 'rgba(255, 211, 107, 0.52)');
    glow.addColorStop(0.5, 'rgba(255, 159, 46, 0.18)');
    glow.addColorStop(1, 'rgba(255, 159, 46, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(cx - glowRadius, cy - glowRadius, glowRadius * 2, glowRadius * 2);

    ctx.fillStyle = '#181924';
    ctx.fillRect(cx - w / 2 - 2, cy - h / 2 - 2, w + 4, h + 4);
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(cx - w / 2, cy - h / 2, w, h);
    ctx.fillStyle = '#fde68a';
    ctx.fillRect(cx - w / 2 + 2, cy - h / 2 + 2, Math.max(2, w - 4), Math.max(2, h - 4));
  }

  private drawMetalGymArena(ctx: CanvasRenderingContext2D, width: number, height: number, bounds: ArenaState['bounds']): void {
    const wallHeight = Math.max(82, Math.round(bounds.top * 0.86));
    const sideWallW = Math.max(26, Math.round(bounds.left * 0.34));
    const bottomWallH = Math.max(28, Math.round((height - bounds.bottom) * 0.38));

    // 1. Piso de azulejos quadrados cinza-arroxeados (baseado em dewford-gym-interior.png)
    ctx.fillStyle = '#2d2f3e';
    ctx.fillRect(0, 0, width, height);

    const tileSize = 44;
    for (let y = wallHeight; y < height; y += tileSize) {
      const row = Math.floor((y - wallHeight) / tileSize);
      for (let x = sideWallW; x < width - sideWallW; x += tileSize) {
        const col = Math.floor((x - sideWallW) / tileSize);
        const checker = (row + col) % 2 === 0;
        const hash = ((row * 31 + col * 17) & 7);
        ctx.fillStyle = hash === 0 ? '#2b2d3c' : checker ? '#37394a' : '#313342';
        ctx.fillRect(x, y, tileSize, tileSize);
        // Rejunte escuro e leve chanfro superior
        ctx.strokeStyle = '#21232f';
        ctx.lineWidth = 2;
        ctx.strokeRect(x + 1, y + 1, tileSize - 2, tileSize - 2);
        ctx.fillStyle = 'rgba(205, 212, 232, 0.045)';
        ctx.fillRect(x + 3, y + 3, tileSize - 6, 2);
      }
    }

    // Sombra projetada da parede superior e laterais no piso
    const topShadow = ctx.createLinearGradient(0, wallHeight, 0, wallHeight + 22);
    topShadow.addColorStop(0, 'rgba(12, 13, 20, 0.55)');
    topShadow.addColorStop(1, 'rgba(12, 13, 20, 0)');
    ctx.fillStyle = topShadow;
    ctx.fillRect(sideWallW, wallHeight, width - sideWallW * 2, 22);

    // 2. Parede traseira (norte) com recuo escuro, brasão de engrenagem e estandartes
    ctx.fillStyle = '#181924';
    ctx.fillRect(0, 0, width, wallHeight);

    // Borda superior metálica clara
    ctx.fillStyle = '#c5c8d8';
    ctx.fillRect(0, 4, width, 10);
    ctx.fillStyle = '#8b90a4';
    ctx.fillRect(0, 14, width, 6);

    // Recuos escuros esquerdo/direito (onde ficam os estandartes) e central (engrenagem)
    const centerBayW = Math.min(width * 0.28, 280);
    const centerBayX = (width - centerBayW) / 2;
    const pillarW = Math.max(42, Math.round(width * 0.048));

    ctx.fillStyle = '#525669';
    ctx.fillRect(sideWallW, 20, width - sideWallW * 2, wallHeight - 28);

    // Alcoves laterais para os estandartes
    const sideAlcoveW = Math.max(90, centerBayX - pillarW - sideWallW - 12);
    for (const alcoveX of [sideWallW + 8, width - sideWallW - 8 - sideAlcoveW]) {
      ctx.fillStyle = '#2a2c3a';
      ctx.fillRect(alcoveX, 22, sideAlcoveW, wallHeight - 30);
      ctx.strokeStyle = '#181924';
      ctx.lineWidth = 3;
      ctx.strokeRect(alcoveX, 22, sideAlcoveW, wallHeight - 30);
    }

    // Pilares centrais com luzes âmbar
    for (const px of [centerBayX - pillarW, centerBayX + centerBayW]) {
      ctx.fillStyle = '#8d92a6';
      ctx.fillRect(px, 6, pillarW, wallHeight - 10);
      ctx.fillStyle = '#c5c8d8';
      ctx.fillRect(px + 3, 6, pillarW - 6, 12);
      ctx.strokeStyle = '#181924';
      ctx.lineWidth = 3;
      ctx.strokeRect(px, 6, pillarW, wallHeight - 10);
      this.drawAmberLight(ctx, px + pillarW / 2, wallHeight * 0.42, Math.min(24, pillarW * 0.54), 10, 46);
    }

    // Baía central com grande engrenagem prateada
    ctx.fillStyle = '#2a2c3a';
    ctx.fillRect(centerBayX, 20, centerBayW, wallHeight - 24);
    ctx.strokeStyle = '#181924';
    ctx.lineWidth = 3;
    ctx.strokeRect(centerBayX, 20, centerBayW, wallHeight - 24);
    const gearR = Math.min(centerBayW * 0.19, wallHeight * 0.34);
    this.drawGearIcon(ctx, width / 2, wallHeight * 0.44, gearR, gearR * 0.4, '#b8bccb', '#181924', '#2a2c3a');

    // Rodapé da parede norte
    ctx.fillStyle = '#434658';
    ctx.fillRect(sideWallW, wallHeight - 8, width - sideWallW * 2, 8);
    ctx.fillStyle = '#181924';
    ctx.fillRect(sideWallW, wallHeight - 2, width - sideWallW * 2, 2);

    // Estandartes amarelo-ouro com engrenagem
    for (const bx of [width * 0.22, width * 0.78]) {
      const bw = Math.min(54, width * 0.058);
      const bTop = 24;
      const bh = Math.max(42, wallHeight - 34);
      ctx.fillStyle = '#181924';
      ctx.beginPath();
      ctx.moveTo(bx - bw / 2 - 3, bTop - 2);
      ctx.lineTo(bx + bw / 2 + 3, bTop - 2);
      ctx.lineTo(bx + bw / 2 + 3, bTop + bh - 10);
      ctx.lineTo(bx, bTop + bh + 4);
      ctx.lineTo(bx - bw / 2 - 3, bTop + bh - 10);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#252836';
      ctx.beginPath();
      ctx.moveTo(bx - bw / 2, bTop);
      ctx.lineTo(bx + bw / 2, bTop);
      ctx.lineTo(bx + bw / 2, bTop + bh - 12);
      ctx.lineTo(bx, bTop + bh);
      ctx.lineTo(bx - bw / 2, bTop + bh - 12);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = '#eab308';
      ctx.lineWidth = 3.5;
      ctx.stroke();

      this.drawGearIcon(ctx, bx, bTop + bh * 0.44, Math.min(11, bw * 0.24), 4, '#c5c8d8', '#181924', '#252836');
    }

    // 3. Plataforma elevada central (dais) + escada acima da área de combate
    const daisW = Math.min(centerBayW * 0.88, 220);
    const daisH = 26;
    const daisX = (width - daisW) / 2;
    const daisY = wallHeight - 16;

    // Face frontal do dais
    ctx.fillStyle = '#181924';
    ctx.fillRect(daisX - 3, daisY - 3, daisW + 6, daisH + 14);
    ctx.fillStyle = '#6c7084';
    ctx.fillRect(daisX, daisY + daisH - 4, daisW, 12);
    // Tampo prateado do dais
    ctx.fillStyle = '#a8acc0';
    ctx.fillRect(daisX, daisY, daisW, daisH);
    ctx.strokeStyle = '#c5c8d8';
    ctx.lineWidth = 2;
    ctx.strokeRect(daisX + 2, daisY + 2, daisW - 4, daisH - 4);
    // 4 luzes âmbar nos cantos do dais
    for (const [lx, ly] of [
      [daisX + 10, daisY + 7],
      [daisX + daisW - 10, daisY + 7],
      [daisX + 10, daisY + daisH - 7],
      [daisX + daisW - 10, daisY + daisH - 7],
    ]) {
      this.drawAmberLight(ctx, lx, ly, 7, 5, 18);
    }
    // Escadinha central descendo do dais
    const stairW = Math.round(daisW * 0.36);
    const stairX = (width - stairW) / 2;
    for (let s = 0; s < 3; s++) {
      const sy = daisY + daisH + s * 6;
      ctx.fillStyle = '#181924';
      ctx.fillRect(stairX - 2, sy, stairW + 4, 7);
      ctx.fillStyle = s % 2 === 0 ? '#9aa0b4' : '#787d91';
      ctx.fillRect(stairX, sy + 1, stairW, 5);
    }

    // 4. Paredes laterais (oeste e leste) com pilares e luzes âmbar verticais
    for (const isRight of [false, true]) {
      const wx = isRight ? width - sideWallW : 0;
      ctx.fillStyle = '#181924';
      ctx.fillRect(wx, 0, sideWallW, height);
      ctx.fillStyle = '#6e7386';
      ctx.fillRect(isRight ? wx + 4 : wx + 2, 12, sideWallW - 6, height - 24);
      ctx.fillStyle = '#b4b8c8';
      ctx.fillRect(isRight ? wx + 4 : wx + sideWallW - 10, 12, 6, height - 24);

      // Contraforte central lateral (como no interior do ginásio)
      const buttressY = height * 0.44;
      const buttressH = 54;
      ctx.fillStyle = '#181924';
      ctx.fillRect(wx, buttressY - 3, sideWallW + 4 * (isRight ? 0 : 1), buttressH + 6);
      ctx.fillStyle = '#a8acc0';
      ctx.fillRect(wx + 2, buttressY, sideWallW - 4, buttressH * 0.55);
      ctx.fillStyle = '#5a5e70';
      ctx.fillRect(wx + 2, buttressY + buttressH * 0.55, sideWallW - 4, buttressH * 0.45);

      // 2 luzes âmbar verticais em cada parede lateral
      for (const ly of [height * 0.3, height * 0.68]) {
        this.drawAmberLight(ctx, wx + sideWallW * 0.5, ly, 8, 20, 44);
      }
    }

    // 5. Parede sul (inferior) com tapete de entrada Pokébola
    const botY = height - bottomWallH;
    ctx.fillStyle = '#181924';
    ctx.fillRect(0, botY, width, bottomWallH);
    ctx.fillStyle = '#b4b8c8';
    ctx.fillRect(sideWallW, botY + 3, width - sideWallW * 2, 7);
    ctx.fillStyle = '#5e6274';
    ctx.fillRect(sideWallW, botY + 10, width - sideWallW * 2, bottomWallH - 12);

    const matW = 68;
    const matH = bottomWallH - 2;
    const matX = (width - matW) / 2;
    ctx.fillStyle = '#181924';
    ctx.fillRect(matX - 3, botY - 2, matW + 6, matH + 4);
    ctx.fillStyle = '#c5c8d8';
    ctx.fillRect(matX, botY, matW, matH);
    ctx.fillStyle = '#9aa0b4';
    ctx.fillRect(matX + 4, botY + 3, matW - 8, matH - 6);
    ctx.strokeStyle = '#6e7386';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(width / 2, botY + matH * 0.52, Math.min(10, matH * 0.32), 0, Math.PI * 2);
    ctx.stroke();

    // 6. Anel metálico central de batalha (referência visual limpa no piso)
    ctx.save();
    const centerX = (bounds.left + bounds.right) / 2;
    const centerY = (bounds.top + bounds.bottom) / 2;
    ctx.strokeStyle = 'rgba(24, 25, 36, 0.72)';
    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.ellipse(centerX, centerY, bounds.width * 0.34, bounds.height * 0.33, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(180, 184, 200, 0.45)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(centerX, centerY, bounds.width * 0.34, bounds.height * 0.33, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 211, 107, 0.46)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(centerX, centerY, bounds.width * 0.29, bounds.height * 0.27, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255, 211, 107, 0.78)';
    for (const side of [-1, 1]) {
      ctx.fillRect(centerX + side * bounds.width * 0.32 - 6, centerY - 3, 12, 6);
      ctx.fillRect(centerX - 3, centerY + side * bounds.height * 0.31 - 6, 6, 12);
    }
    ctx.restore();

    // 7. 4 caixotes metálicos 3D com "X" nos cantos (como no interior do ginásio)
    const crateSize = Math.max(30, Math.min(44, Math.round(width * 0.042)));
    for (const [cx, cy] of [
      [bounds.left + 32, bounds.top + 38],
      [bounds.right - 32, bounds.top + 38],
      [bounds.left + 42, bounds.bottom - 34],
      [bounds.right - 42, bounds.bottom - 34],
    ]) {
      const x0 = Math.round(cx - crateSize / 2);
      const y0 = Math.round(cy - crateSize / 2);
      // Sombra
      ctx.fillStyle = 'rgba(12, 13, 20, 0.45)';
      ctx.fillRect(x0 + 3, y0 + 6, crateSize, crateSize);
      // Contorno
      ctx.fillStyle = '#181924';
      ctx.fillRect(x0 - 2, y0 - 2, crateSize + 4, crateSize + 8);
      // Face frontal 3D
      ctx.fillStyle = '#565a6e';
      ctx.fillRect(x0, y0 + crateSize - 4, crateSize, 8);
      // Tampo superior
      ctx.fillStyle = '#b4b8c8';
      ctx.fillRect(x0, y0, crateSize, crateSize - 4);
      // Miolo rebaixado
      ctx.fillStyle = '#8e93a6';
      ctx.fillRect(x0 + 5, y0 + 5, crateSize - 10, crateSize - 14);
      ctx.strokeStyle = '#5e6273';
      ctx.lineWidth = 2;
      ctx.strokeRect(x0 + 5, y0 + 5, crateSize - 10, crateSize - 14);
      // X metálico
      ctx.strokeStyle = '#c8ccd8';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(x0 + 8, y0 + 8);
      ctx.lineTo(x0 + crateSize - 8, y0 + crateSize - 12);
      ctx.moveTo(x0 + crateSize - 8, y0 + 8);
      ctx.lineTo(x0 + 8, y0 + crateSize - 12);
      ctx.stroke();
      // 4 rebites nos cantos
      ctx.fillStyle = '#434658';
      ctx.fillRect(x0 + 2, y0 + 2, 3, 3);
      ctx.fillRect(x0 + crateSize - 5, y0 + 2, 3, 3);
      ctx.fillRect(x0 + 2, y0 + crateSize - 9, 3, 3);
      ctx.fillRect(x0 + crateSize - 5, y0 + crateSize - 9, 3, 3);
    }
  }

  private drawObstacle(ctx: CanvasRenderingContext2D, obs: Obstacle, state: ArenaState): void {
    const isTree = obs.kind === 'TREE';
    const shadowRx = isTree ? obs.radius * 1.75 : obs.radius * 1.35;
    const shadowRy = isTree ? obs.radius * 0.72 : obs.radius * 0.56;
    ctx.fillStyle = 'rgba(10, 26, 14, 0.22)';
    ctx.beginPath();
    ctx.ellipse(obs.x + 7, obs.y + obs.radius * 0.36, shadowRx, shadowRy, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(8, 20, 12, 0.28)';
    ctx.beginPath();
    ctx.ellipse(obs.x + 4, obs.y + obs.radius * 0.32, shadowRx * 0.68, shadowRy * 0.68, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.translate(Math.round(obs.x), Math.round(obs.y));
    if (obs.flipX) ctx.scale(-1, 1);

    if (isTree) {
      const tree = this.themeRenderer.getTreeSprites(obs.variant);
      const scale = tree.baseScale;
      const tw = tree.trunk.width * scale;
      const th = tree.trunk.height * scale;
      const cw = tree.canopy.width * scale;
      const ch = tree.canopy.height * scale;

      ctx.drawImage(tree.trunk, -tw * 0.5, -th + 10, tw, th);

      const halfCw = cw * 0.56;
      const chBound = ch * 0.95;
      if (
        isFighterBehindTree(state.player, obs, halfCw, chBound) ||
        isFighterBehindTree(state.opponent, obs, halfCw, chBound)
      ) {
        ctx.globalAlpha = 0.52;
      }
      ctx.drawImage(tree.canopy, -cw * 0.5, -ch - tree.canopyOffsetY * scale + 10, cw, ch);
    } else if (obs.kind === 'LOG') {
      const log = this.themeRenderer.getDetailedLogSprite(obs.variant);
      const scale = 2.45;
      const lw = log.width * scale;
      const lh = log.height * scale;
      ctx.drawImage(log, -lw * 0.5, -lh + obs.radius * 0.58, lw, lh);
    } else if (obs.kind === 'PILLAR') {
      const pillar = this.themeRenderer.getPillarSprite(state.theme, obs.variant);
      const scale = 2.8;
      const pw = pillar.width * scale;
      const ph = pillar.height * scale;
      ctx.drawImage(pillar, -pw * 0.5, -ph + obs.radius * 0.62, pw, ph);
    } else {
      const rock = this.themeRenderer.getMossyRockSprite(state.theme, obs.variant);
      const scale = 2.45;
      const rw = rock.width * scale;
      const rh = rock.height * scale;
      ctx.drawImage(rock, -rw * 0.5, -rh + obs.radius * 0.62, rw, rh);
    }

    ctx.restore();
  }

  private selectDirectionalClip(
    pack: DirectionalPokemonPack,
    animState: AnimState
  ): { clip: DirectionalClip; speedMul: number; loop: boolean } | null {
    if (animState === 'ATTACK' && pack.clips.attack) {
      return {
        clip: pack.clips.attack,
        speedMul: Math.max(1.3, pack.clips.attack.totalDuration / 0.26),
        loop: false,
      };
    }
    if ((animState === 'HURT' || animState === 'FAINT') && pack.clips.hurt) {
      return { clip: pack.clips.hurt, speedMul: 1.0, loop: true };
    }
    if (animState === 'DASH' && pack.clips.walk) {
      return { clip: pack.clips.walk, speedMul: 2.0, loop: true };
    }
    if (animState === 'RUN' && pack.clips.walk) {
      return { clip: pack.clips.walk, speedMul: 1.35, loop: true };
    }
    const idleClip = pack.clips.idle ?? pack.clips.walk;
    return idleClip ? { clip: idleClip, speedMul: 1.0, loop: true } : null;
  }

  private resolveFallbackPokemonAsset(fighter: Fighter): { asset: SpriteAsset; isLocalSheet: boolean } {
    const pokedexId = fighter.pokemon.species.pokedex_number;
    const animated = this.pixelAssets.getAnimatedPokemon(pokedexId);

    if (animated.status === 'ready' && animated.frames.length > 0 && animated.sheet) {
      return { asset: animated, isLocalSheet: true };
    }

    const useBack = fighter.facingDir === 'up';
    const fallbackUrl = useBack
      ? fighter.pokemon.species.sprite_back_url || fighter.pokemon.species.sprite_front_url
      : fighter.pokemon.species.sprite_front_url;
    const cleanUrl = this.pixelAssets.getCleanPixelSpriteUrl(pokedexId, useBack, fallbackUrl);
    const trimmed = this.pixelAssets.getTrimmedStaticSprite(cleanUrl);

    return { asset: trimmed, isLocalSheet: false };
  }

  private computeSpriteSize(frameW: number, frameH: number): { drawW: number; drawH: number } {
    let drawH = TARGET_POKEMON_HEIGHT;
    let drawW = drawH * (frameW / Math.max(1, frameH));
    if (drawW > MAX_POKEMON_WIDTH) {
      drawW = MAX_POKEMON_WIDTH;
      drawH = drawW / Math.max(0.25, frameW / Math.max(1, frameH));
    }
    return { drawW, drawH };
  }

  private drawFighter(
    ctx: CanvasRenderingContext2D,
    fighter: Fighter,
    isPlayer: boolean,
    mouseWorld: { x: number; y: number },
    switchAnim: SwitchTransition | null,
    isOnLeftSide: boolean
  ): void {
    const pokedexId = fighter.pokemon.species.pokedex_number;
    const overrideImage = fighter.visualOverrideUrl
      ? this.visualOverrideImages.get(fighter.visualOverrideUrl) ?? null
      : null;
    const useVisualOverride = Boolean(overrideImage?.complete && overrideImage.naturalWidth > 0);
    const dirPack = useVisualOverride
      ? { status: 'missing' as const, refContentHeight: 24, drawScale: 2, clips: {} }
      : this.pixelAssets.getDirectionalPokemon(pokedexId, fighter.visualOverrideFormId);
    const useDirectional = dirPack.status === 'ready';
    const fallback = useDirectional || useVisualOverride ? null : this.resolveFallbackPokemonAsset(fighter);
    const a = fighter.anim;

    // 1. Efeito de impulso e rastro translúcido do Dash na cor do tipo
    if (fighter.dashTimer > 0) {
      ctx.save();
      ctx.globalAlpha = 0.55;
      const tailX = -fighter.dashDirX;
      const tailY = -fighter.dashDirY;
      const perpX = -tailY;
      const perpY = tailX;
      const afterLen = fighter.afterimages.length;
      const streakColor = afterLen > 0 ? fighter.afterimages[afterLen - 1].tintColor : '#fef08a';
      ctx.strokeStyle = streakColor;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      for (let oi = -1; oi <= 1; oi++) {
        const offset = oi * 10;
        const sx = fighter.x + perpX * offset + tailX * 8;
        const sy = fighter.y - fighter.z - 12 + perpY * offset + tailY * 8;
        const len = 22 - Math.abs(offset) * 0.5;
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx + tailX * len, sy + tailY * len);
      }
      ctx.stroke();
      ctx.restore();
    }

    const afterimages = fighter.afterimages;
    if (afterimages.length > 0) {
      for (let i = 0; i < afterimages.length; i++) {
        const ghost = afterimages[i];
        if (useDirectional) {
          const clipSel = this.selectDirectionalClip(dirPack, 'DASH');
          if (clipSel) {
            const dir8 = angleToDir8(ghost.facingAngle);
            const dirFrames = clipSel.clip.directions[dir8];
            if (dirFrames && dirFrames.length > 0) {
              const gFrame = dirFrames[ghost.frameIdx % dirFrames.length];
              const sc = dirPack.drawScale;
              const drawW = gFrame.width * sc;
              const drawH = gFrame.height * sc;
              const tintedAtlas = this.pixelAssets.getTintedAtlas(clipSel.clip.sheet, ghost.tintColor);

              ctx.save();
              ctx.globalAlpha = ghost.alpha * 0.48;
              ctx.translate(ghost.x, ghost.y - ghost.z + 5);
              ctx.scale(1.14, 0.88);
              ctx.drawImage(
                tintedAtlas,
                gFrame.sx,
                gFrame.sy,
                gFrame.sw,
                gFrame.sh,
                -drawW * 0.5 + gFrame.anchorOffsetX * sc,
                -drawH - gFrame.anchorLiftY * sc,
                drawW,
                drawH
              );
              ctx.restore();
            }
          }
        } else if (fallback && fallback.asset.status === 'ready' && fallback.asset.sheet && fallback.asset.frames.length > 0) {
          const gFrame = fallback.asset.frames[ghost.frameIdx % fallback.asset.frames.length];
          const { drawW, drawH } = this.computeSpriteSize(gFrame.width, gFrame.height);
          const shouldFlip = fallback.isLocalSheet
            ? ghost.facingDir === 'right' || (!ghost.flipX && ghost.facingDir !== 'left')
            : ghost.flipX && ghost.facingDir !== 'up';
          const tintedAtlas = this.pixelAssets.getTintedAtlas(fallback.asset.sheet, ghost.tintColor);

          ctx.save();
          ctx.globalAlpha = ghost.alpha * 0.45;
          ctx.translate(ghost.x, ghost.y - ghost.z + 4);
          ctx.scale(shouldFlip ? -1.12 : 1.12, 0.9);
          ctx.drawImage(tintedAtlas, gFrame.sx, gFrame.sy, gFrame.sw, gFrame.sh, -drawW * 0.5, -drawH, drawW, drawH);
          ctx.restore();
        }
      }
    }

    // 2. Sombra elíptica semitransparente em 2 camadas ancorando o Pokémon ao solo (profundidade 3/4)
    const shadowScale = Math.max(0.66, 1 - fighter.z * 0.022);
    const shadowAlphaMul = Math.max(0.55, 1 - fighter.z * 0.025);
    const shadowRx = fighter.radius * 1.24 * shadowScale;
    const shadowRy = fighter.radius * 0.5 * shadowScale;
    const prevAlpha = ctx.globalAlpha;
    ctx.globalAlpha = shadowAlphaMul;
    ctx.fillStyle = 'rgba(10, 26, 14, 0.24)';
    ctx.beginPath();
    ctx.ellipse(fighter.x + 2, fighter.y + 6, shadowRx * 1.12, shadowRy * 1.12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(8, 20, 11, 0.42)';
    ctx.beginPath();
    ctx.ellipse(fighter.x, fighter.y + 5.5, shadowRx * 0.84, shadowRy * 0.84, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = prevAlpha;

    // 3. Anel tático discreto + seta direcional apontando para o mouse
    if (a.state !== 'FAINT') {
      ctx.strokeStyle = isPlayer ? 'rgba(52, 211, 153, 0.72)' : 'rgba(244, 63, 94, 0.72)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(fighter.x, fighter.y + 5.5, fighter.radius * 1.26, fighter.radius * 0.54, 0, 0, Math.PI * 2);
      ctx.stroke();

      if (isPlayer) {
        const aimAngle = Math.atan2(mouseWorld.y - fighter.y, mouseWorld.x - fighter.x);
        const ax = fighter.x + Math.cos(aimAngle) * (fighter.radius + 14);
        const ay = fighter.y + Math.sin(aimAngle) * (fighter.radius + 14) * 0.7 + 4;

        ctx.save();
        ctx.translate(ax, ay);
        ctx.rotate(aimAngle);
        ctx.fillStyle = '#e5c158';
        ctx.strokeStyle = '#101b19';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(8, 0);
        ctx.lineTo(-4, -5);
        ctx.lineTo(-2, 0);
        ctx.lineTo(-4, 5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }

    // Slow ring
    if (fighter.slowTimer > 0 && a.state !== 'FAINT') {
      ctx.strokeStyle = '#60a5fa';
      ctx.lineWidth = 2.5;
      ctx.setLineDash(SLOW_DASH);
      ctx.beginPath();
      ctx.ellipse(fighter.x, fighter.y + 5.5, fighter.radius * 1.5, fighter.radius * 0.72, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash(EMPTY_DASH);
    }

    // 4. Sprite Top-Down 3/4 lateralizado desenhado direto do atlas GPU
    let visualHeight = TARGET_POKEMON_HEIGHT;

    // Modificadores visuais para animação de troca com Pokébola (RECALL encolhe vermelho / DEPLOY surge do flash)
    let switchScale = 1;
    let switchLiftY = 0;
    let switchTint: 'NONE' | 'RED' | 'WHITE' = 'NONE';
    let hideSpriteForPokeball = false;

    if (switchAnim) {
      if (switchAnim.phase === 'RECALL') {
        const p = Math.max(0, Math.min(1, switchAnim.elapsed / Math.max(0.01, switchAnim.recallDuration)));
        switchScale = Math.max(0.08, 1 - p * 0.9);
        switchLiftY = -p * 12;
        switchTint = 'RED';
      } else {
        const p = Math.max(0, Math.min(1, switchAnim.elapsed / Math.max(0.01, switchAnim.deployDuration)));
        if (p < 0.28) {
          hideSpriteForPokeball = true;
        } else {
          const emerge = (p - 0.28) / 0.72;
          switchScale = 0.22 + emerge * 0.78 + Math.sin(emerge * Math.PI) * 0.14;
          if (emerge < 0.35) {
            switchTint = 'WHITE';
          } else if (emerge < 0.62) {
            switchTint = 'RED';
          }
        }
      }
    }

    if (!hideSpriteForPokeball) {
      ctx.save();
      ctx.translate(fighter.x + a.offsetX, fighter.y - fighter.z + 5.5 + a.offsetY + switchLiftY);
      if (a.rotation !== 0) ctx.rotate(a.rotation);

      if (a.state === 'FAINT') {
        ctx.globalAlpha = Math.max(0.1, a.faintTimer / Math.max(0.01, a.faintDuration));
      } else if (!switchAnim && fighter.invulnTimer > 0 && Math.floor(fighter.animTime * 16) % 2 === 0) {
        // Efeito de piscar (opacidade alternada) durante os i-frames pós-troca / invulnerabilidade
        ctx.globalAlpha = 0.36;
      }

      if (useVisualOverride && overrideImage) {
        const drawH = 58;
        const drawW = Math.min(MAX_POKEMON_WIDTH, drawH * (overrideImage.naturalWidth / Math.max(1, overrideImage.naturalHeight)));
        visualHeight = drawH;
        const shouldFlip = fighter.flipX && fighter.facingDir !== 'up';
        ctx.scale((shouldFlip ? -1 : 1) * a.scaleX * switchScale, a.scaleY * switchScale);
        ctx.drawImage(overrideImage, -drawW * 0.5, -drawH, drawW, drawH);
      } else if (useDirectional) {
        const clipSel = this.selectDirectionalClip(dirPack, a.state);
        if (clipSel) {
          const dir8 = angleToDir8(fighter.visualAngle);
          const sampleTime = a.state === 'ATTACK' ? a.stateTime : fighter.animTime;
          const { frame } = sampleDirectionalFrame(
            clipSel.clip,
            dir8,
            sampleTime,
            clipSel.speedMul,
            clipSel.loop
          );
          const sc = dirPack.drawScale;
          const drawW = frame.width * sc;
          const drawH = frame.height * sc;
          visualHeight = Math.max(40, dirPack.refContentHeight * sc);

          ctx.scale(a.scaleX * switchScale, a.scaleY * switchScale);

          const dx = -drawW * 0.5 + frame.anchorOffsetX * sc;
          const dy = -drawH - frame.anchorLiftY * sc;
          const atlas =
            switchTint === 'RED'
              ? this.pixelAssets.getTintedAtlas(clipSel.clip.sheet, '#ef4444')
              : switchTint === 'WHITE' || fighter.hitFlashTimer > 0
              ? clipSel.clip.flashSheet
              : clipSel.clip.sheet;
          ctx.drawImage(atlas, frame.sx, frame.sy, frame.sw, frame.sh, dx, dy, drawW, drawH);
        }
      } else if (fallback && fallback.asset.status === 'ready' && fallback.asset.sheet && fallback.asset.frames.length > 0) {
        const fps = a.state === 'RUN' ? 11 : a.state === 'DASH' ? 14 : 5;
        const frameIdx = Math.floor(fighter.animTime * fps) % fallback.asset.frames.length;
        const frame = fallback.asset.frames[frameIdx];
        const { drawW, drawH } = this.computeSpriteSize(frame.width, frame.height);
        visualHeight = drawH;

        // Ciclo estilo Pokémon Emerald (2 frames de pulso + leve flutuação) para sprites estáticos FireRed/Emerald
        const emeraldStep = !fallback.isLocalSheet && a.state !== 'FAINT'
          ? Math.floor(fighter.animTime * 2.8) % 2
          : 0;
        const emeraldSX = emeraldStep === 1 ? 1.035 : 1.0;
        const emeraldSY = emeraldStep === 1 ? 0.965 : 1.0;
        const emeraldLiftY = emeraldStep === 1 ? -1.5 : 0;

        const shouldFlip = fallback.isLocalSheet
          ? fighter.facingDir === 'right' || (!fighter.flipX && fighter.facingDir !== 'left')
          : fighter.flipX && fighter.facingDir !== 'up';

        ctx.scale(
          (shouldFlip ? -1 : 1) * a.scaleX * emeraldSX * switchScale,
          a.scaleY * emeraldSY * switchScale
        );
        const atlas =
          switchTint === 'RED'
            ? this.pixelAssets.getTintedAtlas(fallback.asset.sheet, '#ef4444')
            : (switchTint === 'WHITE' || fighter.hitFlashTimer > 0) && fallback.asset.flashSheet
            ? fallback.asset.flashSheet
            : fallback.asset.sheet;
        ctx.drawImage(atlas, frame.sx, frame.sy, frame.sw, frame.sh, -drawW * 0.5, -drawH + emeraldLiftY, drawW, drawH);
      } else {
        ctx.scale(switchScale, switchScale);
        ctx.fillStyle =
          switchTint === 'RED'
            ? '#ef4444'
            : switchTint === 'WHITE' || fighter.hitFlashTimer > 0
            ? '#ffffff'
            : isPlayer
            ? '#34d399'
            : '#f43f5e';
        ctx.beginPath();
        ctx.ellipse(0, -14, 13, 12, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 4b. Efeito visual de Pokébola (flash vermelho de recolhimento / Pokébola abrindo com flash branco/vermelho)
    if (switchAnim) {
      this.drawSwitchPokeballFx(ctx, fighter, switchAnim, isOnLeftSide);
    }

    // 5. Mini barra de HP acima do Pokémon (com rastro de dano)
    if (a.state !== 'FAINT' && !switchAnim) {
      const barW = 44;
      const bx = fighter.x - barW * 0.5;
      const by = fighter.y - fighter.z - visualHeight - 10;
      const pct = Math.max(0, Math.min(1, fighter.hp / Math.max(1, fighter.maxHp)));
      const trailPct = Math.max(pct, Math.min(1, fighter.trailHp / Math.max(1, fighter.maxHp)));

      ctx.fillStyle = '#0e1715';
      ctx.fillRect(bx - 1, by - 1, barW + 2, 7);
      ctx.fillStyle = '#253330';
      ctx.fillRect(bx, by, barW, 5);
      ctx.fillStyle = '#fef08a';
      ctx.fillRect(bx, by, barW * trailPct, 5);
      ctx.fillStyle = pct > 0.5 ? '#22c55e' : pct > 0.2 ? '#f59e0b' : '#ef4444';
      ctx.fillRect(bx, by, barW * pct, 5);
    }
  }

  private drawTelegraphs(ctx: CanvasRenderingContext2D, telegraphs: Telegraph[]): void {
    ctx.strokeStyle = '#fb7185';
    ctx.lineWidth = 2.5;
    for (let i = 0; i < telegraphs.length; i++) {
      const t = telegraphs[i];
      const progress = Math.min(1, t.elapsed / Math.max(0.01, t.duration));
      if (t.kind === 'CIRCLE') {
        ctx.fillStyle = 'rgba(225, 29, 72, 0.16)';
        ctx.beginPath();
        ctx.arc(t.x, t.y, t.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = 'rgba(225, 29, 72, 0.34)';
        ctx.beginPath();
        ctx.arc(t.x, t.y, t.radius * progress, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = 'rgba(225, 29, 72, 0.26)';
        ctx.beginPath();
        ctx.moveTo(t.x, t.y);
        ctx.arc(t.x, t.y, t.radius * progress, t.angle - t.spread * 0.5, t.angle + t.spread * 0.5);
        ctx.closePath();
        ctx.fill();
      }
    }
  }

  private drawSwitchPokeballFx(
    ctx: CanvasRenderingContext2D,
    fighter: Fighter,
    sw: SwitchTransition,
    isOnLeftSide: boolean
  ): void {
    const cx = fighter.x;
    const cy = fighter.y - 16;

    ctx.save();

    if (sw.phase === 'RECALL') {
      // Flash vermelho rápido encolhendo e recolhendo o Pokémon em energia carmesim
      const p = Math.max(0, Math.min(1, sw.elapsed / Math.max(0.01, sw.recallDuration)));
      const orbR = Math.max(4, (1 - p * 0.65) * 26);

      ctx.globalAlpha = 0.42 * (1 - p * 0.4);
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.arc(cx, cy, orbR * 1.45, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalAlpha = 0.85 * (1 - p * 0.35);
      ctx.fillStyle = '#fecaca';
      ctx.beginPath();
      ctx.arc(cx, cy, orbR * 0.65, 0, Math.PI * 2);
      ctx.fill();

      // Feixe vermelho vertical recolhendo
      ctx.globalAlpha = 0.72 * (1 - p * 0.5);
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = Math.max(2, (1 - p) * 9);
      ctx.beginPath();
      ctx.moveTo(cx, fighter.y + 4);
      ctx.lineTo(cx + (isOnLeftSide ? -24 : 24) * p, cy - 28 * p);
      ctx.stroke();

      ctx.restore();
      return;
    }

    // Fase DEPLOY: Pokébola abrindo + flash branco/vermelho revelando o novo Pokémon na mesma posição
    const p = Math.max(0, Math.min(1, sw.elapsed / Math.max(0.01, sw.deployDuration)));

    // 1. Animação curta da Pokébola abrindo (0..0.58)
    if (p < 0.62) {
      const openP = Math.max(0, Math.min(1, p / 0.45));
      const ballAlpha = p < 0.42 ? 1 : Math.max(0, 1 - (p - 0.42) / 0.2);
      const ballR = 11;
      const split = openP * 7;

      ctx.save();
      ctx.globalAlpha = ballAlpha;
      ctx.translate(cx, cy - 2);

      // Metade inferior branca abrindo para baixo
      ctx.save();
      ctx.translate(0, split * 0.65);
      ctx.fillStyle = '#f8fafc';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, ballR, 0, Math.PI);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // Metade superior vermelha abrindo e inclinando para cima
      ctx.save();
      ctx.translate(0, -split);
      ctx.rotate(-openP * 0.45);
      ctx.fillStyle = '#ef4444';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, ballR, Math.PI, Math.PI * 2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // Botão central iluminado
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(0, 0, 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.restore();
    }

    // 2. Flash branco/vermelho curto ao abrir a Pokébola
    const flashPeak = Math.sin(Math.min(1, p / 0.85) * Math.PI);
    if (flashPeak > 0.02) {
      const outerR = 12 + p * 36;
      ctx.globalAlpha = flashPeak * 0.55;
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalAlpha = flashPeak * 0.88;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(cx, cy, outerR * 0.62, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalAlpha = flashPeak * 0.8;
      ctx.strokeStyle = '#fecaca';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(cx, cy, outerR * 1.08, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.restore();
  }

  private drawEnemyAiTelegraph(ctx: CanvasRenderingContext2D, state: ArenaState): void {
    const enemy = state.opponent;
    const ai = state.enemyAi;
    const progress = Math.max(
      0,
      Math.min(1, 1 - ai.attackWindupTimer / Math.max(0.01, ai.attackWindupDuration))
    );

    ctx.save();

    // Pulso de preparação sob os pés do inimigo (somente para wind-up de ataque — sem barra para dash)
    const pulseRadius = enemy.radius * (1.28 + Math.sin(progress * Math.PI) * 0.32);
    ctx.strokeStyle = '#fb7185';
    ctx.lineWidth = 2.5;
    ctx.globalAlpha = 0.5 + progress * 0.45;
    ctx.beginPath();
    ctx.ellipse(enemy.x, enemy.y + 5.5, pulseRadius, pulseRadius * 0.48, 0, 0, Math.PI * 2);
    ctx.stroke();

    if (ai.telegraphShape === 'CONE') {
      const startAng = ai.lockedAngle - ai.telegraphSpread * 0.5;
      const endAng = ai.lockedAngle + ai.telegraphSpread * 0.5;

      // Borda externa fixa mostrando exatamente o alcance total do golpe
      ctx.globalAlpha = 0.15;
      ctx.fillStyle = '#e11d48';
      ctx.beginPath();
      ctx.moveTo(enemy.x, enemy.y);
      ctx.arc(enemy.x, enemy.y, ai.telegraphRadius, startAng, endAng);
      ctx.closePath();
      ctx.fill();

      // Preenchimento crescente sincronizado com o wind-up do ataque
      ctx.globalAlpha = 0.28 + progress * 0.22;
      ctx.fillStyle = '#f43f5e';
      ctx.beginPath();
      ctx.moveTo(enemy.x, enemy.y);
      ctx.arc(enemy.x, enemy.y, ai.telegraphRadius * progress, startAng, endAng);
      ctx.closePath();
      ctx.fill();

      ctx.globalAlpha = 0.85;
      ctx.strokeStyle = '#fb7185';
      ctx.lineWidth = 2;
      ctx.setLineDash(TELEGRAPH_DASH);
      ctx.beginPath();
      ctx.moveTo(enemy.x, enemy.y);
      ctx.arc(enemy.x, enemy.y, ai.telegraphRadius, startAng, endAng);
      ctx.closePath();
      ctx.stroke();
      ctx.setLineDash(EMPTY_DASH);
    } else if (ai.telegraphShape === 'LINE') {
      const dirX = Math.cos(ai.lockedAngle);
      const dirY = Math.sin(ai.lockedAngle);
      let maxLen = Math.min(ai.telegraphRadius, 560);

      for (let i = 0; i < state.obstacles.length; i++) {
        const obs = state.obstacles[i];
        const toObsX = obs.x - enemy.x;
        const toObsY = obs.y - enemy.y;
        const proj = toObsX * dirX + toObsY * dirY;
        if (proj <= 0 || proj >= maxLen) continue;
        const perpSq = toObsX * toObsX + toObsY * toObsY - proj * proj;
        const hitR = obs.radius + 6;
        if (perpSq < hitR * hitR) {
          const hitDist = Math.max(0, proj - Math.sqrt(hitR * hitR - perpSq));
          if (hitDist < maxLen) maxLen = hitDist;
        }
      }

      const startX = enemy.x + dirX * (enemy.radius + 6);
      const startY = enemy.y + dirY * (enemy.radius + 6);
      const endX = enemy.x + dirX * maxLen;
      const endY = enemy.y + dirY * maxLen;

      ctx.globalAlpha = 0.2 + progress * 0.22;
      ctx.strokeStyle = ai.telegraphColor;
      ctx.lineWidth = 12 * (1 - progress * 0.5) + 3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(startX, startY);
      ctx.lineTo(endX, endY);
      ctx.stroke();

      ctx.globalAlpha = 0.72 + progress * 0.26;
      ctx.strokeStyle = '#fecdd3';
      ctx.lineWidth = 2.2;
      ctx.setLineDash(TELEGRAPH_DASH);
      ctx.beginPath();
      ctx.moveTo(startX, startY);
      ctx.lineTo(endX, endY);
      ctx.stroke();
      ctx.setLineDash(EMPTY_DASH);
    } else if (ai.telegraphShape === 'RING') {
      const r = Math.max(24, ai.telegraphRadius);
      ctx.globalAlpha = 0.2 + progress * 0.2;
      ctx.fillStyle = ai.telegraphColor;
      ctx.beginPath();
      ctx.arc(enemy.x, enemy.y, r * progress, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalAlpha = 0.85;
      ctx.strokeStyle = ai.telegraphColor;
      ctx.lineWidth = 2.5;
      ctx.setLineDash(TELEGRAPH_DASH);
      ctx.beginPath();
      ctx.arc(enemy.x, enemy.y, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash(EMPTY_DASH);
    }

    ctx.restore();
  }

  private drawAimIndicator(ctx: CanvasRenderingContext2D, state: ArenaState): void {
    const p = state.player;
    const aim = state.aimPreview;
    const dx = state.mouseWorld.x - p.x;
    const dy = state.mouseWorld.y - p.y;
    const dist = Math.hypot(dx, dy);
    const angle = Math.atan2(dy, dx);

    ctx.save();

    // 1. Indicador de Curto Alcance (Físico - arco frontal translúcido na direção do cursor)
    const showPhysical = aim.highlightCategory
      ? aim.highlightCategory === 'physical'
      : aim.hasPhysical;
    if (showPhysical) {
      const r =
        aim.highlightCategory === 'physical' && aim.highlightRange
          ? aim.highlightRange
          : aim.physicalRange;
      const spread = Math.PI * 0.62;
      const accent =
        aim.highlightCategory === 'physical' && aim.highlightColor
          ? aim.highlightColor
          : '#f97316';
      const isHighlighted = aim.highlightCategory === 'physical';

      ctx.globalAlpha = isHighlighted ? 0.24 : 0.11;
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.arc(p.x, p.y, r, angle - spread * 0.5, angle + spread * 0.5);
      ctx.closePath();
      ctx.fill();

      ctx.globalAlpha = isHighlighted ? 0.72 : 0.34;
      ctx.strokeStyle = accent;
      ctx.lineWidth = isHighlighted ? 2.5 : 1.5;
      ctx.setLineDash(AIM_PHYS_DASH);
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, angle - spread * 0.5, angle + spread * 0.5);
      ctx.stroke();
      ctx.setLineDash(EMPTY_DASH);
    }

    // 2. Indicador de Longo Alcance (Especial - linha pontilhada + ponto de mira até o alcance máximo)
    const showSpecial = aim.highlightCategory
      ? aim.highlightCategory === 'special'
      : aim.hasSpecial;
    if (showSpecial) {
      const maxRange =
        aim.highlightCategory === 'special' && aim.highlightRange
          ? aim.highlightRange
          : aim.specialRange;
      const accent =
        aim.highlightCategory === 'special' && aim.highlightColor
          ? aim.highlightColor
          : '#38bdf8';
      const isHighlighted = aim.highlightCategory === 'special';
      const clampedDist = Math.min(dist, maxRange);
      const endX = p.x + Math.cos(angle) * clampedDist;
      const endY = p.y + Math.sin(angle) * clampedDist;

      ctx.globalAlpha = isHighlighted ? 0.65 : 0.28;
      ctx.strokeStyle = accent;
      ctx.lineWidth = isHighlighted ? 2.2 : 1.5;
      ctx.setLineDash(AIM_SPEC_DASH);
      ctx.beginPath();
      ctx.moveTo(p.x + Math.cos(angle) * (p.radius + 8), p.y + Math.sin(angle) * (p.radius + 8));
      ctx.lineTo(endX, endY);
      ctx.stroke();
      ctx.setLineDash(EMPTY_DASH);

      // Ponto/anel no alvo mirado dentro do alcance máximo
      ctx.globalAlpha = isHighlighted ? 0.75 : 0.38;
      ctx.beginPath();
      ctx.arc(endX, endY, isHighlighted ? 12 : 8, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 3. Indicador de Status (onda direcional ou anel no usuário quando em hover)
    if (aim.highlightCategory === 'status') {
      const accent = aim.highlightColor ?? '#cbd5e1';
      if (aim.highlightRange && aim.highlightRange > 0) {
        const spread = Math.PI * 0.56;
        ctx.globalAlpha = 0.2;
        ctx.fillStyle = accent;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.arc(p.x, p.y, aim.highlightRange, angle - spread * 0.5, angle + spread * 0.5);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.globalAlpha = 0.55;
        ctx.strokeStyle = accent;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 44, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  private drawMetalSmokeClouds(
    ctx: CanvasRenderingContext2D,
    clouds: ArenaState['metalSmokeClouds'],
    elapsed: number
  ): void {
    for (const cloud of clouds) {
      const fadeIn = Math.min(1, cloud.age / 0.55);
      const fadeOut = cloud.persistent ? 1 : Math.min(1, Math.max(0, (cloud.duration - cloud.age) / 0.5));
      const alpha = fadeIn * fadeOut;
      if (alpha <= 0.01) continue;

      ctx.save();
      ctx.globalAlpha = alpha;
      const r = cloud.radius;

      // Fumaça escura rente ao chão
      const baseGrad = ctx.createRadialGradient(cloud.x, cloud.y + 4, r * 0.1, cloud.x, cloud.y + 4, r * 1.15);
      baseGrad.addColorStop(0, 'rgba(8, 9, 13, 0.78)');
      baseGrad.addColorStop(0.55, 'rgba(20, 22, 29, 0.62)');
      baseGrad.addColorStop(1, 'rgba(30, 32, 40, 0)');
      ctx.fillStyle = baseGrad;
      ctx.beginPath();
      ctx.ellipse(cloud.x, cloud.y + 4, r * 1.15, r * 0.78, 0, 0, Math.PI * 2);
      ctx.fill();

      // Volutas de fumaça preta com movimento lento.
      const puffCount = 8;
      for (let i = 0; i < puffCount; i++) {
        const seedAng = cloud.id * 1.37 + (i * Math.PI * 2) / puffCount;
        const swirl = seedAng + elapsed * (0.65 + (i % 3) * 0.22);
        const orbitDist = r * (0.24 + 0.26 * Math.sin(elapsed * 1.4 + i * 1.9));
        const px = cloud.x + Math.cos(swirl) * orbitDist;
        const py =
          cloud.y +
          Math.sin(swirl) * orbitDist * 0.68 -
          Math.abs(Math.sin(elapsed * 1.7 + i * 2.1)) * 6;
        const puffR = r * (0.42 + 0.14 * Math.sin(elapsed * 2.3 + i * 1.5));

        const pGrad = ctx.createRadialGradient(px, py, puffR * 0.12, px, py, puffR);
        if (i % 2 === 0) {
          pGrad.addColorStop(0, 'rgba(11, 12, 16, 0.84)');
          pGrad.addColorStop(0.5, 'rgba(28, 30, 38, 0.64)');
          pGrad.addColorStop(1, 'rgba(34, 36, 44, 0)');
        } else {
          pGrad.addColorStop(0, 'rgba(17, 18, 23, 0.76)');
          pGrad.addColorStop(0.5, 'rgba(38, 40, 48, 0.58)');
          pGrad.addColorStop(1, 'rgba(44, 46, 54, 0)');
        }
        ctx.fillStyle = pGrad;
        ctx.beginPath();
        ctx.arc(px, py, puffR, 0, Math.PI * 2);
        ctx.fill();
      }

      // Fiapos cinzentos que sobem e se dissolvem no topo.
      for (let i = 0; i < 6; i++) {
        const phase = (elapsed * 0.9 + i * 0.21 + (cloud.id % 7) * 0.13) % 1;
        const sx = cloud.x + Math.sin(elapsed * 2.2 + i * 2.4 + cloud.id) * (r * 0.55);
        const sy = cloud.y + 8 - phase * (r * 0.95);
        const wispAlpha = Math.sin(phase * Math.PI) * 0.34;
        ctx.fillStyle = `rgba(112, 116, 126, ${wispAlpha.toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(sx, sy, 2.2 + (1 - phase) * 2.2, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    }
  }

  private drawDarkVoidHoles(
    ctx: CanvasRenderingContext2D,
    holes: ArenaState['voidHoles'],
    elapsed: number
  ): void {
    const prevAlpha = ctx.globalAlpha;
    for (let i = 0; i < holes.length; i++) {
      const h = holes[i];
      if (h.warmup > 0) {
        const pulse = 0.5 + 0.5 * Math.sin(elapsed * 18);
        ctx.globalAlpha = 0.45 + pulse * 0.35;
        ctx.strokeStyle = '#e879f9';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(h.x, h.y, h.radius, h.radius * 0.65, 0, 0, Math.PI * 2);
        ctx.stroke();
        continue;
      }

      const fade = Math.min(1, h.life / 0.6);
      const pulse = 0.92 + 0.08 * Math.sin(elapsed * 6 + h.id);
      const rx = h.radius * pulse;
      const ry = h.radius * 0.64 * pulse;

      // Outer violet abyssal glow
      ctx.globalAlpha = 0.55 * fade;
      ctx.fillStyle = '#7e22ce';
      ctx.beginPath();
      ctx.ellipse(h.x, h.y, rx + 5, ry + 3, 0, 0, Math.PI * 2);
      ctx.fill();

      // Deep black void core
      ctx.globalAlpha = 0.94 * fade;
      ctx.fillStyle = '#07030d';
      ctx.beginPath();
      ctx.ellipse(h.x, h.y, rx - 1, ry - 1, 0, 0, Math.PI * 2);
      ctx.fill();

      // Glowing magenta rim
      ctx.globalAlpha = 0.85 * fade;
      ctx.strokeStyle = '#d946ef';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(h.x, h.y, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = prevAlpha;
  }

  private drawAreaEffects(ctx: CanvasRenderingContext2D, effects: AreaEffect[]): void {
    const prevAlpha = ctx.globalAlpha;
    for (let i = 0; i < effects.length; i++) {
      const fx = effects[i];
      const alpha = Math.max(0, fx.life / fx.maxLife);
      ctx.globalAlpha = alpha * 0.58;
      if (fx.kind === 'CONE') {
        ctx.fillStyle = fx.color;
        ctx.beginPath();
        ctx.moveTo(fx.x, fx.y);
        ctx.arc(fx.x, fx.y, fx.radius, fx.angle - fx.spread * 0.5, fx.angle + fx.spread * 0.5);
        ctx.closePath();
        ctx.fill();

        // Borda externa brilhante para leitura nítida da hitbox no momento do golpe
        ctx.globalAlpha = alpha * 0.95;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(fx.x, fx.y, fx.radius, fx.angle - fx.spread * 0.5, fx.angle + fx.spread * 0.5);
        ctx.stroke();
      } else if (fx.kind === 'RING') {
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = fx.color;
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(fx.x, fx.y, fx.radius * (1.2 - alpha * 0.4), 0, Math.PI * 2);
        ctx.stroke();
      } else if (fx.kind === 'FLASH') {
        ctx.globalAlpha = alpha;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(fx.x, fx.y - 12, fx.radius * alpha, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = fx.color;
        ctx.lineWidth = 3;
        ctx.stroke();
      }
    }
    ctx.globalAlpha = prevAlpha;
  }

  private drawProjectile(ctx: CanvasRenderingContext2D, proj: Projectile): void {
    const r = proj.radius;
    ctx.save();
    ctx.fillStyle = 'rgba(8, 22, 12, 0.28)';
    ctx.beginPath();
    ctx.ellipse(proj.x, proj.y + 8, proj.radius * 0.9, proj.radius * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#0e1715';
    ctx.fillRect(proj.x - r - 2, proj.y - proj.z - r - 2, (r + 2) * 2, (r + 2) * 2);
    ctx.fillStyle = proj.color;
    ctx.beginPath();
    ctx.arc(proj.x, proj.y - proj.z, proj.radius, 0, Math.PI * 2);
    ctx.fill();

    // Núcleo claro
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(proj.x, proj.y - proj.z, proj.radius * 0.46, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawParticles(ctx: CanvasRenderingContext2D, state: ArenaState): void {
    const particles = state.particles;
    const prevAlpha = ctx.globalAlpha;
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      const ratio = Math.max(0, p.life / p.maxLife);
      ctx.globalAlpha = p.kind === 'SMOKE' || p.kind === 'DUST' ? ratio * 0.72 : ratio;
      ctx.fillStyle = p.color;
      const s = Math.max(2, p.size * (p.kind === 'SMOKE' ? 1.4 - ratio * 0.4 : ratio));
      ctx.fillRect(p.x - s * 0.5, p.y - p.z - s * 0.5, s, s);
    }
    ctx.globalAlpha = prevAlpha;
  }

  private drawAmbientAtmosphere(
    ctx: CanvasRenderingContext2D,
    state: ArenaState,
    w: number,
    h: number
  ): void {
    const prevAlpha = ctx.globalAlpha;

    if (state.theme !== 'CAVE') {
      ctx.globalAlpha = 0.05;
      ctx.fillStyle = '#fef9c3';
      ctx.beginPath();
      for (let i = 0; i < 3; i++) {
        const bx = w * (0.18 + i * 0.3) + Math.sin(state.elapsed * 0.3 + i) * 18;
        ctx.moveTo(bx, 0);
        ctx.lineTo(bx + 110, 0);
        ctx.lineTo(bx - 90, h);
        ctx.lineTo(bx - 200, h);
        ctx.closePath();
      }
      ctx.fill();
    }

    const amb = state.ambientParticles;
    for (let i = 0; i < amb.length; i++) {
      const ap = amb[i];
      if (ap.kind === 'POLLEN') {
        ctx.globalAlpha = 0.35 + Math.sin(ap.phase * 1.5) * 0.25;
        ctx.fillStyle = ap.color;
        ctx.fillRect(ap.x, ap.y, ap.size, ap.size);
      } else {
        ctx.globalAlpha = prevAlpha;
        ctx.save();
        ctx.translate(ap.x, ap.y);
        ctx.rotate(Math.sin(ap.phase) * 0.9);
        ctx.fillStyle = '#0e1f12';
        ctx.fillRect(-ap.size * 0.6, -ap.size * 0.4, ap.size * 1.2 + 1, ap.size * 0.8 + 1);
        ctx.fillStyle = ap.color;
        ctx.fillRect(-ap.size * 0.5, -ap.size * 0.3, ap.size, ap.size * 0.6);
        ctx.restore();
      }
    }

    ctx.globalAlpha = prevAlpha;
  }

  private drawFloatingTexts(ctx: CanvasRenderingContext2D, state: ArenaState): void {
    const list = state.floatingTexts;
    const prevAlpha = ctx.globalAlpha;
    ctx.textAlign = 'center';
    let lastFontPx = -1;

    for (let i = 0; i < list.length; i++) {
      const ft = list[i];
      ctx.globalAlpha = Math.min(1, (ft.life / ft.maxLife) * 1.4);
      const fontPx = Math.round(13 * ft.scale);
      if (fontPx !== lastFontPx) {
        ctx.font = `700 ${fontPx}px "Press Start 2P", monospace`;
        lastFontPx = fontPx;
      }
      ctx.fillStyle = '#0e1715';
      ctx.fillText(ft.text, ft.x + 2, ft.y - ft.z + 2);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y - ft.z);
    }

    ctx.globalAlpha = prevAlpha;
  }

  private drawCountdown(ctx: CanvasRenderingContext2D, timer: number, w: number, h: number): void {
    const label = timer > 2.2 ? '3' : timer > 1.4 ? '2' : timer > 0.6 ? '1' : 'GO!';
    const color = label === 'GO!' ? '#34d399' : '#e5c158';
    const cx = w * 0.5;
    const cy = h * 0.5;

    ctx.save();
    ctx.font = '700 54px "Press Start 2P", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#0e1715';
    ctx.fillText(label, cx + 4, cy + 4);
    ctx.fillStyle = color;
    ctx.fillText(label, cx, cy);
    ctx.restore();
  }

  private drawCrosshair(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    theme: ArenaTheme
  ): void {
    const pal = CROSSHAIR_PALETTE_BY_THEME[theme] ?? CROSSHAIR_PALETTE_BY_THEME.GRASS;
    const cx = Math.round(x);
    const cy = Math.round(y);

    ctx.save();
    ctx.globalAlpha = 1;

    // Contorno preto sólido de 2px em torno de todas as hastes e do ponto central
    ctx.fillStyle = pal.outline;
    ctx.fillRect(cx - 16, cy - 3, 10, 6);
    ctx.fillRect(cx + 6, cy - 3, 10, 6);
    ctx.fillRect(cx - 3, cy - 16, 6, 10);
    ctx.fillRect(cx - 3, cy + 6, 6, 10);
    ctx.fillRect(cx - 3, cy - 3, 6, 6);

    // Hastes externas de alto contraste adaptadas ao bioma (#00E5FF ou #FFFFFF)
    ctx.fillStyle = pal.arm;
    ctx.fillRect(cx - 14, cy - 1, 6, 2);
    ctx.fillRect(cx + 8, cy - 1, 6, 2);
    ctx.fillRect(cx - 1, cy - 14, 2, 6);
    ctx.fillRect(cx - 1, cy + 8, 2, 6);

    // Núcleo central de precisão (#FFFFFF ou #FFE600)
    ctx.fillStyle = pal.core;
    ctx.fillRect(cx - 1, cy - 1, 2, 2);

    ctx.restore();
  }

  private roundRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number
  ): void {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
}
let kaienBattleImage: HTMLImageElement | undefined;
function getKaienBattleImage(): HTMLImageElement {
  if (!kaienBattleImage) {
    kaienBattleImage = new Image();
    kaienBattleImage.src = '/assets/characters/kaien.png';
  }
  return kaienBattleImage;
}
