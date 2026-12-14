import { MoveDefinition } from '../movesData';
import { normalizePokemonType, PokemonTypePT } from '../typeEffectiveness';

/**
 * Paleta de 5 tons em pixel art de alto contraste (padrão Pokémon FireRed + Emerald):
 * - core: núcleo luminoso (branco/creme)
 * - bright: destaque vibrante do elemento
 * - primary: cor principal saturada
 * - dark: sombra/profundidade elemental
 * - outline: contorno escuro nítido para recorte sobre o terreno
 */
export interface PixelVfxPalette {
  core: string;
  bright: string;
  primary: string;
  dark: string;
  outline: string;
}

export type MeleeVfxStyle =
  | 'SLASH'
  | 'BITE'
  | 'SPEED_STRIKE'
  | 'SHOCKWAVE'
  | 'IMPACT_STRIKE'
  | 'WHIP';

export type ProjectileVfxStyle =
  | 'FLAME'
  | 'FLAME_STREAM'
  | 'WATER_JET'
  | 'BUBBLE'
  | 'LEAF_SPIN'
  | 'LIGHTNING'
  | 'WIND_BLADE'
  | 'TOXIC_GLOB'
  | 'PSY_RING'
  | 'ICE_SHARD'
  | 'SHADOW_ORB'
  | 'EARTH_SHOT';

export type StatusWaveVfxStyle =
  | 'SONIC_WAVE'
  | 'SPORE_CLOUD'
  | 'ELECTRIC_WAVE'
  | 'ENERGY_WAVE';

export type StatusSelfVfxStyle =
  | 'STAT_UP'
  | 'HEAL'
  | 'CRIT_FOCUS'
  | 'SWORDS_DANCE'
  | 'LEECH_SEED'
  | 'PROTECT_SHIELD';

export type ParticlePixelShape =
  | 'FLAME'
  | 'DROP'
  | 'LEAF'
  | 'BOLT'
  | 'STAR'
  | 'BUBBLE'
  | 'SHARD'
  | 'RING'
  | 'CROSS'
  | 'CHEVRON_UP'
  | 'CHEVRON_DOWN'
  | 'SQUARE';

export interface ElementalVfxPreset {
  type: PokemonTypePT;
  palette: PixelVfxPalette;
  defaultMeleeStyle: MeleeVfxStyle;
  defaultProjectileStyle: ProjectileVfxStyle;
  defaultStatusWaveStyle: StatusWaveVfxStyle;
  particleShape: ParticlePixelShape;
  decalKind: 'SCORCH' | 'CRATER' | 'DUST_RING';
}

export interface MoveVfxOverride {
  meleeStyle?: MeleeVfxStyle;
  projectileStyle?: ProjectileVfxStyle;
  statusWaveStyle?: StatusWaveVfxStyle;
  statusSelfStyle?: StatusSelfVfxStyle;
  particleShape?: ParticlePixelShape;
  scaleBoost?: number;
  trailRateBoost?: number;
  slashCount?: number;
  spawnSpeedAfterimages?: boolean;
  palette?: Partial<PixelVfxPalette>;
}

export interface ResolvedMoveVfx {
  moveId: string;
  moveName: string;
  type: PokemonTypePT;
  category: MoveDefinition['category'];
  power: number;
  palette: PixelVfxPalette;
  meleeStyle: MeleeVfxStyle;
  projectileStyle: ProjectileVfxStyle;
  statusWaveStyle: StatusWaveVfxStyle;
  statusSelfStyle: StatusSelfVfxStyle;
  particleShape: ParticlePixelShape;
  decalKind: 'SCORCH' | 'CRATER' | 'DUST_RING';
  /** Intensidade normalizada 0..1 baseada no poder do golpe */
  intensity: number;
  /** Fator de escala visual (ex.: Ember 0.85 vs Flamethrower 1.38) */
  scale: number;
  /** Intervalo (em segundos) entre emissões de partículas de rastro do projétil */
  trailInterval: number;
  /** Quantidade de cortes para golpes SLASH */
  slashCount: number;
  /** Se o golpe físico cria rastros de velocidade (afterimages) ao avançar */
  spawnSpeedAfterimages: boolean;
  /** Força sugerida de tremor da tela (hit-shake) no impacto */
  hitShake: number;
}

