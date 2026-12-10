import { battleApi } from './battleApi';
import './battleOverlay.css';
import { BattleStateDTO, BattleStatus, Gender, StartBattleParams, TurnEvent } from './types';

type SpriteAnim = 'idle' | 'attack' | 'hit' | 'heal' | 'faint';
type ActiveModal = 'NONE' | 'POKEMON' | 'BAG' | 'INFO' | 'LOGS';

export interface BattleFinishResult {
  status: BattleStatus | 'CANCELLED';
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function genderHtml(gender: Gender): string {
  if (gender === 'M') return '<span class="bo-gender-m">♂</span>';
  if (gender === 'F') return '<span class="bo-gender-f">♀</span>';
  return '';
}

function hpBarHtml(current: number, max: number): string {
  const safeMax = Math.max(1, max);
  const clamped = Math.max(0, Math.min(safeMax, current));
  const pct = (clamped / safeMax) * 100;
  const colorClass = pct < 20 ? 'bo-hp-fill--low' : pct <= 50 ? 'bo-hp-fill--mid' : 'bo-hp-fill--high';
  return `
    <div class="bo-hp-track">
      <span class="bo-hp-label">HP</span>
      <div class="bo-hp-rail">
        <div class="bo-hp-fill ${colorClass}" style="width:${pct}%"></div>
      </div>
    </div>
  `;
}

const ICONS = {
  fight: `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2L14.8 8.5L22 9.2L16.5 14L18.2 21L12 17.3L5.8 21L7.5 14L2 9.2L9.2 8.5L12 2Z"/></svg>`,
  pokeball: `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><circle cx="12" cy="12" r="9.5"/><path d="M2.5 12h6.2M15.3 12h6.2"/><circle cx="12" cy="12" r="3.2"/></svg>`,
  bag: `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8h12l1 12a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2L6 8Z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/><path d="M9 13h6"/></svg>`,
  run: `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M13 4v4l4 2"/><circle cx="15" cy="4" r="1.5" fill="currentColor"/><path d="M6 19l4-4 3 1 3 4"/><path d="M4 13h5l3-4 4 1"/></svg>`,
  info: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9.5"/><path d="M12 16v-4"/><circle cx="12" cy="8.5" r="0.7" fill="currentColor"/></svg>`,
};

export class BattleOverlay {
  private root: HTMLElement;
  private state: BattleStateDTO | null = null;
  private displayedPlayerHp = 0;
  private displayedOpponentHp = 0;
  private dialogue = '';
  private menuMode: 'MAIN' | 'FIGHT' = 'MAIN';
  private activeModal: ActiveModal = 'NONE';
  private isBusy = false;
  private loadingText: string | null = null;
  private fatalError: string | null = null;
  private toastError: string | null = null;
  private playerAnim: SpriteAnim = 'idle';
  private opponentAnim: SpriteAnim = 'idle';
  private onFinishCallback: ((result: BattleFinishResult) => void) | null = null;
  private lastStartParams: StartBattleParams | null = null;

  constructor(rootId = 'battle-root') {
    const el = document.getElementById(rootId);
    if (!el) {
      throw new Error(`Elemento #${rootId} não encontrado no DOM.`);
    }
    this.root = el;
    this.root.addEventListener('click', (e) => this.handleClick(e));
    window.addEventListener('keydown', (e) => this.handleKeydown(e), true);
  }

  public isOpen(): boolean {
    return this.root.classList.contains('is-open');
  }

