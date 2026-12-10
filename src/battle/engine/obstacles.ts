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
  'rustboro',
]);

const GRASS_LOCATIONS = new Set([
  'littleroot',
  'route101',
  'route102',
  'route103',
  'route104',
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

export function resolveArenaTheme(location?: string): ArenaTheme {
  if (!location) return 'GRASS';
  const key = location.toLowerCase();
  if (CAVE_LOCATIONS.has(key)) return 'CAVE';
  if (GRASS_LOCATIONS.has(key)) return 'GRASS';
  return 'ROUTE';
}

/**
 * Gera obstáculos sólidos no miolo da arena (mantendo as áreas de spawn
 * à esquerda e à direita completamente livres).
 */
export function generateObstacles(theme: ArenaTheme, bounds: ArenaBounds): Obstacle[] {
  const cx = bounds.left + bounds.width * 0.5;
  const cy = bounds.top + bounds.height * 0.5;
  const dx = bounds.width * 0.21;
  const dy = bounds.height * 0.24;

  if (theme === 'GRASS') {
    return [
      { id: 'obs-1', kind: 'TREE', x: cx - dx, y: cy - dy, radius: 34, height: 68 },
      { id: 'obs-2', kind: 'TREE', x: cx + dx, y: cy + dy, radius: 34, height: 68 },
      { id: 'obs-3', kind: 'LOG', x: cx + dx * 0.85, y: cy - dy * 0.85, radius: 28, height: 32 },
      { id: 'obs-4', kind: 'LOG', x: cx - dx * 0.85, y: cy + dy * 0.85, radius: 28, height: 32 },
      { id: 'obs-5', kind: 'ROCK', x: cx, y: cy, radius: 30, height: 38 },
    ];
  }

  if (theme === 'CAVE') {
    return [
      { id: 'obs-1', kind: 'ROCK', x: cx - dx * 0.9, y: cy - dy * 0.7, radius: 36, height: 48 },
      { id: 'obs-2', kind: 'ROCK', x: cx + dx * 0.9, y: cy + dy * 0.7, radius: 36, height: 48 },
      { id: 'obs-3', kind: 'ROCK', x: cx - dx * 0.45, y: cy + dy * 1.05, radius: 30, height: 40 },
      { id: 'obs-4', kind: 'ROCK', x: cx + dx * 0.45, y: cy - dy * 1.05, radius: 30, height: 40 },
      { id: 'obs-5', kind: 'PILLAR', x: cx, y: cy, radius: 32, height: 64 },
    ];
  }

  // ROUTE / Arena Padrão
  return [
    { id: 'obs-1', kind: 'PILLAR', x: cx - dx, y: cy - dy * 0.8, radius: 30, height: 62 },
    { id: 'obs-2', kind: 'PILLAR', x: cx + dx, y: cy - dy * 0.8, radius: 30, height: 62 },
    { id: 'obs-3', kind: 'PILLAR', x: cx - dx, y: cy + dy * 0.8, radius: 30, height: 62 },
    { id: 'obs-4', kind: 'PILLAR', x: cx + dx, y: cy + dy * 0.8, radius: 30, height: 62 },
  ];
}
