import {
  BattleStateDTO,
  EvolutionConfirmResponse,
  InventoryItem,
  PendingEvolution,
  PlayerPokemon,
  StartBattleParams,
} from './types';

const CONFIGURED_BASE = (import.meta.env.VITE_API_URL || '/api').replace(/\/$/, '');
const DIRECT_BACKEND_FALLBACK = 'http://localhost:3002';
const AUTH_TOKEN_KEY = 'pokeadventure:session-token';
const REQUEST_TIMEOUT_MS = 20_000;

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly endpoint: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export type AccountProfile = {
  trainerId: number;
  email: string;
  trainer: { name: string; character: string; gender: 'M' | 'F' } | null;
  profileImage: string | null;
  money: number;
  discoveredPokemon: number[];
  worldState: { location: string; x: number; y: number } | null;
};

export type BankRecipient = { trainerId: number; trainerName: string };

export type OnlineTrainer = {
  trainerId: number;
  trainerName: string;
  character: string;
  location: string;
  x: number;
  y: number;
  direction: 'down' | 'up' | 'left' | 'right';
};

export type PokegramGroup = {
  id: number;
  name: string;
  ownerTrainerId: number;
  role: 'OWNER' | 'MEMBER';
  memberCount: number;
};

export type PokegramMember = { trainerId: number; trainerName: string; role: 'OWNER' | 'MEMBER' };

export type PokegramInvite = {
  id: number;
  groupId: number;
  groupName: string;
  inviterTrainerId: number;
  inviterName: string;
  createdAt: string;
};

export type PokegramChallenge = {
  id: number;
  groupId: number;
  groupName: string;
  challengerTrainerId: number;
  challengerName: string;
  challengedTrainerId: number;
  challengedName: string;
  status: 'PENDING' | 'ACCEPTED' | 'DECLINED';
  createdAt: string;
};

export type PokegramMessage = {
  id: number;
  channelType: 'GLOBAL' | 'GROUP' | 'LOCAL';
  groupId: number | null;
  senderTrainerId: number;
  senderName: string;
  message: string;
  createdAt: string;
};

export type PookpeKind = 'ITEM' | 'TM' | 'HM' | 'POKEMON';
export type HouseInteriorStyle = 'classic' | 'modern' | 'garden';
export type House = {
  propertyId: string;
  ownerTrainerId: number;
  ownerName: string;
  title: string;
  location: string;
  purchasePrice: number;
  interiorStyle: HouseInteriorStyle;
  listingPrice: number | null;
};
export type HouseFurniture = { id: string; property_id: string; item_key: string; grid_x: number | null; grid_y: number | null; breeding_started_at_ms?: number | string | null; breeding_completes_at_ms?: number | string | null };
export type HouseBreedingStatus = { active: boolean; progress: number; spriteIndex: number; ready: boolean; remainingMs: number; parentIds: number[] | null; offspringSpeciesId: number | null; startedAtMs: number | null; completesAtMs: number | null };
export type HouseFurnitureCatalogItem = { key: string; name: string; price: number; description: string; future?: boolean };
export type HouseChestItem = { id: number; furniture_id: string; name: string; category: 'POTION' | 'POKEBALL' | 'STATUS'; effect_value: number; quantity: number; description: string | null };
export type HouseChestContents = { items: HouseChestItem[]; inventory: InventoryItem[]; capacity: number };
export type HouseVisitor = { guest_trainer_id: number; trainer_name: string };
export type HouseListing = {
  id: number;
  propertyId: string;
  sellerTrainerId: number;
  sellerName: string;
  title: string;
  location: string;
  interiorStyle: HouseInteriorStyle;
  price: number;
  createdAt: string;
};

export type PookpeListing = {
  id: number;
  sellerTrainerId: number;
  sellerName: string;
  kind: PookpeKind;
  item: { name: string; category: string | null; effectValue: number | null; description: string | null; quantity: number } | null;
  pokemon: { id: number; name: string; level: number; gender: string | null; hp: number; maxHp: number; sprite: string | null; pokedexNumber: number | null } | null;
  price: number;
  createdAt: string;
};

