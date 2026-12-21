import type { InventoryItem, PlayerPokemon } from './battle/types';
import { formatPokemonTypePT, getTypePalette } from './battle/typeEffectiveness';
import { canPokemonLearnTmMove, findMoveByTmName, getMoveById } from './battle/movesData';
import { assignMoveToSlot, CombatSlotIndex, ensurePokemonMoves, unlockTmMove } from './battle/movesStore';

export type InventoryTabId = 'profile' | 'team' | 'bag' | 'dex' | 'tmhm' | 'map' | 'settings';
export type BagPocketView = { id: string; name: string; icon: 'ball' | 'med' | 'bag' | 'tm'; items: InventoryItem[] };
export type TmView = { item: InventoryItem; kind: 'TM' | 'HM' };

export type InventoryViewContext = {
  trainerName: string;
  trainerId: string;
  characterId: string;
  characterName: string;
  characterTagline: string;
  avatarUrl: string;
  money: number;
  location: string;
  team: PlayerPokemon[];
  selectedTeamId: number | null;
  pockets: BagPocketView[];
  tmItems: TmView[];
  dexIds: number[];
  discovered: Set<number>;
  dexPresentation?: {
    title?: string;
    progressLabel?: string;
    catalogTitle?: string;
    entryStatus?: string;
    entryDescription?: (id: number, name: string) => string;
    footerPrompt?: string;
    footerCount?: string;
  };
  badges: string[];
  earnedBadges?: Set<string>;
  exits: Partial<Record<'north' | 'south' | 'east' | 'west', string>>;
  visited: string[];
  musicMuted: boolean;
  fullscreen: boolean;
  speciesName(id: number): string;
  dexSprite(id: number): string;
  dexSpriteFallback(id: number): string;
  itemSprite(name: string): string;
  largeSprite(pokemon: PlayerPokemon): string;
  paintCharacter(canvas: HTMLCanvasElement, characterId: string): void;
  onSelectTeam(id: number): void;
  onReorderTeam(sourceId: number, targetId: number): Promise<void>;
  onOpenStatus(): void;
  teamReorderNotice: string;
  onCloseInventory(): void;
  onUseBagItem(itemId: number, pokemonId: number): Promise<string>;
  onOpenBox(itemId: number): Promise<string>;
  onUseRepelItem(itemId: number): Promise<string>;
  onUseNavDex(): void;
  onGiveBagItem(itemId: number, pokemonId: number): Promise<string>;
  onTrashBagItem(itemId: number, quantity: number): Promise<string>;
  onOpenMoves(): void;
  onToggleMusic(): void;
  onToggleFullscreen(): void;
  onClick(): void;
};

/* ---------------------------------------------------------------- helpers */
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text?: string): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
const button = (className: string, text?: string) => {
  const node = el('button', className, text);
  node.type = 'button';
  return node;
};
const pad = (n: number) => String(n).padStart(3, '0');
const money = (n: number) => new Intl.NumberFormat('pt-BR').format(n);
const icon = (markup: string, className = 'svg-icon') => {
  const wrap = el('span', className);
  wrap.setAttribute('aria-hidden', 'true');
  wrap.innerHTML = markup; // markup estático definido neste arquivo
  return wrap;
};

const S = 'stroke="#0b0b0b" stroke-width="2.4" stroke-linejoin="round"';
const BALL = `<svg viewBox="0 0 32 32"><circle cx="16" cy="16" r="14" fill="#f4efe4" ${S}/><path d="M2 16a14 14 0 0 1 28 0Z" fill="#d9272e" ${S}/><path d="M2 16h28" ${S}/><circle cx="16" cy="16" r="4.5" fill="#f4efe4" ${S}/></svg>`;
const DEFAULT_POCKET_SPRITE = { ball: 'Pokébola', med: 'Poção', bag: 'itemfinder', tm: 'TM01' } as const;
const TYPE_ICON_MARKUP: Record<string, string> = {
  'Aço': '<path d="M9 1 15 4v8l-6 5-6-5V4Zm0 3L6 5.5v5l3 2.5 3-2.5v-5Z" fill-rule="evenodd"/>',
  'Água': '<path d="M9 1C7 4 3 8 3 11a6 6 0 0 0 12 0c0-3-4-7-6-10Zm0 4c-1.2 2-3 4.2-3 6a3 3 0 0 0 3 3"/>',
  'Dragão': '<path d="M2 4 6 2l3 2 3-2 4 3-3 1 2 2-3 1-2 5-2-3-3 1 1-3-3-1 2-2Zm8 1v2h2V5Z" fill-rule="evenodd"/>',
  'Elétrico': '<path d="M10 1 3 10h5l-1 7 7-10H9Z"/>',
  'Fada': '<path d="m9 1 2 5 5 2-5 2-2 6-2-6-5-2 5-2Zm5 10 1 2 2 1-2 1-1 2-1-2-2-1 2-1Z"/>',
  'Fantasma': '<path d="M3 15V7a6 6 0 0 1 12 0v8l-3-2-3 2-3-2Zm3-7h2V6H6Zm4 0h2V6h-2Z" fill-rule="evenodd"/>',
  'Fogo': '<path d="M10 1c1 4-2 4-1 7 1-1 2-2 2-3 4 3 5 6 3 9a6 6 0 0 1-11-3c0-3 2-5 4-7 0 3 2 3 3 4 1-2-1-4 0-7Zm0 9c1 2-2 2-1 4a2 2 0 0 0 4 0c0-1-1-3-3-4Z" fill-rule="evenodd"/>',
  'Gelo': '<path d="M8 1h2v16H8zM1 8h16v2H1zM3 3l12 12-1.5 1.5-12-12zM15 3l1.5 1.5-12 12L3 15z"/>',
  'Inseto': '<path d="M8 5V2h2v3l3-2 1 2-3 2v2h4v2h-4v2l3 2-1 2-3-2v2H8v-2l-3 2-1-2 3-2v-2H3V9h4V7L4 5l1-2Zm1 2-2 2v3l2 2 2-2V9Z" fill-rule="evenodd"/>',
  'Lutador': '<path d="m2 9 4-5 3 2 3-2 4 4-2 2-2-2-2 2-2-2-2 3-2 4-2-1 2-5Zm8 2 2-2 4 4-2 2Z"/>',
  'Normal': '<circle cx="9" cy="9" r="6"/><circle cx="9" cy="9" r="2"/>',
  'Pedra': '<path d="m1 13 4-7 3 2 3-5 6 10-2 4H4Zm4 1h8l-5-7Z" fill-rule="evenodd"/>',
  'Planta': '<path d="M15 2C8 2 3 4 3 10c0 3 2 5 5 5 6 0 7-6 7-13ZM2 17c2-5 5-7 9-10-2 4-4 7-7 10Z"/>',
  'Psíquico': '<path d="M9 2a7 7 0 0 0-4 13v2h8v-2A7 7 0 0 0 9 2Zm0 3a4 4 0 0 1 4 4c0 2-1 3-2 4H7c-1-1-2-2-2-4a4 4 0 0 1 4-4Zm-2 11h4v2H7Z" fill-rule="evenodd"/>',
  'Sombrio': '<path d="M12 2a7 7 0 1 0 4 12A7 7 0 0 1 12 2Zm-7 8 2-1 1-2 1 2 2 1-2 1-1 2-1-2Z"/>',
  'Terra': '<path d="M1 12 5 7l3 3 3-6 6 8v4H1Zm3 2h10l-3-5-3 5-3-2Z" fill-rule="evenodd"/>',
  'Venenoso': '<path d="M9 1c-2 3-5 7-5 10a5 5 0 0 0 10 0c0-3-3-7-5-10Zm-2 8h4v2H7Zm0 4h4v2H7Z" fill-rule="evenodd"/>',
  'Voador': '<path d="M2 14C7 4 12 2 16 2c-1 6-4 11-14 12Zm3-1c3-4 5-6 8-8-2 4-4 6-8 8Z" fill-rule="evenodd"/>',
};

