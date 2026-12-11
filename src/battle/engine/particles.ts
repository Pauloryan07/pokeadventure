import { AmbientParticle, ArenaState, ArenaTheme, GroundDecal, Particle } from './types';

const MAX_PARTICLES = 140;
let particleOverwriteIdx = 0;

function pushParticle(state: ArenaState, p: Particle): void {
  if (state.particles.length >= MAX_PARTICLES) {
    state.particles[particleOverwriteIdx % MAX_PARTICLES] = p;
    particleOverwriteIdx = (particleOverwriteIdx + 1) % MAX_PARTICLES;
    return;
  }
  state.particles.push(p);
}

export function createAmbientParticles(
  theme: ArenaTheme,
  width: number,
  height: number
): AmbientParticle[] {
  const list: AmbientParticle[] = [];
  const leafPalette =
    theme === 'CAVE'
      ? ['#fb923c', '#f97316', '#fde047']
      : theme === 'ROUTE'
      ? ['#fde047', '#f59e0b', '#86efac']
      : ['#4ade80', '#22c55e', '#a3e635', '#d97706'];

  // Folhas caindo lentamente (ou brasas em CAVE)
  for (let i = 0; i < 14; i++) {
    list.push({
      x: Math.random() * width,
      y: Math.random() * height,
      vx: 10 + Math.random() * 14,
      vy: theme === 'CAVE' ? -(12 + Math.random() * 16) : 14 + Math.random() * 18,
      phase: Math.random() * Math.PI * 2,
      size: 3 + Math.random() * 2.5,
      color: leafPalette[i % leafPalette.length],
      kind: 'LEAF',
    });
  }

  // Pontos suaves de luz / pólen flutuando pela clareira
  for (let i = 0; i < 18; i++) {
    list.push({
      x: Math.random() * width,
      y: Math.random() * height,
      vx: -6 + Math.random() * 14,
      vy: -5 + Math.random() * 10,
      phase: Math.random() * Math.PI * 2,
      size: 2 + Math.random() * 2,
      color: theme === 'CAVE' ? '#fed7aa' : '#fef9c3',
      kind: 'POLLEN',
    });
  }

  return list;
}

export function updateAmbientParticles(state: ArenaState, dt: number): void {
  const w = state.worldWidth;
  const h = state.worldHeight;

  for (const p of state.ambientParticles) {
    p.phase += dt * (p.kind === 'LEAF' ? 2.6 : 1.8);
    p.x += (p.vx + Math.sin(p.phase) * (p.kind === 'LEAF' ? 14 : 6)) * dt;
    p.y += (p.vy + Math.cos(p.phase * 0.8) * 4) * dt;

    if (p.x > w + 12) p.x = -10;
    if (p.x < -12) p.x = w + 10;
    if (p.y > h + 12) p.y = -10;
    if (p.y < -12) p.y = h + 10;
  }
}

export function spawnFootstepDust(state: ArenaState, x: number, y: number): void {
  const dustColor =
    state.theme === 'CAVE'
      ? '#78716c'
      : state.theme === 'ROUTE'
      ? '#d6bfa0'
      : '#c9d9b4';

  for (let i = 0; i < 2; i++) {
    const life = 0.24 + Math.random() * 0.16;
    pushParticle(state, {
      x: x + (Math.random() - 0.5) * 8,
      y: y + (Math.random() - 0.5) * 4,
      z: 2,
      vx: (Math.random() - 0.5) * 24,
      vy: (Math.random() - 0.5) * 18,
      vz: 14 + Math.random() * 18,
      size: 4 + Math.random() * 2.5,
      color: dustColor,
      kind: 'DUST',
      gravity: 40,
      life,
      maxLife: life,
    });
  }
}

export function spawnDashBurst(state: ArenaState, x: number, y: number, typeColor: string): void {
  const leafColor = state.theme === 'CAVE' ? '#fb923c' : '#86efac';
  for (let i = 0; i < 12; i++) {
    const angle = Math.random() * Math.PI * 2;
    const spd = 45 + Math.random() * 130;
    const life = 0.28 + Math.random() * 0.24;
    const isLeaf = i % 3 === 0;
    pushParticle(state, {
      x,
      y,
      z: 4 + Math.random() * 8,
      vx: Math.cos(angle) * spd,
      vy: Math.sin(angle) * spd,
      vz: 35 + Math.random() * 65,
      size: isLeaf ? 5 : 4 + Math.random() * 2.5,
      color: isLeaf ? leafColor : i % 2 === 0 ? typeColor : '#e2e8f0',
      kind: isLeaf ? 'LEAF' : 'DUST',
      gravity: 150,
      life,
      maxLife: life,
    });
  }
}

export function spawnMuzzleFlash(
  state: ArenaState,
  x: number,
  y: number,
  angle: number,
  color: string,
  radius = 18
): void {
  state.areaEffects.push({
    id: state.nextEntityId++,
    owner: 'PLAYER',
    kind: 'FLASH',
    x,
    y,
    angle,
    radius,
    spread: Math.PI * 2,
    color,
    life: 0.14,
    maxLife: 0.14,
  });

  for (let i = 0; i < 6; i++) {
    const spread = angle + (Math.random() - 0.5) * 0.9;
    const spd = 80 + Math.random() * 140;
    const life = 0.14 + Math.random() * 0.14;
    pushParticle(state, {
      x,
      y,
      z: 14,
      vx: Math.cos(spread) * spd,
      vy: Math.sin(spread) * spd,
      vz: 20,
      size: 3.5 + Math.random() * 2,
      color: i % 2 === 0 ? '#ffffff' : color,
      kind: 'SPARK',
      gravity: 90,
      life,
      maxLife: life,
    });
  }
}

