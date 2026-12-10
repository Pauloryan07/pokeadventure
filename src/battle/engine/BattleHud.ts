import { ArenaHudSnapshot } from './types';

function esc(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatClock(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function hpColorClass(hp: number, maxHp: number): string {
  const pct = (hp / Math.max(1, maxHp)) * 100;
  if (pct < 20) return 'ah-hp--low';
  if (pct <= 50) return 'ah-hp--mid';
  return 'ah-hp--high';
}

export interface HudCallbacks {
  onSwitchPokemon: (pokemonId: number) => void;
  onFlee: () => void;
  onReturnToMap: () => void;
  onHealTeam: () => void;
}

export class BattleHud {
  private container: HTMLElement;
  private callbacks: HudCallbacks;
  private noticeText: string | null = null;
  private noticeTimer: number | null = null;
  private lastSnapshot: ArenaHudSnapshot | null = null;

  constructor(container: HTMLElement, callbacks: HudCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.container.addEventListener('click', this.handleClick);
  }

  public destroy(): void {
    if (this.noticeTimer !== null) window.clearTimeout(this.noticeTimer);
    this.container.removeEventListener('click', this.handleClick);
    this.container.innerHTML = '';
  }

  public showNotice(message: string): void {
    this.noticeText = message;
    if (this.noticeTimer !== null) window.clearTimeout(this.noticeTimer);
    this.noticeTimer = window.setTimeout(() => {
      this.noticeText = null;
      if (this.lastSnapshot) this.render(this.lastSnapshot);
    }, 2800);
    if (this.lastSnapshot) this.render(this.lastSnapshot);
  }

  public render(snap: ArenaHudSnapshot): void {
    this.lastSnapshot = snap;
    const p = snap.player;
    const o = snap.opponent;
    const pPct = Math.max(0, Math.min(100, (p.hp / Math.max(1, p.maxHp)) * 100));
    const oPct = Math.max(0, Math.min(100, (o.hp / Math.max(1, o.maxHp)) * 100));

    const partySlotsHtml = snap.playerTeam
      .map((slot, idx) => {
        const fainted = slot.hp <= 0;
        const pct = Math.max(0, Math.min(100, (slot.hp / Math.max(1, slot.maxHp)) * 100));
        return `
          <button
            type="button"
            class="ah-party-slot ${slot.active ? 'is-active' : ''} ${fainted ? 'is-fainted' : ''}"
            data-hud-action="switch"
            data-id="${slot.pokemon.id}"
            title="${esc(slot.pokemon.nickname)} (${slot.hp}/${slot.maxHp} HP) — Tecla ${idx + 1}"
            ${fainted || slot.active || snap.status !== 'ONGOING' ? 'disabled' : ''}
          >
            <span class="ah-slot-key">${idx + 1}</span>
            <img src="${esc(slot.pokemon.species.sprite_icon_url)}" alt="${esc(slot.pokemon.nickname)}" />
            <div class="ah-mini-hp"><div style="width:${pct}%"></div></div>
          </button>
        `;
      })
      .join('');

    const oppDotsHtml =
      snap.opponentType === 'TRAINER'
        ? `<div class="ah-opp-dots">${snap.opponentTeam
            .map((m) => `<span class="ah-opp-dot ${m.hp > 0 ? 'is-alive' : 'is-fainted'}"></span>`)
            .join('')}</div>`
        : '';

    const abilitiesHtml = snap.abilities
      .map((ab) => {
        const isUlt = ab.key === 'E';
        const ultPct = ab.charge ?? 0;
        const ready = isUlt ? ultPct >= 100 : ab.cooldown <= 0.01;
        const cdPct = isUlt
          ? 100 - ultPct
          : Math.min(100, (ab.cooldown / Math.max(0.01, ab.maxCooldown)) * 100);

        return `
          <div class="ah-ability ${ready ? 'is-ready' : 'is-cooling'} ${isUlt && ready ? 'is-ult-ready' : ''}" style="--ab-color:${ab.typeColor}">
            <div class="ah-ability-key">${esc(ab.keyLabel)}</div>
            <div class="ah-ability-name">${esc(ab.name)}</div>
            <div class="ah-ability-status">
              ${isUlt ? `${ultPct}%` : ab.cooldown > 0.05 ? `${ab.cooldown.toFixed(1)}s` : 'PRONTO'}
            </div>
            ${
              !ready
                ? `<div class="ah-cd-overlay" style="height:${cdPct}%"></div>`
                : ''
            }
          </div>
        `;
      })
      .join('');

    const endOverlayHtml =
      snap.status !== 'ONGOING'
        ? `
          <div class="ah-end-backdrop">
            <div class="ah-end-card">
              <div class="ah-end-badge ah-end-badge--${snap.status.toLowerCase()}">
                ${
                  snap.status === 'PLAYER_WON'
                    ? 'VITÓRIA NA ARENA!'
                    : snap.status === 'OPPONENT_WON'
                    ? 'DERROTA'
                    : 'FUGA CONCLUÍDA'
                }
              </div>
              <h3>${
                snap.status === 'PLAYER_WON'
                  ? `Você derrotou ${esc(o.pokemon.nickname)}!`
                  : snap.status === 'OPPONENT_WON'
                  ? 'Sua equipe ficou sem energia.'
                  : 'Você recuou em segurança.'
              }</h3>
              <p>Tempo de combate: <strong>${formatClock(snap.elapsedSeconds)}</strong> · Resultado salvo no banco local.</p>
              <div class="ah-end-actions">
                <button type="button" class="ah-btn ah-btn--primary" data-hud-action="return-map">
                  Voltar ao Mapa (ESPAÇO)
                </button>
                <button type="button" class="ah-btn ah-btn--secondary" data-hud-action="heal-team">
                  Curar Equipe no Centro Pokémon
                </button>
              </div>
            </div>
          </div>
        `
        : '';

    this.container.innerHTML = `
      <div class="ah-top-row">
        <!-- Topo Esquerdo: Jogador + Mini Slots da Equipe -->
        <div class="ah-player-col">
          <div class="ah-fighter-card ah-fighter-card--player">
            <div class="ah-portrait">
              <img src="${esc(p.pokemon.species.sprite_front_url)}" alt="${esc(p.pokemon.nickname)}" />
            </div>
            <div class="ah-fighter-meta">
              <div class="ah-fighter-head">
                <strong>${esc(p.pokemon.nickname)}</strong>
                <span class="ah-lv">Lv.${p.pokemon.level}</span>
              </div>
              <div class="ah-types">
                <span class="ah-type-pill">${esc(p.pokemon.species.type_primary)}</span>
                ${p.pokemon.species.type_secondary ? `<span class="ah-type-pill">${esc(p.pokemon.species.type_secondary)}</span>` : ''}
              </div>
              <div class="ah-hp-bar">
                <div class="ah-hp-fill ${hpColorClass(p.hp, p.maxHp)}" style="width:${pPct}%"></div>
              </div>
              <div class="ah-hp-text">${p.hp} / ${p.maxHp} HP</div>
            </div>
          </div>

          <div class="ah-party-row">${partySlotsHtml}</div>
        </div>

        <!-- Topo Centro: Relógio + Modo + Botão Fugir -->
        <div class="ah-center-col">
          <div class="ah-clock-pill">
            <span class="ah-mode-tag ah-mode-tag--${snap.opponentType.toLowerCase()}">
              ${snap.opponentType === 'WILD' ? 'SELVAGEM' : 'TREINADOR'}
            </span>
            <span class="ah-clock-time">${formatClock(snap.elapsedSeconds)}</span>
            <button
              type="button"
              class="ah-flee-btn"
              data-hud-action="flee"
              title="${snap.opponentType === 'TRAINER' ? 'Bloqueado contra treinadores' : 'Fugir da batalha (ESC)'}"
            >
              ESC · Fugir
            </button>
          </div>
          ${this.noticeText ? `<div class="ah-notice">${esc(this.noticeText)}</div>` : ''}
        </div>

        <!-- Topo Direito: Oponente + Faixa de Golpe -->
        <div class="ah-opponent-col">
          <div class="ah-fighter-card ah-fighter-card--opponent">
            <div class="ah-fighter-meta ah-fighter-meta--right">
              <div class="ah-fighter-head">
                <span class="ah-lv">Lv.${o.pokemon.level}</span>
                <strong>${esc(o.pokemon.nickname)}</strong>
              </div>
              <div class="ah-types ah-types--right">
                ${oppDotsHtml}
                <span class="ah-type-pill">${esc(o.pokemon.species.type_primary)}</span>
                ${o.pokemon.species.type_secondary ? `<span class="ah-type-pill">${esc(o.pokemon.species.type_secondary)}</span>` : ''}
              </div>
              <div class="ah-hp-bar">
                <div class="ah-hp-fill ${hpColorClass(o.hp, o.maxHp)}" style="width:${oPct}%"></div>
              </div>
              <div class="ah-hp-text">${o.hp} / ${o.maxHp} HP</div>
            </div>
            <div class="ah-portrait ah-portrait--opp">
              <img src="${esc(o.pokemon.species.sprite_front_url)}" alt="${esc(o.pokemon.nickname)}" />
            </div>
          </div>

          ${
            snap.opponentMoveBanner
              ? `<div class="ah-opp-banner">${esc(snap.opponentMoveBanner)}</div>`
              : ''
          }
        </div>
      </div>

      <!-- Rodapé Central: Barra de 5 Habilidades -->
      <div class="ah-bottom-row">
        <div class="ah-controls-hint">WASD Mover · Mouse Mirar · 1–6 Trocar</div>
        <div class="ah-ability-bar">${abilitiesHtml}</div>
      </div>

      ${endOverlayHtml}
    `;
  }

  private handleClick = (e: MouseEvent): void => {
    const btn = (e.target as HTMLElement)?.closest<HTMLElement>('[data-hud-action]');
    if (!btn) return;
    const action = btn.dataset.hudAction;
    if (action === 'switch') {
      const id = Number(btn.dataset.id);
      if (id) this.callbacks.onSwitchPokemon(id);
    } else if (action === 'flee') {
      this.callbacks.onFlee();
    } else if (action === 'return-map') {
      this.callbacks.onReturnToMap();
    } else if (action === 'heal-team') {
      this.callbacks.onHealTeam();
    }
  };
}
