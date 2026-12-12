import type { InventoryItem, PlayerPokemon } from './battle/types';
import { formatPokemonTypePT, getTypePalette } from './battle/typeEffectiveness';

export type InventoryTabId = 'profile' | 'team' | 'bag' | 'dex' | 'tmhm' | 'map' | 'settings';
export type BagPocketView = { id: string; name: string; icon: 'ball' | 'med' | 'bag'; items: InventoryItem[] };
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
  badges: string[];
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
const DEFAULT_POCKET_SPRITE = { ball: 'Pokébola', med: 'Poção', bag: 'itemfinder' } as const;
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
const typeBadges = (pokemon: PlayerPokemon) => {
  const wrap = el('div', 'type-badges');
  for (const raw of [pokemon.species.type_primary, pokemon.species.type_secondary]) {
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
let current: { content: HTMLElement; tab: InventoryTabId; ctx: InventoryViewContext } | undefined;
const rerender = () => { if (current) renderInventoryScreen(current.content, current.tab, current.ctx); };

export function renderInventoryScreen(content: HTMLElement, tab: InventoryTabId, ctx: InventoryViewContext) {
  const sameTab = current?.tab === tab && current.content === content;
  const scrollTop = sameTab ? content.scrollTop : 0;
  if (!sameTab) { bagItemIndex = 0; }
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
  head.append(el('span', 'tcard-title', 'CARTÃO DE TREINADOR'), el('span', 'tcard-id', `Nº ${ctx.trainerId}`));

  const identity = el('div', 'tcard-identity');
  const avatar = el('img', 'tcard-avatar');
  avatar.alt = '';
  avatar.src = ctx.avatarUrl;
  const names = el('div', 'tcard-names');
  names.append(el('strong', '', ctx.trainerName), el('span', '', `${ctx.characterName} · ${ctx.characterTagline}`));
  identity.append(avatar, names);

  const body = el('div', 'tcard-body');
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
  body.append(party, figure);

  const badges = el('footer', 'tcard-badges');
  badges.append(el('span', 'tcard-badges-label', 'INSÍGNIAS'));
  const row = el('div', 'badge-row');
  ctx.badges.forEach((name) => {
    const badge = el('span', 'badge-gem is-locked');
    badge.title = `${name} · bloqueada`;
    row.append(badge);
  });
  badges.append(row);

  card.append(head, identity, body, badges);

  const stats = el('div', 'stat-tiles');
  const tile = (label: string, value: string) => {
    const node = el('div', 'stat-tile');
    node.append(el('span', '', label), el('strong', '', value));
    return node;
  };
  stats.append(
    tile('DINHEIRO', `₽ ${money(ctx.money)}`),
    tile('POKÉDEX', `${ctx.discovered.size} registros`),
    tile('TIME', `${ctx.team.length} / 6`),
    tile('LOCAL', ctx.location),
  );
  root.append(card, stats);
}

/* -------------------------------------------------------------------- TIME */
function buildTeam(root: HTMLElement, ctx: InventoryViewContext) {
  const top = el('div', 'pty-top');
  top.append(title(`SEU TIME · ${ctx.team.length} / 6`));
  const sub = el('div', 'pty-subtabs');
  const summary = button('is-active', 'RESUMO');
  const moves = button('', 'MOVES');
  moves.addEventListener('click', () => { ctx.onClick(); ctx.onOpenMoves(); });
  sub.append(summary, moves);
  top.append(sub);
  root.append(top);

  if (!ctx.team.length) {
    root.append(empty(icon(BALL, 'svg-icon big'), 'Seu time ainda está vazio', 'Escolha seu Pokémon inicial no laboratório do Carlos Henrique, em Littleroot.'));
    return;
  }

  const selected = ctx.team.find((p) => p.id === ctx.selectedTeamId) ?? ctx.team.find((p) => p.is_active) ?? ctx.team[0];
  const grid = el('div', 'pty-grid');

  /* cartão grande do Pokémon selecionado */
  const main = el('article', 'pty-main');
  const head = el('header', 'pty-main-head');
  head.append(el('strong', '', selected.nickname), el('span', '', `Nv. ${selected.level}`));
  const stage = el('div', 'pty-stage');
  stage.append(el('span', 'pty-ground'));
  const sprite = el('img');
  stage.append(withFallback(sprite, ctx.largeSprite(selected), selected.species.sprite_front_url));
  const { current: hp, max } = hpInfo(selected);
  const hpRow = el('div', 'pty-hp');
  hpRow.append(el('span', '', 'HP'), hpBar(selected), el('strong', '', `${hp} / ${max}`));
  const stats = el('div', 'pty-stats');
  const statList: Array<[string, number]> = [
    ['ATQ', selected.attack], ['DEF', selected.defense],
    ['ATQ ESP', selected.sp_attack ?? selected.attack], ['DEF ESP', selected.sp_defense ?? selected.defense],
    ['VEL', selected.speed],
  ];
  for (const [label, value] of statList) {
    const chip = el('div', 'pty-stat');
    chip.append(el('span', '', label), el('strong', '', String(value)));
    stats.append(chip);
  }
  const state = el('div', 'pty-status');
  state.append(el('span', `pill${hp <= 0 ? ' is-bad' : ''}`, hp <= 0 ? 'DERROTADO' : selected.is_active ? 'EM USO' : 'NO TIME'));
  const condition = selected.status_condition?.trim();
  if (condition) state.append(el('span', 'pill is-bad', condition.toUpperCase().replace(/[_-]+/g, ' ')));
  const manage = button('pty-manage', 'GERENCIAR MOVES →');
  manage.addEventListener('click', () => { ctx.onClick(); ctx.onOpenMoves(); });
  main.append(head, typeBadges(selected), stage, hpRow, stats, state, manage);

  /* lista dos 6 slots (estilo tela de time do GBA) */
  const list = el('div', 'pty-list');
  for (let i = 0; i < 6; i++) {
    const pokemon = ctx.team[i];
    if (!pokemon) {
      const slot = el('div', 'pty-row is-empty');
      slot.append(icon(BALL, 'svg-icon ghost'), el('span', '', `SLOT ${i + 1} · VAZIO`));
      list.append(slot);
      continue;
    }
    const row = button(`pty-row${pokemon.id === selected.id ? ' is-selected' : ''}`);
    const image = el('img');
    const info = el('div', 'pty-row-info');
    const line = el('div', 'pty-row-line');
    line.append(el('strong', '', pokemon.nickname), el('span', '', `Nv. ${pokemon.level}`));
    const hpLine = el('div', 'pty-row-hp');
    const h = hpInfo(pokemon);
    hpLine.append(el('span', '', 'HP'), hpBar(pokemon), el('em', '', `${h.current}/${h.max}`));
    info.append(line, hpLine);
    row.append(withFallback(image, pokemon.species.sprite_icon_url || pokemon.species.sprite_front_url), info);
    row.addEventListener('click', () => { ctx.onClick(); ctx.onSelectTeam(pokemon.id); });
    list.append(row);
  }
  grid.append(main, list);
  root.append(grid, el('div', 'pty-msg', 'Escolha um POKÉMON.'));
}

/* ----------------------------------------------------------------- MOCHILA */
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
    const spriteName = entry.items[0]?.name ?? DEFAULT_POCKET_SPRITE[entry.icon];
    tab.append(itemSpriteImage(ctx, spriteName, DEFAULT_POCKET_SPRITE[entry.icon], 'pocket-item-sprite'), el('span', '', entry.name), el('em', '', String(entry.items.length)));
    tab.addEventListener('click', () => { ctx.onClick(); bagPocketIndex = index; bagItemIndex = 0; rerender(); });
    tabs.append(tab);
  });
  top.append(wallet, tabs);

  const grid = el('div', 'bag-grid');
  if (!pocket.items.length) {
    const fallbackName = DEFAULT_POCKET_SPRITE[pocket.icon];
    grid.append(empty(itemSpriteImage(ctx, fallbackName, undefined, 'empty-item-sprite'), 'Bolso vazio', `Você ainda não tem itens em ${pocket.name}.`));
  }
  pocket.items.forEach((item, index) => {
    const cell = button(`bag-item${index === bagItemIndex ? ' is-selected' : ''}`);
    const art = el('span', 'item-art');
    art.append(itemSpriteImage(ctx, item.name, DEFAULT_POCKET_SPRITE[pocket.icon]));
    cell.append(art, el('strong', '', item.name), el('span', 'bag-qty', `×${item.quantity}`));
    cell.addEventListener('click', () => { ctx.onClick(); bagItemIndex = index; rerender(); });
    grid.append(cell);
  });

  const detail = el('div', 'bag-detail');
  const chosen = pocket.items[bagItemIndex];
  if (chosen) {
    detail.append(
      el('strong', '', chosen.name),
      el('p', '', chosen.description || (chosen.effect_value ? `Efeito: ${chosen.effect_value}` : 'Guardado na mochila.')),
    );
  } else detail.append(el('p', '', 'Selecione um bolso para ver seus itens.'));

  root.append(top, grid, detail);
}