/**
 * Presets elementais reutilizáveis (todos os 18 tipos) no estilo GBA FireRed + Emerald.
 */
export const ELEMENTAL_VFX_PRESETS: Record<PokemonTypePT, ElementalVfxPreset> = {
  Fogo: {
    type: 'Fogo',
    palette: {
      core: '#fffbeb',
      bright: '#fde047',
      primary: '#f97316',
      dark: '#dc2626',
      outline: '#3b0a06',
    },
    defaultMeleeStyle: 'IMPACT_STRIKE',
    defaultProjectileStyle: 'FLAME',
    defaultStatusWaveStyle: 'ENERGY_WAVE',
    particleShape: 'FLAME',
    decalKind: 'SCORCH',
  },
  Água: {
    type: 'Água',
    palette: {
      core: '#f0f9ff',
      bright: '#7dd3fc',
      primary: '#0ea5e9',
      dark: '#0369a1',
      outline: '#08203e',
    },
    defaultMeleeStyle: 'SPEED_STRIKE',
    defaultProjectileStyle: 'WATER_JET',
    defaultStatusWaveStyle: 'ENERGY_WAVE',
    particleShape: 'DROP',
    decalKind: 'DUST_RING',
  },
  Planta: {
    type: 'Planta',
    palette: {
      core: '#f7fee7',
      bright: '#bef264',
      primary: '#22c55e',
      dark: '#15803d',
      outline: '#0b2914',
    },
    defaultMeleeStyle: 'SLASH',
    defaultProjectileStyle: 'LEAF_SPIN',
    defaultStatusWaveStyle: 'SPORE_CLOUD',
    particleShape: 'LEAF',
    decalKind: 'DUST_RING',
  },
  Elétrico: {
    type: 'Elétrico',
    palette: {
      core: '#ffffff',
      bright: '#fef08a',
      primary: '#facc15',
      dark: '#ca8a04',
      outline: '#3b2404',
    },
    defaultMeleeStyle: 'SPEED_STRIKE',
    defaultProjectileStyle: 'LIGHTNING',
    defaultStatusWaveStyle: 'ELECTRIC_WAVE',
    particleShape: 'BOLT',
    decalKind: 'SCORCH',
  },
  Normal: {
    type: 'Normal',
    palette: {
      core: '#ffffff',
      bright: '#fef3c7',
      primary: '#e2e8f0',
      dark: '#94a3b8',
      outline: '#1e293b',
    },
    defaultMeleeStyle: 'IMPACT_STRIKE',
    defaultProjectileStyle: 'PSY_RING',
    defaultStatusWaveStyle: 'SONIC_WAVE',
    particleShape: 'STAR',
    decalKind: 'DUST_RING',
  },
  Venenoso: {
    type: 'Venenoso',
    palette: {
      core: '#fdf4ff',
      bright: '#e879f9',
      primary: '#a855f7',
      dark: '#6b21a8',
      outline: '#240736',
    },
    defaultMeleeStyle: 'BITE',
    defaultProjectileStyle: 'TOXIC_GLOB',
    defaultStatusWaveStyle: 'SPORE_CLOUD',
    particleShape: 'BUBBLE',
    decalKind: 'SCORCH',
  },
  Voador: {
    type: 'Voador',
    palette: {
      core: '#ffffff',
      bright: '#e0f2fe',
      primary: '#7dd3fc',
      dark: '#0284c7',
      outline: '#0c2340',
    },
    defaultMeleeStyle: 'SPEED_STRIKE',
    defaultProjectileStyle: 'WIND_BLADE',
    defaultStatusWaveStyle: 'SONIC_WAVE',
    particleShape: 'SHARD',
    decalKind: 'DUST_RING',
  },
  Terra: {
    type: 'Terra',
    palette: {
      core: '#fef3c7',
      bright: '#fcd34d',
      primary: '#d97706',
      dark: '#92400e',
      outline: '#2e1605',
    },
    defaultMeleeStyle: 'SHOCKWAVE',
    defaultProjectileStyle: 'EARTH_SHOT',
    defaultStatusWaveStyle: 'SPORE_CLOUD',
    particleShape: 'SQUARE',
    decalKind: 'CRATER',
  },
  Lutador: {
    type: 'Lutador',
    palette: {
      core: '#fff7ed',
      bright: '#fdba74',
      primary: '#ef4444',
      dark: '#991b1b',
      outline: '#310a0a',
    },
    defaultMeleeStyle: 'IMPACT_STRIKE',
    defaultProjectileStyle: 'PSY_RING',
    defaultStatusWaveStyle: 'ENERGY_WAVE',
    particleShape: 'STAR',
    decalKind: 'CRATER',
  },
  Sombrio: {
    type: 'Sombrio',
    palette: {
      core: '#f5d0fe',
      bright: '#c084fc',
      primary: '#6d28d9',
      dark: '#312e81',
      outline: '#0f0a1e',
    },
    defaultMeleeStyle: 'BITE',
    defaultProjectileStyle: 'SHADOW_ORB',
    defaultStatusWaveStyle: 'ENERGY_WAVE',
    particleShape: 'SHARD',
    decalKind: 'SCORCH',
  },
  Inseto: {
    type: 'Inseto',
    palette: {
      core: '#f7fee7',
      bright: '#d9f99d',
      primary: '#84cc16',
      dark: '#4d7c0f',
      outline: '#1a2e05',
    },
    defaultMeleeStyle: 'SLASH',
    defaultProjectileStyle: 'WIND_BLADE',
    defaultStatusWaveStyle: 'SPORE_CLOUD',
    particleShape: 'SHARD',
    decalKind: 'DUST_RING',
  },
  Psíquico: {
    type: 'Psíquico',
    palette: {
      core: '#ffffff',
      bright: '#fbcfe8',
      primary: '#ec4899',
      dark: '#9d174d',
      outline: '#360721',
    },
    defaultMeleeStyle: 'IMPACT_STRIKE',
    defaultProjectileStyle: 'PSY_RING',
    defaultStatusWaveStyle: 'SONIC_WAVE',
    particleShape: 'RING',
    decalKind: 'DUST_RING',
  },
  Pedra: {
    type: 'Pedra',
    palette: {
      core: '#fef9c3',
      bright: '#e7e5e4',
      primary: '#a8a29e',
      dark: '#57534e',
      outline: '#1c1917',
    },
    defaultMeleeStyle: 'SHOCKWAVE',
    defaultProjectileStyle: 'EARTH_SHOT',
    defaultStatusWaveStyle: 'SPORE_CLOUD',
    particleShape: 'SQUARE',
    decalKind: 'CRATER',
  },
  Gelo: {
    type: 'Gelo',
    palette: {
      core: '#ffffff',
      bright: '#cffafe',
      primary: '#22d3ee',
      dark: '#0e7490',
      outline: '#082c3a',
    },
    defaultMeleeStyle: 'SLASH',
    defaultProjectileStyle: 'ICE_SHARD',
    defaultStatusWaveStyle: 'SPORE_CLOUD',
    particleShape: 'SHARD',
    decalKind: 'DUST_RING',
  },
  Fantasma: {
    type: 'Fantasma',
    palette: {
      core: '#f3e8ff',
      bright: '#c4b5fd',
      primary: '#7c3aed',
      dark: '#4c1d95',
      outline: '#17082e',
    },
    defaultMeleeStyle: 'SLASH',
    defaultProjectileStyle: 'SHADOW_ORB',
    defaultStatusWaveStyle: 'ENERGY_WAVE',
    particleShape: 'RING',
    decalKind: 'SCORCH',
  },
  Dragão: {
    type: 'Dragão',
    palette: {
      core: '#eef2ff',
      bright: '#a5b4fc',
      primary: '#6366f1',
      dark: '#3730a3',
      outline: '#141142',
    },
    defaultMeleeStyle: 'SLASH',
    defaultProjectileStyle: 'FLAME_STREAM',
    defaultStatusWaveStyle: 'ENERGY_WAVE',
    particleShape: 'FLAME',
    decalKind: 'SCORCH',
  },
  Aço: {
    type: 'Aço',
    palette: {
      core: '#ffffff',
      bright: '#f1f5f9',
      primary: '#94a3b8',
      dark: '#475569',
      outline: '#0f172a',
    },
    defaultMeleeStyle: 'SLASH',
    defaultProjectileStyle: 'ICE_SHARD',
    defaultStatusWaveStyle: 'ENERGY_WAVE',
    particleShape: 'STAR',
    decalKind: 'CRATER',
  },
  Fada: {
    type: 'Fada',
    palette: {
      core: '#ffffff',
      bright: '#fce7f3',
      primary: '#f472b6',
      dark: '#db2777',
      outline: '#420a24',
    },
    defaultMeleeStyle: 'IMPACT_STRIKE',
    defaultProjectileStyle: 'PSY_RING',
    defaultStatusWaveStyle: 'SONIC_WAVE',
    particleShape: 'STAR',
    decalKind: 'DUST_RING',
  },
};