const hpInfo = (pokemon: PlayerPokemon) => {
  const max = Math.max(1, pokemon.max_hp);
  const current = Math.max(0, Math.min(max, pokemon.current_hp));
  const percent = Math.round((current / max) * 100);
  return { max, current, percent, tone: percent <= 20 ? 'is-low' : percent <= 50 ? 'is-mid' : 'is-ok' };
};
const hpBar = (pokemon: PlayerPokemon) => {
  const { percent, tone, current, max } = hpInfo(pokemon);
  const track = el('div', `hp-track ${tone}`);
  track.setAttribute('role', 'progressbar');
  track.setAttribute('aria-valuemin', '0');
  track.setAttribute('aria-valuemax', String(max));
  track.setAttribute('aria-valuenow', String(current));
  const fill = el('span');
  fill.style.width = `${percent}%`;
  track.append(fill);
  return track;
};
export const createPokemonTypeBadges = (primary: string, secondary?: string | null) => {
  const wrap = el('div', 'type-badges');
  for (const raw of [primary, secondary]) {
    if (!raw || !raw.trim()) continue;
    const palette = getTypePalette(raw);
    const typeName = formatPokemonTypePT(raw);
    const badge = el('span', 'type-badge');
    const sprite = el('span', 'type-badge-icon');
    sprite.setAttribute('aria-hidden', 'true');
    sprite.innerHTML = `<svg viewBox="0 0 18 18" focusable="false">${TYPE_ICON_MARKUP[typeName] ?? TYPE_ICON_MARKUP.Normal}</svg>`;
    badge.append(sprite, el('span', '', typeName.toUpperCase()));
    badge.style.background = palette.bg;
    badge.style.borderColor = palette.accent;
    wrap.append(badge);
  }
  return wrap;
};
const typeBadges = (pokemon: PlayerPokemon) =>
  createPokemonTypeBadges(pokemon.species.type_primary, pokemon.species.type_secondary);
const withFallback = (image: HTMLImageElement, primary: string, fallback?: string) => {
  image.alt = '';
  image.loading = 'lazy';
  image.draggable = false;
  image.addEventListener('error', () => {
    if (fallback && !image.dataset.fallback) { image.dataset.fallback = '1'; image.src = fallback; }
    else image.remove();
  });
  image.src = primary;
  return image;
};
const itemSpriteImage = (
  ctx: InventoryViewContext,
  name: string,
  fallbackName?: string,
  className = 'item-sprite',
) => withFallback(
  el('img', className),
  ctx.itemSprite(name),
  fallbackName && fallbackName.toLowerCase() !== name.toLowerCase() ? ctx.itemSprite(fallbackName) : undefined,
);
const title = (text: string) => el('h3', 'inv2-title', text);
const empty = (art: HTMLElement, heading: string, text: string) => {
  const box = el('div', 'inv2-empty');
  box.append(art, el('strong', '', heading), el('p', '', text));
  return box;
};

/* ------------------------------------------------------------------ estado */
let bagPocketIndex = 0;
let bagItemIndex = 0;
let bagActionMode: 'use' | 'give' | 'teach' | null = null;
let bagTmReplacePokemon: PlayerPokemon | null = null;
let bagDiscardItem: { id: number; name: string; quantity: number } | null = null;
let bagDiscardQuantity = 1;
let bagDiscardBusy = false;
let bagFeedback = '';
let bagFeedbackIsError = false;
let dexSelectedId: number | null = null;
let teamReorderMode = false;
let teamReorderSelectionId: number | null = null;
let current: { content: HTMLElement; tab: InventoryTabId; ctx: InventoryViewContext } | undefined;
const rerender = () => { if (current) renderInventoryScreen(current.content, current.tab, current.ctx); };

export function renderInventoryScreen(content: HTMLElement, tab: InventoryTabId, ctx: InventoryViewContext) {
  const sameTab = current?.tab === tab && current.content === content;
  const scrollTop = sameTab ? content.scrollTop : 0;
  if (!sameTab) {
    bagItemIndex = 0; bagActionMode = null; bagDiscardItem = null; bagDiscardBusy = false; bagFeedback = ''; bagFeedbackIsError = false;
    teamReorderMode = false; teamReorderSelectionId = null;
  }
  current = { content, tab, ctx };
  content.replaceChildren();
  const root = el('div', `inv2 inv2-${tab}`);
  switch (tab) {
    case 'profile': buildProfile(root, ctx); break;
    case 'team': buildTeam(root, ctx); break;
    case 'bag': buildBag(root, ctx); break;
    case 'dex': buildDex(root, ctx); break;
    case 'tmhm': buildTmCase(root, ctx); break;
    case 'map': buildMap(root, ctx); break;
    case 'settings': buildSettings(root, ctx); break;
  }
  content.append(root);
  content.scrollTop = scrollTop;
}