  public async open(params: StartBattleParams, onFinish: (result: BattleFinishResult) => void): Promise<void> {
    this.lastStartParams = params;
    this.onFinishCallback = onFinish;
    this.state = null;
    this.menuMode = 'MAIN';
    this.activeModal = 'NONE';
    this.isBusy = true;
    this.fatalError = null;
    this.toastError = null;
    this.playerAnim = 'idle';
    this.opponentAnim = 'idle';
    this.loadingText =
      params.opponentType === 'WILD'
        ? `Preparando encontro contra ${params.opponentName || 'Pokémon selvagem'}...`
        : `Iniciando desafio contra ${params.trainerName || 'Treinador'}...`;

    this.root.classList.add('is-open');
    this.render();

    try {
      const battleState = await battleApi.startBattle(params);
      this.state = battleState;
      this.displayedPlayerHp = battleState.activePlayerPokemon.current_hp;
      this.displayedOpponentHp = battleState.activeOpponentPokemon.current_hp;
      const intro = battleState.logs[battleState.logs.length - 1]?.message || 'A batalha começou!';
      this.dialogue = intro;
      this.loadingText = null;
    } catch (err) {
      this.loadingText = null;
      this.fatalError =
        err instanceof Error
          ? err.message
          : 'Não foi possível conectar ao servidor de batalha.';
    } finally {
      this.isBusy = false;
      this.render();
    }
  }

  private close(status: BattleStatus | 'CANCELLED') {
    this.root.classList.remove('is-open');
    this.root.innerHTML = '';
    const cb = this.onFinishCallback;
    this.onFinishCallback = null;
    this.state = null;
    if (cb) cb({ status });
  }

  private showToast(msg: string) {
    this.toastError = msg;
    this.render();
    window.setTimeout(() => {
      if (this.toastError === msg) {
        this.toastError = null;
        this.render();
      }
    }, 4000);
  }

  private handleKeydown(event: KeyboardEvent) {
    if (!this.isOpen()) return;

    // Bloqueia propagação de teclas do mapa enquanto a batalha estiver aberta
    const blockedKeys = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' ', 'Spacebar', 'Shift', 'w', 'a', 's', 'd', 'W', 'A', 'S', 'D'];
    if (blockedKeys.includes(event.key)) {
      event.preventDefault();
      event.stopPropagation();
    }

    if (event.key === 'Escape' && this.activeModal !== 'NONE' && !this.state?.mustSwitch) {
      this.activeModal = 'NONE';
      this.render();
      return;
    }

    // Se a batalha acabou, Espaço ou Enter devolve ao mapa
    if (
      (event.key === ' ' || event.key === 'Enter') &&
      !this.isBusy &&
      this.state &&
      this.state.battle.status !== 'ONGOING'
    ) {
      this.close(this.state.battle.status);
    }
  }

  private async runTurn(actionFn: () => Promise<BattleStateDTO>) {
    if (this.isBusy) return;
    this.isBusy = true;
    this.menuMode = 'MAIN';
    this.activeModal = 'NONE';
    this.toastError = null;
    this.render();

    try {
      const nextState = await actionFn();
      await this.playTurnSequence(nextState);
    } catch (err) {
      this.showToast(err instanceof Error ? err.message : 'Erro ao executar turno.');
    } finally {
      this.isBusy = false;
      this.render();
    }
  }

