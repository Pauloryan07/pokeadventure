import { battleApi } from '../battleApi';
import { EvolutionOverlay } from '../evolution/EvolutionOverlay';
import { preloadPokemonDisplaySprite } from '../spriteStandard';
import { BattleStatus, PendingEvolution, StartBattleParams } from '../types';
import './arena.css';
import { BattleHud } from './BattleHud';
import { ArenaGameLoop } from './gameLoop';
import { preloadBattleAssets } from './preload';

export interface ArenaStartParams extends StartBattleParams {
  location?: string;
}

export interface ArenaFinishResult {
  status: BattleStatus | 'CANCELLED';
  evolvedPokedexNumbers?: number[];
}

export class BattleArena {
  private root: HTMLElement;
  private loop: ArenaGameLoop | null = null;
  private hud: BattleHud | null = null;
  private evolutionOverlay = new EvolutionOverlay();
  private onFinishCallback: ((result: ArenaFinishResult) => void) | null = null;
  private lastParams: ArenaStartParams | null = null;
  private finishedStatus: BattleStatus | null = null;
  private pendingEvolutions: PendingEvolution[] = [];
  private finishPersistPromise: Promise<void> | null = null;
  private closingOrEvolving = false;
  private openSessionId = 0;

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
    onFinish: (result: ArenaFinishResult) => void
  ): Promise<void> {
    this.cleanupSession();
    const sessionId = ++this.openSessionId;
    this.lastParams = params;
    this.onFinishCallback = onFinish;
    this.finishedStatus = null;
    this.pendingEvolutions = [];
    this.finishPersistPromise = null;
    this.closingOrEvolving = false;
    this.root.classList.add('is-open');

    this.renderStatusScreen(
      'Entrando na Arena 2.5D...',
      params.opponentType === 'WILD'
        ? `Carregando encontro selvagem contra ${params.opponentName || 'Pokémon'}...`
        : `Preparando duelo contra ${params.trainerName || 'Treinador'}...`,
      false
    );

    try {
      const battleData = await battleApi.startBattle(params);
      if (sessionId !== this.openSessionId || !this.isOpen()) return;
      this.renderStatusScreen(
        'Carregando Arena...',
        'Preparando sprites e cenário da batalha...',
        false
      );
      await preloadBattleAssets(battleData, params.location);
      if (sessionId !== this.openSessionId || !this.isOpen()) return;
      this.mountArena(battleData, params);
    } catch (err) {
      if (sessionId !== this.openSessionId) return;
      const msg = err instanceof Error ? err.message : 'Erro ao iniciar batalha.';
      this.renderStatusScreen('Não foi possível iniciar a batalha', msg, true);
    }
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
      onReturnToMap: () => void this.close(this.finishedStatus ?? 'CANCELLED'),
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
      onBattleEnd: (result) => {
        this.finishedStatus = result.status;
        this.finishPersistPromise = (async () => {
          try {
            const persisted = await battleApi.finishBattle(battleData.battle.id, {
              status: result.status === 'ONGOING' ? 'ESCAPED' : result.status,
              activePlayerPokemonId: result.activePlayerPokemonId,
              playerTeamHp: result.playerTeamHp,
              opponentTeamHp: result.opponentTeamHp,
              defeatedOpponents: result.defeatedOpponents,
              durationSeconds: result.durationSeconds,
            });
            const pendingEvos = persisted.pendingEvolutions ?? [];
            this.pendingEvolutions = pendingEvos;

            // Pré-carrega sprites FireRed/Emerald das formas evoluídas ainda na tela de vitória
            for (const evo of pendingEvos) {
              void preloadPokemonDisplaySprite(evo.currentPokedexNumber, {
                preferAnimated: true,
                fallbackUrl: evo.currentSpriteUrl,
              });
              void preloadPokemonDisplaySprite(evo.targetPokedexNumber, {
                preferAnimated: true,
                fallbackUrl: evo.targetSpriteUrl,
              });
            }

            if (
              (persisted.expRewards && persisted.expRewards.length > 0) ||
              pendingEvos.length > 0
            ) {
              this.loop?.applyAuthoritativeRewards(persisted.expRewards ?? [], pendingEvos);
            }
          } catch (err) {
            console.warn('[BattleArena] Falha ao persistir resultado final:', err);
          }
        })();
      },
    });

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
      void this.close('CANCELLED');
    });

    this.root.querySelector('[data-err-action="heal-retry"]')?.addEventListener('click', async () => {
      try {
        await battleApi.healTeam();
        if (this.lastParams && this.onFinishCallback) {
          await this.open(this.lastParams, this.onFinishCallback);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Erro ao curar equipe.';
        this.renderStatusScreen('Erro ao curar equipe', msg, true);
      }
    });
  }

  private handleGlobalEndKeys = (e: KeyboardEvent): void => {
    if (!this.isOpen() || !this.finishedStatus || this.closingOrEvolving) return;
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      void this.close(this.finishedStatus);
    }
  };

  private cleanupSession(): void {
    this.loop?.destroy();
    this.loop = null;
    this.hud?.destroy();
    this.hud = null;
  }

  private async close(status: BattleStatus | 'CANCELLED'): Promise<void> {
    if (this.closingOrEvolving) return;
    this.closingOrEvolving = true;

    // Aguarda conclusão do POST /finish para garantir que evoluções pendentes nunca sejam perdidas
    if (this.finishPersistPromise) {
      await this.finishPersistPromise.catch(() => {});
      this.finishPersistPromise = null;
    }

    const evolutionsToRun = [...this.pendingEvolutions];
    this.pendingEvolutions = [];

    this.cleanupSession();
    this.root.classList.remove('is-open');
    this.root.innerHTML = '';
    this.finishedStatus = null;

    const evolvedPokedexNumbers: number[] = [];
    if (evolutionsToRun.length > 0 && status !== 'CANCELLED') {
      try {
        const outcomes = await this.evolutionOverlay.runQueue(evolutionsToRun);
        for (const out of outcomes) {
          if (out.evolved && out.response) {
            evolvedPokedexNumbers.push(out.response.evolvedPokemon.species.pokedex_number);
          }
        }
      } catch (err) {
        console.warn('[BattleArena] Erro durante sequência de evolução:', err);
      }
    }

    const cb = this.onFinishCallback;
    this.onFinishCallback = null;
    this.closingOrEvolving = false;
    if (cb) {
      cb({
        status,
        evolvedPokedexNumbers:
          evolvedPokedexNumbers.length > 0 ? evolvedPokedexNumbers : undefined,
      });
    }
  }
}