/* ------------------------------------------------------------------ PERFIL */
function buildProfile(root: HTMLElement, ctx: InventoryViewContext) {
  const card = el('section', 'tcard');

  const head = el('header', 'tcard-head');
  head.append(el('span', 'tcard-title', 'CARTÃO DO TREINADOR'), el('span', 'tcard-id', `ID Nº ${ctx.trainerId}`));

  const body = el('div', 'tcard-body');
  const left = el('div', 'tcard-left');
  const details = el('div', 'tcard-details');
  const detail = (label: string, value: string) => {
    const row = el('div', 'tcard-detail');
    row.append(el('span', '', label), el('strong', '', value));
    return row;
  };
  details.append(
    detail('NOME', ctx.trainerName),
    detail('DINHEIRO', `₽ ${money(ctx.money)}`),
    detail('POKÉDEX', String(ctx.discovered.size)),
    detail('EQUIPE', `${ctx.team.length} / 6`),
  );

  const party = el('div', 'tcard-party');
  for (let i = 0; i < 6; i++) {
    const pokemon = ctx.team[i];
    const slot = el('div', `tcard-slot${pokemon ? '' : ' is-empty'}`);
    if (pokemon) {
      const image = el('img');
      slot.append(withFallback(image, pokemon.species.sprite_icon_url || pokemon.species.sprite_front_url));
      slot.title = `${pokemon.nickname} · Nv. ${pokemon.level}`;
    } else slot.append(icon(BALL, 'svg-icon ghost'));
    party.append(slot);
  }
  const figure = el('div', 'tcard-figure');
  figure.append(el('span', 'tcard-sun'));
  const canvas = el('canvas', 'pixel-canvas');
  canvas.width = 16; canvas.height = 32;
  ctx.paintCharacter(canvas, ctx.characterId);
  figure.append(canvas);
  left.append(details, party);
  body.append(left, figure);

  const badges = el('footer', 'tcard-badges');
  badges.append(el('span', 'tcard-badges-label', 'INSÍGNIAS'));
  const row = el('div', 'badge-row');
  ctx.badges.forEach((name) => {
    const earned = ctx.earnedBadges?.has(name) ?? false;
    const badge = el('span', `badge-gem${earned ? ' is-earned' : ' is-locked'}`);
    badge.title = earned ? `Insígnia ${name} · conquistada` : `${name} · bloqueada`;
    if (earned && (name === 'Lua' || name === 'Flora' || name === 'Engrenagem')) {
      const img = document.createElement('img');
      img.className = 'badge-moon-img';
      img.src = name === 'Flora'
        ? '/assets/badges/flora-badge.png'
        : name === 'Engrenagem'
          ? '/assets/badges/metal-badge.png'
          : '/assets/badges/moon-badge.png';
      img.alt = `Insígnia ${name}`;
      badge.append(img);
    }
    row.append(badge);
  });
  badges.append(row);

  card.append(head, body, badges);
  root.append(card);
}

/* -------------------------------------------------------------------- TIME */
function buildTeam(root: HTMLElement, ctx: InventoryViewContext) {
  root.append(el('h2', 'pty-visually-hidden', `Seu time: ${ctx.team.length} de 6 Pokémon`));
  const selected = ctx.team.find((p) => p.id === ctx.selectedTeamId) ?? ctx.team.find((p) => p.is_active) ?? ctx.team[0];
  if (selected) {
    const statusAction = el('div', 'pty-status-action');
    statusAction.append(
      el('span', '', `SELECIONADO · ${selected.nickname} · NV. ${selected.level}`),
    );
    const statusButton = button('pty-back pty-status-button', 'VER STATUS');
    statusButton.addEventListener('click', () => {
      ctx.onClick();
      ctx.onOpenStatus();
    });
    statusAction.append(statusButton);
    root.append(statusAction);
  }
  const grid = el('div', 'pty-grid');
  grid.setAttribute('role', 'group');
  grid.setAttribute('aria-label', 'Pokémon do seu time');
  for (let i = 0; i < 6; i++) {
    const pokemon = ctx.team[i];
    if (!pokemon) {
      const slot = el('div', 'pty-row is-empty');
      slot.append(icon(BALL, 'pty-empty-ball'), el('span', 'pty-empty-label', `SLOT ${i + 1} · VAZIO`));
      grid.append(slot);
      continue;
    }
    const isSelected = pokemon.id === selected?.id;
    const isReorderSource = teamReorderSelectionId === pokemon.id;
    const row = button(`pty-row${isSelected ? ' is-selected' : ''}${pokemon.is_active ? ' is-active' : ''}${isReorderSource ? ' is-reorder-source' : ''}`);
    row.dataset.teamPokemonId = String(pokemon.id);
    row.title = `${pokemon.nickname} · Nv. ${pokemon.level}${teamReorderMode ? ' · clique para organizar a posição' : ' · clique novamente para abrir os moves'}`;
    const image = el('img');
    const info = el('div', 'pty-row-info');
    const line = el('div', 'pty-row-line');
    const identity = el('span', 'pty-identity');
    identity.append(
      el('strong', '', pokemon.nickname),
      el('span', `pty-gender${pokemon.gender === 'F' ? ' is-female' : pokemon.gender === 'M' ? ' is-male' : ''}`, pokemon.gender === 'F' ? '♀' : pokemon.gender === 'M' ? '♂' : '·'),
    );
    line.append(identity, el('span', 'pty-level', `Nv. ${pokemon.level}`));
    const hpLine = el('div', 'pty-row-hp');
    const h = hpInfo(pokemon);
    hpLine.append(hpBar(pokemon), el('em', '', `${h.current}/${h.max}`));
    info.append(line, hpLine);
    row.append(withFallback(image, pokemon.species.sprite_icon_url || pokemon.species.sprite_front_url), info);
    row.setAttribute('aria-pressed', String(isSelected));
    row.setAttribute('aria-label', `${pokemon.nickname}, ${pokemon.gender === 'F' ? 'fêmea' : pokemon.gender === 'M' ? 'macho' : 'sem gênero'}, nível ${pokemon.level}, HP ${h.current} de ${h.max}`);
    row.addEventListener('click', () => {
      ctx.onClick();
      if (teamReorderMode) {
        if (teamReorderSelectionId === null) {
          teamReorderSelectionId = pokemon.id;
        } else if (teamReorderSelectionId === pokemon.id) {
          teamReorderSelectionId = null;
        } else {
          const sourceId = teamReorderSelectionId;
          teamReorderSelectionId = null;
          void ctx.onReorderTeam(sourceId, pokemon.id);
        }
        rerender();
        return;
      }
      if (ctx.selectedTeamId === pokemon.id) ctx.onOpenMoves();
      else ctx.onSelectTeam(pokemon.id);
    });
    grid.append(row);
  }

  const footer = el('footer', 'pty-msg');
  footer.append(el('span', 'pty-prompt', teamReorderMode
    ? (teamReorderSelectionId === null ? 'Clique no Pokémon que deseja mover e depois no destino.' : 'Agora clique no Pokémon que receberá esta posição.')
    : (ctx.teamReorderNotice || 'Escolha um Pokémon para ver os detalhes.')));
  const organize = button(`pty-back pty-organize${teamReorderMode ? ' is-active' : ''}`, teamReorderMode ? 'CANCELAR ORDEM' : 'ORGANIZAR');
  organize.addEventListener('click', () => {
    ctx.onClick();
    teamReorderMode = !teamReorderMode;
    teamReorderSelectionId = null;
    rerender();
  });
  const back = button('pty-back', 'VOLTAR');
  back.addEventListener('click', () => { ctx.onClick(); ctx.onCloseInventory(); });
  const footerActions = el('div', 'pty-footer-actions');
  footerActions.append(organize, back);
  footer.append(footerActions);
  root.append(grid, footer);
}