/**
 * Overrides opcionais por `moveId` para dar identidade própria a golpes icônicos
 * sem perder o reaproveitamento automático por tipo + categoria + poder.
 */
export const MOVE_VFX_OVERRIDES: Record<string, MoveVfxOverride> = {
  // Físicos de corte (Slashes)
  scratch: { meleeStyle: 'SLASH', slashCount: 2, scaleBoost: 0.96 },
  'fury-swipes': { meleeStyle: 'SLASH', slashCount: 3, scaleBoost: 1.02 },
  slash: { meleeStyle: 'SLASH', slashCount: 3, scaleBoost: 1.18 },
  'leaf-blade': { meleeStyle: 'SLASH', slashCount: 3, scaleBoost: 1.2 },
  'aerial-ace': { meleeStyle: 'SLASH', slashCount: 2, spawnSpeedAfterimages: true, scaleBoost: 1.14 },
  'fury-cutter': { meleeStyle: 'SLASH', slashCount: 2, scaleBoost: 1.06 },
  'dragon-claw': { meleeStyle: 'SLASH', slashCount: 3, scaleBoost: 1.24 },
  'metal-claw': { meleeStyle: 'SLASH', slashCount: 3, scaleBoost: 1.1 },
  'razor-leaf': { meleeStyle: 'SLASH', slashCount: 3, particleShape: 'LEAF', scaleBoost: 1.12 },

  // Físicos de chicote / vinha
  'vine-whip': { meleeStyle: 'WHIP', particleShape: 'LEAF', scaleBoost: 1.08 },

  // Físicos de mordida (Bite / Fang)
  bite: { meleeStyle: 'BITE', scaleBoost: 1.05 },
  crunch: { meleeStyle: 'BITE', scaleBoost: 1.25 },
  'fire-fang': { meleeStyle: 'BITE', particleShape: 'FLAME', scaleBoost: 1.12 },
  'poison-fang': { meleeStyle: 'BITE', particleShape: 'BUBBLE', scaleBoost: 1.08 },

  // Físicos de velocidade / investida com rastro
  'quick-attack': { meleeStyle: 'SPEED_STRIKE', spawnSpeedAfterimages: true, scaleBoost: 1.05 },
  'aqua-jet': { meleeStyle: 'SPEED_STRIKE', spawnSpeedAfterimages: true, particleShape: 'DROP', scaleBoost: 1.12 },
  'mach-punch': { meleeStyle: 'SPEED_STRIKE', spawnSpeedAfterimages: true, scaleBoost: 1.08 },
  'flame-wheel': { meleeStyle: 'SPEED_STRIKE', spawnSpeedAfterimages: true, particleShape: 'FLAME', scaleBoost: 1.18 },
  'wing-attack': { meleeStyle: 'SPEED_STRIKE', spawnSpeedAfterimages: true, scaleBoost: 1.12 },
  pursuit: { meleeStyle: 'SPEED_STRIKE', spawnSpeedAfterimages: true },
  'feint-attack': { meleeStyle: 'SPEED_STRIKE', spawnSpeedAfterimages: true },

  // Físicos de impacto pesado / onda de choque
  tackle: { meleeStyle: 'IMPACT_STRIKE', scaleBoost: 0.94 },
  pound: { meleeStyle: 'IMPACT_STRIKE', scaleBoost: 0.94 },
  headbutt: { meleeStyle: 'SHOCKWAVE', scaleBoost: 1.08 },
  'take-down': { meleeStyle: 'SHOCKWAVE', spawnSpeedAfterimages: true, scaleBoost: 1.22 },
  'double-edge': { meleeStyle: 'SHOCKWAVE', spawnSpeedAfterimages: true, scaleBoost: 1.35 },
  slam: { meleeStyle: 'SHOCKWAVE', scaleBoost: 1.16 },
  'body-slam': { meleeStyle: 'SHOCKWAVE', scaleBoost: 1.22 },
  'iron-tail': { meleeStyle: 'SHOCKWAVE', scaleBoost: 1.28 },
  crabhammer: { meleeStyle: 'SHOCKWAVE', scaleBoost: 1.22 },
  magnitude: { meleeStyle: 'SHOCKWAVE', scaleBoost: 1.22 },
  earthquake: { meleeStyle: 'SHOCKWAVE', scaleBoost: 1.4 },
  'blaze-kick': { meleeStyle: 'IMPACT_STRIKE', spawnSpeedAfterimages: true, particleShape: 'FLAME', scaleBoost: 1.26 },
  'sky-uppercut': { meleeStyle: 'IMPACT_STRIKE', spawnSpeedAfterimages: true, scaleBoost: 1.24 },

  // Especiais de Fogo: Ember (brasa rápida) vs Flamethrower / Fire Blast (fluxo contínuo e maior)
  ember: { projectileStyle: 'FLAME', scaleBoost: 0.9, trailRateBoost: 1.0 },
  'fire-spin': { projectileStyle: 'FLAME', scaleBoost: 1.04, trailRateBoost: 1.25 },
  flamethrower: { projectileStyle: 'FLAME_STREAM', scaleBoost: 1.32, trailRateBoost: 2.1 },
  'fire-blast': { projectileStyle: 'FLAME_STREAM', scaleBoost: 1.48, trailRateBoost: 2.4 },

  // Especiais de Água
  'water-gun': { projectileStyle: 'WATER_JET', scaleBoost: 0.95, trailRateBoost: 1.15 },
  bubble: { projectileStyle: 'BUBBLE', particleShape: 'BUBBLE', scaleBoost: 0.95 },
  'bubble-beam': { projectileStyle: 'BUBBLE', particleShape: 'BUBBLE', scaleBoost: 1.16, trailRateBoost: 1.6 },
  'water-pulse': { projectileStyle: 'BUBBLE', particleShape: 'RING', scaleBoost: 1.14, trailRateBoost: 1.4 },
  whirlpool: { projectileStyle: 'WATER_JET', particleShape: 'DROP', scaleBoost: 1.12, trailRateBoost: 1.5 },
  surf: { projectileStyle: 'WATER_JET', particleShape: 'DROP', scaleBoost: 1.36, trailRateBoost: 2.0 },
  'hydro-pump': { projectileStyle: 'WATER_JET', particleShape: 'DROP', scaleBoost: 1.48, trailRateBoost: 2.3 },

  // Especiais de Planta
  absorb: { projectileStyle: 'LEAF_SPIN', particleShape: 'LEAF', scaleBoost: 0.88 },
  'mega-drain': { projectileStyle: 'LEAF_SPIN', particleShape: 'LEAF', scaleBoost: 1.04, trailRateBoost: 1.3 },
  'giga-drain': { projectileStyle: 'LEAF_SPIN', particleShape: 'LEAF', scaleBoost: 1.22, trailRateBoost: 1.65 },
  'solar-beam': {
    projectileStyle: 'FLAME_STREAM',
    particleShape: 'STAR',
    scaleBoost: 1.45,
    trailRateBoost: 2.3,
    palette: {
      core: '#ffffff',
      bright: '#fef08a',
      primary: '#84cc16',
      dark: '#15803d',
      outline: '#0d2b12',
    },
  },

  // Especiais Elétricos
  'thunder-shock': { projectileStyle: 'LIGHTNING', particleShape: 'BOLT', scaleBoost: 0.96, trailRateBoost: 1.25 },
  thunderbolt: { projectileStyle: 'LIGHTNING', particleShape: 'BOLT', scaleBoost: 1.38, trailRateBoost: 2.1 },

  // Especiais Voador / Gelo / Venenoso / Psíquico / Fantasma / Dragão
  gust: { projectileStyle: 'WIND_BLADE', scaleBoost: 0.96 },
  'air-cutter': { projectileStyle: 'WIND_BLADE', scaleBoost: 1.15, trailRateBoost: 1.45 },
  'powder-snow': { projectileStyle: 'ICE_SHARD', scaleBoost: 0.94, trailRateBoost: 1.3 },
  'aurora-beam': { projectileStyle: 'ICE_SHARD', scaleBoost: 1.18, trailRateBoost: 1.65 },
  'ice-beam': { projectileStyle: 'ICE_SHARD', scaleBoost: 1.38, trailRateBoost: 2.1 },
  acid: { projectileStyle: 'TOXIC_GLOB', scaleBoost: 0.96 },
  'sludge-bomb': { projectileStyle: 'TOXIC_GLOB', scaleBoost: 1.32, trailRateBoost: 1.75 },
  confusion: { projectileStyle: 'PSY_RING', scaleBoost: 1.0 },
  psybeam: { projectileStyle: 'PSY_RING', scaleBoost: 1.16, trailRateBoost: 1.6 },
  psychic: { projectileStyle: 'PSY_RING', scaleBoost: 1.34, trailRateBoost: 1.9 },
  'shadow-ball': { projectileStyle: 'SHADOW_ORB', scaleBoost: 1.28, trailRateBoost: 1.75 },
  'dragon-breath': { projectileStyle: 'FLAME_STREAM', scaleBoost: 1.18, trailRateBoost: 1.75 },
  'hyper-voice': { projectileStyle: 'PSY_RING', scaleBoost: 1.32, trailRateBoost: 1.7 },

  // Status / Área
  growl: { statusWaveStyle: 'SONIC_WAVE' },
  screech: { statusWaveStyle: 'SONIC_WAVE', scaleBoost: 1.18 },
  sing: { statusWaveStyle: 'SONIC_WAVE', particleShape: 'STAR' },
  leer: { statusWaveStyle: 'ENERGY_WAVE', palette: { primary: '#ef4444', bright: '#fde047' } },
  'tail-whip': { statusWaveStyle: 'SONIC_WAVE', scaleBoost: 0.95 },
  'thunder-wave': { statusWaveStyle: 'ELECTRIC_WAVE', particleShape: 'BOLT' },
  'stun-spore': { statusWaveStyle: 'SPORE_CLOUD', particleShape: 'STAR' },
  'sand-attack': { statusWaveStyle: 'SPORE_CLOUD', particleShape: 'SQUARE' },
  smokescreen: {
    statusWaveStyle: 'SPORE_CLOUD',
    particleShape: 'BUBBLE',
    palette: { core: '#e2e8f0', bright: '#94a3b8', primary: '#475569', dark: '#1e293b', outline: '#090d16' },
  },
  'string-shot': { statusWaveStyle: 'SPORE_CLOUD', particleShape: 'RING' },
  'swords-dance': { statusSelfStyle: 'SWORDS_DANCE', scaleBoost: 1.2 },
  'focus-energy': { statusSelfStyle: 'CRIT_FOCUS', palette: { primary: '#f59e0b', bright: '#fde047' } },
  protect: { statusSelfStyle: 'PROTECT_SHIELD' },
  detect: { statusSelfStyle: 'PROTECT_SHIELD' },
  'leech-seed': { statusSelfStyle: 'LEECH_SEED', particleShape: 'LEAF' },
  synthesis: { statusSelfStyle: 'HEAL', particleShape: 'CROSS' },
  recover: { statusSelfStyle: 'HEAL', particleShape: 'CROSS' },
};

