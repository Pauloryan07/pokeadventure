import { battleApi } from '../battleApi';
import { BattleStatus, StartBattleParams } from '../types';
import './arena.css';
import { BattleHud } from './BattleHud';
import { ArenaGameLoop } from './gameLoop';
import { preloadBattleAssets } from './preload';

export interface ArenaStartParams extends StartBattleParams {
  location?: string;
}

export interface ArenaFinishResult {
  status: BattleStatus | 'CANCELLED';
}

export interface ArenaOpenOptions {
  hiddenUntilReveal?: boolean;
  onBattleStart?: () => void;
  onBattleEnd?: (status: BattleStatus) => void;
}

export class BattleArena {
  private root: HTMLElement;
  private loop: ArenaGameLoop | null = null;
  private hud: BattleHud | null = null;
  private onFinishCallback: ((result: ArenaFinishResult) => void) | null = null;
  private lastParams: ArenaStartParams | null = null;
  private lastOptions: ArenaOpenOptions = {};
  private onBattleEndCallback?: (status: BattleStatus) => void;
  private finishedStatus: BattleStatus | null = null;
  private openSessionId = 0;
  private loopStarted = false;

  constructor(rootId = 'battle-root') {
    const el = document.getElementById(rootId);
    if (!el) throw new Error(`Elemento #${rootId} não encontrado no DOM.`);
    this.root = el;
    window.addEventListener('keydown', this.handleGlobalEndKeys, true);
  }

  public isOpen(): boolean {
    return this.root.classList.contains('is-open');
  }

  public async open(
    params: ArenaStartParams,
    onFinish: (result: ArenaFinishResult) => void,
    options: ArenaOpenOptions = {},
  ): Promise<boolean> {
    this.cleanupSession();
    const sessionId = ++this.openSessionId;
    this.lastParams = params;
    this.lastOptions = options;
    this.onFinishCallback = onFinish;
    this.onBattleEndCallback = options.onBattleEnd;
    this.finishedStatus = null;
    this.root.classList.add('is-open');
    this.root.classList.toggle('is-preparing', Boolean(options.hiddenUntilReveal));
    this.root.innerHTML = '';

    if (!options.hiddenUntilReveal) {
      this.renderStatusScreen(
        'Entrando na Arena 2.5D...',
        params.opponentType === 'WILD'
          ? `Carregando encontro selvagem contra ${params.opponentName || 'Pokémon'}...`
          : `Preparando duelo contra ${params.trainerName || 'Treinador'}...`,
        false
      );
    }

    try {
      const battleData = await battleApi.startBattle(params);
      if (sessionId !== this.openSessionId || !this.isOpen()) return false;
      if (!options.hiddenUntilReveal) {
        this.renderStatusScreen(
          'Carregando Arena...',
          'Preparando sprites e cenário da batalha...',
          false
        );
      }
      await preloadBattleAssets(battleData, params.location);
      if (sessionId !== this.openSessionId || !this.isOpen()) return false;
      this.mountArena(battleData, params);
      return true;
    } catch (err) {
      if (sessionId !== this.openSessionId) return false;
      const msg = err instanceof Error ? err.message : 'Erro ao iniciar batalha.';
      this.root.classList.remove('is-preparing');
      this.renderStatusScreen('Não foi possível iniciar a batalha', msg, true);
      return false;
    }
  }

  public reveal(): void {
    if (!this.isOpen()) return;
    this.root.classList.remove('is-preparing');
    this.startLoop();
  }

