import { battleApi } from '../battleApi';
import { EvolutionOverlay } from '../evolution/EvolutionOverlay';
import { ensurePokemonMoves } from '../movesStore';
import { preloadPokemonDisplaySprite } from '../spriteStandard';
import { BattleStatus, InventoryItem, PendingEvolution, StartBattleParams } from '../types';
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
  capturedPokedexNumbers?: number[];
  trainerReward?: { amount: number; cooldownUntil: string };
}

export interface ArenaOpenOptions {
  hiddenUntilReveal?: boolean;
  onBattleStart?: () => void;
  onBattleEnd?: (status: BattleStatus) => void;
}

function esc(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export class BattleArena {
  private root: HTMLElement;
  private loop: ArenaGameLoop | null = null;
  private hud: BattleHud | null = null;
  private evolutionOverlay = new EvolutionOverlay();

  private onFinishCallback: ((result: ArenaFinishResult) => void) | null = null;
  private onBattleEndCallback?: (status: BattleStatus) => void;
  private lastParams: ArenaStartParams | null = null;
  private lastOptions: ArenaOpenOptions = {};

  private openSessionId = 0;
  private revealed = false;
  private loopStarted = false;
  private closingOrEvolving = false;
  private currentStatus: BattleStatus = 'ONGOING';
  private pendingEvolutions: PendingEvolution[] = [];
  private capturedPokedexNumbers: number[] = [];
  private finishPersistPromise: Promise<void> | null = null;
  private trainerReward?: ArenaFinishResult['trainerReward'];

  constructor(rootId = 'battle-root') {
    const el = document.getElementById(rootId);
    if (!el) throw new Error(`Elemento #${rootId} não encontrado no DOM.`);
    this.root = el;
    window.addEventListener('keydown', this.handleEndKeyDown, true);
  }

  public isOpen(): boolean {
    return this.root.classList.contains('is-open');
  }

  public setAudioMuted(value: boolean) {
    this.evolutionOverlay.setAudioMuted(value);
  }

  public async open(
    params: ArenaStartParams,
    onFinish: (result: ArenaFinishResult) => void,
    options: ArenaOpenOptions = {}
  ): Promise<boolean> {
    this.teardownRuntime();
    const sessionId = ++this.openSessionId;

    this.lastParams = params;
    this.lastOptions = options;
    this.onFinishCallback = onFinish;
    this.onBattleEndCallback = options.onBattleEnd;
    this.currentStatus = 'ONGOING';
    this.pendingEvolutions = [];
    this.capturedPokedexNumbers = [];
    this.finishPersistPromise = null;
    this.trainerReward = undefined;
    this.revealed = false;
    this.loopStarted = false;
    this.closingOrEvolving = false;

    this.root.classList.add('is-open');
    this.root.classList.toggle('is-preparing', Boolean(options.hiddenUntilReveal));
    this.root.innerHTML = '';

    if (!options.hiddenUntilReveal) {
      document.body.classList.add('in-battle');
      this.renderStatusScreen(
        'Preparando Arena...',
        params.opponentType === 'WILD'
          ? `Carregando combate contra ${params.opponentName || 'Pokémon selvagem'}...`
          : `Preparando batalha contra ${params.trainerName || 'Treinador'}...`,
        false
      );
    }

    try {
      const battleData = await battleApi.startBattle(params);
      if (sessionId !== this.openSessionId || !this.isOpen()) return false;

      for (const p of battleData.playerTeam) {
        ensurePokemonMoves(p);
      }

      await preloadBattleAssets(battleData, params.location);
      if (sessionId !== this.openSessionId || !this.isOpen()) return false;

      this.root.innerHTML = `
        <div class="arena-shell">
          <canvas class="arena-canvas"></canvas>
          <div class="arena-hud-layer"></div>
        </div>
      `;

      const canvas = this.root.querySelector<HTMLCanvasElement>('.arena-canvas');
      const hudContainer = this.root.querySelector<HTMLElement>('.arena-hud-layer');
      if (!canvas || !hudContainer) {
        throw new Error('Falha ao montar canvas e HUD da arena de batalha.');
      }

      this.hud = new BattleHud(hudContainer, {
        onUseMove: (slotIndex) => this.loop?.triggerEquippedMove(slotIndex, true),
        onHoverMoveSlot: (slotIndex) => this.loop?.setHoveredMoveSlot(slotIndex),
        onDash: () => this.loop?.castDash(),
        onSwitchPokemon: (pokemonId) => this.loop?.switchPlayerPokemon(pokemonId),
        onFlee: () => this.loop?.attemptFlee(),
        onReturnToMap: () => void this.close(this.currentStatus),
        onCaptureAttempt: async (itemId) => {
          await this.finishPersistPromise;
          const result = await battleApi.captureAfterVictory(battleData.battle.id, itemId);
          if (result.success && result.pokemon) {
            this.capturedPokedexNumbers.push(result.pokemon.species.pokedex_number);
          }
          return result;
        },
      }, battleData.inventory);

      this.loop = new ArenaGameLoop(
        canvas,
        battleData,
        params.location,
        params.trainerName,
        {
          onHudUpdate: (snapshot) => {
            this.hud?.render(snapshot);
          },
          onNotice: (message) => {
            this.hud?.showNotice(message);
          },
          onBattleEnd: (payload) => {
            this.currentStatus = payload.status;
            this.onBattleEndCallback?.(payload.status);

            this.finishPersistPromise = (async () => {
              try {
                const persisted = await battleApi.finishBattle(battleData.battle.id, {
                  status: payload.status === 'ONGOING' ? 'ESCAPED' : payload.status,
                  activePlayerPokemonId: payload.activePlayerPokemonId,
                  playerTeamHp: payload.playerTeamHp,
                  opponentTeamHp: payload.opponentTeamHp,
                  defeatedOpponents: payload.defeatedOpponents,
                  durationSeconds: Math.max(1, payload.durationSeconds),
                });

                const pendingEvos = persisted.pendingEvolutions ?? [];
                this.pendingEvolutions = pendingEvos;
                this.trainerReward = persisted.trainerReward;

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

                this.loop?.applyAuthoritativeRewards(
                  persisted.expRewards ?? [],
                  pendingEvos
                );
              } catch (err) {
                console.warn('[BattleArena] Falha ao persistir resultado da batalha:', err);
              }
            })();
          },
        }
      );

      if (!options.hiddenUntilReveal) {
        this.reveal();
      }
      return true;
    } catch (err) {
      if (sessionId !== this.openSessionId) return false;
      const msg = err instanceof Error ? err.message : 'Erro ao iniciar batalha.';
      document.body.classList.add('in-battle');
      this.root.classList.remove('is-preparing');
      this.renderStatusScreen('Não foi possível iniciar a batalha', msg, true);
      return false;
    }
  }

  public reveal(): void {
    if (!this.isOpen() || this.revealed) return;
    this.revealed = true;
    document.body.classList.add('in-battle');
    this.root.classList.remove('is-preparing');
    if (this.loop && !this.loopStarted) {
      this.loopStarted = true;
      this.loop.start();
    }
    this.lastOptions.onBattleStart?.();
  }

  private renderStatusScreen(title: string, message: string, isError: boolean): void {
    const canHeal = message.toLowerCase().includes('desmaiados');
    this.root.innerHTML = `
      <div class="arena-status-screen">
        <div class="arena-status-card">
          <h3>${esc(title)}</h3>
          <p>${esc(message)}</p>
          ${
            isError
              ? `<div class="ah-end-actions">
                  ${canHeal ? '<button type="button" class="ah-btn ah-btn--primary" data-status-action="heal-retry">Curar Equipe e Tentar Novamente</button>' : ''}
                  <button type="button" class="ah-btn ah-btn--secondary" data-status-action="close-error">Voltar ao Mapa</button>
                </div>`
              : ''
          }
        </div>
      </div>
    `;

    this.root.querySelector('[data-status-action="close-error"]')?.addEventListener('click', () => {
      void this.close('CANCELLED');
    });
    this.root.querySelector('[data-status-action="heal-retry"]')?.addEventListener('click', () => {
      void (async () => {
        try {
          await battleApi.healTeam();
          if (this.lastParams && this.onFinishCallback) {
            const ok = await this.open(this.lastParams, this.onFinishCallback, {
              ...this.lastOptions,
              hiddenUntilReveal: false,
            });
            if (ok) this.reveal();
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Erro ao curar equipe.';
          this.renderStatusScreen('Erro ao curar equipe', msg, true);
        }
      })();
    });
  }

  private handleEndKeyDown = (e: KeyboardEvent): void => {
    if (!this.isOpen() || !this.revealed || this.closingOrEvolving) return;
    if (this.currentStatus === 'ONGOING') return;
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      void this.close(this.currentStatus);
    }
  };

  private teardownRuntime(): void {
    this.loop?.destroy();
    this.loop = null;
    this.hud?.destroy();
    this.hud = null;
    this.loopStarted = false;
  }

  private async close(status: BattleStatus | 'CANCELLED'): Promise<void> {
    if (this.closingOrEvolving) return;
    this.closingOrEvolving = true;

    if (this.finishPersistPromise) {
      await this.finishPersistPromise.catch(() => {});
      this.finishPersistPromise = null;
    }

    const evolutionsToRun = [...this.pendingEvolutions];
    this.pendingEvolutions = [];

    this.teardownRuntime();
    this.root.classList.remove('is-open', 'is-preparing');
    this.root.innerHTML = '';
    this.onBattleEndCallback = undefined;

    const evolvedPokedexNumbers: number[] = [];
    if (evolutionsToRun.length > 0 && status !== 'CANCELLED') {
      try {
        const outcomes = await this.evolutionOverlay.runQueue(evolutionsToRun);
        for (const out of outcomes) {
          if (out.evolved && out.response) {
            evolvedPokedexNumbers.push(out.response.evolvedPokemon.species.pokedex_number);
            ensurePokemonMoves(out.response.evolvedPokemon);
          }
        }
      } catch (err) {
        console.warn('[BattleArena] Erro durante sequência de evolução:', err);
      }
    }

    // Restaura moldura externa e barras originais da exploração
    document.body.classList.remove('in-battle');

    const cb = this.onFinishCallback;
    this.onFinishCallback = null;
    this.closingOrEvolving = false;
    if (cb) {
      cb({
        status,
        evolvedPokedexNumbers:
          evolvedPokedexNumbers.length > 0 ? evolvedPokedexNumbers : undefined,
        capturedPokedexNumbers:
          this.capturedPokedexNumbers.length > 0 ? [...this.capturedPokedexNumbers] : undefined,
        trainerReward: this.trainerReward,
      });
    }
  }
}
