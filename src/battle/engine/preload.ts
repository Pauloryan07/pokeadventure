import { getMoveById } from '../movesData';
import { ensurePokemonMoves } from '../movesStore';
import { preloadPokemonDisplaySprite } from '../spriteStandard';
import { getTypePalette } from '../typeEffectiveness';
import { BattleStateDTO } from '../types';
import { sharedThemeRenderer } from './arenaTheme';
import { computeArenaBounds, resolveArenaTheme } from './obstacles';
import { sharedPixelAssets } from './pixelArt';
import { resolveMoveVfx } from './vfxPresets';

export function getTypeAccentColor(typeName: string): string {
  return getTypePalette(typeName).accent;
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
 * silhueta de dash, tintes de golpes, sprites naturais e cenário estático OffscreenCanvas)
 * ANTES de liberar o início da batalha e a contagem regressiva 3-2-1.
 */
export async function preloadBattleAssets(
  battleData: BattleStateDTO,
  location: string | undefined,
  trainerKey?: string,
): Promise<void> {
  const worldWidth = Math.max(640, window.innerWidth);
  const worldHeight = Math.max(420, window.innerHeight);
  const bounds = computeArenaBounds(worldWidth, worldHeight);
  const theme = trainerKey === 'kaien-lavaridge-gym' ? 'CAVE' : trainerKey === 'magnus-dewford-gym' ? 'METAL_GYM' : resolveArenaTheme(location);

  const activePlayer = battleData.activePlayerPokemon;
  const activeOpp = battleData.activeOpponentPokemon;
  const playerDex = activePlayer.species.pokedex_number;
  const oppDex = activeOpp.species.pokedex_number;
  const playerColor = getTypeAccentColor(activePlayer.species.type_primary);
  const oppColor = getTypeAccentColor(activeOpp.species.type_primary);

  const alreadyWarm =
    (theme === 'METAL_GYM' || sharedThemeRenderer.hasCachedTerrain(theme, worldWidth, worldHeight, bounds)) &&
    sharedPixelAssets.hasReadyPokemon(playerDex) &&
    sharedPixelAssets.hasReadyPokemon(oppDex) &&
    sharedPixelAssets.getPlayerTrainerSheet() !== null;

  if (!alreadyWarm) {
    // Dispara carregamento e decodificação paralela de treinadores + lutadores ativos + retratos FireRed/Emerald
    const assetLoads = Promise.all([
      sharedPixelAssets.preloadTrainerSheets(),
      sharedPixelAssets.preloadPokemonAsync(playerDex, playerColor, activePlayer.species.sprite_front_url),
      sharedPixelAssets.preloadPokemonAsync(oppDex, oppColor, activeOpp.species.sprite_front_url),
      preloadPokemonDisplaySprite(playerDex, {
        preferAnimated: false,
        fallbackUrl: activePlayer.species.sprite_front_url,
      }),
      preloadPokemonDisplaySprite(oppDex, {
        preferAnimated: false,
        fallbackUrl: activeOpp.species.sprite_front_url,
      }),
    ]);

    // Aguarda 1 frame para garantir que a tela de "Carregando..." já pintou antes do bake offscreen
    await nextFrame();
    if (theme !== 'METAL_GYM') sharedThemeRenderer.warmUp(theme, worldWidth, worldHeight, bounds);

    // Timeout de segurança para nunca travar a entrada caso a rede esteja offline ou lenta.
    await withTimeout(assetLoads, 2500);
  }

  // Pré-aquece os tintes de golpes com afterimage do Pokémon ativo (evita criar OffscreenCanvas no meio da luta)
  const moveColors: string[] = [playerColor];
  const moveState = ensurePokemonMoves(activePlayer);
  for (const slot of moveState.equipped) {
    if (!slot) continue;
    const def = getMoveById(slot.moveId);
    if (def) {
      moveColors.push(resolveMoveVfx(def).palette.primary);
    }
  }
  sharedPixelAssets.prewarmTints(playerDex, moveColors);
  sharedPixelAssets.prewarmTints(oppDex, [oppColor]);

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
