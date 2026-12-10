import { PixelArtAssets, SpriteAsset } from './pixelArt';
import { ArenaState, AreaEffect, Fighter, Obstacle, Projectile, Telegraph } from './types';

// Altura visual padrão para TODOS os Pokémon na arena (proporcional ao treinador ~54px e ao campo)
const TARGET_POKEMON_HEIGHT = 42;
const MAX_POKEMON_WIDTH = 58;

export class ArenaRenderer {
  private pixelAssets = new PixelArtAssets();

  public render(ctx: CanvasRenderingContext2D, state: ArenaState): void {
    const w = state.worldWidth;
    const h = state.worldHeight;

    ctx.save();

    const shakeX = state.screenShake > 0 ? (Math.random() - 0.5) * state.screenShake * 10 : 0;
    const shakeY = state.screenShake > 0 ? (Math.random() - 0.5) * state.screenShake * 10 : 0;
    ctx.translate(shakeX, shakeY);

    // 1. Chão Full-Bleed estilo estádio (faixas verticais + linhas brancas nítidas)
    this.drawStadiumGround(ctx, state, w, h);
    this.drawTelegraphs(ctx, state.telegraphs);
    this.drawAreaEffects(ctx, state.areaEffects);

    // 2. Y-Sorting 2.5D (sub-pixel 60 FPS fluido!)
    const drawList: Array<{ sortY: number; draw: () => void }> = [];

    // Treinador do jogador na lateral esquerda (sempre presente)
    const playerTrainerX = state.bounds.left - 44;
    const playerTrainerY = state.bounds.top + state.bounds.height * 0.52;
    drawList.push({
      sortY: playerTrainerY,
      draw: () => this.drawTrainerSprite(ctx, playerTrainerX, playerTrainerY, 'PLAYER', state.elapsed),
    });

    // Treinador rival na lateral direita (SOMENTE em batalha TRAINER)
    if (state.opponentType === 'TRAINER') {
      const oppTrainerX = state.bounds.right + 44;
      const oppTrainerY = state.bounds.top + state.bounds.height * 0.48;
      drawList.push({
        sortY: oppTrainerY,
        draw: () => this.drawTrainerSprite(ctx, oppTrainerX, oppTrainerY, 'OPPONENT', state.elapsed),
      });
    }

    for (const obs of state.obstacles) {
      drawList.push({
        sortY: obs.y,
        draw: () => this.drawObstacle(ctx, obs, state.theme),
      });
    }

    if (state.player.hp > 0) {
      drawList.push({
        sortY: state.player.y,
        draw: () => this.drawFighter(ctx, state.player, true, state.mouseWorld),
      });
    }

    if (state.opponent.hp > 0) {
      drawList.push({
        sortY: state.opponent.y,
        draw: () => this.drawFighter(ctx, state.opponent, false, state.mouseWorld),
      });
    }

    for (const proj of state.projectiles) {
      drawList.push({
        sortY: proj.y + 4,
        draw: () => this.drawProjectile(ctx, proj),
      });
    }

    drawList.sort((a, b) => a.sortY - b.sortY);
    for (const item of drawList) {
      item.draw();
    }

    this.drawParticles(ctx, state);
    this.drawFloatingTexts(ctx, state);

    if (state.countdownTimer > 0 && state.status === 'ONGOING') {
      this.drawCountdown(ctx, state.countdownTimer, w, h);
    }

    if (state.status === 'ONGOING') {
      this.drawCrosshair(ctx, state.mouseWorld.x, state.mouseWorld.y);
    }

    ctx.restore();
  }

