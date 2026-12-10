import { AbilitySlotState, ArenaHudSnapshot } from './types';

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

function segmentedHpHtml(hp: number, maxHp: number): string {
  const totalBlocks = 14;
  const ratio = Math.max(0, Math.min(1, hp / Math.max(1, maxHp)));
  const litBlocks = hp > 0 ? Math.max(1, Math.round(ratio * totalBlocks)) : 0;
  const colorClass = ratio < 0.2 ? 'is-low' : ratio <= 0.5 ? 'is-mid' : 'is-high';

  let blocks = '';
  for (let i = 0; i < totalBlocks; i++) {
    blocks += `<span class="px-hp-seg ${i < litBlocks ? `is-lit ${colorClass}` : ''}"></span>`;
  }
  return `<div class="px-hp-bar">${blocks}</div>`;
}

function abilityPixelIcon(key: AbilitySlotState['key']): string {
  if (key === 'LMB') {
    return `<svg class="px-key-svg" viewBox="0 0 12 14" shape-rendering="crispEdges">
      <rect x="2" y="1" width="8" height="12" fill="#0d1526" stroke="#e2e8f0" stroke-width="1"/>
      <rect x="2" y="1" width="4" height="5" fill="#38bdf8"/>
      <rect x="6" y="1" width="1" height="5" fill="#e2e8f0"/>
      <rect x="2" y="6" width="8" height="1" fill="#e2e8f0"/>
    </svg>`;
  }
  if (key === 'RMB') {
    return `<svg class="px-key-svg" viewBox="0 0 12 14" shape-rendering="crispEdges">
      <rect x="2" y="1" width="8" height="12" fill="#0d1526" stroke="#e2e8f0" stroke-width="1"/>
      <rect x="6" y="1" width="4" height="5" fill="#f59e0b"/>
      <rect x="5" y="1" width="1" height="5" fill="#e2e8f0"/>
      <rect x="2" y="6" width="8" height="1" fill="#e2e8f0"/>
    </svg>`;
  }
  if (key === 'SPACE') {
    return `<span class="px-key-cap px-key-cap--wide">SPC</span>`;
  }
  return `<span class="px-key-cap">${key}</span>`;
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

    const partySlotsHtml = snap.playerTeam
      .map((slot, idx) => {
        const fainted = slot.hp <= 0;
        const pct = Math.max(0, Math.min(100, (slot.hp / Math.max(1, slot.maxHp)) * 100));
        return `
          <button
            type="button"
            class="px-party-slot ${slot.active ? 'is-active' : ''} ${fainted ? 'is-fainted' : ''}"
            data-hud-action="switch"
            data-id="${slot.pokemon.id}"
            title="${esc(slot.pokemon.nickname)} (${slot.hp}/${slot.maxHp} HP) — Tecla ${idx + 1}"
            ${fainted || slot.active || snap.status !== 'ONGOING' ? 'disabled' : ''}
          >
            <span class="px-slot-num">${idx + 1}</span>
            <img src="${esc(slot.pokemon.species.sprite_icon_url)}" alt="${esc(slot.pokemon.nickname)}" />
            <div class="px-mini-hp"><div style="width:${pct}%"></div></div>
          </button>
        `;
      })
      .join('');

    const oppDotsHtml =
      snap.opponentType === 'TRAINER'
        ? `<div class="px-opp-dots">${snap.opponentTeam
            .map((m) => `<span class="px-opp-dot ${m.hp > 0 ? 'is-alive' : 'is-fainted'}"></span>`)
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
          <div class="px-ability ${ready ? 'is-ready' : 'is-cooling'} ${isUlt && ready ? 'is-ult-ready' : ''}" style="--ab-color:${ab.typeColor}">
            <div class="px-ab-top">
              ${abilityPixelIcon(ab.key)}
              <span class="px-ab-state">
                ${isUlt ? `${ultPct}%` : ab.cooldown > 0.05 ? `${ab.cooldown.toFixed(1)}s` : 'OK'}
              </span>
            </div>
            <div class="px-ab-name">${esc(ab.name)}</div>
            ${!ready ? `<div class="px-cd-mask" style="height:${cdPct}%"></div>` : ''}
          </div>
        `;
      })
      .join('');

    const endOverlayHtml =
      snap.status !== 'ONGOING'
        ? `
          <div class="px-end-backdrop">
            <div class="px-end-box">
              <div class="px-end-tag px-end-tag--${snap.status.toLowerCase()}">
                ${
                  snap.status === 'PLAYER_WON'
                    ? 'VITORIA!'
                    : snap.status === 'OPPONENT_WON'
                    ? 'DERROTA'
                    : 'FUGA CONCLUIDA'
                }
              </div>
              <h3>${
                snap.status === 'PLAYER_WON'
                  ? `${esc(o.pokemon.nickname.toUpperCase())} DERROTADO!`
                  : snap.status === 'OPPONENT_WON'
                  ? 'EQUIPE SEM ENERGIA'
                  : 'VOCE RECUOU EM SEGURANCA'
              }</h3>
              <p>TEMPO: ${formatClock(snap.elapsedSeconds)} · SALVO NO BANCO</p>
              <div class="px-end-actions">
                <button type="button" class="px-btn px-btn--primary" data-hud-action="return-map">
                  VOLTAR AO MAPA (ESPACO)
                </button>
                <button type="button" class="px-btn px-btn--secondary" data-hud-action="heal-team">
                  CURAR EQUIPE
                </button>
              </div>
            </div>
          </div>
        `
        : '';

    this.container.innerHTML = `
      <div class="px-top-row">
        <!-- Topo Esquerdo: Card Retrô do Jogador + Mini Slots -->
        <div class="px-player-col">
          <div class="px-card px-card--player">
            <div class="px-portrait">
              <img src="${esc(p.pokemon.species.sprite_front_url)}" alt="${esc(p.pokemon.nickname)}" />
            </div>
            <div class="px-card-body">
              <div class="px-card-head">
                <span class="px-poke-name">${esc(p.pokemon.nickname.toUpperCase())}</span>
                <span class="px-poke-lv">LV.${p.pokemon.level}</span>
              </div>
              <div class="px-types">
                <span class="px-type-badge">${esc(p.pokemon.species.type_primary.toUpperCase())}</span>
                ${p.pokemon.species.type_secondary ? `<span class="px-type-badge">${esc(p.pokemon.species.type_secondary.toUpperCase())}</span>` : ''}
              </div>
              ${segmentedHpHtml(p.hp, p.maxHp)}
              <div class="px-hp-num">${p.hp}/${p.maxHp} HP</div>
            </div>
          </div>

          <div class="px-party-row">${partySlotsHtml}</div>
        </div>

        <!-- Topo Centro: Relógio Compacto Pixelado -->
        <div class="px-center-col">
          <div class="px-clock-box">
            <span class="px-mode-badge px-mode-badge--${snap.opponentType.toLowerCase()}">
              ${snap.opponentType === 'WILD' ? 'WILD' : 'TRAINER'}
            </span>
            <span class="px-clock-val">${formatClock(snap.elapsedSeconds)}</span>
            <button type="button" class="px-flee-btn" data-hud-action="flee">ESC</button>
          </div>
          ${this.noticeText ? `<div class="px-notice">${esc(this.noticeText)}</div>` : ''}
        </div>

        <!-- Topo Direito: Card Retrô do Oponente + Faixa de Golpe -->
        <div class="px-opponent-col">
          <div class="px-card px-card--opponent">
            <div class="px-card-body px-card-body--right">
              <div class="px-card-head">
                <span class="px-poke-lv">LV.${o.pokemon.level}</span>
                <span class="px-poke-name">${esc(o.pokemon.nickname.toUpperCase())}</span>
              </div>
              <div class="px-types px-types--right">
                ${oppDotsHtml}
                <span class="px-type-badge">${esc(o.pokemon.species.type_primary.toUpperCase())}</span>
                ${o.pokemon.species.type_secondary ? `<span class="px-type-badge">${esc(o.pokemon.species.type_secondary.toUpperCase())}</span>` : ''}
              </div>
              ${segmentedHpHtml(o.hp, o.maxHp)}
              <div class="px-hp-num">${o.hp}/${o.maxHp} HP</div>
            </div>
            <div class="px-portrait px-portrait--opp">
              <img src="${esc(o.pokemon.species.sprite_front_url)}" alt="${esc(o.pokemon.nickname)}" />
            </div>
          </div>

          ${
            snap.opponentMoveBanner
              ? `<div class="px-opp-banner">${esc(snap.opponentMoveBanner)}</div>`
              : ''
          }
        </div>
      </div>

      <!-- Rodapé Compacto: Barra de 5 Habilidades Pixeladas -->
      <div class="px-bottom-row">
        <div class="px-ability-bar">${abilitiesHtml}</div>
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