/* ----------------------------------------------------------------- MOCHILA */
function buildBagDiscardModal(ctx: InventoryViewContext): HTMLElement | null {
  const item = bagDiscardItem;
  if (!item) return null;

  const overlay = el('div', 'bag-discard-overlay');
  const modal = el('section', 'bag-discard-modal');
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-labelledby', 'bag-discard-title');
  modal.tabIndex = -1;

  const closeModal = () => {
    if (bagDiscardBusy) return;
    ctx.onClick();
    bagDiscardItem = null;
    bagDiscardQuantity = 1;
    rerender();
  };
  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) closeModal();
  });
  overlay.addEventListener('keydown', (event) => {
    event.stopPropagation();
    if (event.key === 'Escape') {
      event.preventDefault();
      closeModal();
      return;
    }
    if (event.key !== 'Tab') return;
    const focusable = [...modal.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled)')];
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });

  const header = el('header', 'bag-discard-header');
  const title = el('h2', '', 'DESCARTAR ITENS');
  title.id = 'bag-discard-title';
  const close = button('bag-discard-close', '×');
  close.setAttribute('aria-label', 'Cancelar descarte');
  close.addEventListener('click', closeModal);
  header.append(title, close);

  const description = el('p', 'bag-discard-description', `Escolha a quantidade de ${item.name} para descartar.`);
  description.id = 'bag-discard-description';
  modal.setAttribute('aria-describedby', description.id);
  const stock = el('span', 'bag-discard-stock', `DISPONÍVEL · ×${item.quantity}`);
  const quantityLabel = el('label', 'bag-discard-quantity-label', 'QUANTIDADE');
  const quantity = el('input', 'bag-discard-quantity') as HTMLInputElement;
  quantity.type = 'number';
  quantity.id = 'bag-discard-quantity';
  quantity.min = '1';
  quantity.max = String(item.quantity);
  quantity.step = '1';
  quantity.value = String(bagDiscardQuantity);
  quantity.setAttribute('inputmode', 'numeric');
  quantity.setAttribute('aria-label', 'Quantidade para descartar');
  quantityLabel.htmlFor = quantity.id;

  const stepper = el('div', 'bag-discard-stepper');
  const decrease = button('bag-discard-step', '−');
  decrease.setAttribute('aria-label', 'Diminuir quantidade');
  const increase = button('bag-discard-step', '+');
  increase.setAttribute('aria-label', 'Aumentar quantidade');
  stepper.append(decrease, quantity, increase);
  const remaining = el('p', 'bag-discard-remaining');

  const actions = el('div', 'bag-discard-actions');
  const cancel = button('bag-action-button is-muted', 'CANCELAR');
  cancel.addEventListener('click', closeModal);
  const confirm = button('bag-action-button is-danger bag-discard-confirm');
  actions.append(cancel, confirm);

  const updateSelection = () => {
    const parsed = Number(quantity.value);
    const valid = Number.isInteger(parsed) && parsed >= 1 && parsed <= item.quantity;
    if (valid) bagDiscardQuantity = parsed;
    decrease.disabled = bagDiscardBusy || bagDiscardQuantity <= 1;
    increase.disabled = bagDiscardBusy || bagDiscardQuantity >= item.quantity;
    quantity.disabled = bagDiscardBusy;
    cancel.disabled = bagDiscardBusy;
    close.disabled = bagDiscardBusy;
    confirm.disabled = bagDiscardBusy || !valid;
    confirm.textContent = bagDiscardBusy ? 'DESCARTANDO…' : `DESCARTAR ×${bagDiscardQuantity}`;
    remaining.textContent = valid
      ? bagDiscardQuantity === item.quantity
        ? 'A pilha inteira será removida da mochila.'
        : `Restará${item.quantity - bagDiscardQuantity === 1 ? '' : 'ão'} ${item.quantity - bagDiscardQuantity} na mochila.`
      : `Digite um número entre 1 e ${item.quantity}.`;
  };
  quantity.addEventListener('input', updateSelection);
  quantity.addEventListener('change', updateSelection);
  decrease.addEventListener('click', () => {
    ctx.onClick();
    bagDiscardQuantity = Math.max(1, bagDiscardQuantity - 1);
    quantity.value = String(bagDiscardQuantity);
    updateSelection();
  });
  increase.addEventListener('click', () => {
    ctx.onClick();
    bagDiscardQuantity = Math.min(item.quantity, bagDiscardQuantity + 1);
    quantity.value = String(bagDiscardQuantity);
    updateSelection();
  });
  confirm.addEventListener('click', () => {
    if (bagDiscardBusy) return;
    const selectedQuantity = Number(quantity.value);
    if (!Number.isInteger(selectedQuantity) || selectedQuantity < 1 || selectedQuantity > item.quantity) return;
    ctx.onClick();
    bagDiscardQuantity = selectedQuantity;
    bagDiscardBusy = true;
    updateSelection();
    void ctx.onTrashBagItem(item.id, selectedQuantity).then((message) => {
      bagDiscardItem = null;
      bagDiscardQuantity = 1;
      bagDiscardBusy = false;
      bagFeedback = message;
      bagFeedbackIsError = false;
      rerender();
    }).catch((error: unknown) => {
      bagDiscardItem = null;
      bagDiscardQuantity = 1;
      bagDiscardBusy = false;
      bagFeedback = error instanceof Error ? error.message : 'Não foi possível descartar os itens.';
      bagFeedbackIsError = true;
      rerender();
    });
  });

  updateSelection();
  modal.append(header, description, stock, quantityLabel, stepper, remaining, actions);
  overlay.append(modal);
  return overlay;
}

