import { getTypeMultiplier } from '../typeEffectiveness';
import { ArenaBounds, Fighter, Obstacle, Projectile } from './types';

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function normalizeAngle(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Converte o atributo `speed` real (considerando espécie + nível atual) em
 * velocidade de deslocamento controlada na arena (px/s):
 * - Pokémon lentos: ~95 a 120 px/s
 * - Pokémon médios: ~130 a 165 px/s
 * - Pokémon rápidos: até 215 px/s (teto controlado para manter precisão de mira)
 */
export function computeMoveSpeed(speedStat: number, baseSpeed?: number): number {
  const effectiveSpeed =
    typeof baseSpeed === 'number' && baseSpeed > 0
      ? speedStat * 0.65 + baseSpeed * 0.35
      : speedStat;
  const normalized = clamp((effectiveSpeed - 12) / 138, 0, 1);
  return Math.round(clamp(95 + Math.pow(normalized, 0.78) * 120, 95, 215));
}

/**
 * Calcula a velocidade do Dash (Espaço) proporcionalmente ao `moveSpeed` do Pokémon,
 * mantendo a esquiva responsiva sem destoar do ritmo tático da arena.
 */
export function computeDashSpeed(moveSpeed: number): number {
  return Math.round(clamp(moveSpeed * 2.75, 300, 500));
}

/**
 * Converte o atributo `speed` em multiplicador de cadência de ataque (reduz cooldowns).
 */
export function computeAttackSpeedFactor(speedStat: number): number {
  return clamp(1 + (speedStat - 10) * 0.012, 0.88, 1.55);
}

export interface ActionDamageResult {
  damage: number;
  typeMultiplier: number;
}

/**
 * Fórmula de dano em tempo real baseada nos 6 status escalonados pelo nível
 * e no multiplicador oficial de vantagem/desvantagem de tipos (4x, 2x, 1x, 0.5x, 0.25x):
 * - PHYSICAL: attack vs defense
 * - SPECIAL: sp_attack vs sp_defense
 */
export function computeActionDamageResult(params: {
  attacker: Fighter;
  defender: Fighter;
  power: number;
  category?: 'PHYSICAL' | 'SPECIAL';
  attackType?: string;
}): ActionDamageResult {
  const { attacker, defender, power, category = 'PHYSICAL' } = params;
  const isSpecial = category === 'SPECIAL';
  const offense = Math.max(
    1,
    isSpecial ? attacker.pokemon.sp_attack ?? attacker.pokemon.attack : attacker.pokemon.attack
  );
  const mitigation = Math.max(
    1,
    isSpecial ? defender.pokemon.sp_defense ?? defender.pokemon.defense : defender.pokemon.defense
  );
  const level = Math.max(1, attacker.pokemon.level);

  const attackType = params.attackType ?? attacker.pokemon.species.type_primary;
  const typeMultiplier = getTypeMultiplier(attackType, [
    defender.pokemon.species.type_primary,
    defender.pokemon.species.type_secondary,
  ]);

  const raw = (((2 * level) / 5 + 2) * power * (offense / mitigation)) / 42 + 2;
  const variance = 0.9 + Math.random() * 0.2;
  const damage = Math.max(1, Math.round(raw * variance * typeMultiplier));

  return { damage, typeMultiplier };
}

export function computeActionDamage(params: {
  attacker: Fighter;
  defender: Fighter;
  power: number;
  category?: 'PHYSICAL' | 'SPECIAL';
  attackType?: string;
}): number {
  return computeActionDamageResult(params).damage;
}

/**
 * Resolve colisão do lutador com obstáculos sólidos (deslizamento suave) e bordas da arena.
 */
export function resolveFighterCollisions(
  fighter: Fighter,
  obstacles: Obstacle[],
  bounds: ArenaBounds
): void {
  // Colisão círculo-vs-círculo com obstáculos (permite deslizar suavemente ao redor)
  for (const obs of obstacles) {
    const dx = fighter.x - obs.x;
    const dy = fighter.y - obs.y;
    const minDist = fighter.radius + obs.radius;
    const distSq = dx * dx + dy * dy;

    if (distSq < minDist * minDist) {
      const dist = Math.sqrt(distSq) || 0.001;
      const overlap = minDist - dist;
      const nx = dx / dist;
      const ny = dy / dist;
      fighter.x += nx * overlap;
      fighter.y += ny * overlap;
    }
  }

  // Limites da quadra (mantendo espaço lateral para os treinadores)
  fighter.x = clamp(fighter.x, bounds.left + fighter.radius, bounds.right - fighter.radius);
  fighter.y = clamp(fighter.y, bounds.top + fighter.radius, bounds.bottom - fighter.radius);
}

/**
 * Impede que os dois Pokémon fiquem exatamente sobrepostos.
 */
export function resolveFighterSeparation(a: Fighter, b: Fighter): void {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const minDist = a.radius + b.radius + 4;
  const distSq = dx * dx + dy * dy;

  if (distSq < minDist * minDist) {
    const dist = Math.sqrt(distSq) || 0.001;
    const push = (minDist - dist) * 0.5;
    const nx = dx / dist;
    const ny = dy / dist;
    a.x -= nx * push;
    a.y -= ny * push;
    b.x += nx * push;
    b.y += ny * push;
  }
}

/**
 * Verifica se um projétil colidiu com algum obstáculo (cobertura real).
 */
export function hitTestProjectileObstacles(proj: Projectile, obstacles: Obstacle[]): Obstacle | null {
  for (const obs of obstacles) {
    const dx = proj.x - obs.x;
    const dy = proj.y - obs.y;
    const minDist = proj.radius + obs.radius;
    if (dx * dx + dy * dy <= minDist * minDist) {
      return obs;
    }
  }
  return null;
}

/**
 * Verifica se um projétil acertou um Pokémon alvo.
 */
export function hitTestProjectileFighter(proj: Projectile, target: Fighter): boolean {
  if (target.invulnTimer > 0 || target.hp <= 0) return false;
  const dx = proj.x - target.x;
  const dy = proj.y - target.y;
  const minDist = proj.radius + target.radius;
  return dx * dx + dy * dy <= minDist * minDist;
}

/**
 * Verifica se um alvo está dentro de um cone direcional (Ataque 3 / Q ou golpe inimigo).
 */
export function isTargetInCone(params: {
  originX: number;
  originY: number;
  angle: number;
  radius: number;
  spread: number;
  target: Fighter;
}): boolean {
  const { originX, originY, angle, radius, spread, target } = params;
  if (target.invulnTimer > 0 || target.hp <= 0) return false;

  const dx = target.x - originX;
  const dy = target.y - originY;
  const maxDist = radius + target.radius;
  const distSq = dx * dx + dy * dy;
  if (distSq > maxDist * maxDist) return false;

  const targetAngle = Math.atan2(dy, dx);
  const diff = Math.abs(normalizeAngle(targetAngle - angle));
  return diff <= spread * 0.5 + 0.14;
}

/**
 * Verifica se há linha de visão livre entre dois pontos (usado pela IA).
 */
export function hasLineOfSight(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  obstacles: Obstacle[]
): boolean {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy || 1;

  for (let i = 0; i < obstacles.length; i++) {
    const obs = obstacles[i];
    const t = clamp(((obs.x - x1) * dx + (obs.y - y1) * dy) / lenSq, 0, 1);
    const ox = obs.x - (x1 + t * dx);
    const oy = obs.y - (y1 + t * dy);
    const thresh = obs.radius + 6;
    if (ox * ox + oy * oy < thresh * thresh) return false;
  }

  return true;
}
