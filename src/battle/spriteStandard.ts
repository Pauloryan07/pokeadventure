/**
 * Padrão visual FireRed/LeafGreen + Emerald para sprites de Pokémon:
 * - Gen 1 (#1–151): prioridade absoluta à nitidez/paleta do FireRed/LeafGreen (64x64)
 * - Gen 2–3 (#152–386): prioridade à nitidez/paleta do Emerald (64x64)
 * - Gen 4–5 (#387–649): pixel-art animado Black/White normalizado para a mesma escala 64x64
 * - Gen 6–9 (#650+): sprite animado equivalente (Showdown / pixel-art padrão) normalizado para 64x64
 *
 * Mantém cache local de imagens pré-carregadas para evitar engasgos durante batalhas e evoluções.
 */

const POKEAPI_SPRITE_BASE =
  'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon';

export type SpriteGenerationTier = 'GBA_FRLG' | 'GBA_EMERALD' | 'DS_BW' | 'MODERN';

export interface SpriteCandidateSpec {
  primaryUrl: string;
  fallbackUrls: string[];
  tier: SpriteGenerationTier;
}

const resolvedUrlCache = new Map<string, string>();
const preloadPromiseCache = new Map<string, Promise<string>>();

export function getSpriteGenerationTier(pokedexNumber: number): SpriteGenerationTier {
  if (pokedexNumber > 0 && pokedexNumber <= 151) return 'GBA_FRLG';
  if (pokedexNumber > 151 && pokedexNumber <= 386) return 'GBA_EMERALD';
  if (pokedexNumber > 386 && pokedexNumber <= 649) return 'DS_BW';
  return 'MODERN';
}

export function getFireRedEmeraldSpriteSpec(
  pokedexNumber: number,
  options?: { back?: boolean; preferAnimated?: boolean; fallbackUrl?: string }
): SpriteCandidateSpec {
  const back = Boolean(options?.back);
  const preferAnimated = options?.preferAnimated ?? true;
  const fallback = options?.fallbackUrl;
  const tier = getSpriteGenerationTier(pokedexNumber);
  const candidates: string[] = [];

  if (tier === 'GBA_FRLG') {
    candidates.push(
      back
        ? `${POKEAPI_SPRITE_BASE}/versions/generation-iii/firered-leafgreen/back/${pokedexNumber}.png`
        : `${POKEAPI_SPRITE_BASE}/versions/generation-iii/firered-leafgreen/${pokedexNumber}.png`,
      back
        ? `${POKEAPI_SPRITE_BASE}/versions/generation-iii/emerald/back/${pokedexNumber}.png`
        : `${POKEAPI_SPRITE_BASE}/versions/generation-iii/emerald/${pokedexNumber}.png`,
      back
        ? `${POKEAPI_SPRITE_BASE}/back/${pokedexNumber}.png`
        : `${POKEAPI_SPRITE_BASE}/${pokedexNumber}.png`
    );
  } else if (tier === 'GBA_EMERALD') {
    candidates.push(
      back
        ? `${POKEAPI_SPRITE_BASE}/versions/generation-iii/emerald/back/${pokedexNumber}.png`
        : `${POKEAPI_SPRITE_BASE}/versions/generation-iii/emerald/${pokedexNumber}.png`,
      back
        ? `${POKEAPI_SPRITE_BASE}/versions/generation-iii/ruby-sapphire/back/${pokedexNumber}.png`
        : `${POKEAPI_SPRITE_BASE}/versions/generation-iii/ruby-sapphire/${pokedexNumber}.png`,
      back
        ? `${POKEAPI_SPRITE_BASE}/back/${pokedexNumber}.png`
        : `${POKEAPI_SPRITE_BASE}/${pokedexNumber}.png`
    );
  } else if (tier === 'DS_BW') {
    if (preferAnimated) {
      candidates.push(
        back
          ? `${POKEAPI_SPRITE_BASE}/versions/generation-v/black-white/animated/back/${pokedexNumber}.gif`
          : `${POKEAPI_SPRITE_BASE}/versions/generation-v/black-white/animated/${pokedexNumber}.gif`
      );
    }
    candidates.push(
      back
        ? `${POKEAPI_SPRITE_BASE}/versions/generation-v/black-white/back/${pokedexNumber}.png`
        : `${POKEAPI_SPRITE_BASE}/versions/generation-v/black-white/${pokedexNumber}.png`,
      back
        ? `${POKEAPI_SPRITE_BASE}/back/${pokedexNumber}.png`
        : `${POKEAPI_SPRITE_BASE}/${pokedexNumber}.png`
    );
  } else {
    if (preferAnimated) {
      candidates.push(
        back
          ? `${POKEAPI_SPRITE_BASE}/other/showdown/back/${pokedexNumber}.gif`
          : `${POKEAPI_SPRITE_BASE}/other/showdown/${pokedexNumber}.gif`
      );
    }
    candidates.push(
      back
        ? `${POKEAPI_SPRITE_BASE}/back/${pokedexNumber}.png`
        : `${POKEAPI_SPRITE_BASE}/${pokedexNumber}.png`,
      `${POKEAPI_SPRITE_BASE}/other/official-artwork/${pokedexNumber}.png`
    );
  }

  if (fallback && !candidates.includes(fallback)) {
    candidates.push(fallback);
  }

  return {
    primaryUrl: candidates[0],
    fallbackUrls: candidates.slice(1),
    tier,
  };
}