  private async playTurnSequence(nextState: BattleStateDTO) {
    const events: TurnEvent[] = nextState.turnEvents || [];
    if (events.length === 0) {
      this.state = nextState;
      this.displayedPlayerHp = nextState.activePlayerPokemon.current_hp;
      this.displayedOpponentHp = nextState.activeOpponentPokemon.current_hp;
      const last = nextState.logs[nextState.logs.length - 1];
      if (last) this.dialogue = last.message;
      this.render();
      return;
    }

    for (const ev of events) {
      this.dialogue = ev.message;

      if (ev.actionType === 'FIGHT' && ev.damage && ev.damage > 0) {
        if (ev.actor === 'PLAYER') {
          this.playerAnim = 'attack';
          this.render();
          await sleep(220);
          this.playerAnim = 'idle';
          this.opponentAnim = 'hit';
          if (ev.opponentHpAfter !== undefined) this.displayedOpponentHp = ev.opponentHpAfter;
          this.render();
          await sleep(460);
          this.opponentAnim = 'idle';
        } else {
          this.opponentAnim = 'attack';
          this.render();
          await sleep(220);
          this.opponentAnim = 'idle';
          this.playerAnim = 'hit';
          if (ev.playerHpAfter !== undefined) this.displayedPlayerHp = ev.playerHpAfter;
          this.render();
          await sleep(460);
          this.playerAnim = 'idle';
        }
      } else if (ev.heal && ev.heal > 0) {
        this.playerAnim = 'heal';
        if (ev.playerHpAfter !== undefined) this.displayedPlayerHp = ev.playerHpAfter;
        this.render();
        await sleep(620);
        this.playerAnim = 'idle';
      } else if (ev.fainted) {
        if (ev.target === 'PLAYER') {
          this.playerAnim = 'faint';
          this.displayedPlayerHp = 0;
        } else if (ev.target === 'OPPONENT') {
          this.opponentAnim = 'faint';
          this.displayedOpponentHp = 0;
        }
        this.render();
        await sleep(650);
      } else {
        if (ev.playerHpAfter !== undefined) this.displayedPlayerHp = ev.playerHpAfter;
        if (ev.opponentHpAfter !== undefined) this.displayedOpponentHp = ev.opponentHpAfter;
        this.render();
        await sleep(620);
      }
    }

    this.state = nextState;
    this.displayedPlayerHp = nextState.activePlayerPokemon.current_hp;
    this.displayedOpponentHp = nextState.activeOpponentPokemon.current_hp;
    this.playerAnim = nextState.activePlayerPokemon.current_hp <= 0 ? 'faint' : 'idle';
    this.opponentAnim = nextState.activeOpponentPokemon.current_hp <= 0 ? 'faint' : 'idle';

    if (nextState.mustSwitch) {
      this.activeModal = 'POKEMON';
    }
    this.render();
  }

  private async handleHealAndRetry() {
    this.isBusy = true;
    this.render();
    try {
      await battleApi.healTeam();
      if (this.lastStartParams && this.onFinishCallback) {
        await this.open(this.lastStartParams, this.onFinishCallback);
      }
    } catch (err) {
      this.fatalError = err instanceof Error ? err.message : 'Erro ao curar equipe.';
      this.isBusy = false;
      this.render();
    }
  }

  private async handleHealAfterBattle() {
    this.isBusy = true;
    this.render();
    try {
      const res = await battleApi.healTeam();
      this.dialogue = res.message;
    } catch (err) {
      this.showToast(err instanceof Error ? err.message : 'Erro ao curar equipe.');
    } finally {
      this.isBusy = false;
      this.render();
    }
  }

  private handleClick(event: MouseEvent) {
    const target = (event.target as HTMLElement)?.closest<HTMLElement>('[data-action]');
    if (!target) return;

    const action = target.dataset.action;
    if (!action) return;

    if (action === 'close-modal') {
      if (!this.state?.mustSwitch) {
        this.activeModal = 'NONE';
        this.render();
      }
      return;
    }

    if (action === 'return-map') {
      this.close(this.state?.battle.status ?? 'CANCELLED');
      return;
    }

    if (action === 'heal-retry') {
      void this.handleHealAndRetry();
      return;
    }

    if (action === 'heal-team') {
      void this.handleHealAfterBattle();
      return;
    }

    if (!this.state) return;
    const battleId = this.state.battle.id;

    switch (action) {
      case 'open-fight':
        this.menuMode = 'FIGHT';
        this.render();
        break;
      case 'back-main':
        this.menuMode = 'MAIN';
        this.render();
        break;
      case 'open-pokemon':
        this.activeModal = 'POKEMON';
        this.render();
        break;
      case 'open-bag':
        this.activeModal = 'BAG';
        this.render();
        break;
      case 'open-info':
        this.activeModal = 'INFO';
        this.render();
        break;
      case 'open-logs':
        this.activeModal = 'LOGS';
        this.render();
        break;
      case 'use-move': {
        const moveId = Number(target.dataset.id);
        void this.runTurn(() => battleApi.executeFight(battleId, moveId));
        break;
      }
      case 'switch-pokemon': {
        const pokemonId = Number(target.dataset.id);
        void this.runTurn(() => battleApi.executeSwitch(battleId, pokemonId));
        break;
      }
      case 'use-item': {
        const itemId = Number(target.dataset.id);
        void this.runTurn(() => battleApi.executeItem(battleId, itemId));
        break;
      }
      case 'run':
        void this.runTurn(() => battleApi.executeRun(battleId));
        break;
    }
  }

