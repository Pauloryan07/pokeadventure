import { BattleStateDTO } from '../types';
import { sharedThemeRenderer } from './arenaTheme';
import { computeArenaBounds, resolveArenaTheme } from './obstacles';
import { sharedPixelAssets } from './pixelArt';

const TYPE_COLORS: Record<string, string> = {
  normal: '#a8a29e',
  fire: '#f97316',
  water: '#38bdf8',
  grass: '#34d399',
  electric: '#facc15',
  bug: '#84cc16',
  flying: '#7dd3fc',
  poison: '#c084fc',
  ground: '#d97706',
  rock: '#a8a29e',
  psychic: '#f472b6',
  ghost: '#818cf8',
  fighting: '#ef4444',
  dark: '#64748b',
  fairy: '#f9a8d4',
};

export function getTypeAccentColor(typeName: string): string {
  return TYPE_COLORS[typeName.toLowerCase()] || '#34d399';
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

function withTimeout(promise: Promise<unknown>, ms: number): Promise<void> {
  return new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    const timer = window.setTimeout(done, ms);
    promise.finally(() => {
      window.clearTimeout(timer);
      done();
    });
  });
}

/**
 * Pré-carrega e aquece todos os assets críticos (treinadores, Pokémon ativos em 8 direções,
 * silhueta de dash, sprites naturais e cenário estático OffscreenCanvas) ANTES de liberar
 * o início da batalha e a contagem regressiva 3-2-1.
 */
export async function preloadBattleAssets(
  battleData: BattleStateDTO,
  location: string | undefined
): Promise<void> {
  const worldWidth = Math.max(640, window.innerWidth);
  const worldHeight = Math.max(420, window.innerHeight);
  const bounds = computeArenaBounds(worldWidth, worldHeight);
  const theme = resolveArenaTheme(location);

  const activePlayer = battleData.activePlayerPokemon;
  const activeOpp = battleData.activeOpponentPokemon;
  const playerDex = activePlayer.species.pokedex_number;
  const oppDex = activeOpp.species.pokedex_number;
  const playerColor = getTypeAccentColor(activePlayer.species.type_primary);
  const oppColor = getTypeAccentColor(activeOpp.species.type_primary);

  const alreadyWarm =
    sharedThemeRenderer.hasCachedTerrain(theme, worldWidth, worldHeight, bounds) &&
    sharedPixelAssets.hasReadyPokemon(playerDex) &&
    sharedPixelAssets.hasReadyPokemon(oppDex) &&
    sharedPixelAssets.getPlayerTrainerSheet() !== null;

  if (!alreadyWarm) {
    // Dispara carregamento e decodificação paralela de treinadores + lutadores ativos
    const assetLoads = Promise.all([
      sharedPixelAssets.preloadTrainerSheets(),
      sharedPixelAssets.preloadPokemonAsync(playerDex, playerColor),
      sharedPixelAssets.preloadPokemonAsync(oppDex, oppColor),
    ]);

    // Aguarda 1 frame para garantir que a tela de "Carregando..." já pintou antes do bake offscreen
    await nextFrame();
    sharedThemeRenderer.warmUp(theme, worldWidth, worldHeight, bounds);

    // Timeout de segurança (2.5s) para nunca travar a entrada caso a rede esteja offline/lenta
    await withTimeout(assetLoads, 2500);
  }

  // Reserva da equipe e oponentes adicionais carregam de forma escalonada e leve em segundo plano
  const benchEntries: Array<{ pokedexNumber: number; dashTintColor?: string }> = [];
  for (const m of battleData.playerTeam) {
    if (m.species.pokedex_number !== playerDex) {
      benchEntries.push({
        pokedexNumber: m.species.pokedex_number,
        dashTintColor: getTypeAccentColor(m.species.type_primary),
      });
    }
  }
  for (const m of battleData.opponentTeam) {
    if (m.species.pokedex_number !== oppDex) {
      benchEntries.push({
        pokedexNumber: m.species.pokedex_number,
        dashTintColor: getTypeAccentColor(m.species.type_primary),
      });
    }
  }
  sharedPixelAssets.preloadBenchBackground(benchEntries);
}
