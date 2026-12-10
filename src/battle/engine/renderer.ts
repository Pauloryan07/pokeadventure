import { ArenaThemeRenderer } from './arenaTheme';
import {
  angleToDir8,
  DirectionalClip,
  DirectionalPokemonPack,
  PixelArtAssets,
  sampleDirectionalFrame,
  SpriteAsset,
} from './pixelArt';
import {
  AnimState,
  ArenaState,
  AreaEffect,
  Fighter,
  GroundDecal,
  Obstacle,
  Projectile,
  Telegraph,
  TrainerReactState,
} from './types';

const TARGET_POKEMON_HEIGHT = 44;
const MAX_POKEMON_WIDTH = 58;

export class ArenaRenderer {
  private pixelAssets = new PixelArtAssets();
  private themeRenderer = new ArenaThemeRenderer();

  public preloadTeam(pokedexNumbers: number[]): void {
    const unique = new Set(pokedexNumbers);
    for (const id of unique) {
      this.pixelAssets.preloadPokemon(id);
    }
  }

  public render(ctx: CanvasRenderingContext2D, state: ArenaState): void {
    const w = state.worldWidth;
    const h = state.worldHeight;

    ctx.save();

    // Screen shake proporcional ao impacto
    const shakeX = state.screenShake > 0 ? (Math.random() - 0.5) * state.screenShake * 13 : 0;
    const shakeY = state.screenShake > 0 ? (Math.random() - 0.5) * state.screenShake * 13 : 0;
    ctx.translate(shakeX, shakeY);

    // 1. Cenário orgânico pré-renderizado em offscreen (60 FPS sólidos!)
    const terrain = this.themeRenderer.getTerrainCanvas(state.theme, w, h, state.bounds);
    ctx.drawImage(terrain, 0, 0);

    // 2. Marcas temporárias de batalha no solo (decals)
    this.drawGroundDecals(ctx, state.decals);

    // 3. Telegraphs e efeitos de chão
    this.drawTelegraphs(ctx, state.telegraphs);
    this.drawAreaEffects(ctx, state.areaEffects);

    // 4. Y-Sorting 2.5D preciso
    const drawList: Array<{ sortY: number; draw: () => void }> = [];

    // Treinador do jogador (borda esquerda, com respiração e reação)
    const playerTrainerX = state.bounds.left - 44;
    const playerTrainerY = state.bounds.top + state.bounds.height * 0.52;
    drawList.push({
      sortY: playerTrainerY,
      draw: () =>
        this.drawTrainerSprite(
          ctx,
          playerTrainerX,
          playerTrainerY,
          'PLAYER',
          state.elapsed,
          state.playerTrainerReact
        ),
    });

    // Treinador oponente (somente em batalhas TRAINER)
    if (state.opponentType === 'TRAINER') {
      const oppTrainerX = state.bounds.right + 44;
      const oppTrainerY = state.bounds.top + state.bounds.height * 0.48;
      drawList.push({
        sortY: oppTrainerY,
        draw: () =>
          this.drawTrainerSprite(
            ctx,
            oppTrainerX,
            oppTrainerY,
            'OPPONENT',
            state.elapsed,
            state.opponentTrainerReact
          ),
      });
    }

    for (const obs of state.obstacles) {
      drawList.push({
        sortY: obs.y,
        draw: () => this.drawObstacle(ctx, obs, state),
      });
    }

    if (state.player.hp > 0 || state.player.anim.state === 'FAINT') {
      drawList.push({
        sortY: state.player.y,
        draw: () => this.drawFighter(ctx, state.player, true, state.mouseWorld),
      });
    }

    if (state.opponent.hp > 0 || state.opponent.anim.state === 'FAINT') {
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

    // 4b. Moldura orgânica de primeiro plano na borda inferior (profundidade 2.5D natural)
    const fg = this.themeRenderer.getForegroundCanvas();
    if (fg) {
      ctx.drawImage(fg, 0, 0);
    }

    // 5. Partículas de combate, atmosfera viva (folhas, pólen e raios de sol sutis) e números de dano
    this.drawParticles(ctx, state);
    this.drawAmbientAtmosphere(ctx, state, w, h);
    this.drawFloatingTexts(ctx, state);

    if (state.countdownTimer > 0 && state.status === 'ONGOING') {
      this.drawCountdown(ctx, state.countdownTimer, w, h);
    }

    if (state.status === 'ONGOING') {
      this.drawCrosshair(ctx, state.mouseWorld.x, state.mouseWorld.y);
    }

    ctx.restore();
  }

  private drawGroundDecals(ctx: CanvasRenderingContext2D, decals: GroundDecal[]): void {
    for (const d of decals) {
      const alpha = Math.min(1, d.life / 2.2) * 0.58;
      ctx.save();
      ctx.globalAlpha = alpha;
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
        ctx.fillStyle = '#3e2d1d';
        ctx.beginPath();
        ctx.ellipse(d.x, d.y, d.radius, d.radius * 0.58, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#6b5138';
        ctx.lineWidth = 3;
        ctx.stroke();
      } else {
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 2.5;
        ctx.setLineDash([6, 5]);
        ctx.beginPath();
        ctx.ellipse(d.x, d.y, d.radius, d.radius * 0.55, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  private drawTrainerSprite(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    side: 'PLAYER' | 'OPPONENT',
    elapsed: number,
    react: { state: TrainerReactState; timer: number }
  ): void {
    // Sombra elíptica em duas camadas ancorando o treinador ao solo
    ctx.fillStyle = 'rgba(10, 26, 14, 0.22)';
    ctx.beginPath();
    ctx.ellipse(x + 2, y + 6, 18, 7.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(8, 20, 12, 0.34)';
    ctx.beginPath();
    ctx.ellipse(x, y + 6, 13, 5.5, 0, 0, Math.PI * 2);
    ctx.fill();

    const sheet =
      side === 'PLAYER'
        ? this.pixelAssets.getPlayerTrainerSheet()
        : this.pixelAssets.getRivalTrainerSheet();

    const breath = Math.sin(elapsed * 3.4 + (side === 'PLAYER' ? 0 : 1.5));
    let rx = 0;
    let ry = breath * 1.3;
    let scaleY = 1 + breath * 0.025;
    let scaleX = 1 - breath * 0.018;

    if (react.state === 'COMMAND' && react.timer > 0) {
      const p = Math.sin((react.timer / 0.32) * Math.PI);
      rx = (side === 'PLAYER' ? 1 : -1) * p * 5;
      ry -= p * 4;
      scaleY = 1 + p * 0.06;
    } else if (react.state === 'FLINCH' && react.timer > 0) {
      const p = react.timer / 0.28;
      rx = (side === 'PLAYER' ? -1 : 1) * p * 4 + Math.sin(elapsed * 65) * 2 * p;
      scaleY = 0.93;
      scaleX = 1.06;
    }

    if (sheet) {
      const frameIndex = 2;
      const drawW = 28;
      const drawH = 56;

      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.translate(x + rx, y + 6 + ry);
      ctx.scale((side === 'PLAYER' ? -1 : 1) * scaleX, scaleY);
      ctx.drawImage(sheet, frameIndex * 16, 0, 16, 32, -drawW * 0.5, -drawH, drawW, drawH);
      ctx.restore();
    }
  }

  private drawObstacle(ctx: CanvasRenderingContext2D, obs: Obstacle, state: ArenaState): void {
    // Sombra projetada 3/4 em duas camadas (luz vindo do topo esquerdo)
    const shadowRx = obs.kind === 'TREE' ? obs.radius * 1.75 : obs.radius * 1.35;
    const shadowRy = obs.kind === 'TREE' ? obs.radius * 0.72 : obs.radius * 0.56;
    ctx.fillStyle = 'rgba(10, 26, 14, 0.22)';
    ctx.beginPath();
    ctx.ellipse(obs.x + 7, obs.y + obs.radius * 0.36, shadowRx, shadowRy, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(8, 20, 12, 0.28)';
    ctx.beginPath();
    ctx.ellipse(obs.x + 4, obs.y + obs.radius * 0.32, shadowRx * 0.68, shadowRy * 0.68, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.translate(Math.round(obs.x), Math.round(obs.y));
    if (obs.flipX) ctx.scale(-1, 1);

    if (obs.kind === 'TREE') {
      const tree = this.themeRenderer.getTreeSprites(obs.variant);
      const scale = tree.baseScale;
      const tw = tree.trunk.width * scale;
      const th = tree.trunk.height * scale;
      const cw = tree.canopy.width * scale;
      const ch = tree.canopy.height * scale;

      // Desenha tronco sólido ancorado na hitbox da base
      ctx.drawImage(tree.trunk, -tw * 0.5, -th + 10, tw, th);

      // Se algum Pokémon passar por trás da copa, deixa a copa suavemente translúcida!
      const occluded = [state.player, state.opponent].some(
        (f) => f.hp > 0 && f.y < obs.y && Math.abs(f.x - obs.x) < cw * 0.56 && obs.y - f.y < ch * 0.95
      );
      if (occluded) ctx.globalAlpha = 0.52;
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
    mouseWorld: { x: number; y: number }
  ): void {
    const pokedexId = fighter.pokemon.species.pokedex_number;
    const dirPack = this.pixelAssets.getDirectionalPokemon(pokedexId);
    const useDirectional = dirPack.status === 'ready';
    const fallback = useDirectional ? null : this.resolveFallbackPokemonAsset(fighter);
    const a = fighter.anim;

    // 1. Efeito de impulso e rastro translúcido do Dash na cor do tipo!
    if (fighter.dashTimer > 0) {
      ctx.save();
      ctx.globalAlpha = 0.55;
      const tailX = -fighter.dashDirX;
      const tailY = -fighter.dashDirY;
      const perpX = -tailY;
      const perpY = tailX;
      const streakColor = fighter.afterimages[fighter.afterimages.length - 1]?.tintColor || '#fef08a';
      ctx.strokeStyle = streakColor;
      ctx.lineWidth = 2.5;
      for (const offset of [-10, 0, 10]) {
        const sx = fighter.x + perpX * offset + tailX * 8;
        const sy = fighter.y - fighter.z - 12 + perpY * offset + tailY * 8;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx + tailX * (22 - Math.abs(offset) * 0.5), sy + tailY * (22 - Math.abs(offset) * 0.5));
        ctx.stroke();
      }
      ctx.restore();
    }

    for (const ghost of fighter.afterimages) {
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
            const tinted = this.pixelAssets.getTintedSilhouette(gFrame.canvas, ghost.tintColor);

            ctx.save();
            ctx.imageSmoothingEnabled = false;
            ctx.globalAlpha = ghost.alpha * 0.48;
            ctx.translate(ghost.x, ghost.y - ghost.z + 5);
            ctx.scale(1.14, 0.88);
            ctx.drawImage(
              tinted,
              -drawW * 0.5 + gFrame.anchorOffsetX * sc,
              -drawH - gFrame.anchorLiftY * sc,
              drawW,
              drawH
            );
            ctx.restore();
          }
        }
      } else if (fallback && fallback.asset.status === 'ready' && fallback.asset.frames.length > 0) {
        const gFrame = fallback.asset.frames[ghost.frameIdx % fallback.asset.frames.length];
        const { drawW, drawH } = this.computeSpriteSize(gFrame.width, gFrame.height);
        const shouldFlip = fallback.isLocalSheet
          ? ghost.facingDir === 'right' || (!ghost.flipX && ghost.facingDir !== 'left')
          : ghost.flipX && ghost.facingDir !== 'up';
        const tinted = this.pixelAssets.getTintedSilhouette(gFrame.canvas, ghost.tintColor);

        ctx.save();
        ctx.imageSmoothingEnabled = false;
        ctx.globalAlpha = ghost.alpha * 0.45;
        ctx.translate(ghost.x, ghost.y - ghost.z + 4);
        ctx.scale(shouldFlip ? -1.12 : 1.12, 0.9);
        ctx.drawImage(tinted, -drawW * 0.5, -drawH, drawW, drawH);
        ctx.restore();
      }
    }

    // 2. Sombra elíptica semitransparente em 2 camadas ancorando o Pokémon ao solo (profundidade 3/4)
    const shadowScale = Math.max(0.66, 1 - fighter.z * 0.022);
    const shadowAlphaMul = Math.max(0.55, 1 - fighter.z * 0.025);
    const shadowRx = fighter.radius * 1.24 * shadowScale;
    const shadowRy = fighter.radius * 0.5 * shadowScale;
    ctx.save();
    ctx.globalAlpha = shadowAlphaMul;
    ctx.fillStyle = 'rgba(10, 26, 14, 0.24)';
    ctx.beginPath();
    ctx.ellipse(fighter.x + 2, fighter.y + 6, shadowRx * 1.12, shadowRy * 1.12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(8, 20, 11, 0.42)';
    ctx.beginPath();
    ctx.ellipse(fighter.x, fighter.y + 5.5, shadowRx * 0.84, shadowRy * 0.84, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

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
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.ellipse(fighter.x, fighter.y + 5.5, fighter.radius * 1.5, fighter.radius * 0.72, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // 4. Sprite Top-Down 3/4 lateralizado ancorado nos pés
    let visualHeight = TARGET_POKEMON_HEIGHT;
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.translate(fighter.x + a.offsetX, fighter.y - fighter.z + 5.5 + a.offsetY);
    ctx.rotate(a.rotation);

    if (a.state === 'FAINT') {
      ctx.globalAlpha = Math.max(0.1, a.faintTimer / Math.max(0.01, a.faintDuration));
    } else if (fighter.invulnTimer > 0 && Math.floor(fighter.animTime * 20) % 2 === 0) {
      ctx.globalAlpha = 0.55;
    }

    if (useDirectional) {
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

        ctx.scale(a.scaleX, a.scaleY);

        const dx = -drawW * 0.5 + frame.anchorOffsetX * sc;
        const dy = -drawH - frame.anchorLiftY * sc;
        const imgCanvas = fighter.hitFlashTimer > 0 ? frame.flashCanvas : frame.canvas;
        ctx.drawImage(imgCanvas, dx, dy, drawW, drawH);
      }
    } else if (fallback && fallback.asset.status === 'ready' && fallback.asset.frames.length > 0) {
      const fps = a.state === 'RUN' ? 11 : a.state === 'DASH' ? 14 : 5;
      const frameIdx = Math.floor(fighter.animTime * fps) % fallback.asset.frames.length;
      const frame = fallback.asset.frames[frameIdx];
      const { drawW, drawH } = this.computeSpriteSize(frame.width, frame.height);
      visualHeight = drawH;

      const shouldFlip = fallback.isLocalSheet
        ? fighter.facingDir === 'right' || (!fighter.flipX && fighter.facingDir !== 'left')
        : fighter.flipX && fighter.facingDir !== 'up';

      ctx.scale((shouldFlip ? -1 : 1) * a.scaleX, a.scaleY);
      const imgCanvas = fighter.hitFlashTimer > 0 ? frame.flashCanvas : frame.canvas;
      ctx.drawImage(imgCanvas, -drawW * 0.5, -drawH, drawW, drawH);
    } else {
      // Placeholder discreto apenas enquanto a rede inicializa (<150ms)
      ctx.fillStyle = fighter.hitFlashTimer > 0 ? '#ffffff' : isPlayer ? '#34d399' : '#f43f5e';
      ctx.beginPath();
      ctx.ellipse(0, -14, 13, 12, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();

    // 5. Mini barra de HP acima do Pokémon (com rastro de dano)
    if (a.state !== 'FAINT') {
      const barW = 44;
      const bx = fighter.x - barW * 0.5;
      const by = fighter.y - fighter.z - visualHeight - 10;
      const pct = Math.max(0, Math.min(1, fighter.hp / Math.max(1, fighter.maxHp)));
      const trailPct = Math.max(pct, Math.min(1, fighter.trailHp / Math.max(1, fighter.maxHp)));

      ctx.fillStyle = '#0e1715';
      ctx.fillRect(bx - 1, by - 1, barW + 2, 7);
      ctx.fillStyle = '#253330';
      ctx.fillRect(bx, by, barW, 5);
      // Rastro de dano branco/dourado
      ctx.fillStyle = '#fef08a';
      ctx.fillRect(bx, by, barW * trailPct, 5);
      // Barra principal
      ctx.fillStyle = pct > 0.5 ? '#22c55e' : pct > 0.2 ? '#f59e0b' : '#ef4444';
      ctx.fillRect(bx, by, barW * pct, 5);
    }
  }

  private drawTelegraphs(ctx: CanvasRenderingContext2D, telegraphs: Telegraph[]): void {
    for (const t of telegraphs) {
      const progress = Math.min(1, t.elapsed / Math.max(0.01, t.duration));
      ctx.save();
      if (t.kind === 'CIRCLE') {
        ctx.fillStyle = 'rgba(225, 29, 72, 0.16)';
        ctx.strokeStyle = '#fb7185';
        ctx.lineWidth = 2.5;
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
        ctx.strokeStyle = '#fb7185';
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
      } else if (fx.kind === 'FLASH') {
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(fx.x, fx.y - 12, fx.radius * alpha, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = fx.color;
        ctx.lineWidth = 3;
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  private drawProjectile(ctx: CanvasRenderingContext2D, proj: Projectile): void {
    const r = proj.radius;
    ctx.fillStyle = 'rgba(8, 22, 12, 0.28)';
    ctx.beginPath();
    ctx.ellipse(proj.x, proj.y + 6, r * 0.9, r * 0.45, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#0e1715';
    ctx.fillRect(proj.x - r - 2, proj.y - proj.z - r - 2, (r + 2) * 2, (r + 2) * 2);
    ctx.fillStyle = proj.color;
    ctx.fillRect(proj.x - r, proj.y - proj.z - r, r * 2, r * 2);
    const core = Math.max(2, r * 0.45);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(proj.x - core, proj.y - proj.z - core, core * 2, core * 2);
  }

  private drawParticles(ctx: CanvasRenderingContext2D, state: ArenaState): void {
    for (const p of state.particles) {
      const ratio = Math.max(0, p.life / p.maxLife);
      ctx.save();
      ctx.globalAlpha = p.kind === 'SMOKE' || p.kind === 'DUST' ? ratio * 0.72 : ratio;
      ctx.fillStyle = p.color;
      const s = Math.max(2, p.size * (p.kind === 'SMOKE' ? 1.4 - ratio * 0.4 : ratio));
      ctx.fillRect(p.x - s * 0.5, p.y - p.z - s * 0.5, s, s);
      ctx.restore();
    }
  }

  private drawAmbientAtmosphere(
    ctx: CanvasRenderingContext2D,
    state: ArenaState,
    w: number,
    h: number
  ): void {
    // Raios de sol suaves em diagonal na clareira (muito sutis para manter leitura limpa)
    if (state.theme !== 'CAVE') {
      ctx.save();
      ctx.globalAlpha = 0.05;
      ctx.fillStyle = '#fef9c3';
      for (let i = 0; i < 3; i++) {
        const bx = w * (0.18 + i * 0.3) + Math.sin(state.elapsed * 0.3 + i) * 18;
        ctx.beginPath();
        ctx.moveTo(bx, 0);
        ctx.lineTo(bx + 110, 0);
        ctx.lineTo(bx - 90, h);
        ctx.lineTo(bx - 200, h);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    // Folhas caindo e pólen flutuando
    for (const ap of state.ambientParticles) {
      ctx.save();
      if (ap.kind === 'LEAF') {
        ctx.translate(ap.x, ap.y);
        ctx.rotate(Math.sin(ap.phase) * 0.9);
        ctx.fillStyle = '#0e1f12';
        ctx.fillRect(-ap.size * 0.6, -ap.size * 0.4, ap.size * 1.2 + 1, ap.size * 0.8 + 1);
        ctx.fillStyle = ap.color;
        ctx.fillRect(-ap.size * 0.5, -ap.size * 0.3, ap.size, ap.size * 0.6);
      } else {
        ctx.globalAlpha = 0.35 + Math.sin(ap.phase * 1.5) * 0.25;
        ctx.fillStyle = ap.color;
        ctx.fillRect(ap.x, ap.y, ap.size, ap.size);
      }
      ctx.restore();
    }
  }

  private drawFloatingTexts(ctx: CanvasRenderingContext2D, state: ArenaState): void {
    for (const ft of state.floatingTexts) {
      const alpha = Math.min(1, (ft.life / ft.maxLife) * 1.4);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = `700 ${Math.round(13 * ft.scale)}px "Press Start 2P", monospace`;
      ctx.textAlign = 'center';
      ctx.fillStyle = '#0e1715';
      ctx.fillText(ft.text, ft.x + 2, ft.y - ft.z + 2);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y - ft.z);
      ctx.restore();
    }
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

  private drawCrosshair(ctx: CanvasRenderingContext2D, x: number, y: number): void {
    ctx.save();
    ctx.fillStyle = '#0e1715';
    ctx.fillRect(x - 13, y - 2, 9, 4);
    ctx.fillRect(x + 5, y - 2, 9, 4);
    ctx.fillRect(x - 2, y - 13, 4, 9);
    ctx.fillRect(x - 2, y + 5, 4, 9);

    ctx.fillStyle = '#e5c158';
    ctx.fillRect(x - 12, y - 1, 7, 2);
    ctx.fillRect(x + 6, y - 1, 7, 2);
    ctx.fillRect(x - 1, y - 12, 2, 7);
    ctx.fillRect(x - 1, y + 6, 2, 7);

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x - 1, y - 1, 2, 2);
    ctx.restore();
  }
}