  private renderModal(): string {
    if (!this.state || this.activeModal === 'NONE') return '';

    if (this.activeModal === 'POKEMON') {
      const slots = this.state.playerTeam
        .map((m) => {
          const isCurrent = m.id === this.state!.activePlayerPokemon.id;
          const isFainted = m.current_hp <= 0;
          const disabled = this.isBusy || isCurrent || isFainted;
          return `
            <button type="button" class="bo-party-slot ${isCurrent ? 'bo-party-slot--active' : ''} ${isFainted ? 'bo-party-slot--fainted' : ''}"
              data-action="switch-pokemon" data-id="${m.id}" ${disabled ? 'disabled' : ''}>
              <img class="bo-party-icon" src="${escapeHtml(m.species.sprite_icon_url)}" alt="${escapeHtml(m.nickname)}" />
              <div class="bo-party-info">
                <div class="bo-party-row"><strong>${escapeHtml(m.nickname)}</strong><span>Lv. ${m.level}</span></div>
                ${hpBarHtml(m.current_hp, m.max_hp)}
                <div class="bo-party-row">
                  <span>${m.current_hp} / ${m.max_hp} HP</span>
                  <span>${isCurrent ? 'Em campo' : isFainted ? 'Desmaiado' : 'Trocar'}</span>
                </div>
              </div>
            </button>
          `;
        })
        .join('');

      return `
        <div class="bo-modal-backdrop" ${this.state.mustSwitch ? '' : 'data-action="close-modal"'}>
          <div class="bo-modal" onclick="event.stopPropagation()">
            <div class="bo-modal-head">
              <div>
                <h3>Equipe Pokémon</h3>
                <p>${this.state.mustSwitch ? 'Seu Pokémon desmaiou! Escolha outro para continuar.' : 'Selecione um Pokémon para entrar em campo.'}</p>
              </div>
              ${this.state.mustSwitch ? '' : '<button type="button" class="bo-modal-close" data-action="close-modal">✕</button>'}
            </div>
            <div class="bo-modal-body"><div class="bo-party-grid">${slots}</div></div>
          </div>
        </div>
      `;
    }

    if (this.activeModal === 'BAG') {
      const itemsHtml = this.state.inventory
        .map((item) => {
          const blockedBall = item.category === 'POKEBALL' && this.state!.battle.opponent_type === 'TRAINER';
          const disabled = this.isBusy || item.quantity <= 0 || blockedBall;
          return `
            <button type="button" class="bo-bag-item" data-action="use-item" data-id="${item.id}" ${disabled ? 'disabled' : ''}>
              <div>
                <strong>${escapeHtml(item.name)}</strong>
                <div style="font-size:0.78rem;color:#475569;margin-top:2px;">
                  ${blockedBall ? 'Indisponível contra Pokémon de outro treinador.' : escapeHtml(item.description || '')}
                </div>
              </div>
              <span class="bo-bag-qty">x${item.quantity}</span>
            </button>
          `;
        })
        .join('');

      return `
        <div class="bo-modal-backdrop" data-action="close-modal">
          <div class="bo-modal" onclick="event.stopPropagation()">
            <div class="bo-modal-head">
              <div><h3>Mochila</h3><p>Escolha um item para usar nesta rodada.</p></div>
              <button type="button" class="bo-modal-close" data-action="close-modal">✕</button>
            </div>
            <div class="bo-modal-body"><div class="bo-bag-list">${itemsHtml}</div></div>
          </div>
        </div>
      `;
    }

    if (this.activeModal === 'INFO') {
      const p = this.state.activePlayerPokemon;
      const o = this.state.activeOpponentPokemon;
      return `
        <div class="bo-modal-backdrop" data-action="close-modal">
          <div class="bo-modal" onclick="event.stopPropagation()">
            <div class="bo-modal-head">
              <div><h3>Informações de Batalha</h3><p>Atributos dos Pokémon ativos em campo.</p></div>
              <button type="button" class="bo-modal-close" data-action="close-modal">✕</button>
            </div>
            <div class="bo-modal-body">
              <div class="bo-info-grid">
                <div class="bo-info-box">
                  <strong>${escapeHtml(p.nickname)}</strong> (Lv. ${p.level})
                  <div class="bo-types" style="margin-top:6px;">
                    <span class="bo-type bo-type-${p.species.type_primary.toLowerCase()}">${escapeHtml(p.species.type_primary)}</span>
                    ${p.species.type_secondary ? `<span class="bo-type bo-type-${p.species.type_secondary.toLowerCase()}">${escapeHtml(p.species.type_secondary)}</span>` : ''}
                  </div>
                  <div class="bo-stat-grid">
                    <div class="bo-stat-cell"><span>HP</span><strong>${p.current_hp}/${p.max_hp}</strong></div>
                    <div class="bo-stat-cell"><span>ATK</span><strong>${p.attack}</strong></div>
                    <div class="bo-stat-cell"><span>DEF</span><strong>${p.defense}</strong></div>
                    <div class="bo-stat-cell"><span>SPD</span><strong>${p.speed}</strong></div>
                  </div>
                </div>
                <div class="bo-info-box">
                  <strong>${escapeHtml(o.nickname)}</strong> (Lv. ${o.level})
                  <div class="bo-types" style="margin-top:6px;">
                    <span class="bo-type bo-type-${o.species.type_primary.toLowerCase()}">${escapeHtml(o.species.type_primary)}</span>
                    ${o.species.type_secondary ? `<span class="bo-type bo-type-${o.species.type_secondary.toLowerCase()}">${escapeHtml(o.species.type_secondary)}</span>` : ''}
                  </div>
                  <div class="bo-stat-grid">
                    <div class="bo-stat-cell"><span>HP</span><strong>${Math.round((o.current_hp / Math.max(1, o.max_hp)) * 100)}%</strong></div>
                    <div class="bo-stat-cell"><span>ATK</span><strong>${o.attack}</strong></div>
                    <div class="bo-stat-cell"><span>DEF</span><strong>${o.defense}</strong></div>
                    <div class="bo-stat-cell"><span>SPD</span><strong>${o.speed}</strong></div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      `;
    }

    const logItems = this.state.logs
      .map(
        (l) => `<li class="bo-log-item"><span class="bo-log-turn">T${l.turn_number}</span><span>${escapeHtml(l.message)}</span></li>`
      )
      .join('');

    return `
      <div class="bo-modal-backdrop" data-action="close-modal">
        <div class="bo-modal" onclick="event.stopPropagation()">
          <div class="bo-modal-head">
            <div><h3>Histórico da Batalha</h3><p>Todas as rodadas registradas.</p></div>
            <button type="button" class="bo-modal-close" data-action="close-modal">✕</button>
          </div>
          <div class="bo-modal-body"><ul class="bo-log-list">${logItems}</ul></div>
        </div>
      </div>
    `;
  }

