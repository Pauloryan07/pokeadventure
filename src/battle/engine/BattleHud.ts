import { getCachedOrPrimaryDisplaySprite } from '../spriteStandard';
import {
  formatMultiplierBadge,
  formatPokemonTypePT,
  getEffectivenessTier,
  getTypePalette,
} from '../typeEffectiveness';
import { ExpRewardSummary } from '../types';
import { expForLevel, getLevelExpProgress } from './progression';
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

function typeBg(typeName: string): string {
  return getTypePalette(typeName).bg;
}

function typeLabelPT(typeName: string): string {
  return formatPokemonTypePT(typeName).toUpperCase();
}

function dualLayerHpHtml(hp: number, trailHp: number, maxHp: number): string {
  const safeMax = Math.max(1, maxHp);
  const hpPct = Math.max(0, Math.min(100, (hp / safeMax) * 100));
  const trailPct = Math.max(hpPct, Math.min(100, (trailHp / safeMax) * 100));
  const colorClass = hpPct < 20 ? 'is-low' : hpPct <= 50 ? 'is-mid' : 'is-high';

  return `
    <div class="th-hp-track">
      <div class="th-hp-trail" style="width:${trailPct}%"></div>
      <div class="th-hp-main ${colorClass}" style="width:${hpPct}%"></div>
      <div class="th-hp-ticks"></div>
    </div>
  `;
}