  private drawStadiumGround(
    ctx: CanvasRenderingContext2D,
    state: ArenaState,
    w: number,
    h: number
  ): void {
    const { bounds, theme } = state;

    // Faixas verticais estilo estádio (100% da viewport)
    const stripeCount = 12;
    const stripeW = Math.ceil(w / stripeCount);

    const colors: [string, string] =
      theme === 'GRASS'
        ? ['#4ca650', '#419646']
        : theme === 'CAVE'
        ? ['#423540', '#382c36']
        : ['#bfa271', '#b39463'];

    for (let i = 0; i < stripeCount; i++) {
      ctx.fillStyle = colors[i % 2];
      ctx.fillRect(i * stripeW, 0, stripeW + 1, h);
    }

    // Textura pixel art sutil e espaçada (matinhos / pedrinhas / rachaduras de lava)
    ctx.save();
    for (let gy = 36; gy < h - 24; gy += 76) {
      for (let gx = 42; gx < w - 24; gx += 92) {
        const jitterX = ((gx * 13 + gy * 7) % 34) - 17;
        const jitterY = ((gx * 5 + gy * 11) % 28) - 14;
        const tx = gx + jitterX;
        const ty = gy + jitterY;

        if (theme === 'GRASS') {
          ctx.fillStyle = '#337a38';
          ctx.fillRect(tx, ty + 4, 10, 2);
          ctx.fillStyle = '#68c464';
          ctx.fillRect(tx, ty, 2, 4);
          ctx.fillRect(tx + 4, ty - 2, 2, 6);
          ctx.fillRect(tx + 8, ty, 2, 4);
        } else if (theme === 'CAVE') {
          ctx.fillStyle = '#241b23';
          ctx.fillRect(tx, ty, 12, 3);
          ctx.fillRect(tx + 5, ty + 3, 3, 7);
          ctx.fillStyle = '#f97316';
          ctx.fillRect(tx + 6, ty + 3, 2, 4);
        } else {
          ctx.fillStyle = '#9b7d4e';
          ctx.fillRect(tx, ty, 6, 3);
          ctx.fillStyle = '#d4ba8b';
          ctx.fillRect(tx, ty - 2, 6, 2);
        }
      }
    }
    ctx.restore();

    // Faixa externa levemente escurecida ao redor da quadra (destaca a área jogável)
    ctx.fillStyle = 'rgba(10, 22, 16, 0.22)';
    ctx.fillRect(0, 0, w, bounds.top);
    ctx.fillRect(0, bounds.bottom, w, h - bounds.bottom);
    ctx.fillRect(0, bounds.top, bounds.left, bounds.height);
    ctx.fillRect(bounds.right, bounds.top, w - bounds.right, bounds.height);

    // Linhas brancas nítidas do estádio Pokémon Arena 2D
    const lineColor = theme === 'CAVE' ? 'rgba(251, 146, 60, 0.65)' : 'rgba(255, 255, 255, 0.85)';
    const cx = bounds.left + bounds.width * 0.5;
    const cy = bounds.top + bounds.height * 0.5;

    ctx.save();
    ctx.strokeStyle = lineColor;
    ctx.lineWidth = 4;

    // Retângulo externo da quadra
    ctx.strokeRect(bounds.left, bounds.top, bounds.width, bounds.height);

    // Linha do meio-campo
    ctx.beginPath();
    ctx.moveTo(cx, bounds.top);
    ctx.lineTo(cx, bounds.bottom);
    ctx.stroke();

    // Áreas laterais (boxes dos lados esquerdo e direito)
    const boxW = Math.min(110, bounds.width * 0.12);
    const boxH = bounds.height * 0.48;
    ctx.strokeRect(bounds.left, cy - boxH * 0.5, boxW, boxH);
    ctx.strokeRect(bounds.right - boxW, cy - boxH * 0.5, boxW, boxH);

    // Círculo central Pokébola
    ctx.beginPath();
    ctx.arc(cx, cy, Math.min(92, bounds.height * 0.2), 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = colors[0];
    ctx.beginPath();
    ctx.arc(cx, cy, 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = lineColor;
    ctx.beginPath();
    ctx.arc(cx, cy, 7, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  private drawTrainerSprite(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    side: 'PLAYER' | 'OPPONENT',
    elapsed: number
  ): void {
    // Sombra elíptica limpa
    ctx.fillStyle = 'rgba(0, 0, 0, 0.32)';
    ctx.beginPath();
    ctx.ellipse(x, y + 6, 16, 7, 0, 0, Math.PI * 2);
    ctx.fill();

    const sheet =
      side === 'PLAYER'
        ? this.pixelAssets.getPlayerTrainerSheet()
        : this.pixelAssets.getRivalTrainerSheet();

    const bob = Math.sin(elapsed * 3.2 + (side === 'PLAYER' ? 0 : 1.5)) * 2;

    if (sheet) {
      const frameIndex = 2; // 16x32 olhando para a esquerda
      const drawW = 28;
      const drawH = 56; // Proporcional aos Pokémon (~42px)

      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.translate(x, y - 22 + bob);
      if (side === 'PLAYER') ctx.scale(-1, 1);
      ctx.drawImage(sheet, frameIndex * 16, 0, 16, 32, -drawW / 2, -drawH / 2, drawW, drawH);
      ctx.restore();
    }
  }

  private drawObstacle(ctx: CanvasRenderingContext2D, obs: Obstacle, theme: ArenaState['theme']): void {
    const sprite = this.pixelAssets.getObstacleSprite(obs.kind, theme);

    // Sombra limpa no chão
    ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
    ctx.beginPath();
    ctx.ellipse(obs.x + 4, obs.y + obs.radius * 0.42, obs.radius * 1.12, obs.radius * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();

    const pixelScale = obs.kind === 'TREE' ? 3.2 : obs.kind === 'PILLAR' ? 3.0 : 2.9;
    const drawW = sprite.width * pixelScale;
    const drawH = sprite.height * pixelScale;

    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(sprite, obs.x - drawW * 0.5, obs.y - drawH + obs.radius * 0.65, drawW, drawH);
    ctx.restore();
  }

  private resolvePokemonAsset(fighter: Fighter): { asset: SpriteAsset; isLocalSheet: boolean } {
    const pokedexId = fighter.pokemon.species.pokedex_number;
    const animated = this.pixelAssets.getAnimatedPokemon(pokedexId);

    if (animated.status === 'ready' && animated.frames.length > 0) {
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

  private drawFighter(
    ctx: CanvasRenderingContext2D,
    fighter: Fighter,
    isPlayer: boolean,
    mouseWorld: { x: number; y: number }
  ): void {
    const { asset, isLocalSheet } = this.resolvePokemonAsset(fighter);

    // Rastro nítido do Dash
    for (const ghost of fighter.afterimages) {
      ctx.save();
      ctx.globalAlpha = ghost.alpha * 0.38;
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.ellipse(ghost.x, ghost.y - ghost.z - 18, 16, 18, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Sombra elíptica limpa no chão (acompanha altura z)
    const shadowScale = Math.max(0.7, 1 - fighter.z * 0.02);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
    ctx.beginPath();
    ctx.ellipse(
      fighter.x,
      fighter.y + 6,
      fighter.radius * 1.12 * shadowScale,
      fighter.radius * 0.48 * shadowScale,
      0,
      0,
      Math.PI * 2
    );
    ctx.fill();

    // Anel tático discreto sob o Pokémon
    ctx.strokeStyle = isPlayer ? 'rgba(56, 189, 248, 0.85)' : 'rgba(244, 63, 94, 0.82)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(fighter.x, fighter.y + 5, fighter.radius * 1.24, fighter.radius * 0.56, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Seta direcional ao redor do Pokémon apontando para o mouse
    if (isPlayer) {
      const aimAngle = Math.atan2(mouseWorld.y - fighter.y, mouseWorld.x - fighter.x);
      const ax = fighter.x + Math.cos(aimAngle) * (fighter.radius + 14);
      const ay = fighter.y + Math.sin(aimAngle) * (fighter.radius + 14) * 0.7 + 4;

      ctx.save();
      ctx.translate(ax, ay);
      ctx.rotate(aimAngle);
      ctx.fillStyle = '#38bdf8';
      ctx.strokeStyle = '#0f172a';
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

    // Indicador de lentidão (Slow)
    if (fighter.slowTimer > 0) {
      ctx.strokeStyle = '#60a5fa';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.ellipse(fighter.x, fighter.y + 5, fighter.radius * 1.5, fighter.radius * 0.72, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Desenho do sprite auto-trimado com altura padronizada (TARGET_POKEMON_HEIGHT = 42px)
    const speedNow = Math.hypot(fighter.vx, fighter.vy);
    const isMoving = speedNow > 24;
    const squashWave = Math.sin(fighter.bobPhase * 2);
    const scaleX = isMoving ? 1 + squashWave * 0.05 : 1 + Math.sin(fighter.animTime * 4) * 0.025;
    const scaleY = isMoving ? 1 - squashWave * 0.05 : 1 - Math.sin(fighter.animTime * 4) * 0.025;

    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.translate(fighter.x, fighter.y - fighter.z + 4);
    ctx.rotate(fighter.tilt);
    if (fighter.invulnTimer > 0 && Math.floor(fighter.animTime * 20) % 2 === 0) {
      ctx.globalAlpha = 0.55;
    }
    if (fighter.hitFlashTimer > 0) {
      ctx.filter = 'brightness(2.5) saturate(0.1)';
    }

    if (asset.status === 'ready' && asset.frames.length > 0) {
      const fps = isMoving ? 10 : 5;
      const frameIdx = Math.floor(fighter.animTime * fps) % asset.frames.length;
      const frame = asset.frames[frameIdx];

      // Preserva exatamente o aspectRatio real do sprite recortado!
      let drawH = TARGET_POKEMON_HEIGHT;
      let drawW = drawH * (frame.width / Math.max(1, frame.height));
      if (drawW > MAX_POKEMON_WIDTH) {
        drawW = MAX_POKEMON_WIDTH;
        drawH = drawW / Math.max(0.25, frame.width / Math.max(1, frame.height));
      }

      // Flip horizontal limpo conforme direção
      const shouldFlip = isLocalSheet
        ? fighter.facingDir === 'right' || (!fighter.flipX && fighter.facingDir !== 'left')
        : fighter.flipX && fighter.facingDir !== 'up';

      ctx.scale((shouldFlip ? -1 : 1) * scaleX, scaleY);
      ctx.drawImage(frame.canvas, -drawW * 0.5, -drawH, drawW, drawH);
    } else {
      ctx.fillStyle = isPlayer ? '#38bdf8' : '#f43f5e';
      ctx.fillRect(-14, -34, 28, 34);
    }

    ctx.restore();

    // Mini barra de HP pixelada limpa acima do Pokémon
    const barW = 42;
    const bx = fighter.x - barW * 0.5;
    const by = fighter.y - fighter.z - TARGET_POKEMON_HEIGHT - 12;
    const pct = Math.max(0, Math.min(1, fighter.hp / Math.max(1, fighter.maxHp)));

    ctx.fillStyle = '#0f172a';
    ctx.fillRect(bx - 1, by - 1, barW + 2, 7);
    ctx.fillStyle = '#334155';
    ctx.fillRect(bx, by, barW, 5);
    ctx.fillStyle = pct > 0.5 ? '#22c55e' : pct > 0.2 ? '#facc15' : '#ef4444';
    ctx.fillRect(bx, by, barW * pct, 5);
  }

  private drawTelegraphs(ctx: CanvasRenderingContext2D, telegraphs: Telegraph[]): void {
    for (const t of telegraphs) {
      const progress = Math.min(1, t.elapsed / Math.max(0.01, t.duration));
      ctx.save();
      if (t.kind === 'CIRCLE') {
        ctx.fillStyle = 'rgba(239, 68, 68, 0.18)';
        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(t.x, t.y, t.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = 'rgba(239, 68, 68, 0.34)';
        ctx.beginPath();
        ctx.arc(t.x, t.y, t.radius * progress, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = 'rgba(239, 68, 68, 0.28)';
        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(t.x, t.y);
        ctx.arc(t.x, t.y, t.radius * progress, t.angle - t.spread * 0.5, t.angle + t.spread * 0.5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  private drawAreaEffects(ctx: CanvasRenderingContext2D, effects: AreaEffect[]): void {
    for (const fx of effects) {
      const alpha = Math.max(0, fx.life / fx.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      if (fx.kind === 'CONE') {
        ctx.fillStyle = fx.color;
        ctx.beginPath();
        ctx.moveTo(fx.x, fx.y);
        ctx.arc(fx.x, fx.y, fx.radius, fx.angle - fx.spread * 0.5, fx.angle + fx.spread * 0.5);
        ctx.closePath();
        ctx.fill();
      } else if (fx.kind === 'RING') {
        ctx.strokeStyle = fx.color;
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(fx.x, fx.y, fx.radius * (1.2 - alpha * 0.4), 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  private drawProjectile(ctx: CanvasRenderingContext2D, proj: Projectile): void {
    const r = proj.radius;
    // Sombra no chão
    ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
    ctx.beginPath();
    ctx.ellipse(proj.x, proj.y + 6, r * 0.9, r * 0.45, 0, 0, Math.PI * 2);
    ctx.fill();

    // Projétil pixel-styled nítido (contorno escuro + corpo vibrante + núcleo branco)
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(proj.x - r - 2, proj.y - proj.z - r - 2, (r + 2) * 2, (r + 2) * 2);
    ctx.fillStyle = proj.color;
    ctx.fillRect(proj.x - r, proj.y - proj.z - r, r * 2, r * 2);
    const core = Math.max(2, r * 0.45);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(proj.x - core, proj.y - proj.z - core, core * 2, core * 2);
  }

  private drawParticles(ctx: CanvasRenderingContext2D, state: ArenaState): void {
    for (const p of state.particles) {
      const s = Math.max(2, p.size * (p.life / p.maxLife));
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - s * 0.5, p.y - p.z - s * 0.5, s, s);
    }
  }

  private drawFloatingTexts(ctx: CanvasRenderingContext2D, state: ArenaState): void {
    for (const ft of state.floatingTexts) {
      ctx.save();
      ctx.font = `700 ${Math.round(13 * ft.scale)}px "Press Start 2P", monospace`;
      ctx.textAlign = 'center';
      ctx.fillStyle = '#0f172a';
      ctx.fillText(ft.text, ft.x + 2, ft.y - ft.z + 2);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y - ft.z);
      ctx.restore();
    }
  }

  private drawCountdown(ctx: CanvasRenderingContext2D, timer: number, w: number, h: number): void {
    const label = timer > 2.2 ? '3' : timer > 1.4 ? '2' : timer > 0.6 ? '1' : 'GO!';
    const color = label === 'GO!' ? '#4ade80' : '#facc15';
    const cx = w * 0.5;
    const cy = h * 0.5;

    ctx.save();
    ctx.font = '700 54px "Press Start 2P", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#0f172a';
    ctx.fillText(label, cx + 4, cy + 4);
    ctx.fillStyle = color;
    ctx.fillText(label, cx, cy);
    ctx.restore();
  }

  private drawCrosshair(ctx: CanvasRenderingContext2D, x: number, y: number): void {
    ctx.save();
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(x - 13, y - 2, 9, 4);
    ctx.fillRect(x + 5, y - 2, 9, 4);
    ctx.fillRect(x - 2, y - 13, 4, 9);
    ctx.fillRect(x - 2, y + 5, 4, 9);

    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(x - 12, y - 1, 7, 2);
    ctx.fillRect(x + 6, y - 1, 7, 2);
    ctx.fillRect(x - 1, y - 12, 2, 7);
    ctx.fillRect(x - 1, y + 6, 2, 7);

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x - 1, y - 1, 2, 2);
    ctx.restore();
  }
}