function tryLoadImage(url: string): Promise<boolean> {
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img.naturalWidth > 0);
    img.onerror = () => resolve(false);
    img.src = url;
  });
}

/**
 * Pré-carrega e coloca no cache local a melhor URL válida (FireRed/Emerald/BW/Showdown)
 * para o Pokémon informado, evitando flicker ou atrasos em trocas rápidas de silhueta.
 */
export function preloadPokemonDisplaySprite(
  pokedexNumber: number,
  options?: { back?: boolean; preferAnimated?: boolean; fallbackUrl?: string }
): Promise<string> {
  const back = Boolean(options?.back);
  const preferAnimated = options?.preferAnimated ?? true;
  const cacheKey = `${pokedexNumber}:${back ? 'b' : 'f'}:${preferAnimated ? 'a' : 's'}`;

  const cachedUrl = resolvedUrlCache.get(cacheKey);
  if (cachedUrl) return Promise.resolve(cachedUrl);

  const existingPromise = preloadPromiseCache.get(cacheKey);
  if (existingPromise) return existingPromise;

  const spec = getFireRedEmeraldSpriteSpec(pokedexNumber, options);
  const chain = [spec.primaryUrl, ...spec.fallbackUrls];

  const promise = (async () => {
    for (const url of chain) {
      const ok = await tryLoadImage(url);
      if (ok) {
        resolvedUrlCache.set(cacheKey, url);
        return url;
      }
    }
    const lastUrl = chain[chain.length - 1] ?? `${POKEAPI_SPRITE_BASE}/${pokedexNumber}.png`;
    resolvedUrlCache.set(cacheKey, lastUrl);
    return lastUrl;
  })().finally(() => {
    preloadPromiseCache.delete(cacheKey);
  });

  preloadPromiseCache.set(cacheKey, promise);
  return promise;
}

export function getCachedOrPrimaryDisplaySprite(
  pokedexNumber: number,
  options?: { back?: boolean; preferAnimated?: boolean; fallbackUrl?: string }
): string {
  const back = Boolean(options?.back);
  const preferAnimated = options?.preferAnimated ?? true;
  const cacheKey = `${pokedexNumber}:${back ? 'b' : 'f'}:${preferAnimated ? 'a' : 's'}`;
  const cached = resolvedUrlCache.get(cacheKey);
  if (cached) return cached;
  return getFireRedEmeraldSpriteSpec(pokedexNumber, options).primaryUrl;
}