/* ----------------------------------------------------------------- POKÉDEX */
function buildDex(root: HTMLElement, ctx: InventoryViewContext) {
  const total = Math.max(1, ctx.dexIds.length);
  const seen = ctx.dexIds.filter((id) => ctx.discovered.has(id)).length;
  const head = el('header', 'dex-head');
  const counter = el('div', 'dex-counter');
  counter.append(el('strong', '', String(ctx.discovered.size)), el('span', '', 'REGISTRADOS'));
  const progress = el('div', 'dex-progress');
  const track = el('div', 'dex-track');
  const fill = el('span');
  fill.style.width = `${Math.round((seen / total) * 100)}%`;
  track.append(fill);
  progress.append(el('span', '', `POKÉDEX DE HOENN · ${seen} / ${total}`), track);
  head.append(counter, progress);

  const grid = el('div', 'dex-grid');
  for (const id of ctx.dexIds) {
    const known = ctx.discovered.has(id);
    const card = el('div', `dex-card${known ? '' : ' is-unknown'}`);
    const art = el('div', 'dex-art');
    art.append(withFallback(el('img'), ctx.dexSprite(id), ctx.dexSpriteFallback(id)));
    card.append(art, el('b', '', `#${pad(id)}`), el('span', '', known ? ctx.speciesName(id) : '? ? ?'));
    grid.append(card);
  }
  root.append(head, grid);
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
      const text = el('div', 'tm-text');
      text.append(el('strong', '', item.name), el('span', '', item.description || 'Ensina um golpe a um Pokémon compatível.'));
      row.append(itemSpriteImage(ctx, item.name, `${kind}01`, 'tm-item-sprite'), text, el('em', '', `×${item.quantity}`));
      section.append(row);
    }
    root.append(section);
  }
}

