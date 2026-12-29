import { COMBAT_SLOTS } from '../movesStore';
import { CaptureAttemptResult } from '../battleApi';
import { InventoryItem } from '../types';
import { getCachedOrPrimaryDisplaySprite, preloadPokemonDisplaySprite } from '../spriteStandard';
import {
  formatMultiplierBadge,
  formatPokemonTypePT,
  getEffectivenessTier,
  getTypePalette,
} from '../typeEffectiveness';
import { ExpRewardSummary } from '../types';
import { expForLevel, getLevelExpProgress } from './progression';
import { ArenaHudSnapshot } from './types';

function esc(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function captureBallSpriteUrl(name: string): string {
  const slug = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const aliases: Record<string, string> = {
    pokebola: 'poke-ball',
    'poke-bola': 'poke-ball',
    'grande-bola': 'great-ball',
    'ultra-bola': 'ultra-ball',
    'bola-mestre': 'master-ball',
    'bola-premier': 'premier-ball',
  };
  return `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/items/${aliases[slug] ?? slug}.png`;
}

function captureBallChanceLabel(name: string): string {
  const normalized = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (normalized.includes('master') || normalized.includes('mestre')) return '100%';
  if (normalized.includes('ultra')) return 'até 45%';
  if (normalized.includes('great') || normalized.includes('grande')) return 'até 35%';
  if (normalized.includes('poke')) return 'até 20%';
  return 'até 20%';
}

function capturePokemonAnimatedSpriteUrl(pokedexNumber: number): string {
  const base = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon';
  if (pokedexNumber > 386 && pokedexNumber <= 649) {
    return `${base}/versions/generation-v/black-white/animated/${pokedexNumber}.gif`;
  }
  return `${base}/other/showdown/${pokedexNumber}.gif`;
}

type CaptureTrajectory = { startX: number; startY: number; targetX: number; targetY: number };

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

interface HudDomRefs {
  clockEl: HTMLElement | null;
  lastClockText: string;
  pTrailEl: HTMLElement | null;
  pMainEl: HTMLElement | null;
  pReadoutEl: HTMLElement | null;
  pExpEl: HTMLElement | null;
  oTrailEl: HTMLElement | null;
  oMainEl: HTMLElement | null;
  oReadoutEl: HTMLElement | null;
  switchCdEl: HTMLElement | null;
  partyBars: Array<HTMLElement | null>;
  moveSlots: Array<{
    btn: HTMLButtonElement;
    statusEl: HTMLElement | null;
    cdOverlayEl: HTMLElement | null;
    cdBarEl: HTMLElement | null;
    cdBarFillEl: HTMLElement | null;
  } | null>;
}

function dualLayerHpHtml(hp: number, trailHp: number, maxHp: number, side: 'p' | 'o'): string {
  const safeMax = Math.max(1, maxHp);
  const hpPct = Math.max(0, Math.min(100, (hp / safeMax) * 100));
  const trailPct = Math.max(hpPct, Math.min(100, (trailHp / safeMax) * 100));
  const colorClass = hpPct < 20 ? 'is-low' : hpPct <= 50 ? 'is-mid' : 'is-high';

  return `
    <div class="th-hp-track">
      <div class="th-hp-trail" data-hud-ref="${side}-hp-trail" style="width:${trailPct}%"></div>
      <div class="th-hp-main ${colorClass}" data-hud-ref="${side}-hp-main" style="width:${hpPct}%"></div>
      <div class="th-hp-ticks"></div>
    </div>
  `;
}

export interface HudCallbacks {
  onUseMove: (slotIndex: number) => void;
  onHoverMoveSlot?: (slotIndex: number | null) => void;
  onDash: () => void;
  onSwitchPokemon: (pokemonId: number) => void;
  onFlee: () => void;
  onReturnToMap: () => void;
  onCaptureAttempt: (itemId: number) => Promise<CaptureAttemptResult>;
}

export class BattleHud {
  private container: HTMLElement;
  private callbacks: HudCallbacks;
  private noticeText: string | null = null;
  private noticeTimer: number | null = null;
  private lastSnapshot: ArenaHudSnapshot | null = null;
  private lastRenderedHtml = '';
  private lastStructureKey = '';
  private domRefs: HudDomRefs | null = null;
  private victoryRafId: number | null = null;
  private animatedVictoryKey = '';
  private captureItems: InventoryItem[];
  private captureMode = false;
  private captureBusy = false;
  private captureSucceeded = false;
  private captureFled = false;
  private captureResult: string | null = null;
  private captureTimer: number | null = null;
  private capturePhase: 'idle' | 'impact' | 'closing' | 'shaking' | 'success' | 'failure' | 'fled' = 'idle';
  private captureBallSprite = captureBallSpriteUrl('Pokébola');
  private captureTrajectory: CaptureTrajectory = { startX: 50, startY: 92, targetX: 50, targetY: 38 };
  private captureSelectedItemId: number | null = null;
  private captureRunId = 0;
  private captureDrag: {
    pointerId: number;
    itemId: number;
    button: HTMLButtonElement;
    target: HTMLElement;
    startX: number;
    startY: number;
    offsetX: number;
    offsetY: number;
    fieldRect: DOMRectReadOnly;
    targetRect: DOMRectReadOnly;
    pendingX: number;
    pendingY: number;
    frameId: number | null;
    moved: boolean;
  } | null = null;
  private captureReturnTimer: number | null = null;
  private captureBallResetTimer: number | null = null;

  constructor(container: HTMLElement, callbacks: HudCallbacks, captureItems: InventoryItem[] = []) {
    this.container = container;
    this.callbacks = callbacks;
    this.captureItems = captureItems.filter((item) => item.category === 'POKEBALL');
    this.container.addEventListener('click', this.handleClick);
    this.container.addEventListener('mouseover', this.handleMouseOver);
    this.container.addEventListener('mouseout', this.handleMouseOut);
    this.container.addEventListener('pointerdown', this.handleCapturePointerDown);
    this.container.addEventListener('pointermove', this.handleCapturePointerMove);
    this.container.addEventListener('pointerup', this.handleCapturePointerUp);
    this.container.addEventListener('pointercancel', this.handleCapturePointerCancel);
    this.container.addEventListener('error', this.handleCaptureImageError, true);
  }

  public destroy(): void {
    if (this.noticeTimer !== null) window.clearTimeout(this.noticeTimer);
    if (this.captureTimer !== null) window.clearTimeout(this.captureTimer);
    if (this.captureReturnTimer !== null) window.clearTimeout(this.captureReturnTimer);
    if (this.captureBallResetTimer !== null) window.clearTimeout(this.captureBallResetTimer);
    this.captureRunId += 1;
    this.clearCaptureDrag();
    if (this.victoryRafId !== null) {
      cancelAnimationFrame(this.victoryRafId);
      this.victoryRafId = null;
    }
    this.container.removeEventListener('click', this.handleClick);
    this.container.removeEventListener('mouseover', this.handleMouseOver);
    this.container.removeEventListener('mouseout', this.handleMouseOut);
    this.container.removeEventListener('pointerdown', this.handleCapturePointerDown);
    this.container.removeEventListener('pointermove', this.handleCapturePointerMove);
    this.container.removeEventListener('pointerup', this.handleCapturePointerUp);
    this.container.removeEventListener('pointercancel', this.handleCapturePointerCancel);
    this.container.removeEventListener('error', this.handleCaptureImageError, true);
    this.container.innerHTML = '';
    this.lastRenderedHtml = '';
    this.lastStructureKey = '';
    this.domRefs = null;
    this.animatedVictoryKey = '';
    this.captureMode = false;
  }

  public openCaptureScreen(): void {
    if (!this.lastSnapshot || this.lastSnapshot.status !== 'PLAYER_WON' || this.lastSnapshot.opponentType !== 'WILD') return;
    if (this.captureReturnTimer !== null) window.clearTimeout(this.captureReturnTimer);
    this.captureReturnTimer = null;
    this.captureMode = true;
    this.captureBusy = false;
    this.captureSucceeded = false;
    this.captureFled = false;
    this.captureResult = null;
    this.capturePhase = 'idle';
    this.captureBallSprite = captureBallSpriteUrl('Pokébola');
    this.captureSelectedItemId = this.captureItems.find((item) => item.quantity > 0)?.id ?? null;
    this.captureRunId += 1;
    this.render(this.lastSnapshot);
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
    const switchCooling = snap.playerSwitchCooldown > 0.02;

    // Caminho rápido in-place durante o combate ativo: evita reconstruir innerHTML e <img> 20x/seg
    const structureKey =
      snap.status === 'ONGOING' && !this.captureMode
        ? [
            snap.status,
            snap.opponentType,
            p.pokemon.id,
            p.pokemon.level,
            o.pokemon.id,
            o.pokemon.level,
            snap.playerTeam.map((s) => `${s.pokemon.id}:${s.active ? 1 : 0}:${s.hp <= 0 ? 1 : 0}`).join(','),
            snap.opponentTeam.map((s) => `${s.pokemon.id}:${s.hp > 0 ? 1 : 0}`).join(','),
            snap.moves.map((m) => (m ? `${m.moveId}:${m.effectivenessMultiplier ?? ''}` : 'empty')).join(','),
            switchCooling && snap.playerTeam.length > 1 ? '1' : '0',
            snap.playerSwitching ? '1' : '0',
            this.noticeText ?? '',
            snap.opponentMoveBanner ?? '',
          ].join('|')
        : '';

    if (structureKey && structureKey === this.lastStructureKey && this.domRefs) {
      this.patchOngoingHudInPlace(snap, this.domRefs);
      return;
    }

    const pTypeBg = typeBg(p.pokemon.species.type_primary);
    const oTypeBg = typeBg(o.pokemon.species.type_primary);

    const partySlotsHtml = snap.playerTeam
      .map((slot, idx) => {
        const fainted = slot.hp <= 0;
        const pct = Math.max(0, Math.min(100, (slot.hp / Math.max(1, slot.maxHp)) * 100));
        const lockedByCooldown = !slot.active && !fainted && (switchCooling || snap.playerSwitching);
        const chipTitle = lockedByCooldown
          ? `${slot.pokemon.nickname} (${slot.hp}/${slot.maxHp} HP) — Troca em recarga (${snap.playerSwitchCooldown.toFixed(1)}s)`
          : `${slot.pokemon.nickname} (${slot.hp}/${slot.maxHp} HP) — Clique para trocar`;
        return `
          <button
            type="button"
            class="th-party-chip ${slot.active ? 'is-active' : ''} ${fainted ? 'is-fainted' : ''} ${lockedByCooldown ? 'is-switch-cooling' : ''}"
            data-hud-action="switch"
            data-id="${slot.pokemon.id}"
            title="${esc(chipTitle)}"
            ${fainted || slot.active || lockedByCooldown || snap.status !== 'ONGOING' ? 'disabled' : ''}
          >
            <img
              src="${esc(getCachedOrPrimaryDisplaySprite(slot.pokemon.species.pokedex_number, { preferAnimated: false, fallbackUrl: slot.pokemon.species.sprite_front_url }))}"
              data-battle-pokedex="${slot.pokemon.species.pokedex_number}"
              data-battle-fallback="${esc(slot.pokemon.species.sprite_front_url)}"
              alt="${esc(slot.pokemon.nickname)}"
            />
            <div class="th-chip-hp"><div data-hud-ref="party-hp-${idx}" style="width:${pct}%"></div></div>
          </button>
        `;
      })
      .join('');

    const switchCdPillHtml =
      switchCooling && snap.playerTeam.length > 1 && snap.status === 'ONGOING'
        ? `<span class="th-switch-cd-pill" data-hud-ref="switch-cd" title="Cooldown entre trocas manuais (ignorado em caso de desmaio)">TROCA ${snap.playerSwitchCooldown.toFixed(1)}s</span>`
        : '';

    const oppPipsHtml =
      snap.opponentType === 'TRAINER' || snap.opponentType === 'PVP'
        ? `<div class="th-opp-pips">${snap.opponentTeam
            .map((m) => `<span class="th-opp-pip ${m.hp > 0 ? 'is-alive' : 'is-fainted'}"></span>`)
            .join('')}</div>`
        : '';

    // Dash: sem barra de carregamento, barra de progresso ou indicador visual de recarga (cooldown interno)
    const dashSlotHtml = `
      <button
        type="button"
        class="th-ab-slot th-ab-slot--dash"
        style="--ab-accent:#38bdf8"
        data-hud-action="dash"
        title="Esquiva rápida (Espaço)"
        ${snap.status !== 'ONGOING' || snap.playerSwitching ? 'disabled' : ''}
      >
        <div class="th-ab-bar-accent"></div>
        <div class="th-ab-head">
          <span class="th-key-cap">SPC</span>
        </div>
        <div class="th-ab-foot">
          <div class="th-ab-name">Dash</div>
        </div>
      </button>
    `;

    const moveSlotsHtml = COMBAT_SLOTS.map((slotDesc) => {
      const m = snap.moves[slotDesc.index];
      if (!m) {
        return `
          <div class="th-ab-slot th-ab-slot--empty" title="${esc(slotDesc.label)} (${esc(slotDesc.hint)}) · Vazio">
            <div class="th-ab-head">
              <span class="th-key-cap">${esc(slotDesc.label)}</span>
              <span class="th-ab-status">VAZIO</span>
            </div>
            <div class="th-ab-foot">
              <div class="th-ab-name th-ab-name--empty">— Vazio —</div>
            </div>
          </div>
        `;
      }
      const cooling = m.cooldown > 0.02;
      const ready = !cooling;
      const cdPct = Math.min(100, (m.cooldown / Math.max(0.01, m.maxCooldown)) * 100);
      const readyPct = Math.max(0, Math.min(100, 100 - cdPct));
      const effMult = m.effectivenessMultiplier;
      const effTier = effMult !== undefined ? getEffectivenessTier(effMult) : 'NORMAL';
      const effBadgeHtml =
        effMult !== undefined && effTier !== 'NORMAL'
          ? `<span class="th-eff-pill th-eff-pill--${effTier.toLowerCase()}">${formatMultiplierBadge(effMult)}</span>`
          : '';

      return `
        <button
          type="button"
          class="th-ab-slot ${cooling ? 'is-cooling' : 'is-ready'}"
          style="--ab-accent:${m.typeAccent}"
          data-hud-action="use-move"
          data-slot-index="${m.slotIndex}"
          title="${esc(m.name)} (${esc(m.type)} · ${m.rangeLabel} · Recarga ${m.maxCooldown.toFixed(1)}s) · ${esc(m.description)} — ${esc(m.keyLabel)} (${esc(m.keyHint)})"
          ${cooling || snap.status !== 'ONGOING' ? 'disabled' : ''}
        >
          <div class="th-ab-bar-accent"></div>
          <div class="th-ab-head">
            <span class="th-key-cap">${esc(m.keyLabel)}</span>
            <span class="th-ab-type-pill" style="background:${m.typeBg}">${esc(m.type)}</span>
            <span class="th-ab-status ${ready ? 'is-ready' : 'is-cooling'}" data-hud-ref="move-status-${m.slotIndex}">
              ${cooling ? `${m.cooldown.toFixed(1)}s` : 'PRONTO'}
            </span>
          </div>
          <div class="th-ab-foot">
            <div class="th-ab-name">${esc(m.name)}</div>
            <div class="th-ab-badges">
              <span class="th-range-tag is-${m.category}">${m.rangeLabel}</span>
              ${effBadgeHtml}
            </div>
          </div>
          <div class="th-ab-cd" data-hud-ref="move-cd-${m.slotIndex}" style="height:${cdPct}%"${cooling ? '' : ' hidden'}></div>
          <div class="th-ab-cd-bar" data-hud-ref="move-cd-bar-${m.slotIndex}"${cooling ? '' : ' hidden'}><span data-hud-ref="move-cd-fill-${m.slotIndex}" style="width:${readyPct}%"></span></div>
        </button>
      `;
    }).join('');

    const abilitiesHtml = `${dashSlotHtml}${moveSlotsHtml}`;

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
                      snap.newlyUnlockedMoves?.[r.pokemonId]?.length
                        ? `<div class="th-new-moves-box"><strong>Novos golpes desbloqueados:</strong> ${snap.newlyUnlockedMoves[r.pokemonId].map(esc).join(', ')}</div>`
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

    const isPvp = snap.opponentType === 'PVP';
    const pvpOppName = snap.pvpOpponentName || o.pokemon.nickname;
    const endBadgeText =
      snap.status === 'PLAYER_WON'
        ? isPvp
          ? 'VITÓRIA PVP!'
          : 'VITÓRIA NA ARENA!'
        : snap.status === 'OPPONENT_WON'
        ? isPvp
          ? 'DERROTA PVP'
          : 'DERROTA'
        : 'FUGA CONCLUÍDA';

    const endHeadlineText =
      isPvp && snap.status === 'PLAYER_WON'
        ? snap.pvpEndReason === 'DISCONNECT'
          ? `Vitória por W.O.! ${esc(pvpOppName)} desconectou.`
          : snap.pvpEndReason === 'FORFEIT'
          ? `Vitória! ${esc(pvpOppName)} desistiu da batalha.`
          : `Você venceu ${esc(pvpOppName)} na arena PvP!`
        : isPvp && snap.status === 'OPPONENT_WON'
        ? snap.pvpEndReason === 'FORFEIT'
          ? 'Você desistiu da batalha PvP.'
          : `${esc(pvpOppName)} venceu a batalha PvP.`
        : snap.status === 'PLAYER_WON'
        ? `Você derrotou ${esc(o.pokemon.nickname)}!`
        : snap.status === 'OPPONENT_WON'
        ? 'Sua equipe ficou sem energia.'
        : 'Você recuou em segurança.';

    const endOverlayHtml = this.captureMode
      ? this.renderCaptureOverlay(snap)
      : snap.status !== 'ONGOING'
        ? `
          <div class="th-end-backdrop">
            <div class="th-end-plate">
              <div class="th-end-badge th-end-badge--${snap.status.toLowerCase()}">
                ${endBadgeText}
              </div>
              <h3>${endHeadlineText}</h3>
              <p>TEMPO: ${formatClock(snap.elapsedSeconds)} · ${isPvp ? 'BATALHA PVP CONCLUÍDA' : 'RESULTADO SALVO'}</p>
              ${expRewardsHtml}
              <div class="th-end-actions">
                ${snap.status === 'PLAYER_WON' && snap.opponentType === 'WILD'
                  ? '<button type="button" class="th-btn th-btn--capture" data-hud-action="open-capture">CAPTURAR POKÉMON</button>'
                  : ''}
                <button type="button" class="th-btn th-btn--primary" data-hud-action="return-map">
                  ${hasPendingEvolutions ? 'INICIAR EVOLUÇÃO (ESPAÇO)' : 'VOLTAR AO MAPA (ESPACO)'}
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
                <img src="${esc(pPortraitUrl)}" data-battle-pokedex="${p.pokemon.species.pokedex_number}" data-battle-fallback="${esc(p.pokemon.species.sprite_front_url)}" alt="${esc(p.pokemon.nickname)}" />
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
                ${dualLayerHpHtml(p.hp, p.trailHp, p.maxHp, 'p')}
                <div class="th-hp-readout">
                  <span class="th-hp-label">HP</span>
                  <span data-hud-ref="p-hp-text">${p.hp} / ${p.maxHp}</span>
                </div>
                <div class="th-exp-row" title="EXP ${p.expInLevel} / ${p.expNeededForNext}">
                  <span class="th-exp-label">EXP</span>
                  <div class="th-exp-track">
                    <div class="th-exp-fill" data-hud-ref="p-exp-fill" style="width:${p.expPct.toFixed(1)}%"></div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div class="th-party-strip">${partySlotsHtml}${switchCdPillHtml}</div>
        </div>

        <!-- Topo Centro: Pílula Tática Chanfrada (Modo + Relógio + ESC) -->
        <div class="th-center-col">
          <div class="th-clock-wrap">
            <div class="th-clock-pill">
              <span class="th-mode-chip th-mode-chip--${snap.opponentType.toLowerCase()}">
                ${snap.opponentType === 'WILD' ? 'SELVAGEM' : snap.opponentType === 'PVP' ? 'PVP ONLINE' : 'TREINADOR'}
              </span>
              <span class="th-clock-num" data-hud-ref="clock">${formatClock(snap.elapsedSeconds)}</span>
              <button type="button" class="th-esc-btn" data-hud-action="flee" title="${snap.opponentType === 'PVP' ? 'Desistir da batalha (ESC)' : 'Fugir (ESC)'}">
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
                ${dualLayerHpHtml(o.hp, o.trailHp, o.maxHp, 'o')}
                <div class="th-hp-readout th-hp-readout--right">
                  <span data-hud-ref="o-hp-text">${o.hp} / ${o.maxHp}</span>
                  <span class="th-hp-label">HP</span>
                </div>
              </div>
              <div class="th-hex-frame th-hex-frame--opp" style="--type-bg:${oTypeBg}">
                <img src="${esc(oPortraitUrl)}" data-battle-pokedex="${o.pokemon.species.pokedex_number}" data-battle-fallback="${esc(o.pokemon.species.sprite_front_url)}" alt="${esc(o.pokemon.nickname)}" />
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

      <!-- Rodapé: Barra de Habilidades Compacta (Dash + 4 Slots: Botão E, Botão D, Q, E) -->
      <div class="th-bottom-row">
        <div class="ah-controls-hint">WASD / SETAS: Mover · ESPAÇO: Dash · Botão E / Botão D / Q / E: Ataques · ESC: ${snap.opponentType === 'PVP' ? 'Desistir' : 'Fugir'}</div>
        <div class="th-ability-dock">${abilitiesHtml}</div>
      </div>

      ${endOverlayHtml}
    `;

    if (html !== this.lastRenderedHtml) {
      this.lastRenderedHtml = html;
      this.container.innerHTML = html;
      this.resolveBattlePortraits();
      this.lastStructureKey = structureKey;
      this.domRefs = structureKey ? this.collectDomRefs(snap) : null;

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

  private resolveBattlePortraits(): void {
    const images = this.container.querySelectorAll<HTMLImageElement>('img[data-battle-pokedex]');
    for (const image of images) {
      const pokedexNumber = Number(image.dataset.battlePokedex);
      if (!Number.isInteger(pokedexNumber) || pokedexNumber <= 0) continue;
      const fallbackUrl = image.dataset.battleFallback || '';
      void preloadPokemonDisplaySprite(pokedexNumber, { preferAnimated: false, fallbackUrl }).then((url) => {
        if (image.isConnected && image.getAttribute('src') !== url) image.src = url;
      });
    }
  }

  private collectDomRefs(snap: ArenaHudSnapshot): HudDomRefs {
    const q = <T extends HTMLElement = HTMLElement>(ref: string): T | null =>
      this.container.querySelector<T>(`[data-hud-ref="${ref}"]`);

    const partyBars = snap.playerTeam.map((_, idx) => q(`party-hp-${idx}`));
    const moveSlots = COMBAT_SLOTS.map((slotDesc) => {
      const btn = this.container.querySelector<HTMLButtonElement>(
        `[data-hud-action="use-move"][data-slot-index="${slotDesc.index}"]`
      );
      if (!btn) return null;
      return {
        btn,
        statusEl: q(`move-status-${slotDesc.index}`),
        cdOverlayEl: q(`move-cd-${slotDesc.index}`),
        cdBarEl: q(`move-cd-bar-${slotDesc.index}`),
        cdBarFillEl: q(`move-cd-fill-${slotDesc.index}`),
      };
    });

    return {
      clockEl: q('clock'),
      lastClockText: formatClock(snap.elapsedSeconds),
      pTrailEl: q('p-hp-trail'),
      pMainEl: q('p-hp-main'),
      pReadoutEl: q('p-hp-text'),
      pExpEl: q('p-exp-fill'),
      oTrailEl: q('o-hp-trail'),
      oMainEl: q('o-hp-main'),
      oReadoutEl: q('o-hp-text'),
      switchCdEl: q('switch-cd'),
      partyBars,
      moveSlots,
    };
  }

  private patchFighterHp(
    trailEl: HTMLElement | null,
    mainEl: HTMLElement | null,
    readoutEl: HTMLElement | null,
    hp: number,
    trailHp: number,
    maxHp: number
  ): void {
    const safeMax = Math.max(1, maxHp);
    const hpPct = Math.max(0, Math.min(100, (hp / safeMax) * 100));
    const trailPct = Math.max(hpPct, Math.min(100, (trailHp / safeMax) * 100));
    const colorClass = hpPct < 20 ? 'is-low' : hpPct <= 50 ? 'is-mid' : 'is-high';

    if (trailEl) trailEl.style.width = `${trailPct}%`;
    if (mainEl) {
      mainEl.style.width = `${hpPct}%`;
      mainEl.classList.remove('is-high', 'is-mid', 'is-low');
      mainEl.classList.add(colorClass);
    }
    if (readoutEl) {
      const next = `${hp} / ${maxHp}`;
      if (readoutEl.textContent !== next) readoutEl.textContent = next;
    }
  }

  private patchOngoingHudInPlace(snap: ArenaHudSnapshot, refs: HudDomRefs): void {
    const clockText = formatClock(snap.elapsedSeconds);
    if (refs.clockEl && clockText !== refs.lastClockText) {
      refs.lastClockText = clockText;
      refs.clockEl.textContent = clockText;
    }

    this.patchFighterHp(refs.pTrailEl, refs.pMainEl, refs.pReadoutEl, snap.player.hp, snap.player.trailHp, snap.player.maxHp);
    this.patchFighterHp(refs.oTrailEl, refs.oMainEl, refs.oReadoutEl, snap.opponent.hp, snap.opponent.trailHp, snap.opponent.maxHp);

    if (refs.pExpEl) {
      refs.pExpEl.style.width = `${snap.player.expPct.toFixed(1)}%`;
    }

    if (refs.switchCdEl) {
      const cdTxt = `TROCA ${snap.playerSwitchCooldown.toFixed(1)}s`;
      if (refs.switchCdEl.textContent !== cdTxt) refs.switchCdEl.textContent = cdTxt;
    }

    for (let i = 0; i < snap.playerTeam.length; i++) {
      const bar = refs.partyBars[i];
      if (!bar) continue;
      const slot = snap.playerTeam[i];
      const pct = Math.max(0, Math.min(100, (slot.hp / Math.max(1, slot.maxHp)) * 100));
      bar.style.width = `${pct}%`;
    }

    for (let i = 0; i < COMBAT_SLOTS.length; i++) {
      const slotRef = refs.moveSlots[i];
      const m = snap.moves[i];
      if (!slotRef || !m) continue;

      const cooling = m.cooldown > 0.02;
      const cdPct = Math.min(100, (m.cooldown / Math.max(0.01, m.maxCooldown)) * 100);
      const readyPct = Math.max(0, Math.min(100, 100 - cdPct));

      slotRef.btn.disabled = cooling;
      slotRef.btn.classList.toggle('is-cooling', cooling);
      slotRef.btn.classList.toggle('is-ready', !cooling);

      if (slotRef.statusEl) {
        const txt = cooling ? `${m.cooldown.toFixed(1)}s` : 'PRONTO';
        if (slotRef.statusEl.textContent !== txt) slotRef.statusEl.textContent = txt;
        slotRef.statusEl.classList.toggle('is-cooling', cooling);
        slotRef.statusEl.classList.toggle('is-ready', !cooling);
      }

      if (slotRef.cdOverlayEl) {
        slotRef.cdOverlayEl.hidden = !cooling;
        if (cooling) slotRef.cdOverlayEl.style.height = `${cdPct}%`;
      }
      if (slotRef.cdBarEl) {
        slotRef.cdBarEl.hidden = !cooling;
      }
      if (slotRef.cdBarFillEl && cooling) {
        slotRef.cdBarFillEl.style.width = `${readyPct}%`;
      }
    }
  }

  private renderCaptureOverlay(snap: ArenaHudSnapshot): string {
    const opponent = snap.opponent.pokemon;
    const ballItems = this.captureItems.filter((item) => item.quantity > 0);
    const targetSprite = getCachedOrPrimaryDisplaySprite(opponent.species.pokedex_number, {
      preferAnimated: false,
      fallbackUrl: opponent.species.sprite_front_url,
    });
    const targetAnimatedSprite = capturePokemonAnimatedSpriteUrl(opponent.species.pokedex_number);
    const selectedBall = ballItems.find((item) => item.id === this.captureSelectedItemId) ?? ballItems[0] ?? null;
    if (selectedBall && selectedBall.id !== this.captureSelectedItemId) this.captureSelectedItemId = selectedBall.id;
    const itemsHtml = ballItems.map((item) => `
      <button type="button" class="th-capture-ball-choice${item.id === selectedBall?.id ? ' is-selected' : ''}" data-hud-action="capture-select" data-item-id="${item.id}" aria-pressed="${item.id === selectedBall?.id}" aria-label="Selecionar ${esc(item.name)}, restantes: ${item.quantity}." ${this.captureBusy || this.captureSucceeded || this.captureFled ? 'disabled' : ''}>
        <span class="th-capture-ball-icon" aria-hidden="true"><i></i><img class="th-capture-ball-sprite" src="${esc(captureBallSpriteUrl(item.name))}" alt="" draggable="false"></span>
        <span><strong>${esc(item.name)}</strong><small>Captura: ${captureBallChanceLabel(item.name)} · Restantes: ${item.quantity}</small></span>
        <b>${item.id === selectedBall?.id ? 'SELECIONADA' : 'SELECIONAR'}</b>
      </button>
    `).join('');
    const phaseClass = this.capturePhase === 'idle' ? '' : ` is-${this.capturePhase}`;
    const trajectoryStyle = `--ball-start-x:${this.captureTrajectory.startX}%;--ball-start-y:${this.captureTrajectory.startY}%;--ball-target-x:${this.captureTrajectory.targetX}%;--ball-target-y:${this.captureTrajectory.targetY}%;`;
    const flashHtml = this.captureSucceeded
      ? '<div class="th-capture-flash" aria-hidden="true"></div>'
      : this.capturePhase === 'failure' || this.capturePhase === 'fled'
        ? '<div class="th-capture-flash is-release" aria-hidden="true"></div>'
        : '';

    return `
      <div class="th-end-backdrop th-capture-backdrop">
        <section class="th-capture-screen${phaseClass}" aria-label="Captura de Pokémon">
          <header class="th-capture-header">
            <span>ENCONTRO SELVAGEM</span>
          </header>
          <div class="th-capture-field">
            <div class="th-capture-horizon"></div>
            <div class="th-capture-target-info"><strong>${esc(opponent.nickname)}</strong><span>NV. ${opponent.level}</span></div>
            <div class="th-capture-target">
              <div class="th-capture-ring"></div>
              <img class="th-capture-target-sprite" src="${esc(targetAnimatedSprite)}" data-fallback-src="${esc(targetSprite)}" alt="${esc(opponent.nickname)}" />
            </div>
            <div class="th-capture-ground"></div>
            ${selectedBall && !this.captureBusy && !this.captureSucceeded && !this.captureFled ? `
              <button type="button" class="th-capture-ball-ready" data-item-id="${selectedBall.id}" aria-label="Segure e arraste a ${esc(selectedBall.name)} até o Pokémon para lançar">
                <span class="th-capture-ball-icon" aria-hidden="true"><i></i><img class="th-capture-ball-sprite" src="${esc(captureBallSpriteUrl(selectedBall.name))}" alt="" draggable="false"></span>
              </button>
            ` : ''}
            <div class="th-capture-thrown-ball" style="${trajectoryStyle}" aria-hidden="true"><span class="th-capture-ball-icon"><i></i><img class="th-capture-ball-sprite" src="${esc(this.captureBallSprite)}" alt="" draggable="false"></span></div>
            ${flashHtml}
            <div class="th-capture-dialog${this.captureSucceeded ? ' is-success' : this.captureFled ? ' is-fled' : this.captureResult ? ' is-failure' : ''}">
              <strong>${this.captureSucceeded ? 'CAPTURADO!' : this.captureFled ? 'FUGIU!' : this.captureResult ? 'QUASE!' : 'ARREMESSE UMA POKÉ BOLA'}</strong>
              <span>${esc(this.captureSucceeded ? 'Captura concluída. Voltando ao mapa...' : this.captureFled ? 'O Pokémon fugiu e não pode mais ser capturado nesta batalha.' : this.captureResult ?? (selectedBall ? 'Segure a Pokébola e arraste até o Pokémon para lançar. Se o time estiver cheio, ele será enviado ao PC automaticamente.' : 'Escolha uma Pokébola para começar.'))}</span>
            </div>
          </div>
          <div class="th-capture-options">
            ${this.captureSucceeded
              ? '<p class="th-capture-returning">CAPTURA CONCLUÍDA · VOLTANDO AO MAPA</p>'
              : this.captureFled
                ? '<p class="th-capture-fled-message">O Pokémon fugiu. Não é possível tentar novamente.</p>'
                : itemsHtml || '<p>Você não tem Poké Bolas na mochila.</p>'}
            ${this.captureSucceeded ? '' : `<button type="button" class="th-btn th-btn--secondary" data-hud-action="capture-back" ${this.captureBusy ? 'disabled' : ''}>${this.captureFled ? 'VOLTAR AO MAPA' : 'VOLTAR'}</button>`}
          </div>
        </section>
      </div>
    `;
  }

  private measureCaptureTrajectory(source: HTMLElement | null): CaptureTrajectory {
    const field = this.container.querySelector<HTMLElement>('.th-capture-field');
    const target = this.container.querySelector<HTMLElement>('.th-capture-target');
    if (!field || !target) return { startX: 50, startY: 92, targetX: 50, targetY: 38 };
    const fieldRect = field.getBoundingClientRect();
    const targetRect = target.getBoundingClientRect();
    const sourceRect = (source?.querySelector<HTMLElement>('.th-capture-ball-icon') ?? source)?.getBoundingClientRect();
    const toPercent = (value: number, size: number, max = 100) => Math.max(0, Math.min(max, value / Math.max(1, size) * 100));
    return {
      startX: sourceRect ? toPercent(sourceRect.left + sourceRect.width / 2 - fieldRect.left, fieldRect.width, 96) : 50,
      startY: sourceRect ? toPercent(sourceRect.top + sourceRect.height / 2 - fieldRect.top, fieldRect.height, 88) : 88,
      targetX: toPercent(targetRect.left + targetRect.width / 2 - fieldRect.left, fieldRect.width),
      targetY: toPercent(targetRect.top + targetRect.height / 2 - fieldRect.top, fieldRect.height),
    };
  }

  private waitForCapture(ms: number, runId: number): Promise<boolean> {
    return new Promise((resolve) => {
      if (runId !== this.captureRunId) { resolve(false); return; }
      this.captureTimer = window.setTimeout(() => {
        this.captureTimer = null;
        resolve(runId === this.captureRunId);
      }, ms);
    });
  }

  private async throwCaptureBall(itemId: number, source: HTMLElement | null = null): Promise<void> {
    if (this.captureBusy || this.captureSucceeded || !this.lastSnapshot) return;
    const item = this.captureItems.find((candidate) => candidate.id === itemId);
    if (!item || item.quantity <= 0) return;
    const runId = ++this.captureRunId;
    this.captureBusy = true;
    this.capturePhase = 'impact';
    this.captureResult = null;
    this.captureBallSprite = captureBallSpriteUrl(item.name);
    this.captureTrajectory = this.measureCaptureTrajectory(source);
    this.render(this.lastSnapshot);
    const attempt = Promise.resolve().then(() => this.callbacks.onCaptureAttempt(itemId));

    if (!await this.waitForCapture(320, runId)) return;
    this.capturePhase = 'closing';
    this.render(this.lastSnapshot);
    if (!await this.waitForCapture(380, runId)) return;
    this.capturePhase = 'shaking';
    this.render(this.lastSnapshot);
    if (!await this.waitForCapture(1280, runId)) return;

    try {
      const result = await attempt;
      if (runId !== this.captureRunId) return;
      item.quantity = Math.max(0, item.quantity - 1);
      this.captureSucceeded = result.success;
      this.captureFled = result.fled;
      this.captureResult = result.success
        ? result.pokemon?.is_in_box
          ? `${result.pokemon.nickname} foi capturado e enviado para uma Box do PC!`
          : `${result.pokemon?.nickname ?? this.lastSnapshot?.opponent.pokemon.nickname ?? 'Pokémon'} agora faz parte do seu time!`
        : result.fled
          ? 'O Pokémon escapou da bola e fugiu. Não será possível tentar novamente.'
          : 'O Pokémon escapou! Tente novamente com outra Poké Bola.';
      if (this.captureSelectedItemId === item.id && item.quantity <= 0) {
        this.captureSelectedItemId = this.captureItems.find((candidate) => candidate.quantity > 0)?.id ?? null;
      }
    } catch (error: unknown) {
      if (runId !== this.captureRunId) return;
      this.captureSucceeded = false;
      const errorMessage = error instanceof Error ? error.message : 'Não foi possível lançar a Poké Bola.';
      this.captureFled = errorMessage.toLowerCase().includes('fugiu');
      this.captureResult = this.captureFled
        ? 'O Pokémon fugiu e não pode mais ser capturado nesta batalha.'
        : errorMessage;
    }
    this.capturePhase = this.captureSucceeded ? 'success' : this.captureFled ? 'fled' : 'failure';
    this.captureBusy = false;
    if (this.lastSnapshot) this.render(this.lastSnapshot);
    if (this.captureSucceeded) {
      this.captureReturnTimer = window.setTimeout(() => {
        this.captureReturnTimer = null;
        if (runId !== this.captureRunId || !this.captureMode) return;
        this.captureMode = false;
        this.callbacks.onReturnToMap();
      }, 1350);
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

  private handleMouseOver = (e: MouseEvent): void => {
    const btn = (e.target as HTMLElement)?.closest<HTMLElement>('[data-slot-index]');
    if (!btn) return;
    const idx = Number(btn.dataset.slotIndex);
    if (!Number.isNaN(idx)) this.callbacks.onHoverMoveSlot?.(idx);
  };

  private handleMouseOut = (e: MouseEvent): void => {
    const fromSlot = (e.target as HTMLElement)?.closest<HTMLElement>('[data-slot-index]');
    if (!fromSlot) return;
    const toSlot = (e.relatedTarget as HTMLElement | null)?.closest<HTMLElement>('[data-slot-index]');
    if (toSlot !== fromSlot) {
      this.callbacks.onHoverMoveSlot?.(null);
    }
  };

  private handleCaptureImageError = (event: Event): void => {
    const image = event.target;
    if (!(image instanceof HTMLImageElement)) return;
    if (image.classList.contains('th-capture-target-sprite')) {
      const fallback = image.dataset.fallbackSrc;
      if (fallback && image.dataset.fallbackApplied !== 'true') {
        image.dataset.fallbackApplied = 'true';
        image.src = fallback;
      }
      return;
    }
    if (!image.classList.contains('th-capture-ball-sprite')) return;
    image.closest('.th-capture-ball-icon')?.classList.add('is-fallback');
    image.remove();
  };

  private handleCapturePointerDown = (event: PointerEvent): void => {
    if (event.button !== 0 || this.captureBusy) return;
    const button = (event.target as HTMLElement | null)?.closest<HTMLButtonElement>('.th-capture-ball-ready');
    const itemId = Number(button?.dataset.itemId);
    if (!button || button.disabled || !Number.isInteger(itemId) || itemId <= 0) return;
    const field = this.container.querySelector<HTMLElement>('.th-capture-field');
    const target = this.container.querySelector<HTMLElement>('.th-capture-target');
    if (!field || !target) return;
    const fieldRect = field.getBoundingClientRect();
    const buttonRect = button.getBoundingClientRect();
    this.captureDrag = {
      pointerId: event.pointerId,
      itemId,
      button,
      target,
      startX: event.clientX,
      startY: event.clientY,
      offsetX: event.clientX - (buttonRect.left + buttonRect.width / 2),
      offsetY: event.clientY - (buttonRect.top + buttonRect.height / 2),
      fieldRect,
      targetRect: target.getBoundingClientRect(),
      pendingX: buttonRect.left + buttonRect.width / 2 - fieldRect.left,
      pendingY: buttonRect.top + buttonRect.height / 2 - fieldRect.top,
      frameId: null,
      moved: false,
    };
    try { button.setPointerCapture(event.pointerId); } catch { /* O clique ainda funciona sem pointer capture. */ }
  };

  private handleCapturePointerMove = (event: PointerEvent): void => {
    const drag = this.captureDrag;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (!drag.moved && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 8) return;
    event.preventDefault();
    drag.moved = true;
    drag.button.classList.add('is-dragging');
    drag.pendingX = event.clientX - drag.fieldRect.left - drag.offsetX;
    drag.pendingY = event.clientY - drag.fieldRect.top - drag.offsetY;
    if (drag.frameId === null) {
      drag.frameId = requestAnimationFrame(() => {
        drag.frameId = null;
        if (this.captureDrag === drag) this.applyCaptureDragPosition(drag);
      });
    }
    const overTarget = event.clientX >= drag.targetRect.left && event.clientX <= drag.targetRect.right
      && event.clientY >= drag.targetRect.top && event.clientY <= drag.targetRect.bottom;
    drag.target.classList.toggle('is-drop-target', overTarget);
  };

  private handleCapturePointerUp = (event: PointerEvent): void => {
    const drag = this.captureDrag;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (drag.moved) {
      drag.pendingX = event.clientX - drag.fieldRect.left - drag.offsetX;
      drag.pendingY = event.clientY - drag.fieldRect.top - drag.offsetY;
    }
    this.flushCaptureDragPosition(drag);
    const { targetRect } = drag;
    const droppedOnPokemon = event.clientX >= targetRect.left && event.clientX <= targetRect.right
      && event.clientY >= targetRect.top && event.clientY <= targetRect.bottom;
    const { itemId, button, moved } = drag;
    this.captureDrag = null;
    button.classList.remove('is-dragging');
    this.container.querySelector('.th-capture-target.is-drop-target')?.classList.remove('is-drop-target');
    if (!moved) return;
    if (droppedOnPokemon) {
      void this.throwCaptureBall(itemId, button);
    } else {
      this.returnCaptureBallToRest(button);
    }
  };

  private handleCapturePointerCancel = (event: PointerEvent): void => {
    const drag = this.captureDrag;
    if (drag?.pointerId !== event.pointerId) return;
    if (drag.moved) this.flushCaptureDragPosition(drag);
    this.captureDrag = null;
    drag.button.classList.remove('is-dragging');
    this.container.querySelector('.th-capture-target.is-drop-target')?.classList.remove('is-drop-target');
    if (drag.moved) this.returnCaptureBallToRest(drag.button);
  };

  private returnCaptureBallToRest(button: HTMLButtonElement): void {
    if (this.captureBallResetTimer !== null) window.clearTimeout(this.captureBallResetTimer);
    button.classList.add('is-returning');
    button.style.left = '50%';
    button.style.top = '76%';
    button.style.bottom = 'auto';
    this.captureBallResetTimer = window.setTimeout(() => {
      this.captureBallResetTimer = null;
      button.classList.remove('is-returning');
      button.style.removeProperty('left');
      button.style.removeProperty('top');
      button.style.removeProperty('bottom');
    }, 260);
  }

  private applyCaptureDragPosition(drag: NonNullable<BattleHud['captureDrag']>): void {
    drag.button.style.left = `${drag.pendingX}px`;
    drag.button.style.top = `${drag.pendingY}px`;
    drag.button.style.bottom = 'auto';
  }

  private flushCaptureDragPosition(drag: NonNullable<BattleHud['captureDrag']>): void {
    if (drag.frameId !== null) {
      cancelAnimationFrame(drag.frameId);
      drag.frameId = null;
    }
    if (drag.moved) this.applyCaptureDragPosition(drag);
  }

  private clearCaptureDrag(): void {
    if (this.captureDrag) {
      if (this.captureDrag.frameId !== null) cancelAnimationFrame(this.captureDrag.frameId);
      this.captureDrag.button.classList.remove('is-dragging');
      this.captureDrag.button.style.removeProperty('left');
      this.captureDrag.button.style.removeProperty('top');
      this.captureDrag.button.style.removeProperty('bottom');
    }
    this.captureDrag = null;
    this.container.querySelector('.th-capture-target.is-drop-target')?.classList.remove('is-drop-target');
  }

  private handleClick = (e: MouseEvent): void => {
    const btn = (e.target as HTMLElement)?.closest<HTMLElement>('[data-hud-action]');
    if (!btn) return;
    e.stopPropagation();
    btn.blur();
    const action = btn.dataset.hudAction;
    if (action === 'use-move') {
      const idx = Number(btn.dataset.slotIndex);
      if (!Number.isNaN(idx)) this.callbacks.onUseMove(idx);
    } else if (action === 'dash') {
      this.callbacks.onDash();
    } else if (action === 'switch') {
      const id = Number(btn.dataset.id);
      if (id) this.callbacks.onSwitchPokemon(id);
    } else if (action === 'flee') {
      this.callbacks.onFlee();
    } else if (action === 'return-map') {
      this.callbacks.onReturnToMap();
    } else if (action === 'open-capture') {
      this.openCaptureScreen();
    } else if (action === 'capture-back') {
      this.captureRunId += 1;
      if (this.captureTimer !== null) window.clearTimeout(this.captureTimer);
      this.captureTimer = null;
      if (this.captureReturnTimer !== null) window.clearTimeout(this.captureReturnTimer);
      this.captureReturnTimer = null;
      this.captureMode = false;
      if (this.captureFled) {
        this.callbacks.onReturnToMap();
        return;
      }
      this.captureResult = null;
      this.captureSucceeded = false;
      this.captureFled = false;
      this.capturePhase = 'idle';
      if (this.lastSnapshot) this.render(this.lastSnapshot);
    } else if (action === 'capture-select') {
      if (this.captureBusy || this.captureSucceeded || this.captureFled) return;
      const itemId = Number(btn.dataset.itemId);
      const item = this.captureItems.find((candidate) => candidate.id === itemId && candidate.quantity > 0);
      if (!item) return;
      this.captureSelectedItemId = item.id;
      this.captureBallSprite = captureBallSpriteUrl(item.name);
      if (this.lastSnapshot) this.render(this.lastSnapshot);
    }
  };
}