export function spawnImpactBurst(
  state: ArenaState,
  x: number,
  y: number,
  color: string,
  count: number
): void {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const spd = 65 + Math.random() * 185;
    const life = 0.24 + Math.random() * 0.24;
    pushParticle(state, {
      x,
      y,
      z: 10 + Math.random() * 12,
      vx: Math.cos(a) * spd,
      vy: Math.sin(a) * spd,
      vz: 45 + Math.random() * 90,
      size: 4 + Math.random() * 4,
      color: i % 3 === 0 ? '#ffffff' : color,
      kind: 'SPARK',
      gravity: 240,
      life,
      maxLife: life,
    });
  }
}

export function spawnFaintSmoke(state: ArenaState, x: number, y: number): void {
  for (let i = 0; i < 18; i++) {
    const a = Math.random() * Math.PI * 2;
    const spd = 24 + Math.random() * 75;
    const life = 0.45 + Math.random() * 0.35;
    pushParticle(state, {
      x: x + (Math.random() - 0.5) * 14,
      y: y + (Math.random() - 0.5) * 10,
      z: 6 + Math.random() * 12,
      vx: Math.cos(a) * spd,
      vy: Math.sin(a) * spd,
      vz: 36 + Math.random() * 48,
      size: 7 + Math.random() * 6,
      color: i % 2 === 0 ? '#e2e8f0' : '#94a3b8',
      kind: 'SMOKE',
      gravity: -25,
      life,
      maxLife: life,
    });
  }
}

export function spawnGroundDecal(
  state: ArenaState,
  x: number,
  y: number,
  radius: number,
  kind: GroundDecal['kind']
): void {
  state.decals.push({
    id: state.nextEntityId++,
    x,
    y,
    radius,
    kind,
    life: 7.5,
    maxLife: 7.5,
  });
  if (state.decals.length > 26) {
    state.decals.shift();
  }
}

export function spawnDamagePopup(
  state: ArenaState,
  x: number,
  y: number,
  damage: number,
  isCrit: boolean,
  isPlayerTarget: boolean,
  typeMultiplier = 1
): void {
  const isSuper = typeMultiplier > 1.01;
  const isWeak = typeMultiplier < 0.99;

  const multTag =
    typeMultiplier >= 4
      ? ' 4x!'
      : typeMultiplier >= 2
      ? ' 2x!'
      : typeMultiplier <= 0.25
      ? ' 0.25x'
      : typeMultiplier <= 0.5
      ? ' 0.5x'
      : '';

  const color = isCrit
    ? '#fde047'
    : isSuper
    ? isPlayerTarget
      ? '#fb7185'
      : '#4ade80'
    : isWeak
    ? '#94a3b8'
    : isPlayerTarget
    ? '#fb7185'
    : '#ffffff';

  const scale = isCrit ? 1.3 : isSuper ? 1.18 : isWeak ? 0.86 : 1.0;

  state.floatingTexts.push({
    x: x + (Math.random() - 0.5) * 20,
    y: y - 38,
    z: 24,
    text: isCrit ? `CRIT -${damage}${multTag}` : `-${damage}${multTag}`,
    color,
    scale,
    life: 0.96,
    maxLife: 0.96,
  });
}

export function spawnStatusText(
  state: ArenaState,
  x: number,
  y: number,
  text: string,
  color: string,
  scale = 0.95
): void {
  state.floatingTexts.push({
    x,
    y,
    z: 26,
    text,
    color,
    scale,
    life: 0.9,
    maxLife: 0.9,
  });
}

export function updateParticlesAndDecals(state: ArenaState, dt: number): void {
  updateAmbientParticles(state, dt);

  for (let i = state.decals.length - 1; i >= 0; i--) {
    state.decals[i].life -= dt;
    if (state.decals[i].life <= 0) state.decals.splice(i, 1);
  }

  // Swap-and-pop O(1) para expiração de partículas sem realocação de array
  const particles = state.particles;
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.z = Math.max(0, p.z + p.vz * dt);
    p.vz -= p.gravity * dt;
    p.life -= dt;
    if (p.life <= 0) {
      const last = particles.length - 1;
      if (i !== last) particles[i] = particles[last];
      particles.pop();
    }
  }

  for (let i = state.areaEffects.length - 1; i >= 0; i--) {
    state.areaEffects[i].life -= dt;
    if (state.areaEffects[i].life <= 0) state.areaEffects.splice(i, 1);
  }

  for (let i = state.floatingTexts.length - 1; i >= 0; i--) {
    const ft = state.floatingTexts[i];
    ft.z += 40 * dt;
    ft.life -= dt;
    if (ft.life <= 0) state.floatingTexts.splice(i, 1);
  }
}
