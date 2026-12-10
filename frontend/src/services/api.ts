import { BattleStateDTO, OpponentType, PlayerPokemon } from '../types/battle';

const API_BASE = (import.meta.env.VITE_API_URL || 'http://localhost:3001').replace(/\/$/, '');

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: {
      'Content-Type': 'application/json',
      ...(options?.headers || {}),
    },
    ...options,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Erro na requisição (${res.status})`);
  }
  return data as T;
}

export const battleApi = {
  startBattle(opponentType: OpponentType = 'WILD'): Promise<BattleStateDTO> {
    return request<BattleStateDTO>('/battles/start', {
      method: 'POST',
      body: JSON.stringify({ opponentType }),
    });
  },

  getBattle(battleId: number): Promise<BattleStateDTO> {
    return request<BattleStateDTO>(`/battles/${battleId}`);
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

  healTeam(): Promise<{ message: string; team: PlayerPokemon[] }> {
    return request('/team/heal', {
      method: 'POST',
      body: JSON.stringify({ trainerId: 1 }),
    });
  },
};
