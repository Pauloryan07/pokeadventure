import { ArenaBounds, ArenaTheme, Obstacle } from './types';

const CAVE_LOCATIONS = new Set([
  'route111',
  'route112',
  'route113',
  'route114',
  'route115',
  'route116',
  'lavaridge',
  'fallarbor',
]);

const GRASS_LOCATIONS = new Set([
  'wild-grass',
  'littleroot',
  'route101',
  'route102',
  'route103',
  'route104',
  'rustboro',
  'route117',
  'route118',
  'route119',
  'route120',
  'route121',
  'route122',
  'route123',
  'fortree',
  'verdanturf',
  'petalburg',
]);

export function computeArenaBounds(w: number, h: number): ArenaBounds {
  const sideMargin = Math.max(92, Math.round(w * 0.088));
  const topMargin = Math.max(108, Math.round(h * 0.155));
  const bottomMargin = Math.max(96, Math.round(h * 0.135));
  return {
    left: sideMargin,
    right: w - sideMargin,
    top: topMargin,
    bottom: h - bottomMargin,
    width: Math.max(320, w - sideMargin * 2),
    height: Math.max(220, h - topMargin - bottomMargin),
  };
}

export function resolveArenaTheme(location?: string): ArenaTheme {
  if (!location) return 'GRASS';
  const key = location.toLowerCase();
  if (key === 'magnus-dewford-gym' || key.includes('metal-gym')) return 'METAL_GYM';
  if (key === 'petalburg-gym' || key.includes('dark-gym')) return 'DARK_GYM';
  if (key === 'rustboro-gym' || key.includes('grass-gym')) return 'GRASS_GYM';
  if (CAVE_LOCATIONS.has(key)) return 'CAVE';
  if (GRASS_LOCATIONS.has(key)) return 'GRASS';
  return 'ROUTE';
}

/**
 * Gera obstáculos variados e orgânicos no miolo da arena (mantendo as áreas de spawn
 * à esquerda e à direita completamente livres).
 * A hitbox circular (`radius`) fica restrita à base de cada objeto (tronco/pedra)
 * para preservar a fluidez da movimentação e desvios.
 */
export function generateObstacles(theme: ArenaTheme, bounds: ArenaBounds): Obstacle[] {
  const cx = bounds.left + bounds.width * 0.5;
  const cy = bounds.top + bounds.height * 0.5;
  const dx = bounds.width * 0.21;
  const dy = bounds.height * 0.24;

  if (theme === 'GRASS') {
    return [
      // Pinheiro alto estilo FireRed/Emerald (base compacta no tronco)
      {
        id: 'obs-1',
        kind: 'TREE',
        variant: 'TREE_PINE',
        x: cx - dx * 1.02,
        y: cy - dy * 0.96,
        radius: 19,
        height: 68,
      },
      // Árvore frondosa larga no quadrante oposto
      {
        id: 'obs-2',
        kind: 'TREE',
        variant: 'TREE_WIDE',
        x: cx + dx * 0.98,
        y: cy + dy * 0.94,
        radius: 21,
        height: 62,
      },
      // Tronco caído oco com musgo e cogumelo
      {
        id: 'obs-3',
        kind: 'LOG',
        variant: 'LOG_HOLLOW',
        x: cx + dx * 0.86,
        y: cy - dy * 0.84,
        radius: 19,
        height: 28,
      },
      // Conjunto de pedras musgosas variadas
      {
        id: 'obs-4',
        kind: 'ROCK',
        variant: 'ROCK_BOULDER_WIDE',
        x: cx - dx * 0.84,
        y: cy + dy * 0.88,
        radius: 20,
        height: 32,
      },
      // Afloramento central de pedra alta (cobertura tática com base compacta)
      {
        id: 'obs-5',
        kind: 'ROCK',
        variant: 'ROCK_CLUSTER_TALL',
        x: cx + bounds.width * 0.015,
        y: cy - bounds.height * 0.02,
        radius: 20,
        height: 38,
      },
    ];
  }

  if (theme === 'CAVE') {
    return [
      {
        id: 'obs-1',
        kind: 'ROCK',
        variant: 'ROCK_CLUSTER_TALL',
        x: cx - dx * 0.92,
        y: cy - dy * 0.76,
        radius: 22,
        height: 42,
      },
      {
        id: 'obs-2',
        kind: 'ROCK',
        variant: 'ROCK_SPLIT_LARGE',
        x: cx + dx * 0.92,
        y: cy + dy * 0.74,
        radius: 22,
        height: 42,
      },
      {
        id: 'obs-3',
        kind: 'ROCK',
        variant: 'ROCK_OUTCROP_LOW',
        x: cx - dx * 0.48,
        y: cy + dy * 0.96,
        radius: 20,
        height: 34,
      },
      {
        id: 'obs-4',
        kind: 'ROCK',
        variant: 'ROCK_BOULDER_WIDE',
        x: cx + dx * 0.46,
        y: cy - dy * 0.96,
        radius: 20,
        height: 34,
      },
      {
        id: 'obs-5',
        kind: 'PILLAR',
        variant: 'PILLAR_CRACKED',
        x: cx,
        y: cy,
        radius: 20,
        height: 56,
      },
    ];
  }

  if (theme === 'DARK_GYM' || theme === 'GRASS_GYM') {
    return [
      {
        id: 'obs-1',
        kind: 'PILLAR',
        variant: 'PILLAR_INTACT',
        x: cx - dx * 0.96,
        y: cy - dy * 0.82,
        radius: 20,
        height: 56,
      },
      {
        id: 'obs-2',
        kind: 'PILLAR',
        variant: 'PILLAR_CRACKED',
        x: cx + dx * 0.96,
        y: cy - dy * 0.82,
        radius: 20,
        height: 56,
      },
      {
        id: 'obs-3',
        kind: 'PILLAR',
        variant: 'PILLAR_CRACKED',
        x: cx - dx * 0.96,
        y: cy + dy * 0.82,
        radius: 20,
        height: 56,
      },
      {
        id: 'obs-4',
        kind: 'PILLAR',
        variant: 'PILLAR_INTACT',
        x: cx + dx * 0.96,
        y: cy + dy * 0.82,
        radius: 20,
        height: 56,
      },
    ];
  }

  // ROUTE / Trilha campestre natural (combina árvores de beira de estrada, pedras e ruínas)
  return [
    {
      id: 'obs-1',
      kind: 'TREE',
      variant: 'TREE_BROADLEAF',
      x: cx - dx * 0.96,
      y: cy - dy * 0.84,
      radius: 20,
      height: 64,
    },
    {
      id: 'obs-2',
      kind: 'ROCK',
      variant: 'ROCK_SPLIT_LARGE',
      x: cx + dx * 0.96,
      y: cy - dy * 0.78,
      radius: 20,
      height: 38,
    },
    {
      id: 'obs-3',
      kind: 'LOG',
      variant: 'STUMP',
      x: cx - dx * 0.92,
      y: cy + dy * 0.84,
      radius: 18,
      height: 30,
    },
    {
      id: 'obs-4',
      kind: 'PILLAR',
      variant: 'PILLAR_INTACT',
      x: cx + dx * 0.94,
      y: cy + dy * 0.82,
      radius: 19,
      height: 54,
    },
  ];
}