function buildBag(root: HTMLElement, ctx: InventoryViewContext) {
  bagPocketIndex = Math.max(0, Math.min(bagPocketIndex, ctx.pockets.length - 1));
  const pocket = ctx.pockets[bagPocketIndex];
  bagItemIndex = Math.max(0, Math.min(bagItemIndex, pocket.items.length - 1));

  const top = el('div', 'bag-top');
  const wallet = el('div', 'bag-money');
  wallet.append(el('span', '', 'DINHEIRO'), el('strong', '', `₽ ${money(ctx.money)}`));
  const tabs = el('div', 'bag-pockets');
  ctx.pockets.forEach((entry, index) => {
    const tab = button(`bag-pocket${index === bagPocketIndex ? ' is-active' : ''}`);
    const pocketItems = entry.id === 'tmhm' ? ctx.tmItems.map(({ item }) => item) : entry.items;
    const spriteName = pocketItems[0]?.name ?? DEFAULT_POCKET_SPRITE[entry.icon];
    tab.append(itemSpriteImage(ctx, spriteName, DEFAULT_POCKET_SPRITE[entry.icon], 'pocket-item-sprite'), el('span', '', entry.name), el('em', '', String(pocketItems.length)));
    tab.addEventListener('click', () => { ctx.onClick(); bagPocketIndex = index; bagItemIndex = 0; bagActionMode = null; bagDiscardItem = null; bagDiscardQuantity = 1; bagDiscardBusy = false; bagFeedback = ''; bagFeedbackIsError = false; rerender(); });
    tabs.append(tab);
  });
  top.append(wallet, tabs);

  const pocketItems = pocket.id === 'tmhm' ? ctx.tmItems.map(({ item }) => item) : pocket.items;
  const grid = el('div', 'bag-grid');
  if (!pocketItems.length) {
    const fallbackName = DEFAULT_POCKET_SPRITE[pocket.icon];
    grid.append(empty(
      itemSpriteImage(ctx, fallbackName, undefined, 'empty-item-sprite'),
      pocket.id === 'tmhm' ? 'Nenhum disco por aqui' : 'Bolso vazio',
      pocket.id === 'tmhm'
        ? 'TMs e HMs que você encontrar ou comprar ficarão guardados neste bolso.'
        : `Você ainda não tem itens em ${pocket.name}.`
    ));
  }
  pocketItems.forEach((item, index) => {
    const cell = button(`bag-item${index === bagItemIndex ? ' is-selected' : ''}`);
    const art = el('span', 'item-art');
    const sprite = itemSpriteImage(ctx, item.name, DEFAULT_POCKET_SPRITE[pocket.icon]);
    const tmMove = (pocket.id === 'tmhm' || /^(?:TM|HM)\b/i.test(item.name)) ? findMoveByTmName(item.name) : undefined;
    if (tmMove) {
      const palette = getTypePalette(tmMove.type);
      art.style.background = `radial-gradient(circle, ${palette.accent}cc 0%, ${palette.bg}dd 65%, transparent 74%)`;
      art.style.border = `2px solid ${palette.accent}`;
      art.style.borderRadius = '50%';
      art.style.padding = '3px';
      cell.style.borderColor = palette.accent;
    }
    art.append(sprite);
    cell.append(art, el('strong', '', item.name), el('span', 'bag-qty', `×${item.quantity}`));
    cell.addEventListener('click', () => { ctx.onClick(); bagItemIndex = index; bagActionMode = null; bagTmReplacePokemon = null; bagDiscardItem = null; bagDiscardQuantity = 1; bagDiscardBusy = false; bagFeedback = ''; bagFeedbackIsError = false; rerender(); });
    grid.append(cell);
  });

  const detail = el('div', 'bag-detail');
  if (bagFeedback) {
    const isBoxReward = !bagFeedbackIsError && /^Você abriu\s/i.test(bagFeedback);
    if (isBoxReward) {
      const feedback = el('div', 'bag-action-feedback is-box-reward');
      feedback.setAttribute('role', 'status');
      feedback.setAttribute('aria-live', 'polite');
      const copy = el('span', 'bag-box-result-copy');
      copy.append(
        el('strong', '', 'BOX ABERTA · PRÊMIO RECEBIDO'),
        el('span', '', bagFeedback),
      );
      feedback.append(el('span', 'bag-feedback-icon', '✓'), copy);
      detail.append(feedback);
    } else {
      const feedback = el('p', `bag-action-feedback ${bagFeedbackIsError ? 'is-error' : 'is-success'}`, '');
      feedback.setAttribute('role', bagFeedbackIsError ? 'alert' : 'status');
      feedback.setAttribute('aria-live', bagFeedbackIsError ? 'assertive' : 'polite');
      feedback.append(
        el('span', 'bag-feedback-icon', bagFeedbackIsError ? '!' : '✓'),
        document.createTextNode(bagFeedback),
      );
      detail.append(feedback);
    }
  }
  const chosen = pocketItems[bagItemIndex];
  if (chosen) {
    const chosenTmMove = (pocket.id === 'tmhm' || /^(?:TM|HM)\b/i.test(chosen.name)) ? findMoveByTmName(chosen.name) : undefined;
    detail.append(
      el('strong', '', chosen.name),
      ...(chosenTmMove ? [createPokemonTypeBadges(chosenTmMove.type)] : []),
      el('p', '', chosen.description || (chosenTmMove ? `${chosenTmMove.description} (Poder: ${chosenTmMove.power || '—'})` : (chosen.effect_value ? `Efeito: ${chosen.effect_value}` : 'Guardado na mochila.'))),
    );
    const normalizedItemName = chosen.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const isRepel = chosen.category === 'STATUS' && normalizedItemName.includes('repel');
    const isPollutionMask = normalizedItemName.includes('mascara de poluicao');
    const isNavDex = normalizedItemName.replace(/[^a-z]/g, '') === 'navdex';
    const isTmCase = normalizedItemName === 'tm case';
    const isRevive = chosen.category === 'STATUS' && normalizedItemName.includes('reviv');
    const isBox = /^box (normal|rara|epica)$/.test(normalizedItemName);
    const isRareCandy = normalizedItemName.includes('doce raro');
    const isEvolutionStone = chosen.category === 'STATUS' && normalizedItemName.startsWith('pedra ');
    const isNugget = normalizedItemName === 'nugget';
    const canUse = chosen.quantity > 0 && (
      (chosen.category === 'POTION' && ctx.team.some((pokemon) => pokemon.current_hp > 0 && pokemon.current_hp < pokemon.max_hp))
      || (isRevive && ctx.team.some((pokemon) => pokemon.current_hp <= 0))
      || (isRareCandy && ctx.team.some((pokemon) => pokemon.level < 100))
      || (isEvolutionStone && ctx.team.length > 0)
      || isRepel || isPollutionMask || isNavDex
    );
    const eligiblePokemon = ctx.team.filter((pokemon) => bagActionMode === 'use'
      ? isRevive
        ? pokemon.current_hp <= 0
        : isRareCandy
          ? pokemon.level < 100
          : isEvolutionStone
            ? true
            : pokemon.current_hp > 0 && pokemon.current_hp < pokemon.max_hp
      : bagActionMode === 'teach' && chosenTmMove
        ? canPokemonLearnTmMove(pokemon.species.pokedex_number, pokemon.species.type_primary, pokemon.species.type_secondary, chosenTmMove)
        : !pokemon.held_item);

    if (bagActionMode === 'teach' && chosenTmMove) {
      if (bagTmReplacePokemon) {
        const replaceTarget = bagTmReplacePokemon;
        const movesState = ensurePokemonMoves(replaceTarget);
        const chooseTitle = el('span', 'bag-action-heading', `SUBSTITUIR QUAL GOLPE DE ${replaceTarget.nickname.toUpperCase()}?`);
        const targets = el('div', 'bag-target-list');
        movesState.equipped.forEach((slot, slotIdx) => {
          const moveDef = slot ? getMoveById(slot.moveId) : undefined;
          const slotBtn = button('bag-target');
          slotBtn.append(
            el('span', '', moveDef ? moveDef.name : 'Slot vazio'),
            el('small', '', moveDef ? formatPokemonTypePT(moveDef.type).toUpperCase() : ''),
          );
          slotBtn.addEventListener('click', () => {
            ctx.onClick();
            unlockTmMove(replaceTarget, chosenTmMove.id);
            assignMoveToSlot(replaceTarget, chosenTmMove.id, slotIdx as CombatSlotIndex);
            bagFeedback = `${replaceTarget.nickname} aprendeu ${chosenTmMove.name}!`;
            bagFeedbackIsError = false;
            bagTmReplacePokemon = null;
            bagActionMode = null;
            rerender();
          });
          targets.append(slotBtn);
        });
        detail.append(chooseTitle, targets);
        const cancel = button('bag-action-button is-muted', 'VOLTAR');
        cancel.addEventListener('click', () => { ctx.onClick(); bagTmReplacePokemon = null; rerender(); });
        detail.append(cancel);
      } else {
        const chooseTitle = el('span', 'bag-action-heading', 'ENSINAR PARA QUAL POKÉMON?');
        const targets = el('div', 'bag-target-list');
        for (const pokemon of eligiblePokemon) {
          const movesState = ensurePokemonMoves(pokemon);
          const alreadyKnown = movesState.equipped.some((s) => s?.moveId === chosenTmMove.id);
          const target = button('bag-target');
          if (alreadyKnown) target.disabled = true;
          const sprite = el('img');
          target.append(
            withFallback(sprite, pokemon.species.sprite_icon_url || pokemon.species.sprite_front_url),
            el('span', '', pokemon.nickname),
            el('small', '', alreadyKnown ? 'Já conhece' : `Nv. ${pokemon.level}`),
          );
          if (!alreadyKnown) {
            target.addEventListener('click', () => {
              ctx.onClick();
              const res = unlockTmMove(pokemon, chosenTmMove.id);
              if (res.autoEquippedSlot !== null) {
                bagFeedback = `${pokemon.nickname} aprendeu ${chosenTmMove.name}!`;
                bagFeedbackIsError = false;
                bagActionMode = null;
                rerender();
              } else {
                bagTmReplacePokemon = pokemon;
                rerender();
              }
            });
          }
          targets.append(target);
        }
        if (!eligiblePokemon.length) {
          targets.append(el('span', 'bag-action-empty', 'Nenhum Pokémon do time pode aprender este TM.'));
        }
        detail.append(chooseTitle, targets);
        const cancel = button('bag-action-button is-muted', 'VOLTAR');
        cancel.addEventListener('click', () => { ctx.onClick(); bagActionMode = null; bagTmReplacePokemon = null; rerender(); });
        detail.append(cancel);
      }
    } else if (bagActionMode) {
      const chooseTitle = el('span', 'bag-action-heading', bagActionMode === 'use' ? 'USAR EM QUAL POKÉMON?' : 'QUEM VAI SEGURAR?');
      const targets = el('div', 'bag-target-list');
      for (const pokemon of eligiblePokemon) {
        const target = button('bag-target');
        const sprite = el('img');
        target.append(
          withFallback(sprite, pokemon.species.sprite_icon_url || pokemon.species.sprite_front_url),
          el('span', '', pokemon.nickname),
          el('small', '', bagActionMode === 'use'
            ? isRareCandy ? `Nv. ${pokemon.level}/100` : `HP ${pokemon.current_hp}/${pokemon.max_hp}`
            : `Nv. ${pokemon.level}`),
        );
        target.addEventListener('click', () => {
          const action = bagActionMode;
          if (!action) return;
          bagActionMode = null;
          bagFeedback = '';
          bagFeedbackIsError = false;
          ctx.onClick();
          const task = action === 'use'
            ? ctx.onUseBagItem(chosen.id, pokemon.id)
            : ctx.onGiveBagItem(chosen.id, pokemon.id);
          void task.then((message) => { bagFeedback = message; bagFeedbackIsError = false; rerender(); })
            .catch(() => {
              bagFeedback = '';
              bagFeedbackIsError = false;
              bagActionMode = null;
              rerender();
            });
        });
        targets.append(target);
      }
      if (!eligiblePokemon.length) {
        targets.append(el('span', 'bag-action-empty', bagActionMode === 'use'
          ? 'Nenhum Pokémon ferido pode usar este item agora.'
          : 'Todos os Pokémon já estão segurando um item.'));
      }
      detail.append(chooseTitle, targets);
      const cancel = button('bag-action-button is-muted', 'VOLTAR');
      cancel.addEventListener('click', () => { ctx.onClick(); bagActionMode = null; rerender(); });
      detail.append(cancel);
    } else {
      const actions = el('div', 'bag-actions');
      if (isBox && chosen.quantity > 0) {
        const open = button('bag-action-button is-primary', 'ABRIR');
        open.addEventListener('click', () => {
          ctx.onClick();
          open.disabled = true;
          open.textContent = 'ABRINDO...';
          void ctx.onOpenBox(chosen.id).then((message) => {
            bagFeedback = message;
            bagFeedbackIsError = false;
            rerender();
          }).catch((error: unknown) => {
            bagFeedback = error instanceof Error ? error.message : 'Não foi possível abrir a Box.';
            bagFeedbackIsError = true;
            rerender();
          });
        });
        actions.append(open);
      } else if (canUse && isNavDex) {
        const use = button('bag-action-button is-primary', 'USAR');
        use.addEventListener('click', () => {
          ctx.onClick();
          ctx.onUseNavDex();
        });
        actions.append(use);
      } else if (canUse && (isRepel || isPollutionMask)) {
        const use = button('bag-action-button is-primary', 'USAR');
        use.addEventListener('click', () => {
          ctx.onClick();
          bagFeedback = '';
          bagFeedbackIsError = false;
          void ctx.onUseRepelItem(chosen.id).then((message) => {
            bagFeedback = message;
            bagFeedbackIsError = false;
            rerender();
          }).catch((error: unknown) => {
            bagFeedback = error instanceof Error ? error.message : 'Não foi possível usar este repelente.';
            bagFeedbackIsError = true;
            rerender();
          });
        });
        actions.append(use);
      } else if (canUse) {
        const use = button('bag-action-button is-primary', 'USAR');
        use.addEventListener('click', () => { ctx.onClick(); bagFeedback = ''; bagFeedbackIsError = false; bagActionMode = 'use'; rerender(); });
        actions.append(use);
      }
      if (pocket.id !== 'tmhm' && chosen.category !== 'POKEBALL' && !isRepel && !isPollutionMask
        && !isNavDex && !isTmCase && !isRevive && !isBox && !isRareCandy && !isEvolutionStone && !isNugget && chosen.quantity > 0) {
        const give = button('bag-action-button', 'DAR');
        give.addEventListener('click', () => { ctx.onClick(); bagFeedback = ''; bagFeedbackIsError = false; bagActionMode = 'give'; rerender(); });
        actions.append(give);
      }
      if (chosenTmMove && chosen.quantity > 0) {
        const teach = button('bag-action-button is-primary', 'ENSINAR');
        teach.addEventListener('click', () => { ctx.onClick(); bagFeedback = ''; bagFeedbackIsError = false; bagTmReplacePokemon = null; bagActionMode = 'teach'; rerender(); });
        actions.append(teach);
      }
      const trash = button('bag-action-button is-danger', 'LIXO');
      trash.addEventListener('click', () => {
        ctx.onClick();
        bagDiscardItem = { id: chosen.id, name: chosen.name, quantity: chosen.quantity };
        bagDiscardQuantity = 1;
        bagDiscardBusy = false;
        bagFeedback = '';
        bagFeedbackIsError = false;
        rerender();
      });
      if (!isTmCase) actions.append(trash);
      detail.append(actions);
    }
  } else detail.append(el('p', '', 'Selecione um bolso para ver seus itens.'));
  root.append(top, grid, detail);
  const discardModal = buildBagDiscardModal(ctx);
  if (discardModal) {
    root.append(discardModal);
    discardModal.querySelector<HTMLInputElement>('.bag-discard-quantity')?.focus();
  }
}