export interface CaptureAttemptResult {
  success: boolean;
  fled: boolean;
  pokemon?: PlayerPokemon;
}

export interface ShopProduct {
  key: string;
  name: string;
  category: InventoryItem['category'];
  effectValue: number;
  price: number;
  description: string;
}

export interface ShopPurchaseResult {
  item: InventoryItem;
  money: number;
  total: number;
  product: ShopProduct;
  message: string;
}

export interface PokemonStorageState {
  team: PlayerPokemon[];
  stored: PlayerPokemon[];
}

export function getAuthToken(): string | null {
  try { return localStorage.getItem(AUTH_TOKEN_KEY); } catch { return null; }
}

function saveAuthToken(token: string | null) {
  try {
    if (token) localStorage.setItem(AUTH_TOKEN_KEY, token);
    else localStorage.removeItem(AUTH_TOKEN_KEY);
  } catch { /* A sessão continua válida na memória do servidor durante esta página. */ }
}

async function parseErrorDetail(res: Response): Promise<{ isJson: boolean; message: string | null }> {
  const contentType = res.headers.get('content-type') || '';
  const body = await res.text().catch(() => '');

  if (contentType.includes('application/json')) {
    let data: { error?: string; message?: string } = {};
    try {
      const parsed: unknown = JSON.parse(body);
      if (typeof parsed === 'object' && parsed !== null) {
        data = parsed as { error?: string; message?: string };
      }
    } catch { /* Resposta JSON inválida. */ }
    return { isJson: true, message: data.error || data.message || null };
  }

  // Erros do proxy do Vite chegam como texto, sem o JSON do backend. Exiba o
  // detalhe para diferenciar backend desligado de uma falha real na API.
  const detail = body
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!detail || contentType.includes('text/html')) {
    return {
      isJson: false,
      message: 'O servidor retornou uma página de erro em vez da resposta da API. Confira se o backend está ativo.',
    };
  }

  return { isJson: false, message: detail.slice(0, 300) };
}

async function doFetch(url: string, options?: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const externalSignal = options?.signal;
  const abortFromCaller = () => controller.abort();
  if (externalSignal?.aborted) controller.abort();
  externalSignal?.addEventListener('abort', abortFromCaller, { once: true });
  try {
    return await fetch(url, {
      ...options,
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(getAuthToken() ? { Authorization: `Bearer ${getAuthToken()}` } : {}),
        ...(options?.headers || {}),
      },
    });
  } catch {
    if (controller.signal.aborted && !externalSignal?.aborted) {
      throw new Error('A solicitação demorou mais de 20 segundos. Tente novamente.');
    }
    throw new Error(
      `Não foi possível conectar ao servidor (${url}). Confira se o backend está ativo e tente novamente.`
    );
  } finally {
    window.clearTimeout(timeoutId);
    externalSignal?.removeEventListener('abort', abortFromCaller);
  }
}

function fallbackErrorMessage(status: number): string {
  if (status === 400) return 'Confira os dados enviados e tente novamente.';
  if (status === 401) return 'Sua sessão expirou ou os dados de acesso estão incorretos.';
  if (status === 403) return 'Você não tem permissão para essa ação.';
  if (status === 404) return 'O recurso solicitado não foi encontrado.';
  if (status === 409) return 'Os dados mudaram. Atualize a tela e tente novamente.';
  if (status === 429) return 'Muitas tentativas em pouco tempo. Aguarde e tente novamente.';
  if (status >= 500) return 'O servidor encontrou um problema. Tente novamente em instantes.';
  return 'Não foi possível concluir a solicitação.';
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const primaryUrl = `${CONFIGURED_BASE}${path}`;
  let res = await doFetch(primaryUrl, options);
  let activeUrl = primaryUrl;

  // Se o proxy "/api" do Vite ainda não foi carregado (404 sem JSON), tenta conexão direta na porta 3001
  if (!res.ok && res.status === 404 && CONFIGURED_BASE === '/api') {
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      activeUrl = `${DIRECT_BACKEND_FALLBACK}${path}`;
      res = await doFetch(activeUrl, options);
    }
  }

  if (!res.ok) {
    const { message } = await parseErrorDetail(res);
    const explanation = message || fallbackErrorMessage(res.status);
    throw new ApiError(explanation, res.status, path);
  }

  return (await res.json()) as T;
}