export function getElementalVfxPreset(rawType: string | null | undefined): ElementalVfxPreset {
  const normalized = normalizePokemonType(rawType) ?? 'Normal';
  return ELEMENTAL_VFX_PRESETS[normalized] ?? ELEMENTAL_VFX_PRESETS.Normal;
}

const resolvedMoveVfxCache = new Map<string, ResolvedMoveVfx>();

/**
 * Resolve automaticamente o pacote completo de VFX para qualquer golpe,
 * combinando o preset elemental do tipo, a categoria, o poder (`power`) e
 * overrides opcionais em `MOVE_VFX_OVERRIDES`.
 * Cacheado por `move.id` para evitar alocações a cada frame no loop de batalha.
 */
export function resolveMoveVfx(move: MoveDefinition): ResolvedMoveVfx {
  const cached = resolvedMoveVfxCache.get(move.id);
  if (cached) return cached;

  const preset = getElementalVfxPreset(move.type);
  const override = MOVE_VFX_OVERRIDES[move.id];

  const palette: PixelVfxPalette = override?.palette
    ? { ...preset.palette, ...override.palette }
    : preset.palette;

  // Escala automática conforme o poder do golpe (power 0..120)
  const power = Math.max(0, move.power || 0);
  const intensity =
    move.category === 'status' || power <= 0
      ? 0.45
      : Math.max(0, Math.min(1, (power - 25) / 90));

  const baseScale =
    move.category === 'status' || power <= 0
      ? 1.0
      : 0.84 + intensity * 0.56; // 0.84 (power<=25) -> 1.40 (power>=115)
  const scale = Number((baseScale * (override?.scaleBoost ?? 1.0)).toFixed(2));

  // Intervalo de rastro mais denso em golpes fortes (ex.: Flamethrower / Hydro Pump / Thunderbolt)
  const baseTrailInterval = Math.max(0.016, 0.052 - intensity * 0.026);
  const trailInterval = Math.max(
    0.014,
    baseTrailInterval / Math.max(0.5, override?.trailRateBoost ?? 1.0)
  );

  // Resolve estilo de status próprio a partir do efeito do golpe
  let statusSelfStyle: StatusSelfVfxStyle = 'STAT_UP';
  if (override?.statusSelfStyle) {
    statusSelfStyle = override.statusSelfStyle;
  } else if (move.effect?.kind === 'HEAL') {
    statusSelfStyle = 'HEAL';
  } else if (move.effect?.kind === 'CRIT_UP') {
    statusSelfStyle = 'CRIT_FOCUS';
  }

  const slashCount =
    override?.slashCount ?? (power >= 75 ? 3 : power >= 50 ? 2 : 2);

  const spawnSpeedAfterimages =
    override?.spawnSpeedAfterimages ??
    ((move.priority ?? 0) > 0 || preset.defaultMeleeStyle === 'SPEED_STRIKE');

  const hitShake =
    move.category === 'status' || power <= 0
      ? 0.16
      : Math.min(0.92, 0.2 + intensity * 0.62);

  const resolved: ResolvedMoveVfx = {
    moveId: move.id,
    moveName: move.name,
    type: preset.type,
    category: move.category,
    power,
    palette,
    meleeStyle: override?.meleeStyle ?? preset.defaultMeleeStyle,
    projectileStyle: override?.projectileStyle ?? preset.defaultProjectileStyle,
    statusWaveStyle: override?.statusWaveStyle ?? preset.defaultStatusWaveStyle,
    statusSelfStyle,
    particleShape: override?.particleShape ?? preset.particleShape,
    decalKind: preset.decalKind,
    intensity,
    scale,
    trailInterval,
    slashCount,
    spawnSpeedAfterimages,
    hitShake,
  };
  resolvedMoveVfxCache.set(move.id, resolved);
  return resolved;
}