  private mountArena(
    battleData: Awaited<ReturnType<typeof battleApi.startBattle>>,
    params: ArenaStartParams
  ): void {
    this.root.innerHTML = `
      <div class="arena-shell">
        <canvas class="arena-canvas"></canvas>
        <div class="arena-hud-layer"></div>
      </div>
    `;

    const canvas = this.root.querySelector<HTMLCanvasElement>('.arena-canvas')!;
    const hudLayer = this.root.querySelector<HTMLElement>('.arena-hud-layer')!;

    this.hud = new BattleHud(hudLayer, {
      onSwitchPokemon: (id) => this.loop?.switchPlayerPokemon(id),
      onFlee: () => this.loop?.attemptFlee(),
      onReturnToMap: () => this.close(this.finishedStatus ?? 'CANCELLED'),
      onHealTeam: async () => {
        try {
          const res = await battleApi.healTeam();
          this.hud?.showNotice(res.message);
        } catch (err) {
          this.hud?.showNotice(err instanceof Error ? err.message : 'Erro ao curar equipe.');
        }
      },
    });

    this.loop = new ArenaGameLoop(canvas, battleData, params.location, params.trainerName, {
      onHudUpdate: (snap) => this.hud?.render(snap),
      onNotice: (msg) => this.hud?.showNotice(msg),
      onBattleEnd: async (result) => {
        this.finishedStatus = result.status;
        this.onBattleEndCallback?.(result.status);
        try {
          const persisted = await battleApi.finishBattle(battleData.battle.id, {
            status: result.status === 'ONGOING' ? 'ESCAPED' : result.status,
            activePlayerPokemonId: result.activePlayerPokemonId,
            playerTeamHp: result.playerTeamHp,
            opponentTeamHp: result.opponentTeamHp,
            defeatedOpponents: result.defeatedOpponents,
            durationSeconds: result.durationSeconds,
          });
          if (persisted.expRewards && persisted.expRewards.length > 0) {
            this.loop?.applyAuthoritativeRewards(persisted.expRewards);
          }
        } catch (err) {
          console.warn('[BattleArena] Falha ao persistir resultado final:', err);
        }
      },
    });

    if (!this.root.classList.contains('is-preparing')) {
      this.startLoop();
    }
  }

  private startLoop(): void {
    if (!this.loop || this.loopStarted) return;
    this.loopStarted = true;
    this.lastOptions.onBattleStart?.();
    this.loop.start();
  }

  private renderStatusScreen(title: string, message: string, isError: boolean): void {
    const canHeal = message.toLowerCase().includes('desmaiados');
    this.root.innerHTML = `
      <div class="arena-status-screen">
        <div class="arena-status-card">
          <h3>${title}</h3>
          <p>${message}</p>
          ${
            isError
              ? `<div class="ah-end-actions">
                  ${canHeal ? '<button type="button" class="ah-btn ah-btn--primary" data-err-action="heal-retry">Curar Equipe e Tentar Novamente</button>' : ''}
                  <button type="button" class="ah-btn ah-btn--secondary" data-err-action="close">Voltar ao Mapa</button>
                </div>`
              : ''
          }
        </div>
      </div>
    `;

    this.root.querySelector('[data-err-action="close"]')?.addEventListener('click', () => {
      this.close('CANCELLED');
    });

    this.root.querySelector('[data-err-action="heal-retry"]')?.addEventListener('click', async () => {
      try {
        await battleApi.healTeam();
        if (this.lastParams && this.onFinishCallback) {
          const ready = await this.open(this.lastParams, this.onFinishCallback, {
            ...this.lastOptions,
            hiddenUntilReveal: true,
          });
          if (ready) this.reveal();
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Erro ao curar equipe.';
        this.renderStatusScreen('Erro ao curar equipe', msg, true);
      }
    });
  }

  private handleGlobalEndKeys = (e: KeyboardEvent): void => {
    if (!this.isOpen() || !this.finishedStatus) return;
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      this.close(this.finishedStatus);
    }
  };

  private cleanupSession(): void {
    this.loop?.destroy();
    this.loop = null;
    this.loopStarted = false;
    this.hud?.destroy();
    this.hud = null;
  }

  private close(status: BattleStatus | 'CANCELLED'): void {
    this.cleanupSession();
    this.root.classList.remove('is-open', 'is-preparing');
    this.root.innerHTML = '';
    this.finishedStatus = null;
    this.onBattleEndCallback = undefined;
    const cb = this.onFinishCallback;
    this.onFinishCallback = null;
    if (cb) cb({ status });
  }
}
