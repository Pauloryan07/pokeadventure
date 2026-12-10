import { ArenaState, AreaEffect, Fighter, Obstacle, Projectile, Telegraph } from './types';

export class ArenaRenderer {
  private spriteCache = new Map<string, HTMLImageElement>();

  private getSprite(url: string): HTMLImageElement | null {
    if (!url) return null;
    let img = this.spriteCache.get(url);
    if (!img) {
      img = new Image();
      img.src = url;
      this.spriteCache.set(url, img);
    }
    return img.complete && img.naturalWidth > 0 ? img : null;
  }

  public render(ctx: CanvasRenderingContext2D, state: ArenaState, viewW: number, viewH: number): void {
    ctx.save();

    // Escala responsiva mantendo a proporção lógica do mundo (1280 x 720)
    const scaleX = viewW / state.worldWidth;
    const scaleY = viewH / state.worldHeight;
    const scale = Math.min(scaleX, scaleY);
    const offsetX = (viewW - state.worldWidth * scale) * 0.5;
    const offsetY = (viewH - state.worldHeight * scale) * 0.5;

    // Fundo externo escuro (letterbox suave)
    ctx.fillStyle = state.theme === 'CAVE' ? '#140f16' : '#0d1b1e';
    ctx.fillRect(0, 0, viewW, viewH);

    // Screen shake sutil em impactos fortes
    const shakeX = state.screenShake > 0 ? (Math.random() - 0.5) * state.screenShake * 14 : 0;
    const shakeY = state.screenShake > 0 ? (Math.random() - 0.5) * state.screenShake * 14 : 0;

    ctx.translate(offsetX + shakeX, offsetY + shakeY);
    ctx.scale(scale, scale);

    this.drawArenaBackground(ctx, state);
    this.drawTelegraphs(ctx, state.telegraphs);
    this.drawAreaEffects(ctx, state.areaEffects);

    // Lista Y-Sorted (2.5D: quem tem Y maior desenha na frente)
    const drawList: Array<{ sortY: number; draw: () => void }> = [];

    // Treinador do jogador (sempre na lateral esquerda)
    const playerTrainerX = state.bounds.left - 56;
    const playerTrainerY = state.bounds.top + state.bounds.height * 0.52;
    drawList.push({
      sortY: playerTrainerY,
      draw: () => this.drawTrainer(ctx, playerTrainerX, playerTrainerY, 'PLAYER', state.elapsed),
    });

    // Treinador oponente (APENAS em batalha TRAINER; ausente em WILD)
    if (state.opponentType === 'TRAINER') {
      const oppTrainerX = state.bounds.right + 56;
      const oppTrainerY = state.bounds.top + state.bounds.height * 0.48;
      drawList.push({
        sortY: oppTrainerY,
        draw: () => this.drawTrainer(ctx, oppTrainerX, oppTrainerY, 'OPPONENT', state.elapsed),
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

    if (state.status === 'ONGOING') {
      this.drawCrosshair(ctx, state.mouseWorld.x, state.mouseWorld.y);
    }

    ctx.restore();
  }

  private drawArenaBackground(ctx: CanvasRenderingContext2D, state: ArenaState): void {
    const { worldWidth: w, worldHeight: h, bounds, theme } = state;

    // Fundo panorâmico externo à quadra
    const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
    if (theme === 'GRASS') {
      bgGrad.addColorStop(0, '#14532d');
      bgGrad.addColorStop(1, '#052e16');
    } else if (theme === 'CAVE') {
      bgGrad.addColorStop(0, '#271a2b');
      bgGrad.addColorStop(1, '#120b14');
    } else {
      bgGrad.addColorStop(0, '#1e3a5f');
      bgGrad.addColorStop(1, '#0f172a');
    }
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    // Moldura 2.5D elevada da arena (sombra externa + borda de profundidade)
    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.36)';
    this.roundRect(ctx, bounds.left - 14, bounds.top - 4, bounds.width + 28, bounds.height + 28, 34);
    ctx.fill();

    ctx.fillStyle = theme === 'CAVE' ? '#443242' : theme === 'GRASS' ? '#3f6212' : '#475569';
    this.roundRect(ctx, bounds.left - 10, bounds.top - 10, bounds.width + 20, bounds.height + 22, 30);
    ctx.fill();

    // Superfície principal do campo
    const floorGrad = ctx.createRadialGradient(
      bounds.left + bounds.width * 0.5,
      bounds.top + bounds.height * 0.44,
      60,
      bounds.left + bounds.width * 0.5,
      bounds.top + bounds.height * 0.5,
      bounds.width * 0.65
    );

    if (theme === 'GRASS') {
      floorGrad.addColorStop(0, '#4ade80');
      floorGrad.addColorStop(0.55, '#22c55e');
      floorGrad.addColorStop(1, '#15803d');
    } else if (theme === 'CAVE') {
      floorGrad.addColorStop(0, '#6b5b6e');
      floorGrad.addColorStop(0.6, '#4a3d4f');
      floorGrad.addColorStop(1, '#2f2433');
    } else {
      floorGrad.addColorStop(0, '#cbd5e1');
      floorGrad.addColorStop(0.55, '#94a3b8');
      floorGrad.addColorStop(1, '#64748b');
    }

    ctx.fillStyle = floorGrad;
    this.roundRect(ctx, bounds.left, bounds.top, bounds.width, bounds.height, 24);
    ctx.fill();

    // Linhas de demarcação da arena (estilo estádio competitivo)
    ctx.strokeStyle = theme === 'CAVE' ? 'rgba(251, 146, 60, 0.28)' : 'rgba(255, 255, 255, 0.32)';
    ctx.lineWidth = 3;
    this.roundRect(ctx, bounds.left + 12, bounds.top + 12, bounds.width - 24, bounds.height - 24, 18);
    ctx.stroke();

    const cx = bounds.left + bounds.width * 0.5;
    const cy = bounds.top + bounds.height * 0.5;

    ctx.beginPath();
    ctx.moveTo(cx, bounds.top + 12);
    ctx.lineTo(cx, bounds.bottom - 12);
    ctx.stroke();

    ctx.beginPath();
    ctx.ellipse(cx, cy, 110, 74, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Detalhe de profundidade superior (borda inclinada)
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(bounds.left + 26, bounds.top + 2);
    ctx.lineTo(bounds.right - 26, bounds.top + 2);
    ctx.stroke();

    ctx.restore();
  }

  private drawTrainer(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    side: 'PLAYER' | 'OPPONENT',
    elapsed: number
  ): void {
    const bob = Math.sin(elapsed * 3.2 + (side === 'PLAYER' ? 0 : 1.5)) * 2.5;
    ctx.save();

    // Sombra elíptica no chão
    ctx.fillStyle = 'rgba(0, 0, 0, 0.32)';
    ctx.beginPath();
    ctx.ellipse(x, y + 8, 22, 9, 0, 0, Math.PI * 2);
    ctx.fill();

    const ty = y - 16 + bob;
    const jacketColor = side === 'PLAYER' ? '#ef4444' : '#7c3aed';
    const accentColor = side === 'PLAYER' ? '#f8fafc' : '#fbbf24';

    // Pernas
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(x - 10, ty + 8, 7, 16);
    ctx.fillRect(x + 3, ty + 8, 7, 16);

    // Tronco / Jaqueta
    ctx.fillStyle = jacketColor;
    this.roundRect(ctx, x - 14, ty - 14, 28, 24, 8);
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Faixa central
    ctx.fillStyle = accentColor;
    ctx.fillRect(x - 3, ty - 12, 6, 20);

    // Cabeça
    ctx.fillStyle = '#fde68a';
    ctx.beginPath();
    ctx.arc(x, ty - 24, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Boné / Cabelo
    ctx.fillStyle = jacketColor;
    ctx.beginPath();
    ctx.arc(x, ty - 27, 12.5, Math.PI, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = accentColor;
    ctx.fillRect(side === 'PLAYER' ? x - 2 : x - 14, ty - 29, 16, 4);

    // Etiqueta discreta abaixo do treinador
    ctx.font = '700 11px "DM Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.fillText(side === 'PLAYER' ? 'VOCÊ' : 'RIVAL', x, y + 26);

    ctx.restore();
  }

  private drawObstacle(ctx: CanvasRenderingContext2D, obs: Obstacle, theme: ArenaState['theme']): void {
    ctx.save();

    // Sombra elíptica 2.5D
    ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
    ctx.beginPath();
    ctx.ellipse(obs.x + 6, obs.y + obs.radius * 0.45, obs.radius * 1.15, obs.radius * 0.56, 0, 0, Math.PI * 2);
    ctx.fill();

    if (obs.kind === 'TREE') {
      // Tronco
      ctx.fillStyle = '#78350f';
      this.roundRect(ctx, obs.x - 11, obs.y - 24, 22, 34, 6);
      ctx.fill();
      ctx.strokeStyle = '#451a03';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Copa em camadas (2.5D)
      ctx.fillStyle = '#14532d';
      ctx.beginPath();
      ctx.arc(obs.x, obs.y - 34, obs.radius * 1.05, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#16a34a';
      ctx.beginPath();
      ctx.arc(obs.x - 4, obs.y - 42, obs.radius * 0.88, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#4ade80';
      ctx.beginPath();
      ctx.arc(obs.x - 10, obs.y - 50, obs.radius * 0.46, 0, Math.PI * 2);
      ctx.fill();
    } else if (obs.kind === 'LOG') {
      ctx.fillStyle = '#92400e';
      this.roundRect(ctx, obs.x - obs.radius, obs.y - 16, obs.radius * 2, 26, 12);
      ctx.fill();
      ctx.strokeStyle = '#451a03';
      ctx.lineWidth = 2.2;
      ctx.stroke();

      // Corte do tronco
      ctx.fillStyle = '#fde68a';
      ctx.beginPath();
      ctx.ellipse(obs.x + obs.radius - 6, obs.y - 3, 7, 11, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (obs.kind === 'PILLAR') {
      // Base do pilar
      ctx.fillStyle = theme === 'CAVE' ? '#581c87' : '#475569';
      this.roundRect(ctx, obs.x - obs.radius * 0.85, obs.y - obs.height + 14, obs.radius * 1.7, obs.height, 10);
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2.2;
      ctx.stroke();

      // Topo iluminado (profundidade 2.5D)
      ctx.fillStyle = theme === 'CAVE' ? '#a855f7' : '#cbd5e1';
      ctx.beginPath();
      ctx.ellipse(obs.x, obs.y - obs.height + 16, obs.radius * 0.85, obs.radius * 0.4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else {
      // ROCK (pedra 2.5D facetada)
      ctx.fillStyle = theme === 'CAVE' ? '#57534e' : '#64748b';
      ctx.beginPath();
      ctx.arc(obs.x, obs.y - 10, obs.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 2.4;
      ctx.stroke();

      ctx.fillStyle = theme === 'CAVE' ? '#78716c' : '#94a3b8';
      ctx.beginPath();
      ctx.ellipse(obs.x - 6, obs.y - 20, obs.radius * 0.65, obs.radius * 0.42, -0.3, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  private drawFighter(
    ctx: CanvasRenderingContext2D,
    fighter: Fighter,
    isPlayer: boolean,
    mouseWorld: { x: number; y: number }
  ): void {
    ctx.save();

    // Afterimages do Dash
    for (const ghost of fighter.afterimages) {
      const gImg = this.getSprite(ghost.spriteUrl);
      if (!gImg) continue;
      ctx.save();
      ctx.globalAlpha = ghost.alpha * 0.45;
      ctx.translate(ghost.x, ghost.y - ghost.z - 22);
      if (ghost.flipX) ctx.scale(-1, 1);
      ctx.filter = 'hue-rotate(150deg) brightness(1.5)';
      ctx.drawImage(gImg, -42, -42, 84, 84);
      ctx.restore();
    }

    // Sombra elíptica dinâmica (diminui levemente conforme z sobe)
    const shadowScale = Math.max(0.65, 1 - fighter.z * 0.012);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.beginPath();
    ctx.ellipse(
      fighter.x,
      fighter.y + 10,
      fighter.radius * 1.05 * shadowScale,
      fighter.radius * 0.48 * shadowScale,
      0,
      0,
      Math.PI * 2
    );
    ctx.fill();

    // Anel tático sob o Pokémon + seta direcional apontando para o mouse (jogador)
    ctx.strokeStyle = isPlayer ? 'rgba(56, 189, 248, 0.78)' : 'rgba(244, 63, 94, 0.75)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.ellipse(fighter.x, fighter.y + 8, fighter.radius * 1.18, fighter.radius * 0.56, 0, 0, Math.PI * 2);
    ctx.stroke();

    if (isPlayer) {
      const aimAngle = Math.atan2(mouseWorld.y - fighter.y, mouseWorld.x - fighter.x);
      const arrowDist = fighter.radius + 18;
      const ax = fighter.x + Math.cos(aimAngle) * arrowDist;
      const ay = fighter.y + Math.sin(aimAngle) * arrowDist * 0.75 + 4;

      ctx.save();
      ctx.translate(ax, ay);
      ctx.rotate(aimAngle);
      ctx.fillStyle = '#38bdf8';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(10, 0);
      ctx.lineTo(-5, -6);
      ctx.lineTo(-2, 0);
      ctx.lineTo(-5, 6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Efeito visual de lentidão (Slow)
    if (fighter.slowTimer > 0) {
      ctx.strokeStyle = 'rgba(96, 165, 250, 0.9)';
      ctx.lineWidth = 3;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.ellipse(fighter.x, fighter.y + 8, fighter.radius * 1.4, fighter.radius * 0.68, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Sprite 2.5D com elevação, inclinação e flash de dano
    const spriteUrl = fighter.pokemon.species.sprite_front_url;
    const img = this.getSprite(spriteUrl);

    ctx.save();
    ctx.translate(fighter.x, fighter.y - fighter.z - 20);
    ctx.rotate(fighter.tilt);
    if (fighter.flipX) ctx.scale(-1, 1);
    if (fighter.invulnTimer > 0) ctx.globalAlpha = 0.7;

    if (img) {
      ctx.imageSmoothingEnabled = false;
      if (fighter.hitFlashTimer > 0) {
        ctx.filter = 'brightness(2.4) saturate(0.2)';
      } else {
        ctx.filter = 'drop-shadow(0px 6px 6px rgba(0,0,0,0.35))';
      }
      ctx.drawImage(img, -44, -44, 88, 88);
    } else {
      ctx.fillStyle = isPlayer ? '#38bdf8' : '#f43f5e';
      ctx.beginPath();
      ctx.arc(0, 0, fighter.radius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Mini barra de HP flutuante discreta sobre a cabeça
    const barW = 58;
    const barH = 6;
    const bx = fighter.x - barW * 0.5;
    const by = fighter.y - fighter.z - 68;
    const pct = Math.max(0, Math.min(1, fighter.hp / Math.max(1, fighter.maxHp)));

    ctx.fillStyle = 'rgba(15, 23, 42, 0.8)';
    this.roundRect(ctx, bx - 1, by - 1, barW + 2, barH + 2, 4);
    ctx.fill();

    ctx.fillStyle = pct > 0.5 ? '#22c55e' : pct > 0.2 ? '#f59e0b' : '#ef4444';
    this.roundRect(ctx, bx, by, barW * pct, barH, 3);
    ctx.fill();

    ctx.restore();
  }

  private drawTelegraphs(ctx: CanvasRenderingContext2D, telegraphs: Telegraph[]): void {
    for (const t of telegraphs) {
      const progress = Math.min(1, t.elapsed / Math.max(0.01, t.duration));
      ctx.save();
      if (t.kind === 'CIRCLE') {
        ctx.fillStyle = 'rgba(239, 68, 68, 0.16)';
        ctx.strokeStyle = 'rgba(239, 68, 68, 0.85)';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(t.x, t.y, t.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Anel interno crescendo até o impacto
        ctx.fillStyle = 'rgba(239, 68, 68, 0.34)';
        ctx.beginPath();
        ctx.arc(t.x, t.y, t.radius * progress, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = 'rgba(239, 68, 68, 0.22)';
        ctx.strokeStyle = 'rgba(239, 68, 68, 0.9)';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(t.x, t.y);
        ctx.arc(t.x, t.y, t.radius, t.angle - t.spread * 0.5, t.angle + t.spread * 0.5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = 'rgba(239, 68, 68, 0.38)';
        ctx.beginPath();
        ctx.moveTo(t.x, t.y);
        ctx.arc(t.x, t.y, t.radius * progress, t.angle - t.spread * 0.5, t.angle + t.spread * 0.5);
        ctx.closePath();
        ctx.fill();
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
        const grad = ctx.createRadialGradient(fx.x, fx.y, 12, fx.x, fx.y, fx.radius);
        grad.addColorStop(0, fx.color);
        grad.addColorStop(1, 'rgba(56, 189, 248, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(fx.x, fx.y);
        ctx.arc(fx.x, fx.y, fx.radius, fx.angle - fx.spread * 0.5, fx.angle + fx.spread * 0.5);
        ctx.closePath();
        ctx.fill();
      } else if (fx.kind === 'RING') {
        ctx.strokeStyle = fx.color;
        ctx.lineWidth = 7 * alpha;
        ctx.beginPath();
        ctx.arc(fx.x, fx.y, fx.radius * (1.25 - alpha * 0.45), 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  private drawProjectile(ctx: CanvasRenderingContext2D, proj: Projectile): void {
    ctx.save();
    // Sombra no chão
    ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
    ctx.beginPath();
    ctx.ellipse(proj.x, proj.y + 8, proj.radius * 0.9, proj.radius * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();

    // Brilho externo
    ctx.shadowColor = proj.glowColor;
    ctx.shadowBlur = proj.isUltimate ? 26 : 14;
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
    for (const p of state.particles) {
      const alpha = Math.max(0, p.life / p.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y - p.z, p.size * alpha, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  private drawFloatingTexts(ctx: CanvasRenderingContext2D, state: ArenaState): void {
    for (const ft of state.floatingTexts) {
      const alpha = Math.max(0, ft.life / ft.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = `800 ${Math.round(18 * ft.scale)}px "DM Sans", sans-serif`;
      ctx.textAlign = 'center';
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.9)';
      ctx.strokeText(ft.text, ft.x, ft.y - ft.z);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y - ft.z);
      ctx.restore();
    }
  }

  private drawCrosshair(ctx: CanvasRenderingContext2D, x: number, y: number): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, 12, 0, Math.PI * 2);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(-18, 0);
    ctx.lineTo(-7, 0);
    ctx.moveTo(7, 0);
    ctx.lineTo(18, 0);
    ctx.moveTo(0, -18);
    ctx.lineTo(0, -7);
    ctx.moveTo(0, 7);
    ctx.lineTo(0, 18);
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0, 0, 2.5, 0, Math.PI * 2);
    ctx.fill();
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
