import { battleApi } from '../battleApi';
import { sharedPixelAssets } from '../engine/pixelArt';
import { preloadPokemonDisplaySprite } from '../spriteStandard';
import { formatPokemonTypePT, getTypePalette } from '../typeEffectiveness';
import { EvolutionConfirmResponse, PendingEvolution } from '../types';
import './evolutionOverlay.css';

interface EvoParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  life: number;
  maxLife: number;
  kind: 'ORB' | 'STAR';
}

export interface EvolutionOutcome {
  pokemonId: number;
  evolved: boolean;
  cancelled: boolean;
  response?: EvolutionConfirmResponse;
}

function esc(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function playSynthTone(
  ctx: AudioContext | null,
  freq: number,
  durationSec: number,
  gainValue: number,
  type: OscillatorType = 'square',
  delaySec = 0,
  output?: AudioNode | null,
): void {
  if (!ctx) return;
  try {
    const start = ctx.currentTime + delaySec;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(gainValue, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + durationSec);
    osc.connect(gain);
    gain.connect(output ?? ctx.destination);
    osc.start(start);
    osc.stop(start + durationSec + 0.02);
  } catch {
    // Web Audio opcional
  }
}

/**
 * Cena/Overlay dedicada de Evolução no estilo clássico GBA (FireRed / Emerald):
 * 1. "O quê? {nomeAtual} está evoluindo!" + partículas luminosas convergindo
 * 2. Transformação do sprite atual em silhueta branca brilhante (brightness(10)) + aura pulsante
 * 3. Alternância acelerada entre silhueta branca antiga e nova (240ms -> 160ms -> 90ms -> 50ms)
 *    com pulso de escala (1.0 <-> 1.14)
 * 4. Clarão branco + explosão radial de estrelas/partículas revelando o novo sprite animado,
 *    mensagem "Parabéns! Seu {nomeAtual} evoluiu para {novoNome}!" e resumo dos 6 atributos
 * 5. Permite cancelar antes do clarão final pressionando Esc ou B.
 */
export class EvolutionOverlay {
  private root: HTMLElement | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private rafId: number | null = null;
  private timers: number[] = [];
  private particles: EvoParticle[] = [];
  private particleMode: 'CONVERGE' | 'INTENSE' | 'EXPLODE' | 'IDLE' = 'CONVERGE';
  private lastTime = 0;
  private spawnAccum = 0;

  private audioCtx: AudioContext | null = null;
  private audioOutput: GainNode | null = null;
  private audioMuted = false;
  private canCancel = true;
  private cancelled = false;
  private canContinue = false;
  private currentPending: PendingEvolution | null = null;
  private resolveCurrent: ((outcome: EvolutionOutcome) => void) | null = null;
  private confirmedResponse: EvolutionConfirmResponse | null = null;

  /**
   * Executa a fila de evoluções pendentes em sequência (incluindo duplas evoluções encadeadas).
   */
  public async runQueue(initialQueue: PendingEvolution[]): Promise<EvolutionOutcome[]> {
    const queue = [...initialQueue];
    const outcomes: EvolutionOutcome[] = [];

    while (queue.length > 0) {
      const next = queue.shift()!;
      const outcome = await this.playSingle(next);
      outcomes.push(outcome);

      if (outcome.evolved && outcome.response?.nextEvolution) {
        queue.unshift(outcome.response.nextEvolution);
      }
    }

    return outcomes;
  }

  public async playSingle(pending: PendingEvolution): Promise<EvolutionOutcome> {
    this.cleanup();
    this.currentPending = pending;
    this.canCancel = true;
    this.cancelled = false;
    this.canContinue = false;
    this.confirmedResponse = null;
    this.particles = [];
    this.particleMode = 'CONVERGE';

    // Preload paralelo dos sprites no padrão FireRed/Emerald antes da animação começar
    const [oldSpriteUrl, newSpriteUrl] = await Promise.all([
      preloadPokemonDisplaySprite(pending.currentPokedexNumber, {
        preferAnimated: true,
        fallbackUrl: pending.currentSpriteUrl,
      }),
      preloadPokemonDisplaySprite(pending.targetPokedexNumber, {
        preferAnimated: true,
        fallbackUrl: pending.targetSpriteUrl,
      }),
    ]);

    // Pré-aquece também os assets 8-direções da nova forma para a próxima batalha
    void sharedPixelAssets.preloadPokemonAsync(
      pending.targetPokedexNumber,
      getTypePalette(pending.targetSpecies.type_primary).accent
    );

    try {
      const AudioCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtor) {
        this.audioCtx = new AudioCtor();
        this.audioOutput = this.audioCtx.createGain();
        this.audioOutput.gain.value = this.audioMuted ? 0 : 1;
        this.audioOutput.connect(this.audioCtx.destination);
      }
    } catch {
      this.audioCtx = null;
    }

    return new Promise<EvolutionOutcome>((resolve) => {
      this.resolveCurrent = resolve;
      this.mountDom(pending, oldSpriteUrl, newSpriteUrl);
      this.startCanvasLoop();
      window.addEventListener('keydown', this.handleKeyDown, true);
      this.runSequence(pending);
    });
  }

  setAudioMuted(value: boolean) {
    this.audioMuted = value;
    if (this.audioCtx && this.audioOutput) {
      this.audioOutput.gain.setTargetAtTime(value ? 0 : 1, this.audioCtx.currentTime, 0.02);
    }
  }

  private playTone(freq: number, durationSec: number, gainValue: number, type: OscillatorType = 'square', delaySec = 0) {
    playSynthTone(this.audioCtx, freq, durationSec, gainValue, type, delaySec, this.audioOutput);
  }

  private mountDom(
    pending: PendingEvolution,
    oldSpriteUrl: string,
    newSpriteUrl: string
  ): void {
    const root = document.createElement('div');
    root.className = 'evo-overlay-root';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', 'Evolução Pokémon');

    const primaryPT = formatPokemonTypePT(pending.targetSpecies.type_primary);
    const secondaryPT = pending.targetSpecies.type_secondary
      ? formatPokemonTypePT(pending.targetSpecies.type_secondary)
      : null;

    const primaryPal = getTypePalette(pending.targetSpecies.type_primary);
    const secondaryPal = pending.targetSpecies.type_secondary
      ? getTypePalette(pending.targetSpecies.type_secondary)
      : null;

    const formatStatCell = (label: string, before: number, after: number, delta: number) => {
      const sign = delta > 0 ? `+${delta}` : `${delta}`;
      const cls = delta > 0 ? 'is-up' : '';
      const deltaCls = delta < 0 ? 'is-neg' : '';
      return `
        <div class="evo-stat-cell ${cls}">
          <span class="evo-stat-label">${label}</span>
          <span class="evo-stat-vals">
            <span>${before}→${after}</span>
            <strong class="evo-stat-delta ${deltaCls}">(${sign})</strong>
          </span>
        </div>
      `;
    };

    root.innerHTML = `
      <div class="evo-scanlines"></div>
      <canvas class="evo-fx-canvas"></canvas>
      <div class="evo-flash-curtain" data-evo-flash></div>

      <header class="evo-topbar">
        <span class="evo-stage-tag">★ EVOLUÇÃO · NV. ${pending.level}</span>
        <button type="button" class="evo-cancel-btn" data-evo-cancel>
          [ESC / B] CANCELAR
        </button>
      </header>

      <main class="evo-stage">
        <div class="evo-pedestal" data-evo-pedestal>
          <div class="evo-ground-ring"></div>
          <div class="evo-aura" data-evo-aura></div>
          <div class="evo-sprite-frame is-emerald-idle" data-evo-frame>
            <img
              class="evo-sprite-img"
              data-evo-old
              src="${esc(oldSpriteUrl)}"
              alt="${esc(pending.currentName)}"
            />
            <img
              class="evo-sprite-img is-hidden is-silhouette"
              data-evo-new
              src="${esc(newSpriteUrl)}"
              alt="${esc(pending.targetName)}"
            />
          </div>
        </div>

        <div class="evo-reveal-meta" data-evo-meta>
          <div class="evo-reveal-name">
            #${String(pending.targetPokedexNumber).padStart(3, '0')} ${esc(pending.targetName.toUpperCase())}
          </div>
          <div class="evo-reveal-types">
            <span class="evo-type-pill" style="background:${primaryPal.bg}">${esc(primaryPT)}</span>
            ${
              secondaryPT && secondaryPal
                ? `<span class="evo-type-pill" style="background:${secondaryPal.bg}">${esc(secondaryPT)}</span>`
                : ''
            }
          </div>
        </div>

        <section class="evo-stats-panel" data-evo-stats>
          <div class="evo-stats-title">★ NOVOS ATRIBUTOS (NV. ${pending.level}) ★</div>
          <div class="evo-stats-grid">
            ${formatStatCell('HP', pending.statsBefore.max_hp, pending.statsAfter.max_hp, pending.statGains.max_hp)}
            ${formatStatCell('ATK', pending.statsBefore.attack, pending.statsAfter.attack, pending.statGains.attack)}
            ${formatStatCell('DEF', pending.statsBefore.defense, pending.statsAfter.defense, pending.statGains.defense)}
            ${formatStatCell('SPA', pending.statsBefore.sp_attack, pending.statsAfter.sp_attack, pending.statGains.sp_attack)}
            ${formatStatCell('SPD', pending.statsBefore.sp_defense, pending.statsAfter.sp_defense, pending.statGains.sp_defense)}
            ${formatStatCell('VEL', pending.statsBefore.speed, pending.statsAfter.speed, pending.statGains.speed)}
          </div>
        </section>
      </main>

      <footer class="evo-bottom">
        <div class="evo-gba-box">
          <p class="evo-gba-text" data-evo-msg>O quê? ${esc(pending.currentName)} está evoluindo!</p>
          <div class="evo-gba-footer">
            <span class="evo-gba-hint" data-evo-hint>Pressione ESC ou B para cancelar</span>
            <button type="button" class="evo-continue-btn" data-evo-continue>
              CONTINUAR <span class="evo-caret">▼</span>
            </button>
          </div>
        </div>
      </footer>
    `;

    document.body.appendChild(root);
    this.root = root;
    this.canvas = root.querySelector<HTMLCanvasElement>('.evo-fx-canvas');
    this.ctx = this.canvas?.getContext('2d') ?? null;

    root.querySelector<HTMLButtonElement>('[data-evo-cancel]')?.addEventListener('click', () => {
      this.cancelEvolution();
    });
    root.querySelector<HTMLButtonElement>('[data-evo-continue]')?.addEventListener('click', () => {
      this.finishAndClose();
    });
  }

  private schedule(fn: () => void, ms: number): void {
    const id = window.setTimeout(fn, ms);
    this.timers.push(id);
  }

  private clearTimers(): void {
    for (const id of this.timers) {
      window.clearTimeout(id);
    }
    this.timers = [];
  }

  private runSequence(pending: PendingEvolution): void {
    const pedestal = this.root?.querySelector<HTMLElement>('[data-evo-pedestal]');
    const aura = this.root?.querySelector<HTMLElement>('[data-evo-aura]');
    const frame = this.root?.querySelector<HTMLElement>('[data-evo-frame]');
    const oldImg = this.root?.querySelector<HTMLImageElement>('[data-evo-old]');
    const newImg = this.root?.querySelector<HTMLImageElement>('[data-evo-new]');

    // FASE 1 (0ms -> 1500ms): "O quê? {nomeAtual} está evoluindo!" + partículas convergindo
    this.playTone(392, 0.14, 0.05, 'square', 0.02);
    this.playTone(523.25, 0.22, 0.05, 'square', 0.18);

    // FASE 2 (1500ms -> 2500ms): Silhueta branca brilhante (brightness(10)) + aura pulsante
    this.schedule(() => {
      if (this.cancelled) return;
      this.particleMode = 'INTENSE';
      pedestal?.classList.add('is-charging');
      aura?.classList.add('is-active');
      oldImg?.classList.add('is-silhouette');
      this.playTone(440, 0.28, 0.055, 'triangle', 0);
    }, 1500);

    // FASE 3 (2500ms+): Alternância acelerada entre silhueta branca antiga e nova
    // 240ms -> 160ms -> 90ms -> 50ms com pulso de escala (1.0 <-> 1.14)
    this.schedule(() => {
      if (this.cancelled) return;
      frame?.classList.remove('is-emerald-idle');
      oldImg?.classList.add('is-silhouette');
      newImg?.classList.add('is-silhouette');

      const stages: Array<{ intervalMs: number; swaps: number }> = [
        { intervalMs: 240, swaps: 4 },
        { intervalMs: 160, swaps: 6 },
        { intervalMs: 90, swaps: 10 },
        { intervalMs: 50, swaps: 16 },
      ];

      let elapsed = 0;
      let showingNew = false;
      let beatIdx = 0;

      for (const stage of stages) {
        for (let i = 0; i < stage.swaps; i++) {
          const triggerAt = elapsed;
          const stepIndex = beatIdx++;
          this.schedule(() => {
            if (this.cancelled) return;
            showingNew = !showingNew;
            oldImg?.classList.toggle('is-hidden', showingNew);
            newImg?.classList.toggle('is-hidden', !showingNew);

            if (frame) {
              const scale = stepIndex % 2 === 0 ? 1.14 : 1.0;
              frame.style.transform = `scale(${scale})`;
            }

            // Tom ascendente rítmico estilo GBA
            const baseFreq = 330 + Math.min(480, stepIndex * 14);
            this.playTone(
              showingNew ? baseFreq * 1.12 : baseFreq,
              Math.min(0.11, stage.intervalMs / 1000),
              0.032,
              'square',
              0
            );
          }, triggerAt);

          elapsed += stage.intervalMs;
        }
      }

      // FASE 4: Clarão branco + explosão radial de estrelas/partículas + revelação
      this.schedule(() => {
        if (this.cancelled) return;
        void this.triggerFinalReveal(pending);
      }, elapsed + 40);
    }, 2500);
  }

  private async triggerFinalReveal(pending: PendingEvolution): Promise<void> {
    // Bloqueia cancelamento a partir do clarão final
    this.canCancel = false;

    const cancelBtn = this.root?.querySelector<HTMLButtonElement>('[data-evo-cancel]');
    const flash = this.root?.querySelector<HTMLElement>('[data-evo-flash]');
    const pedestal = this.root?.querySelector<HTMLElement>('[data-evo-pedestal]');
    const aura = this.root?.querySelector<HTMLElement>('[data-evo-aura]');
    const frame = this.root?.querySelector<HTMLElement>('[data-evo-frame]');
    const oldImg = this.root?.querySelector<HTMLImageElement>('[data-evo-old]');
    const newImg = this.root?.querySelector<HTMLImageElement>('[data-evo-new]');
    const meta = this.root?.querySelector<HTMLElement>('[data-evo-meta]');
    const statsPanel = this.root?.querySelector<HTMLElement>('[data-evo-stats]');
    const msgEl = this.root?.querySelector<HTMLElement>('[data-evo-msg]');
    const hintEl = this.root?.querySelector<HTMLElement>('[data-evo-hint]');
    const continueBtn = this.root?.querySelector<HTMLButtonElement>('[data-evo-continue]');

    cancelBtn?.classList.add('is-locked');
    flash?.classList.add('is-flash');
    this.particleMode = 'EXPLODE';
    this.spawnRadialStarExplosion();

    // Dispara persistência real no SQLite durante o clarão branco
    const persistPromise = battleApi
      .confirmEvolution(pending.pokemonId, pending.targetPokedexNumber)
      .then((res) => {
        this.confirmedResponse = res;
        return res;
      })
      .catch((err) => {
        console.error('[EvolutionOverlay] Falha ao persistir evolução:', err);
        return null;
      });

    // Revela a nova forma logo após o pico do clarão branco
    this.schedule(() => {
      oldImg?.classList.add('is-hidden');
      newImg?.classList.remove('is-hidden', 'is-silhouette');
      if (frame) {
        frame.style.transform = '';
        frame.classList.add('is-emerald-idle');
      }
      pedestal?.classList.remove('is-charging');
      aura?.classList.remove('is-active');
      aura?.classList.add('is-celebrate');
      flash?.classList.remove('is-flash');

      // Fanfarra clássica de evolução concluída (Web Audio)
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((n, idx) => {
        this.playTone(n, idx === notes.length - 1 ? 0.45 : 0.14, 0.055, 'square', idx * 0.11);
      });
    }, 220);

    const saved = await persistPromise;

    this.schedule(() => {
      this.particleMode = 'IDLE';
      meta?.classList.add('is-visible');
      statsPanel?.classList.add('is-visible');

      const finalName = saved?.evolvedPokemon.species.name ?? pending.targetName;
      if (msgEl) {
        msgEl.textContent = `Parabéns! Seu ${pending.currentName} evoluiu para ${finalName}!`;
      }
      if (hintEl) {
        hintEl.textContent = saved
          ? 'Evolução salva · Pressione ESPAÇO ou ENTER'
          : 'Pressione ESPAÇO ou ENTER para continuar';
      }
      continueBtn?.classList.add('is-visible');
      this.canContinue = true;
    }, 520);
  }

  private cancelEvolution(): void {
    if (!this.canCancel || this.cancelled || !this.currentPending) return;
    this.cancelled = true;
    this.canCancel = false;
    this.clearTimers();
    this.particleMode = 'IDLE';

    const cancelBtn = this.root?.querySelector<HTMLButtonElement>('[data-evo-cancel]');
    const pedestal = this.root?.querySelector<HTMLElement>('[data-evo-pedestal]');
    const aura = this.root?.querySelector<HTMLElement>('[data-evo-aura]');
    const frame = this.root?.querySelector<HTMLElement>('[data-evo-frame]');
    const oldImg = this.root?.querySelector<HTMLImageElement>('[data-evo-old]');
    const newImg = this.root?.querySelector<HTMLImageElement>('[data-evo-new]');
    const msgEl = this.root?.querySelector<HTMLElement>('[data-evo-msg]');
    const hintEl = this.root?.querySelector<HTMLElement>('[data-evo-hint]');
    const continueBtn = this.root?.querySelector<HTMLButtonElement>('[data-evo-continue]');

    cancelBtn?.classList.add('is-locked');
    pedestal?.classList.remove('is-charging');
    aura?.classList.remove('is-active', 'is-celebrate');
    newImg?.classList.add('is-hidden');
    oldImg?.classList.remove('is-hidden', 'is-silhouette');
    if (frame) {
      frame.style.transform = '';
      frame.classList.add('is-emerald-idle');
    }

    this.playTone(311.13, 0.16, 0.05, 'triangle', 0);
    this.playTone(233.08, 0.25, 0.05, 'triangle', 0.13);

    if (msgEl) {
      msgEl.textContent = `Hã? ${this.currentPending.currentName} parou de evoluir!`;
    }
    if (hintEl) {
      hintEl.textContent = 'Evolução cancelada · Pressione ESPAÇO ou ENTER';
    }
    continueBtn?.classList.add('is-visible');
    this.canContinue = true;
  }

  private finishAndClose(): void {
    if (!this.canContinue || !this.currentPending) return;
    const pending = this.currentPending;
    const outcome: EvolutionOutcome = {
      pokemonId: pending.pokemonId,
      evolved: !this.cancelled && Boolean(this.confirmedResponse),
      cancelled: this.cancelled,
      response: this.confirmedResponse ?? undefined,
    };
    const resolver = this.resolveCurrent;
    this.cleanup();
    if (resolver) resolver(outcome);
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    const key = e.key.toLowerCase();
    if (['escape', 'b', ' ', 'enter'].includes(key)) {
      e.preventDefault();
      e.stopPropagation();
    }

    if ((key === 'escape' || key === 'b') && this.canCancel && !this.cancelled) {
      this.cancelEvolution();
      return;
    }

    if ((key === ' ' || key === 'enter') && this.canContinue) {
      this.finishAndClose();
    }
  };

  private getStageCenter(): { cx: number; cy: number } {
    const pedestal = this.root?.querySelector<HTMLElement>('[data-evo-pedestal]');
    if (pedestal) {
      const rect = pedestal.getBoundingClientRect();
      return { cx: rect.left + rect.width * 0.5, cy: rect.top + rect.height * 0.48 };
    }
    return { cx: window.innerWidth * 0.5, cy: window.innerHeight * 0.44 };
  }

  private spawnConvergingParticle(intense: boolean): void {
    const { cx, cy } = this.getStageCenter();
    const angle = Math.random() * Math.PI * 2;
    const dist = 125 + Math.random() * 145;
    const speed = intense ? 175 + Math.random() * 120 : 105 + Math.random() * 75;
    const sx = cx + Math.cos(angle) * dist;
    const sy = cy + Math.sin(angle) * dist;
    const palette = intense
      ? ['#ffffff', '#fef08a', '#bae6fd', '#6ee7b7']
      : ['#e0f2fe', '#6ee7b7', '#fde68a', '#ffffff'];

    this.particles.push({
      x: sx,
      y: sy,
      vx: -Math.cos(angle) * speed,
      vy: -Math.sin(angle) * speed,
      size: intense ? 4 + Math.random() * 3 : 3 + Math.random() * 2.5,
      color: palette[Math.floor(Math.random() * palette.length)],
      life: dist / speed,
      maxLife: dist / speed,
      kind: 'ORB',
    });
  }

  private spawnRadialStarExplosion(): void {
    const { cx, cy } = this.getStageCenter();
    const palette = ['#ffffff', '#fde047', '#34d399', '#7dd3fc', '#fef08a'];
    for (let i = 0; i < 64; i++) {
      const angle = (Math.PI * 2 * i) / 64 + (Math.random() - 0.5) * 0.14;
      const speed = 150 + Math.random() * 340;
      const life = 0.75 + Math.random() * 0.65;
      this.particles.push({
        x: cx,
        y: cy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        size: i % 3 === 0 ? 7 : 4.5 + Math.random() * 2.5,
        color: palette[i % palette.length],
        life,
        maxLife: life,
        kind: i % 2 === 0 ? 'STAR' : 'ORB',
      });
    }
  }

  private startCanvasLoop(): void {
    this.resizeCanvas();
    window.addEventListener('resize', this.resizeCanvas);
    this.lastTime = performance.now();
    this.rafId = requestAnimationFrame(this.tickCanvas);
  }

  private resizeCanvas = (): void => {
    if (!this.canvas || !this.ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.canvas.width = Math.floor(w * dpr);
    this.canvas.height = Math.floor(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.ctx.imageSmoothingEnabled = false;
  };

  private tickCanvas = (now: number): void => {
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;

    if (this.particleMode === 'CONVERGE' || this.particleMode === 'INTENSE') {
      const rate = this.particleMode === 'INTENSE' ? 0.022 : 0.055;
      this.spawnAccum += dt;
      while (this.spawnAccum >= rate) {
        this.spawnAccum -= rate;
        this.spawnConvergingParticle(this.particleMode === 'INTENSE');
      }
    }

    const ctx = this.ctx;
    if (ctx) {
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);

      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if (p.kind === 'STAR') {
          p.vx *= Math.pow(0.28, dt);
          p.vy *= Math.pow(0.28, dt);
        }
        p.life -= dt;

        if (p.life <= 0) {
          this.particles.splice(i, 1);
          continue;
        }

        const alpha = Math.max(0, Math.min(1, p.life / Math.max(0.01, p.maxLife)));
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = p.color;

        const px = Math.round(p.x);
        const py = Math.round(p.y);
        const sz = Math.max(2, Math.round(p.size));

        if (p.kind === 'STAR') {
          // Estrela em pixel art (cruz 4 pontas + núcleo)
          ctx.fillRect(px - Math.floor(sz / 2), py - sz, sz, sz * 2 + 1);
          ctx.fillRect(px - sz, py - Math.floor(sz / 2), sz * 2 + 1, sz);
        } else {
          ctx.fillRect(px - Math.floor(sz / 2), py - Math.floor(sz / 2), sz, sz);
        }
        ctx.restore();
      }
    }

    this.rafId = requestAnimationFrame(this.tickCanvas);
  };

  private cleanup(): void {
    this.clearTimers();
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    window.removeEventListener('resize', this.resizeCanvas);
    window.removeEventListener('keydown', this.handleKeyDown, true);
    if (this.audioCtx) {
      void this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
    if (this.root) {
      this.root.remove();
      this.root = null;
    }
    this.canvas = null;
    this.ctx = null;
    this.currentPending = null;
    this.resolveCurrent = null;
  }
}