/* ----------------------------------------------------------------- POKÉDEX */
function buildDex(root: HTMLElement, ctx: InventoryViewContext) {
  const total = Math.max(1, ctx.dexIds.length);
  const seen = ctx.dexIds.filter((id) => ctx.discovered.has(id)).length;
  dexSelectedId = ctx.dexIds.includes(dexSelectedId ?? -1)
    ? dexSelectedId
    : ctx.dexIds.find((id) => ctx.discovered.has(id)) ?? ctx.dexIds[0] ?? null;

  const device = el('section', 'dex-device');
  const head = el('header', 'dex-device-top');
  const lights = el('div', 'dex-device-lights');
  lights.append(el('i', 'is-blue'), el('i', 'is-red'), el('i', 'is-green'));
  head.append(lights, el('strong', 'dex-device-title', ctx.dexPresentation?.title ?? 'POKÉDEX'));

  const progress = el('div', 'dex-device-progress');
  const progressLabel = el('span', '', ctx.dexPresentation?.progressLabel ?? `HOENN · ${seen} / ${total} REGISTRADOS`);
  const track = el('div', 'dex-track');
  const fill = el('span');
  fill.style.width = `${Math.round((seen / total) * 100)}%`;
  track.append(fill);
  progress.append(progressLabel, track);
  head.append(progress);

  const body = el('div', 'dex-device-body');
  const catalog = el('section', 'dex-catalog-screen');
  const catalogHead = el('header', 'dex-catalog-head');
  catalogHead.append(el('strong', '', ctx.dexPresentation?.catalogTitle ?? 'CATÁLOGO DE HOENN'), el('span', '', `${ctx.dexIds.length} ESPÉCIES`));
  catalog.append(catalogHead);

  const grid = el('div', 'dex-grid');
  for (const id of ctx.dexIds) {
    const known = ctx.discovered.has(id);
    const card = button(`dex-card${known ? '' : ' is-unknown'}${id === dexSelectedId ? ' is-selected' : ''}`);
    card.setAttribute('aria-pressed', String(id === dexSelectedId));
    card.setAttribute('aria-label', known ? `Nº ${pad(id)} ${ctx.speciesName(id)}` : `Nº ${pad(id)} desconhecido`);
    const art = el('div', 'dex-art');
    art.append(withFallback(el('img'), ctx.dexSprite(id), ctx.dexSpriteFallback(id)));
    card.append(art, el('b', '', `#${pad(id)}`), el('span', '', known ? ctx.speciesName(id) : '? ? ?'));
    card.addEventListener('click', () => { ctx.onClick(); dexSelectedId = id; rerender(); });
    grid.append(card);
  }
  catalog.append(grid);

  const hinge = el('div', 'dex-device-hinge');
  const entry = el('aside', `dex-entry-screen${dexSelectedId !== null && !ctx.discovered.has(dexSelectedId) ? ' is-unknown' : ''}`);
  const entryHead = el('header', 'dex-entry-head');
  entryHead.append(el('span', '', 'FICHA DO POKÉMON'), el('b', '', '● ● ●'));
  const selectedId = dexSelectedId;
  if (selectedId !== null) {
    const known = ctx.discovered.has(selectedId);
    const art = el('div', 'dex-entry-art');
    art.append(withFallback(el('img'), ctx.dexSprite(selectedId), ctx.dexSpriteFallback(selectedId)));
    const entryInfo = el('div', 'dex-entry-info');
    entryInfo.append(
      el('span', 'dex-entry-number', `Nº ${pad(selectedId)}`),
      el('strong', 'dex-entry-name', known ? ctx.speciesName(selectedId) : '? ? ?'),
      el('span', `dex-entry-status${known ? ' is-known' : ''}`, known ? (ctx.dexPresentation?.entryStatus ?? 'REGISTRADO') : 'NÃO DESCOBERTO'),
    );
    const description = el('p', 'dex-entry-description', known
      ? (ctx.dexPresentation?.entryDescription?.(selectedId, ctx.speciesName(selectedId)) ?? 'Dados registrados na Pokédex da região de Hoenn.')
      : 'Encontre este Pokémon durante a aventura para revelar sua ficha.');
    const bar = el('div', 'dex-entry-meter');
    bar.append(el('span'));
    entry.append(entryHead, art, entryInfo, description, bar);
  } else {
    entry.append(entryHead, el('p', 'dex-entry-description', 'Nenhum registro disponível.'));
  }

  body.append(catalog, hinge, entry);
  const footer = el('footer', 'dex-device-footer');
  footer.append(
    el('span', '', ctx.dexPresentation?.footerPrompt ?? 'SELECIONE UM REGISTRO PARA CONSULTAR'),
    el('span', '', ctx.dexPresentation?.footerCount ?? `${ctx.discovered.size} POKÉMON ENCONTRADOS`),
  );
  device.append(head, body, footer);
  root.append(device);
}