function abilityPixelIcon(key: AbilitySlotState['key']): string {
  if (key === 'LMB') {
    return `<svg class="th-key-svg" viewBox="0 0 12 14" shape-rendering="crispEdges">
      <rect x="2" y="1" width="8" height="12" fill="#101b19" stroke="#e5c158" stroke-width="1"/>
      <rect x="2" y="1" width="4" height="5" fill="#34d399"/>
      <rect x="6" y="1" width="1" height="5" fill="#e5c158"/>
      <rect x="2" y="6" width="8" height="1" fill="#e5c158"/>
    </svg>`;
  }
  if (key === 'RMB') {
    return `<svg class="th-key-svg" viewBox="0 0 12 14" shape-rendering="crispEdges">
      <rect x="2" y="1" width="8" height="12" fill="#101b19" stroke="#e5c158" stroke-width="1"/>
      <rect x="6" y="1" width="4" height="5" fill="#c084fc"/>
      <rect x="5" y="1" width="1" height="5" fill="#e5c158"/>
      <rect x="2" y="6" width="8" height="1" fill="#e5c158"/>
    </svg>`;
  }
  if (key === 'SPACE') {
    return `<span class="th-key-cap">SPC</span>`;
  }
  return `<span class="th-key-cap">${key}</span>`;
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
  private lastRenderedHtml = '';
  private victoryRafId: number | null = null;
  private animatedVictoryKey = '';

  constructor(container: HTMLElement, callbacks: HudCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.container.addEventListener('click', this.handleClick);
  }

  public destroy(): void {
    if (this.noticeTimer !== null) window.clearTimeout(this.noticeTimer);
    if (this.victoryRafId !== null) {
      cancelAnimationFrame(this.victoryRafId);
      this.victoryRafId = null;
    }
    this.container.removeEventListener('click', this.handleClick);
    this.container.innerHTML = '';
    this.lastRenderedHtml = '';
    this.animatedVictoryKey = '';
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
    const pTypeBg = typeBg(p.pokemon.species.type_primary);
    const oTypeBg = typeBg(o.pokemon.species.type_primary);

    const partySlotsHtml = snap.playerTeam
      .map((slot, idx) => {
        const fainted = slot.hp <= 0;
        const pct = Math.max(0, Math.min(100, (slot.hp / Math.max(1, slot.maxHp)) * 100));
        return `
          <button
            type="button"
            class="th-party-chip ${slot.active ? 'is-active' : ''} ${fainted ? 'is-fainted' : ''}"
            data-hud-action="switch"
            data-id="${slot.pokemon.id}"
            title="${esc(slot.pokemon.nickname)} (${slot.hp}/${slot.maxHp} HP) — Tecla ${idx + 1}"
            ${fainted || slot.active || snap.status !== 'ONGOING' ? 'disabled' : ''}
          >
            <span class="th-chip-key">${idx + 1}</span>
            <img src="${esc(slot.pokemon.species.sprite_icon_url)}" alt="${esc(slot.pokemon.nickname)}" />
            <div class="th-chip-hp"><div style="width:${pct}%"></div></div>
          </button>
        `;
      })
      .join('');

    const oppPipsHtml =
      snap.opponentType === 'TRAINER'
        ? `<div class="th-opp-pips">${snap.opponentTeam
            .map((m) => `<span class="th-opp-pip ${m.hp > 0 ? 'is-alive' : 'is-fainted'}"></span>`)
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

        const effMult = ab.effectivenessMultiplier;
        const effTier = effMult !== undefined ? getEffectivenessTier(effMult) : 'NORMAL';
        const effBadgeHtml =
          effMult !== undefined && effTier !== 'NORMAL'
            ? `<span class="th-eff-pill th-eff-pill--${effTier.toLowerCase()}">${formatMultiplierBadge(effMult)}</span>`
            : '';

        return `
          <div class="th-ab-slot ${ready ? 'is-ready' : 'is-cooling'} ${isUlt && ready ? 'is-ult-ready' : ''}" style="--ab-accent:${ab.typeColor}">
            <div class="th-ab-bar-accent"></div>
            <div class="th-ab-head">
              ${abilityPixelIcon(ab.key)}
              <span class="th-ab-status">
                ${isUlt ? `${ultPct}%` : ab.cooldown > 0.05 ? `${ab.cooldown.toFixed(1)}s` : 'PRONTO'}
              </span>
            </div>
            <div class="th-ab-foot">
              <div class="th-ab-name">${esc(ab.name)}</div>
              ${effBadgeHtml}
            </div>
            ${!ready ? `<div class="th-ab-cd" style="height:${cdPct}%"></div>` : ''}
          </div>
        `;
      })
      .join('');

    const pendingEvoById = new Map(
      (snap.pendingEvolutions ?? []).map((e) => [e.pokemonId, e])
    );
    const hasPendingEvolutions = pendingEvoById.size > 0;

    const expRewardsHtml =
      snap.status === 'PLAYER_WON' && snap.expRewards && snap.expRewards.length > 0
        ? `
          <div class="th-exp-rewards">
            ${snap.expRewards
              .map((r, idx) => {
                const startProg = getLevelExpProgress(r.levelBefore, r.expBefore);
                const g = r.statGains;
                const pendingEvo = pendingEvoById.get(r.pokemonId);
                const statCell = (label: string, val: number) =>
                  `<div class="th-stat-gain ${val > 0 ? 'is-up' : ''}"><span>${label}</span><strong>+${val}</strong></div>`;
                return `
                  <div class="th-reward-card" data-reward-idx="${idx}">
                    <div class="th-reward-head">
                      <img class="th-reward-sprite" src="${esc(r.spriteUrl)}" alt="${esc(r.nickname)}" />
                      <div class="th-reward-meta">
                        <div class="th-reward-title">
                          <strong>${esc(r.nickname.toUpperCase())}</strong>
                          <span class="th-reward-lv" data-vic-lv="${idx}">LV.${r.levelBefore}</span>
                        </div>
                        <span class="th-reward-gain">+${r.expGained} EXP</span>
                      </div>
                    </div>
                    <div class="th-vic-exp-track">
                      <div class="th-vic-exp-fill" data-vic-fill="${idx}" style="width:${startProg.pct.toFixed(1)}%"></div>
                    </div>
                    <div class="th-vic-exp-sub" data-vic-sub="${idx}">
                      EXP ${startProg.currentInLevel} / ${startProg.neededForNext}
                    </div>
                    ${
                      r.leveledUp
                        ? `
                          <div class="th-levelup-box" data-vic-lvup="${idx}">
                            <div class="th-levelup-banner">★ LEVEL UP! LV.${r.levelBefore} → LV.${r.levelAfter} ★</div>
                            <div class="th-stat-grid">
                              ${statCell('HP', g.max_hp)}
                              ${statCell('ATK', g.attack)}
                              ${statCell('DEF', g.defense)}
                              ${statCell('SPA', g.sp_attack)}
                              ${statCell('SPD', g.sp_defense)}
                              ${statCell('VEL', g.speed)}
                            </div>
                          </div>
                        `
                        : ''
                    }
                    ${
                      pendingEvo
                        ? `<div class="th-evo-ready-banner">✦ ${esc(pendingEvo.currentName.toUpperCase())} ESTÁ PRONTO PARA EVOLUIR! ✦</div>`
                        : ''
                    }
                  </div>
                `;
              })
              .join('')}
          </div>
        `
        : '';

    const endOverlayHtml =
      snap.status !== 'ONGOING'
        ? `
          <div class="th-end-backdrop">
            <div class="th-end-plate">
              <div class="th-end-badge th-end-badge--${snap.status.toLowerCase()}">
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
              <p>TEMPO: ${formatClock(snap.elapsedSeconds)} · RESULTADO SALVO</p>
              ${expRewardsHtml}
              <div class="th-end-actions">
                <button type="button" class="th-btn th-btn--primary" data-hud-action="return-map">
                  ${hasPendingEvolutions ? 'INICIAR EVOLUÇÃO (ESPAÇO)' : 'VOLTAR AO MAPA (ESPACO)'}
                </button>
                <button type="button" class="th-btn th-btn--secondary" data-hud-action="heal-team">
                  CURAR EQUIPE
                </button>
              </div>
            </div>
          </div>
        `
        : '';

    const pPortraitUrl = getCachedOrPrimaryDisplaySprite(p.pokemon.species.pokedex_number, {
      preferAnimated: false,
      fallbackUrl: p.pokemon.species.sprite_front_url,
    });
    const oPortraitUrl = getCachedOrPrimaryDisplaySprite(o.pokemon.species.pokedex_number, {
      preferAnimated: false,
      fallbackUrl: o.pokemon.species.sprite_front_url,
    });

    const html = `
      <div class="th-top-row">
        <!-- Topo Esquerdo: Placa Tática Chanfrada do Jogador -->
        <div class="th-side-col th-side-col--left">
          <div class="th-plate-wrap th-plate-wrap--player">
            <div class="th-plate th-plate--player">
              <div class="th-hex-frame" style="--type-bg:${pTypeBg}">
                <img src="${esc(pPortraitUrl)}" alt="${esc(p.pokemon.nickname)}" />
              </div>
              <div class="th-plate-body">
                <div class="th-plate-head">
                  <span class="th-poke-name">${esc(p.pokemon.nickname.toUpperCase())}</span>
                  <span class="th-poke-lv">LV.${p.pokemon.level}</span>
                </div>
                <div class="th-types">
                  <span class="th-type-tag" style="background:${pTypeBg}">${esc(typeLabelPT(p.pokemon.species.type_primary))}</span>
                  ${
                    p.pokemon.species.type_secondary
                      ? `<span class="th-type-tag" style="background:${typeBg(p.pokemon.species.type_secondary)}">${esc(typeLabelPT(p.pokemon.species.type_secondary))}</span>`
                      : ''
                  }
                </div>
                ${dualLayerHpHtml(p.hp, p.trailHp, p.maxHp)}
                <div class="th-hp-readout">
                  <span class="th-hp-label">HP</span>
                  <span>${p.hp} / ${p.maxHp}</span>
                </div>
                <div class="th-exp-row" title="EXP ${p.expInLevel} / ${p.expNeededForNext}">
                  <span class="th-exp-label">EXP</span>
                  <div class="th-exp-track">
                    <div class="th-exp-fill" style="width:${p.expPct.toFixed(1)}%"></div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div class="th-party-strip">${partySlotsHtml}</div>
        </div>

        <!-- Topo Centro: Pílula Tática Chanfrada (Modo + Relógio + ESC) -->
        <div class="th-center-col">
          <div class="th-clock-wrap">
            <div class="th-clock-pill">
              <span class="th-mode-chip th-mode-chip--${snap.opponentType.toLowerCase()}">
                ${snap.opponentType === 'WILD' ? 'SELVAGEM' : 'TREINADOR'}
              </span>
              <span class="th-clock-num">${formatClock(snap.elapsedSeconds)}</span>
              <button type="button" class="th-esc-btn" data-hud-action="flee" title="Fugir (ESC)">
                ESC
              </button>
            </div>
          </div>
          ${this.noticeText ? `<div class="th-notice">${esc(this.noticeText)}</div>` : ''}
        </div>

        <!-- Topo Direito: Placa Tática Chanfrada do Oponente -->
        <div class="th-side-col th-side-col--right">
          <div class="th-plate-wrap th-plate-wrap--opponent">
            <div class="th-plate th-plate--opponent">
              <div class="th-plate-body th-plate-body--right">
                <div class="th-plate-head">
                  <span class="th-poke-lv">LV.${o.pokemon.level}</span>
                  <span class="th-poke-name">${esc(o.pokemon.nickname.toUpperCase())}</span>
                </div>
                <div class="th-types th-types--right">
                  ${oppPipsHtml}
                  <span class="th-type-tag" style="background:${oTypeBg}">${esc(typeLabelPT(o.pokemon.species.type_primary))}</span>
                  ${
                    o.pokemon.species.type_secondary
                      ? `<span class="th-type-tag" style="background:${typeBg(o.pokemon.species.type_secondary)}">${esc(typeLabelPT(o.pokemon.species.type_secondary))}</span>`
                      : ''
                  }
                </div>
                ${dualLayerHpHtml(o.hp, o.trailHp, o.maxHp)}
                <div class="th-hp-readout th-hp-readout--right">
                  <span>${o.hp} / ${o.maxHp}</span>
                  <span class="th-hp-label">HP</span>
                </div>
              </div>
              <div class="th-hex-frame th-hex-frame--opp" style="--type-bg:${oTypeBg}">
                <img src="${esc(oPortraitUrl)}" alt="${esc(o.pokemon.nickname)}" />
              </div>
            </div>
          </div>

          ${
            snap.opponentMoveBanner
              ? `<div class="th-opp-callout">${esc(snap.opponentMoveBanner)}</div>`
              : ''
          }
        </div>
      </div>

      <!-- Rodapé: 5 Slots Táticos Chanfrados -->
      <div class="th-bottom-row">
        <div class="th-ability-dock">${abilitiesHtml}</div>
      </div>

      ${endOverlayHtml}
    `;

    if (html !== this.lastRenderedHtml) {
      this.lastRenderedHtml = html;
      this.container.innerHTML = html;

      if (snap.status === 'PLAYER_WON' && snap.expRewards && snap.expRewards.length > 0) {
        const key = snap.expRewards
          .map((r) => `${r.pokemonId}:${r.expBefore}:${r.expAfter}`)
          .join('|');
        if (key !== this.animatedVictoryKey) {
          this.animatedVictoryKey = key;
          this.animateVictoryExpBars(snap.expRewards);
        } else {
          this.applyFinalVictoryExpBars(snap.expRewards);
        }
      }
    }
  }

  private applyFinalVictoryExpBars(rewards: ExpRewardSummary[]): void {
    rewards.forEach((r, idx) => {
      const fill = this.container.querySelector<HTMLElement>(`[data-vic-fill="${idx}"]`);
      const lvEl = this.container.querySelector<HTMLElement>(`[data-vic-lv="${idx}"]`);
      const subEl = this.container.querySelector<HTMLElement>(`[data-vic-sub="${idx}"]`);
      const lvBox = this.container.querySelector<HTMLElement>(`[data-vic-lvup="${idx}"]`);
      const endProg = getLevelExpProgress(r.levelAfter, r.expAfter);
      if (fill) fill.style.width = `${endProg.pct.toFixed(1)}%`;
      if (lvEl) lvEl.textContent = `LV.${r.levelAfter}`;
      if (subEl) subEl.textContent = `EXP ${endProg.currentInLevel} / ${endProg.neededForNext}`;
      if (lvBox) lvBox.classList.add('is-visible');
    });
  }

  private animateVictoryExpBars(rewards: ExpRewardSummary[]): void {
    if (this.victoryRafId !== null) {
      cancelAnimationFrame(this.victoryRafId);
      this.victoryRafId = null;
    }

    const startTime = performance.now() + 140;
    const maxLevelsGained = rewards.reduce(
      (max, r) => Math.max(max, r.levelAfter - r.levelBefore),
      0
    );
    const duration = maxLevelsGained > 0 ? Math.min(1800, 950 + maxLevelsGained * 280) : 850;

    const step = (now: number) => {
      const rawT = Math.max(0, Math.min(1, (now - startTime) / duration));
      // Ease-out cúbico suave para sensação clássica de preenchimento da barra
      const eased = 1 - Math.pow(1 - rawT, 3);

      rewards.forEach((r, idx) => {
        const fill = this.container.querySelector<HTMLElement>(`[data-vic-fill="${idx}"]`);
        const lvEl = this.container.querySelector<HTMLElement>(`[data-vic-lv="${idx}"]`);
        const subEl = this.container.querySelector<HTMLElement>(`[data-vic-sub="${idx}"]`);
        const lvBox = this.container.querySelector<HTMLElement>(`[data-vic-lvup="${idx}"]`);
        if (!fill) return;

        const currentExp = Math.round(r.expBefore + (r.expAfter - r.expBefore) * eased);
        let curLv = r.levelBefore;
        while (curLv < r.levelAfter && currentExp >= expForLevel(curLv + 1)) {
          curLv++;
        }

        const prog = getLevelExpProgress(curLv, currentExp);
        fill.style.width = `${prog.pct.toFixed(1)}%`;
        if (lvEl) {
          lvEl.textContent = `LV.${curLv}`;
          lvEl.classList.toggle('is-leveled', curLv > r.levelBefore);
        }
        if (subEl) {
          subEl.textContent = `EXP ${prog.currentInLevel} / ${prog.neededForNext}`;
        }
        if (lvBox && (curLv > r.levelBefore || rawT >= 1)) {
          lvBox.classList.add('is-visible');
        }
      });

      if (rawT < 1) {
        this.victoryRafId = requestAnimationFrame(step);
      } else {
        this.victoryRafId = null;
        this.applyFinalVictoryExpBars(rewards);
      }
    };

    this.victoryRafId = requestAnimationFrame(step);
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