/* ------------------------------------------------------------------- MAPA */
function buildMap(root: HTMLElement, ctx: InventoryViewContext) {
  root.append(title('MAPA DE HOENN'));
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
  root.append(compass, visited);
}

/* ---------------------------------------------------------- CONFIGURAÇÕES */
function buildSettings(root: HTMLElement, ctx: InventoryViewContext) {
  root.append(title('CONFIGURAÇÕES'));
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
    toggle('Música de fundo', 'Trilha tocando em volume baixo durante a aventura.', !ctx.musicMuted, ctx.onToggleMusic),
    toggle('Tela cheia', 'Ocupa toda a tela para jogar sem distrações.', ctx.fullscreen, ctx.onToggleFullscreen),
  );
  const keys = el('section', 'set-keys');
  keys.append(el('h4', '', 'ATALHOS'));
  const list: Array<[string, string]> = [
    ['WASD / Setas', 'Mover'], ['Shift', 'Ligar/desligar corrida'], ['Espaço', 'Interagir'],
    ['Tab', 'Abrir/fechar mochila'], ['Q / E', 'Trocar de aba'], ['Esc', 'Voltar ao menu'],
  ];
  for (const [key, action] of list) {
    const row = el('div', 'set-key');
    row.append(el('kbd', '', key), el('span', '', action));
    keys.append(row);
  }
  root.append(rows, keys);
}