/* ---------------------------------------------------------------- TM CASE */
function buildTmCase(root: HTMLElement, ctx: InventoryViewContext) {
  root.append(title('TM / HM CASE'));
  if (!ctx.tmItems.length) {
    root.append(empty(itemSpriteImage(ctx, 'TM01', 'HM01', 'empty-item-sprite'), 'Nenhum disco por aqui', 'TMs e HMs que você encontrar ou comprar ficarão guardados neste estojo.'));
    return;
  }
  for (const kind of ['TM', 'HM'] as const) {
    const items = ctx.tmItems.filter((entry) => entry.kind === kind);
    if (!items.length) continue;
    const section = el('section', 'tm-section');
    section.append(el('h4', '', kind === 'TM' ? 'MÁQUINAS TÉCNICAS (TM)' : 'MÁQUINAS OCULTAS (HM)'));
    for (const { item } of items) {
      const row = el('div', `tm-row is-${kind.toLowerCase()}`);
      const move = findMoveByTmName(item.name);
      const palette = move ? getTypePalette(move.type) : { bg: '#334155', accent: '#94a3b8' };
      row.style.borderColor = palette.accent;
      row.style.borderLeftColor = palette.accent;
      row.style.background = `linear-gradient(105deg, ${palette.bg}aa, #141a26 62%)`;
      const text = el('div', 'tm-text');
      text.append(el('strong', '', item.name), el('span', '', item.description || 'Ensina um golpe a um Pokémon compatível.'));
      const art = el('span', 'tm-item-art');
      art.style.background = `radial-gradient(circle, ${palette.accent}dd 0%, ${palette.bg} 72%)`;
      art.style.borderColor = palette.accent;
      art.append(itemSpriteImage(ctx, item.name, `${kind}01`, 'tm-item-sprite'));
      row.append(art, text, el('em', '', `×${item.quantity}`));
      section.append(row);
    }
    root.append(section);
  }
}