  private render() {
    if (!this.isOpen()) return;

    if (this.loadingText || this.fatalError || !this.state) {
      const canHeal = this.fatalError?.toLowerCase().includes('desmaiados');
      this.root.innerHTML = `
        <div class="bo-viewport">
          <div class="bo-sky"></div>
          <div class="bo-hills"></div>
          <div class="bo-field"><div class="bo-court-line"></div><div class="bo-center-ring"></div></div>
          <div class="bo-loading-center">
            <div class="bo-loading-card">
              <h3>${this.fatalError ? 'Não foi possível iniciar a batalha' : 'Entrando na Arena...'}</h3>
              <p>${escapeHtml(this.fatalError || this.loadingText || 'Carregando...')}</p>
              ${
                this.fatalError
                  ? `<div class="bo-loading-actions">
                      ${canHeal ? '<button type="button" class="bo-primary-btn" data-action="heal-retry">Curar Equipe e Tentar Novamente</button>' : ''}
                      <button type="button" class="bo-secondary-btn" data-action="return-map">Voltar ao Mapa</button>
                    </div>`
                  : ''
              }
            </div>
          </div>
        </div>
      `;
      return;
    }

    const { battle, activePlayerPokemon: p, activeOpponentPokemon: o, opponentTeam, moves, mustSwitch } = this.state;
    const isOngoing = battle.status === 'ONGOING';

    const teamDots =
      battle.opponent_type === 'TRAINER'
        ? `<div class="bo-team-dots">${opponentTeam
            .map((m) => `<span class="bo-team-dot ${m.current_hp > 0 ? 'bo-team-dot--alive' : 'bo-team-dot--fainted'}"></span>`)
            .join('')}</div>`
        : '';

    const rightPanelHtml = !isOngoing
      ? `
        <div class="bo-end-card">
          <div class="bo-end-pill bo-end-pill--${battle.status.toLowerCase()}">
            ${battle.status === 'PLAYER_WON' ? 'VITÓRIA!' : battle.status === 'OPPONENT_WON' ? 'DERROTA' : 'FUGA CONCLUÍDA'}
          </div>
          <button type="button" class="bo-primary-btn" data-action="return-map">
            Concluir · Voltar ao Mapa (ESPAÇO)
          </button>
          <button type="button" class="bo-secondary-btn" data-action="heal-team" ${this.isBusy ? 'disabled' : ''}>
            Curar Equipe no Centro Pokémon
          </button>
        </div>
      `
      : this.menuMode === 'MAIN'
      ? `
        <button type="button" class="bo-info-btn" data-action="open-info">${ICONS.info}<span>Info</span></button>
        <div class="bo-pill-stack">
          <button type="button" class="bo-pill bo-pill--fight" data-action="open-fight" ${this.isBusy || mustSwitch ? 'disabled' : ''}>
            <span class="bo-pill-arrow">›</span>
            <span class="bo-pill-label">Lutar</span>
            <span class="bo-pill-icon">${ICONS.fight}</span>
          </button>
          <button type="button" class="bo-pill bo-pill--pokemon" data-action="open-pokemon" ${this.isBusy ? 'disabled' : ''}>
            <span class="bo-pill-arrow">›</span>
            <span class="bo-pill-label">Pokémon</span>
            <span class="bo-pill-icon">${ICONS.pokeball}</span>
          </button>
          <button type="button" class="bo-pill bo-pill--bag" data-action="open-bag" ${this.isBusy || mustSwitch ? 'disabled' : ''}>
            <span class="bo-pill-arrow">›</span>
            <span class="bo-pill-label">Mochila</span>
            <span class="bo-pill-icon">${ICONS.bag}</span>
          </button>
          <button type="button" class="bo-pill bo-pill--run" data-action="run" ${this.isBusy || mustSwitch ? 'disabled' : ''}>
            <span class="bo-pill-arrow">›</span>
            <span class="bo-pill-label">Fugir</span>
            <span class="bo-pill-icon">${ICONS.run}</span>
          </button>
        </div>
      `
      : `
        <button type="button" class="bo-info-btn" data-action="open-info">${ICONS.info}<span>Info</span></button>
        <div class="bo-fight-menu">
          <div class="bo-move-grid">
            ${moves
              .slice(0, 4)
              .map(
                (m) => `
                  <button type="button" class="bo-move-btn" data-action="use-move" data-id="${m.id}" ${this.isBusy ? 'disabled' : ''}>
                    <div class="bo-move-head">
                      <span>${escapeHtml(m.name)}</span>
                      <span class="bo-type bo-type-${m.type.toLowerCase()}">${escapeHtml(m.type)}</span>
                    </div>
                    <div class="bo-move-meta">
                      <span>${m.category === 'STATUS' ? 'Status' : `Poder ${m.power}`}</span>
                      <span>Prec. ${m.accuracy}%</span>
                    </div>
                  </button>
                `
              )
              .join('')}
          </div>
          <button type="button" class="bo-back-btn" data-action="back-main" ${this.isBusy ? 'disabled' : ''}>← Voltar</button>
        </div>
      `;

    this.root.innerHTML = `
      <div class="bo-viewport">
        <div class="bo-sky"></div>
        <div class="bo-hills"></div>
        <div class="bo-field"><div class="bo-court-line"></div><div class="bo-center-ring"></div></div>

        <header class="bo-topbar">
          <div class="bo-brand">
            <span class="bo-brand-dot">${ICONS.pokeball}</span>
            <div>
              <h2>PokeAdventure Arena</h2>
              <span class="bo-turn-label">Turno ${battle.current_turn} · ${battle.opponent_type === 'WILD' ? 'Batalha Selvagem' : 'Batalha vs Treinador'}</span>
            </div>
          </div>
          <div class="bo-topbar-actions">
            <button type="button" class="bo-ghost-btn" data-action="open-logs">Log</button>
          </div>
        </header>

        ${this.toastError ? `<div class="bo-toast">${escapeHtml(this.toastError)}</div>` : ''}

        <main class="bo-stage">
          <section class="bo-zone bo-zone--opponent">
            <div class="bo-card bo-card--opponent">
              <div class="bo-card-top">
                <div class="bo-name-group">
                  <span class="bo-name">${escapeHtml(o.nickname)}</span>
                  ${genderHtml(o.gender)}
                  <span class="bo-tag">${battle.opponent_type === 'WILD' ? 'Selvagem' : 'Treinador'}</span>
                </div>
                <span class="bo-level">Lv. ${o.level}</span>
              </div>
              ${hpBarHtml(this.displayedOpponentHp, o.max_hp)}
              <div class="bo-card-bottom">
                <div class="bo-types">
                  <span class="bo-type bo-type-${o.species.type_primary.toLowerCase()}">${escapeHtml(o.species.type_primary)}</span>
                  ${o.species.type_secondary ? `<span class="bo-type bo-type-${o.species.type_secondary.toLowerCase()}">${escapeHtml(o.species.type_secondary)}</span>` : ''}
                </div>
                ${teamDots}
              </div>
            </div>

            <div class="bo-platform bo-platform--opponent">
              <div class="bo-shadow"></div>
              <img class="bo-sprite bo-sprite--opponent bo-anim-${this.opponentAnim}"
                src="${escapeHtml(o.species.sprite_front_url)}" alt="${escapeHtml(o.nickname)}" />
            </div>
          </section>

          <section class="bo-zone bo-zone--player">
            <div class="bo-platform bo-platform--player">
              <div class="bo-shadow bo-shadow--lg"></div>
              <img class="bo-sprite bo-sprite--player bo-anim-${this.playerAnim}"
                src="${escapeHtml(p.species.sprite_back_url)}" alt="${escapeHtml(p.nickname)}" />
            </div>
          </section>
        </main>

        <footer class="bo-bottom">
          <div class="bo-left-col">
            <div class="bo-card bo-card--player">
              <div class="bo-player-icon-wrap">
                <img class="bo-player-icon" src="${escapeHtml(p.species.sprite_icon_url)}" alt="${escapeHtml(p.nickname)}" />
              </div>
              <div class="bo-card-body">
                <div class="bo-card-top">
                  <div class="bo-name-group">
                    <span class="bo-name">${escapeHtml(p.nickname)}</span>
                    ${genderHtml(p.gender)}
                  </div>
                  <span class="bo-level">Lv. ${p.level}</span>
                </div>
                ${hpBarHtml(this.displayedPlayerHp, p.max_hp)}
                <div class="bo-card-bottom">
                  <div class="bo-types">
                    <span class="bo-type bo-type-${p.species.type_primary.toLowerCase()}">${escapeHtml(p.species.type_primary)}</span>
                    ${p.species.type_secondary ? `<span class="bo-type bo-type-${p.species.type_secondary.toLowerCase()}">${escapeHtml(p.species.type_secondary)}</span>` : ''}
                  </div>
                  <span class="bo-hp-num">${Math.max(0, this.displayedPlayerHp)} / ${p.max_hp}</span>
                </div>
              </div>
            </div>

            <div class="bo-dialogue">
              <div class="bo-dialogue-bar"></div>
              <p>${escapeHtml(this.dialogue)}</p>
            </div>
          </div>

          <div class="bo-right-col">${rightPanelHtml}</div>
        </footer>

        ${this.renderModal()}
      </div>
    `;
  }
}