export const battleApi = {
  receivePollutionMask(): Promise<InventoryItem> {
    return request<InventoryItem>('/inventory/karl-mask', { method: 'POST' });
  },
  receiveNavDex(): Promise<InventoryItem> {
    return request<InventoryItem>('/inventory/clara-nav-dex', { method: 'POST' });
  },
  receiveExpShare(): Promise<InventoryItem> {
    return request<InventoryItem>('/inventory/carlos-exp-share', { method: 'POST' });
  },
  receiveTmCase(): Promise<{ item: InventoryItem; alreadyOwned: boolean }> {
    return request<{ item: InventoryItem; alreadyOwned: boolean }>('/inventory/slateport-tm-case', { method: 'POST' });
  },
  receiveSlateportCityPass(): Promise<{ item: InventoryItem; alreadyOwned: boolean }> {
    return request<{ item: InventoryItem; alreadyOwned: boolean }>('/inventory/slateport-city-pass', { method: 'POST' });
  },
  getInventory(): Promise<InventoryItem[]> {
    return request<InventoryItem[]>('/inventory');
  },

  getShopCatalog(store: 'pokemart' | 'boxstore' | 'tmshop' = 'pokemart'): Promise<{ products: ShopProduct[] }> {
    const query = store === 'pokemart' ? '' : `?store=${store}`;
    return request<{ products: ShopProduct[] }>(`/inventory/shop${query}`);
  },

  purchaseShopItem(productKey: string, quantity: number): Promise<ShopPurchaseResult> {
    return request<ShopPurchaseResult>('/inventory/shop/purchase', {
      method: 'POST',
      body: JSON.stringify({ productKey, quantity }),
    });
  },

  useInventoryItem(itemId: number, pokemonId?: number): Promise<{ message: string; repelSteps?: number }> {
    return request(`/inventory/${itemId}/use`, {
      method: 'POST',
      body: JSON.stringify(pokemonId ? { pokemonId } : {}),
    });
  },

  openInventoryBox(itemId: number): Promise<{ message: string; money?: number }> {
    return request(`/inventory/${itemId}/open-box`, { method: 'POST' });
  },

  sellNuggets(itemId: number): Promise<{ message: string; money: number }> {
    return request(`/inventory/${itemId}/sell-nuggets`, { method: 'POST' });
  },

  applyDewfordPollutionDamage(): Promise<{ protected: boolean; damaged?: Array<{ id: number; current_hp: number }> }> {
    return request('/team/dewford-pollution', { method: 'POST' });
  },

  giveInventoryItem(itemId: number, pokemonId: number): Promise<{ message: string }> {
    return request(`/inventory/${itemId}/give`, {
      method: 'POST',
      body: JSON.stringify({ pokemonId }),
    });
  },

  takePokemonHeldItem(pokemonId: number): Promise<{ message: string }> {
    return request('/team/held-item/take', {
      method: 'POST',
      body: JSON.stringify({ pokemonId }),
    });
  },

  trashInventoryItem(itemId: number, quantity: number): Promise<{ message: string }> {
    return request(`/inventory/${itemId}`, {
      method: 'DELETE',
      body: JSON.stringify({ quantity }),
    });
  },

  getTeam(): Promise<PlayerPokemon[]> {
    return request<PlayerPokemon[]>('/team');
  },

  getPokemonStorage(): Promise<PokemonStorageState> {
    return request<PokemonStorageState>('/boxes');
  },

  openPokemonStorageAtCenter(): Promise<PokemonStorageState & { money: number }> {
    return request<PokemonStorageState & { money: number }>('/boxes/center-access', {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },

  storePokemon(pokemonId: number): Promise<PokemonStorageState> {
    return request<PokemonStorageState>('/boxes/store', {
      method: 'POST',
      body: JSON.stringify({ pokemonId }),
    });
  },

  retrievePokemon(pokemonId: number): Promise<PokemonStorageState> {
    return request<PokemonStorageState>('/boxes/retrieve', {
      method: 'POST',
      body: JSON.stringify({ pokemonId }),
    });
  },

  setActivePokemon(pokemonId: number): Promise<PlayerPokemon[]> {
    return request<PlayerPokemon[]>('/team/active', {
      method: 'POST',
      body: JSON.stringify({ pokemonId }),
    });
  },

  reorderTeam(pokemonIds: number[]): Promise<PlayerPokemon[]> {
    return request<PlayerPokemon[]>('/team/reorder', {
      method: 'POST',
      body: JSON.stringify({ pokemonIds }),
    });
  },

  getStarterStatus(): Promise<{
    hasChosenStarter: boolean;
    starterPokedexNumber: number | null;
    starterPokemon: PlayerPokemon | null;
  }> {
    return request('/starter/status');
  },

  chooseStarter(
    pokedexNumber: number
  ): Promise<{
    hasChosenStarter: boolean;
    starterPokedexNumber: number;
    pokemon: PlayerPokemon;
    team: PlayerPokemon[];
  }> {
    return request('/starter/choose', {
      method: 'POST',
      body: JSON.stringify({ pokedexNumber }),
    });
  },

  startBattle(params: StartBattleParams): Promise<BattleStateDTO> {
    return request<BattleStateDTO>('/battles/start', {
      method: 'POST',
      body: JSON.stringify({
        opponent_type: params.opponentType,
        opponent_species_id: params.opponentSpeciesId,
        opponent_name: params.opponentName,
        opponent_level: params.opponentLevel,
        trainer_name: params.trainerName,
        trainer_key: params.trainerKey,
      }),
    });
  },

  getTrainerCooldown(trainerKey: string): Promise<{ availableAt: string | null; remainingMs: number }> {
    return request<{ availableAt: string | null; remainingMs: number }>(`/battles/trainer-cooldowns/${encodeURIComponent(trainerKey)}`);
  },

  executeFight(battleId: number, moveId: number): Promise<BattleStateDTO> {
    return request<BattleStateDTO>(`/battles/${battleId}/turn`, {
      method: 'POST',
      body: JSON.stringify({ action: 'FIGHT', moveId }),
    });
  },

  executeSwitch(battleId: number, pokemonId: number): Promise<BattleStateDTO> {
    return request<BattleStateDTO>(`/battles/${battleId}/turn`, {
      method: 'POST',
      body: JSON.stringify({ action: 'SWITCH', pokemonId }),
    });
  },

  executeItem(battleId: number, itemId: number): Promise<BattleStateDTO> {
    return request<BattleStateDTO>(`/battles/${battleId}/turn`, {
      method: 'POST',
      body: JSON.stringify({ action: 'ITEM', itemId }),
    });
  },

  executeRun(battleId: number): Promise<BattleStateDTO> {
    return request<BattleStateDTO>(`/battles/${battleId}/turn`, {
      method: 'POST',
      body: JSON.stringify({ action: 'RUN' }),
    });
  },

  healTeam(): Promise<{ message: string; team: PlayerPokemon[]; money: number }> {
    return request('/team/heal', {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },

  finishBattle(
    battleId: number,
    payload: {
      status: 'PLAYER_WON' | 'OPPONENT_WON' | 'ESCAPED';
      activePlayerPokemonId?: number;
      playerTeamHp?: Array<{ id: number; currentHp: number }>;
      opponentTeamHp?: Array<{ id: number; currentHp: number }>;
      defeatedOpponents?: Array<{ opponentPokemonId: number; victorPlayerPokemonId: number }>;
      durationSeconds?: number;
      summary?: string;
    }
  ): Promise<BattleStateDTO & { trainerReward?: { amount: number; cooldownUntil: string }; trainerItemReward?: { name: string } }> {
    return request<BattleStateDTO & { trainerReward?: { amount: number; cooldownUntil: string }; trainerItemReward?: { name: string } }>(`/battles/${battleId}/finish`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  captureAfterVictory(battleId: number, itemId: number): Promise<CaptureAttemptResult> {
    return request<CaptureAttemptResult>(`/battles/${battleId}/capture`, {
      method: 'POST',
      body: JSON.stringify({ itemId }),
    });
  },

  getPendingEvolutions(): Promise<{ pendingEvolutions: PendingEvolution[] }> {
    return request<{ pendingEvolutions: PendingEvolution[] }>('/evolutions/pending');
  },

  confirmEvolution(
    pokemonId: number,
    targetPokedexNumber?: number
  ): Promise<EvolutionConfirmResponse> {
    return request<EvolutionConfirmResponse>(`/pokemons/${pokemonId}/evolve`, {
      method: 'POST',
      body: JSON.stringify(
        targetPokedexNumber ? { targetPokedexNumber } : {}
      ),
    });
  },
};

export const multiplayerApi = {
  publishPresence(input: Pick<OnlineTrainer, 'location' | 'x' | 'y' | 'direction'>): Promise<{ players: OnlineTrainer[] }> {
    return request('/multiplayer/presence', { method: 'POST', body: JSON.stringify(input) });
  },
  leave(): Promise<void> {
    return request('/multiplayer/presence', { method: 'DELETE' });
  },
};

export const authApi = {
  async register(email: string, password: string): Promise<{ account: AccountProfile }> {
    const result = await request<{ token: string; account: AccountProfile }>('/auth/register', {
      method: 'POST', body: JSON.stringify({ email, password }),
    });
    saveAuthToken(result.token);
    return { account: result.account };
  },
  async login(email: string, password: string): Promise<{ account: AccountProfile }> {
    const result = await request<{ token: string; account: AccountProfile }>('/auth/login', {
      method: 'POST', body: JSON.stringify({ email, password }),
    });
    saveAuthToken(result.token);
    return { account: result.account };
  },
  me(): Promise<{ account: AccountProfile }> {
    return request('/auth/me');
  },
  searchPlayers(query: string): Promise<{ players: BankRecipient[] }> {
    return request<{ players: BankRecipient[] }>(`/auth/players?q=${encodeURIComponent(query)}`);
  },
  transferMoney(recipientTrainerId: number, amount: number): Promise<{
    account: AccountProfile;
    recipient: BankRecipient;
    amount: number;
  }> {
    return request('/auth/transfers', {
      method: 'POST',
      body: JSON.stringify({ recipientTrainerId, amount }),
    });
  },
  payTravelFare(amount = 350): Promise<{ money: number }> {
    return request('/auth/travel-fare', { method: 'POST', body: JSON.stringify({ amount }) });
  },
  updateProfile(payload: {
    currentPassword?: string;
    email?: string;
    newPassword?: string;
    trainer?: AccountProfile['trainer'];
    profileImage?: string | null;
    discoveredPokemon?: number[];
    worldState?: { location: string; x: number; y: number };
  }): Promise<{ account: AccountProfile }> {
    return request('/auth/profile', { method: 'PATCH', body: JSON.stringify(payload) });
  },
  async logout(): Promise<void> {
    try { await request('/auth/logout', { method: 'POST', body: JSON.stringify({}) }); }
    finally { saveAuthToken(null); }
  },
  clearSession() { saveAuthToken(null); },
};

export const pokegramApi = {
  overview(): Promise<{ groups: PokegramGroup[]; invites: PokegramInvite[]; challenges: PokegramChallenge[] }> {
    return request('/pokegram/overview');
  },
  createGroup(name: string): Promise<{ group: PokegramGroup }> {
    return request('/pokegram/groups', { method: 'POST', body: JSON.stringify({ name }) });
  },
  deleteGroup(groupId: number): Promise<{ deleted: boolean }> {
    return request(`/pokegram/groups/${groupId}`, { method: 'DELETE' });
  },
  members(groupId: number): Promise<{ members: PokegramMember[] }> {
    return request(`/pokegram/groups/${groupId}/members`);
  },
  invite(groupId: number, trainerId: number): Promise<{ message: string }> {
    return request(`/pokegram/groups/${groupId}/invites`, { method: 'POST', body: JSON.stringify({ trainerId }) });
  },
  respondInvite(inviteId: number, accept: boolean): Promise<{ groupId: number; status: 'ACCEPTED' | 'DECLINED' }> {
    return request(`/pokegram/invites/${inviteId}/respond`, { method: 'POST', body: JSON.stringify({ accept }) });
  },
  messages(channel: 'global' | 'groups', after: number, groupId?: number): Promise<{ messages: PokegramMessage[] }> {
    const path = channel === 'global'
      ? `/pokegram/global/messages?after=${after}`
      : `/pokegram/groups/${groupId}/messages?after=${after}`;
    return request(path);
  },
  sendMessage(channel: 'global' | 'groups', message: string, groupId?: number): Promise<{ id: number }> {
    const path = channel === 'global' ? '/pokegram/global/messages' : `/pokegram/groups/${groupId}/messages`;
    return request(path, { method: 'POST', body: JSON.stringify({ message }) });
  },
  localMessages(after: number, location: string, x: number, y: number): Promise<{ messages: PokegramMessage[] }> {
    const params = new URLSearchParams({
      after: String(after),
      location,
      x: String(x),
      y: String(y),
    });
    return request(`/pokegram/local/messages?${params.toString()}`);
  },
  sendLocalMessage(message: string, location: string, x: number, y: number): Promise<{ id: number }> {
    return request('/pokegram/local/messages', {
      method: 'POST',
      body: JSON.stringify({ message, location, x, y }),
    });
  },
  challenge(groupId: number, trainerId: number): Promise<{ message: string }> {
    return request(`/pokegram/groups/${groupId}/challenges`, { method: 'POST', body: JSON.stringify({ trainerId }) });
  },
  respondChallenge(challengeId: number, accept: boolean): Promise<{ status: 'ACCEPTED' | 'DECLINED' }> {
    return request(`/pokegram/challenges/${challengeId}/respond`, { method: 'POST', body: JSON.stringify({ accept }) });
  },
};

export const pookpeApi = {
  listings(kind?: PookpeKind): Promise<{ listings: PookpeListing[] }> {
    return request(`/pookpe/listings${kind ? `?kind=${kind}` : ''}`);
  },
  mine(): Promise<{ listings: PookpeListing[] }> {
    return request('/pookpe/mine');
  },
  createListing(input: { itemId?: number; pokemonId?: number; quantity?: number; price: number }): Promise<{ id: number; message: string }> {
    return request('/pookpe/listings', { method: 'POST', body: JSON.stringify(input) });
  },
  buy(listingId: number): Promise<{ listingId: number; price: number; kind: PookpeKind; message: string }> {
    return request(`/pookpe/listings/${listingId}/buy`, { method: 'POST', body: JSON.stringify({}) });
  },
  cancel(listingId: number): Promise<{ message: string }> {
    return request(`/pookpe/listings/${listingId}`, { method: 'DELETE' });
  },
};

export const housesApi = {
  status(propertyId: string): Promise<{ available: true; propertyId: string; location: string; title: string; price: number } | ({ available: false; ownedByYou: boolean; hasAccess: boolean } & House)> {
    const query = new URLSearchParams({ propertyId });
    return request(`/houses/status?${query.toString()}`);
  },
  owned(): Promise<{ houses: House[] }> {
    return request('/houses/owned');
  },
  buy(propertyId: string): Promise<{ house: House; message: string }> {
    return request('/houses/buy', { method: 'POST', body: JSON.stringify({ propertyId }) });
  },
  sell(propertyId: string): Promise<{ money: number; message: string }> {
    return request('/houses/sell', { method: 'POST', body: JSON.stringify({ propertyId }) });
  },
  customize(propertyId: string, style: HouseInteriorStyle): Promise<{ interiorStyle: HouseInteriorStyle; message: string }> {
    return request('/houses/interior', { method: 'PATCH', body: JSON.stringify({ propertyId, style }) });
  },
  catalog(): Promise<{ items: HouseFurnitureCatalogItem[] }> { return request('/houses/catalog'); },
  rename(propertyId: string, title: string): Promise<{ title: string; message: string }> { return request('/houses/name', { method: 'PATCH', body: JSON.stringify({ propertyId, title }) }); },
  furniture(propertyId: string): Promise<{ furniture: HouseFurniture[] }> { return request(`/houses/furniture?${new URLSearchParams({ propertyId })}`); },
  chest(propertyId: string, furnitureId: string): Promise<HouseChestContents> {
    return request(`/houses/chest?${new URLSearchParams({ propertyId, furnitureId })}`);
  },
  depositChestItem(propertyId: string, furnitureId: string, inventoryItemId: number, quantity: number): Promise<HouseChestContents> {
    return request('/houses/chest/deposit', { method: 'POST', body: JSON.stringify({ propertyId, furnitureId, inventoryItemId, quantity }) });
  },
  withdrawChestItem(propertyId: string, furnitureId: string, chestItemId: number, quantity: number): Promise<HouseChestContents> {
    return request('/houses/chest/withdraw', { method: 'POST', body: JSON.stringify({ propertyId, furnitureId, chestItemId, quantity }) });
  },
  buyFurniture(propertyId: string, itemKey: string): Promise<{ message: string; moneySpent: number }> { return request('/houses/furniture/buy', { method: 'POST', body: JSON.stringify({ propertyId, itemKey }) }); },
  placeFurniture(propertyId: string, id: string, x: number, y: number): Promise<{ message: string }> { return request(`/houses/furniture/${id}/place`, { method: 'PATCH', body: JSON.stringify({ propertyId, x, y }) }); },
  healAtHome(propertyId: string, furnitureId: string): Promise<{ message: string; team: PlayerPokemon[]; money: number }> {
    return request(`/houses/furniture/${furnitureId}/heal`, { method: 'POST', body: JSON.stringify({ propertyId }) });
  },
  breedingStatus(propertyId: string, furnitureId: string): Promise<HouseBreedingStatus> {
    return request(`/houses/furniture/${furnitureId}/breeding?${new URLSearchParams({ propertyId, furnitureId })}`);
  },
  startBreeding(propertyId: string, furnitureId: string, parent1Id: number, parent2Id: number): Promise<HouseBreedingStatus & { message: string }> {
    return request(`/houses/furniture/${furnitureId}/breeding/start`, { method: 'POST', body: JSON.stringify({ propertyId, parent1Id, parent2Id }) });
  },
  collectBreeding(propertyId: string, furnitureId: string): Promise<{ pokemon: PlayerPokemon; stored: boolean; message: string }> {
    return request(`/houses/furniture/${furnitureId}/breeding/collect`, { method: 'POST', body: JSON.stringify({ propertyId }) });
  },
  visitors(propertyId: string): Promise<{ visitors: HouseVisitor[] }> { return request(`/houses/visitors?${new URLSearchParams({ propertyId })}`); },
  addVisitor(propertyId: string, guestTrainerId: number): Promise<{ message: string }> { return request('/houses/visitors', { method: 'POST', body: JSON.stringify({ propertyId, guestTrainerId }) }); },
  removeVisitor(propertyId: string, guestTrainerId: number): Promise<{ message: string }> { return request(`/houses/visitors/${guestTrainerId}?${new URLSearchParams({ propertyId })}`, { method: 'DELETE' }); },
  listings(): Promise<{ listings: HouseListing[] }> {
    return request('/houses/listings');
  },
  mine(): Promise<{ listings: HouseListing[] }> {
    return request('/houses/mine');
  },
  createListing(propertyId: string, price: number): Promise<{ id: number; message: string }> {
    return request('/houses/listings', { method: 'POST', body: JSON.stringify({ propertyId, price }) });
  },
  buyListing(listingId: number): Promise<{ listingId: number; propertyId: string; price: number; message: string }> {
    return request(`/houses/listings/${listingId}/buy`, { method: 'POST', body: JSON.stringify({}) });
  },
  cancelListing(listingId: number): Promise<{ message: string }> {
    return request(`/houses/listings/${listingId}`, { method: 'DELETE' });
  },
};