/* ------------------------------------------------------------------- MAPA */
function buildMap(root: HTMLElement, ctx: InventoryViewContext) {
  root.append(title('MAPA DE HOENN'));
  const mapBoard = el('section', 'map-board');
  mapBoard.setAttribute('aria-label', 'Mapa esquemático de Hoenn');
  const compass = el('div', 'compass');
  const cell = (cls: string, arrow: string, label: string | undefined, side: string) => {
    const node = el('div', `compass-cell ${cls}${label ? '' : ' is-closed'}`);
    node.append(el('span', 'compass-arrow', arrow), el('small', '', side), el('strong', '', label ?? 'Sem passagem'));
    return node;
  };
  const centre = el('div', 'compass-cell is-here');
  centre.append(el('span', 'compass-pin', '⌖'), el('small', '', 'VOCÊ ESTÁ AQUI'), el('strong', '', ctx.location));
  compass.append(
    cell('is-n', '↑', ctx.exits.north, 'NORTE'),
    cell('is-w', '←', ctx.exits.west, 'OESTE'),
    centre,
    cell('is-e', '→', ctx.exits.east, 'LESTE'),
    cell('is-s', '↓', ctx.exits.south, 'SUL'),
  );
  const visited = el('section', 'visited');
  visited.append(el('h4', '', `LOCAIS VISITADOS NESTA SESSÃO · ${ctx.visited.length}`));
  const chips = el('div', 'chip-row');
  ctx.visited.forEach((name) => chips.append(el('span', `chip${name === ctx.location ? ' is-here' : ''}`, name)));
  visited.append(chips);
  mapBoard.append(compass, visited);
  root.append(mapBoard);
}

/* ---------------------------------------------------------- CONFIGURAÇÕES */
function buildSettings(root: HTMLElement, ctx: InventoryViewContext) {
  const device = el('section', 'set-pokedex');
  device.setAttribute('aria-label', 'Configurações da Pokédex');

  const hardware = el('aside', 'set-pokedex-hardware');
  hardware.setAttribute('aria-hidden', 'true');
  const optics = el('div', 'set-optics');
  const lens = el('span', 'set-lens');
  lens.append(el('i'));
  const leds = el('span', 'set-leds');
  leds.append(el('b', 'is-red'), el('b', 'is-yellow'), el('b', 'is-green'));
  optics.append(lens, leds);
  const brand = el('div', 'set-brand');
  brand.append(el('strong', '', 'POKÉDEX'), el('span', '', 'POKEADVENTURE'));
  const dpad = el('span', 'set-dpad');
  const speaker = el('span', 'set-speaker');
  for (let i = 0; i < 4; i++) speaker.append(el('i'));
  hardware.append(optics, brand, dpad, speaker);

  const shell = el('div', 'set-pokedex-shell');
  const screenFrame = el('div', 'set-screen-frame');
  const screen = el('div', 'set-screen');
  const screenHeader = el('header', 'set-screen-header');
  const heading = el('div', 'set-screen-heading');
  heading.append(
    el('span', 'set-kicker', 'SISTEMA · POKÉDEX'),
    el('h2', '', 'Configurações'),
    el('p', '', 'Ajuste sua experiência durante a aventura.'),
  );
  screenHeader.append(heading, el('span', 'set-screen-index', 'MENU 01'));

  const rows = el('div', 'set-rows');
  const toggle = (label: string, hint: string, on: boolean, action: () => void) => {
    const row = el('div', 'set-row');
    const text = el('div', 'set-text');
    text.append(el('strong', '', label), el('span', '', hint));
    const sw = button(`switch${on ? ' is-on' : ''}`);
    sw.setAttribute('role', 'switch');
    sw.setAttribute('aria-checked', String(on));
    sw.setAttribute('aria-label', label);
    sw.append(el('i'), el('span', '', on ? 'LIGADO' : 'DESLIGADO'));
    sw.addEventListener('click', () => { ctx.onClick(); action(); });
    row.append(text, sw);
    return row;
  };
  rows.append(
    toggle('Silenciar jogo', 'Desativa toda a música e os efeitos sonoros.', ctx.musicMuted, ctx.onToggleMusic),
    toggle('Tela cheia', 'Ocupa toda a tela para jogar sem distrações.', ctx.fullscreen, ctx.onToggleFullscreen),
  );
  const keys = el('section', 'set-keys');
  keys.append(el('h3', '', 'ATALHOS DO TREINADOR'));
  const list: Array<[string, string]> = [
    ['WASD / Setas', 'Mover no mapa'], ['Shift', 'Alternar corrida'], ['Espaço', 'Interagir'],
    ['1', 'Card'], ['2', 'Time'], ['3', 'Mochila'], ['4', 'Pokédex'], ['5', 'Mapa'],
    ['6', 'Configurações'], ['7', 'Grupos'], ['8', 'Loja'], ['9', 'Casas'], ['0', 'PvP Arena'],
    ['F', 'Ativar ou sair da tela cheia'], ['Esc', 'Abrir menu / voltar'], ['F2', 'Recolher ou expandir os atalhos'],
  ];
  for (const [key, action] of list) {
    const row = el('div', 'set-key');
    row.append(el('kbd', '', key), el('span', '', action));
    keys.append(row);
  }
  const footer = el('footer', 'set-screen-footer');
  footer.append(el('span', '', 'POKEADVENTURE'), el('span', '', 'SISTEMA PRONTO'));
  screen.append(screenHeader, rows, keys, footer);
  screenFrame.append(screen);
  shell.append(screenFrame);
  device.append(hardware, shell);
  root.append(device);
}
