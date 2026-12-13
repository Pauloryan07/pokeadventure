import { getMoveById, MoveDefinition } from '../movesData';
import { Fighter, Projectile } from './types';
import {
  getElementalVfxPreset,
  ParticlePixelShape,
  PixelVfxPalette,
  ProjectileVfxStyle,
  ResolvedMoveVfx,
  resolveMoveVfx,
  StatusSelfVfxStyle,
  StatusWaveVfxStyle,
} from './vfxPresets';

const MAX_VFX_EFFECTS = 96;
const MAX_VFX_PARTICLES = 260;

type VfxEffectKind =
  | 'CAST_CHARGE'
  | 'MELEE_SLASH'
  | 'MELEE_BITE'
  | 'MELEE_SPEED'
  | 'MELEE_SHOCKWAVE'
  | 'MELEE_IMPACT'
  | 'MELEE_WHIP'
  | 'STATUS_WAVE'
  | 'STATUS_AURA'
  | 'FLAME_PUFF'
  | 'IMPACT_BURST'
  | 'DISSIPATE'
  | 'LEECH_SEEDS';

interface VfxEffect {
  kind: VfxEffectKind;
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  angle: number;
  radius: number;
  spread: number;
  scale: number;
  elapsed: number;
  duration: number;
  palette: PixelVfxPalette;
  slashCount: number;
  waveStyle: StatusWaveVfxStyle;
  auraStyle: StatusSelfVfxStyle | 'STAT_DOWN';
  isCrit: boolean;
  seed: number;
}

interface VfxParticle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  gravity: number;
  size: number;
  spin: number;
  spinSpeed: number;
  life: number;
  maxLife: number;
  shape: ParticlePixelShape;
  palette: PixelVfxPalette;
}

function snap2(v: number): number {
  return Math.round(v * 0.5) * 2;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * Desenha um retângulo alinhado à grade de 2px (estética GBA nítida).
 */
function pxRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string
): void {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.max(2, Math.round(w)), Math.max(2, Math.round(h)));
}

/**
 * Desenha um disco/círculo em degraus pixelados (sem suavização borrada)
 * com contorno escuro opcional de 2px.
 */
function pxDisc(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  fill: string,
  outline?: string
): void {
  const sx = snap2(cx);
  const sy = snap2(cy);
  const r = Math.max(2, snap2(radius));

  if (outline) {
    const or = r + 2;
    ctx.fillStyle = outline;
    for (let dy = -or; dy <= or; dy += 2) {
      const span = Math.floor(Math.sqrt(Math.max(0, or * or - dy * dy)) * 0.5) * 2;
      if (span <= 0) continue;
      ctx.fillRect(sx - span, sy + dy, span * 2, 2);
    }
  }

  ctx.fillStyle = fill;
  for (let dy = -r; dy <= r; dy += 2) {
    const span = Math.floor(Math.sqrt(Math.max(0, r * r - dy * dy)) * 0.5) * 2;
    if (span <= 0) continue;
    ctx.fillRect(sx - span, sy + dy, span * 2, 2);
  }
}

/**
 * Desenha um anel/arco pixelado em blocos de 2px (útil para ondas de choque, auras e ondas sonoras).
 */
function pxArcBlocks(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  startAngle: number,
  endAngle: number,
  blockSize: number,
  color: string,
  outline?: string,
  yScale = 1
): void {
  const arcSpan = Math.abs(endAngle - startAngle);
  if (radius < 2 || arcSpan <= 0.01) return;
  const stepCount = Math.max(4, Math.min(44, Math.ceil((radius * arcSpan) / Math.max(3, blockSize * 1.15))));
  const half = blockSize * 0.5;

  if (outline) {
    ctx.fillStyle = outline;
    const ob = blockSize + 2;
    const oh = ob * 0.5;
    for (let i = 0; i <= stepCount; i++) {
      const a = startAngle + (endAngle - startAngle) * (i / stepCount);
      const px = snap2(cx + Math.cos(a) * radius - oh);
      const py = snap2(cy + Math.sin(a) * radius * yScale - oh);
      ctx.fillRect(px, py, ob, ob);
    }
  }

  ctx.fillStyle = color;
  for (let i = 0; i <= stepCount; i++) {
    const a = startAngle + (endAngle - startAngle) * (i / stepCount);
    const px = snap2(cx + Math.cos(a) * radius - half);
    const py = snap2(cy + Math.sin(a) * radius * yScale - half);
    ctx.fillRect(px, py, blockSize, blockSize);
  }
}

/**
 * Desenha uma linha segmentada em blocos pixelados entre dois pontos.
 */
function pxSegment(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  size: number,
  color: string,
  outline?: string
): void {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const dist = Math.hypot(dx, dy);
  const steps = Math.max(2, Math.min(28, Math.ceil(dist / Math.max(2, size * 0.85))));
  const half = size * 0.5;

  if (outline) {
    const ob = size + 2;
    const oh = ob * 0.5;
    ctx.fillStyle = outline;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      ctx.fillRect(snap2(x1 + dx * t - oh), snap2(y1 + dy * t - oh), ob, ob);
    }
  }

  ctx.fillStyle = color;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    ctx.fillRect(snap2(x1 + dx * t - half), snap2(y1 + dy * t - half), size, size);
  }
}

/**
 * Estrela de impacto clássica estilo Pokémon FireRed (núcleo branco + borda elemental + contorno escuro).
 */
function pxStarburst(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  spikes: number,
  rot: number,
  palette: PixelVfxPalette
): void {
  const innerR = outerR * 0.38;

  // Contorno escuro externo
  ctx.fillStyle = palette.outline;
  ctx.beginPath();
  for (let i = 0; i < spikes * 2; i++) {
    const r = (i % 2 === 0 ? outerR + 3 : innerR + 2);
    const a = rot + (i * Math.PI) / spikes;
    const px = snap2(cx + Math.cos(a) * r);
    const py = snap2(cy + Math.sin(a) * r);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();

  // Corpo vibrante do elemento
  ctx.fillStyle = palette.primary;
  ctx.beginPath();
  for (let i = 0; i < spikes * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const a = rot + (i * Math.PI) / spikes;
    const px = snap2(cx + Math.cos(a) * r);
    const py = snap2(cy + Math.sin(a) * r);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();

  // Núcleo branco/amarelo de alto contraste
  const coreR = Math.max(4, outerR * 0.56);
  ctx.fillStyle = palette.core;
  ctx.beginPath();
  for (let i = 0; i < spikes * 2; i++) {
    const r = i % 2 === 0 ? coreR : coreR * 0.36;
    const a = rot + (i * Math.PI) / spikes;
    const px = snap2(cx + Math.cos(a) * r);
    const py = snap2(cy + Math.sin(a) * r);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
}

/**
 * Raio elétrico zigue-zague pixelado (Thunder Shock / Thunderbolt / Thunder Wave).
 */
function pxLightningChain(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  segments: number,
  jitter: number,
  thickness: number,
  seed: number,
  palette: PixelVfxPalette
): void {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;

  let prevX = x1;
  let prevY = y1;
  for (let i = 1; i <= segments; i++) {
    const t = i / segments;
    const edgeDamp = i === segments ? 0 : Math.sin(t * Math.PI);
    const wave = Math.sin(seed * 19.7 + i * 11.3) * jitter * edgeDamp;
    const nextX = x1 + dx * t + nx * wave;
    const nextY = y1 + dy * t + ny * wave;

    pxSegment(ctx, prevX, prevY, nextX, nextY, thickness + 2, palette.primary, palette.outline);
    pxSegment(ctx, prevX, prevY, nextX, nextY, Math.max(2, thickness - 1), palette.core);
    prevX = nextX;
    prevY = nextY;
  }
}

/**
 * Gerenciador modular de VFX e animações de ataque em pixel art (FireRed + Emerald).
 *
 * - Desacoplado da lógica de dano/regras de combate.
 * - Usa pools de capacidade fixa com swap-and-pop O(1) para manter FPS alto e estável.
 * - Todas as animações de área e projéteis respeitam 1:1 as hitboxes reais da arena.
 */
export class BattleVfxManager {
  private effects: VfxEffect[] = [];
  private particles: VfxParticle[] = [];
  private effectOverwriteIdx = 0;
  private particleOverwriteIdx = 0;
  private seedCounter = 1;

  public clear(): void {
    this.effects.length = 0;
    this.particles.length = 0;
    this.effectOverwriteIdx = 0;
    this.particleOverwriteIdx = 0;
  }

  private pushEffect(fx: VfxEffect): void {
    if (this.effects.length >= MAX_VFX_EFFECTS) {
      this.effects[this.effectOverwriteIdx % MAX_VFX_EFFECTS] = fx;
      this.effectOverwriteIdx = (this.effectOverwriteIdx + 1) % MAX_VFX_EFFECTS;
      return;
    }
    this.effects.push(fx);
  }

  private pushParticle(p: VfxParticle): void {
    if (this.particles.length >= MAX_VFX_PARTICLES) {
      this.particles[this.particleOverwriteIdx % MAX_VFX_PARTICLES] = p;
      this.particleOverwriteIdx = (this.particleOverwriteIdx + 1) % MAX_VFX_PARTICLES;
      return;
    }
    this.particles.push(p);
  }

  /**
   * 1. Breve brilho/carga (cast) no Pokémon antes de disparar golpes especiais ou de status.
   */
  public spawnCastCharge(attacker: Fighter, move: MoveDefinition, angle: number): void {
    const vfx = resolveMoveVfx(move);
    const ox = attacker.x + Math.cos(angle) * (attacker.radius * 0.7);
    const oy = attacker.y + Math.sin(angle) * (attacker.radius * 0.55) - 10;

    this.pushEffect({
      kind: 'CAST_CHARGE',
      x: ox,
      y: oy,
      targetX: ox,
      targetY: oy,
      angle,
      radius: 16 * vfx.scale,
      spread: Math.PI * 2,
      scale: vfx.scale,
      elapsed: 0,
      duration: 0.19,
      palette: vfx.palette,
      slashCount: 1,
      waveStyle: vfx.statusWaveStyle,
      auraStyle: vfx.statusSelfStyle,
      isCrit: false,
      seed: this.seedCounter++,
    });

    // Partículas elementais convergindo rapidamente para o ponto de disparo
    const moteCount = Math.round(5 + vfx.intensity * 5);
    for (let i = 0; i < moteCount; i++) {
      const a = (Math.PI * 2 * i) / moteCount + Math.random() * 0.4;
      const dist = 18 + Math.random() * 14 * vfx.scale;
      const life = 0.16 + Math.random() * 0.08;
      this.pushParticle({
        x: ox + Math.cos(a) * dist,
        y: oy + Math.sin(a) * dist,
        z: 10 + Math.random() * 8,
        vx: (-Math.cos(a) * dist) / life,
        vy: (-Math.sin(a) * dist) / life,
        vz: 0,
        gravity: 0,
        size: 4,
        spin: a,
        spinSpeed: 8,
        life,
        maxLife: life,
        shape: vfx.particleShape,
        palette: vfx.palette,
      });
    }
  }

  /**
   * 2A. Golpes Físicos / Curta Distância perfeitamente alinhados com a hitbox (x, y, angle, range, spread).
   */
  public spawnMeleeAttack(
    attacker: Fighter,
    move: MoveDefinition,
    x: number,
    y: number,
    angle: number,
    range: number,
    spread: number
  ): ResolvedMoveVfx {
    const vfx = resolveMoveVfx(move);

    // Rastros de velocidade (afterimages) para golpes ágeis como Quick Attack / Aqua Jet / Flame Wheel
    if (vfx.spawnSpeedAfterimages) {
      for (let i = 1; i <= 2; i++) {
        attacker.afterimages.push({
          x: attacker.x - Math.cos(angle) * (i * 11),
          y: attacker.y - Math.sin(angle) * (i * 11),
          z: attacker.z + 2,
          alpha: 0.85 - i * 0.2,
          flipX: attacker.flipX,
          facingDir: attacker.facingDir,
          facingAngle: angle,
          animState: 'ATTACK',
          pokedexNumber: attacker.pokemon.species.pokedex_number,
          tintColor: vfx.palette.primary,
          frameIdx: Math.floor(attacker.animTime * 14),
        });
      }
    }

    const kindMap: Record<ResolvedMoveVfx['meleeStyle'], VfxEffectKind> = {
      SLASH: 'MELEE_SLASH',
      BITE: 'MELEE_BITE',
      SPEED_STRIKE: 'MELEE_SPEED',
      SHOCKWAVE: 'MELEE_SHOCKWAVE',
      IMPACT_STRIKE: 'MELEE_IMPACT',
      WHIP: 'MELEE_WHIP',
    };

    const duration =
      vfx.meleeStyle === 'SHOCKWAVE'
        ? 0.34
        : vfx.meleeStyle === 'BITE'
        ? 0.28
        : 0.26;

    this.pushEffect({
      kind: kindMap[vfx.meleeStyle],
      x,
      y,
      targetX: x + Math.cos(angle) * (range * 0.72),
      targetY: y + Math.sin(angle) * (range * 0.72),
      angle,
      radius: range,
      spread,
      scale: vfx.scale,
      elapsed: 0,
      duration,
      palette: vfx.palette,
      slashCount: vfx.slashCount,
      waveStyle: vfx.statusWaveStyle,
      auraStyle: vfx.statusSelfStyle,
      isCrit: false,
      seed: this.seedCounter++,
    });

    // Partículas elementais varrendo exatamente o arco da hitbox
    const count = Math.round(7 + vfx.intensity * 7);
    for (let i = 0; i < count; i++) {
      const a = angle + (Math.random() - 0.5) * spread * 0.92;
      const startR = range * (0.3 + Math.random() * 0.5);
      const spd = 75 + Math.random() * 145 * vfx.scale;
      const life = 0.2 + Math.random() * 0.16;
      this.pushParticle({
        x: x + Math.cos(a) * startR,
        y: y + Math.sin(a) * startR,
        z: 10 + Math.random() * 10,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        vz: 38 + Math.random() * 55,
        gravity: 190,
        size: Math.round(4 + vfx.intensity * 3),
        spin: a,
        spinSpeed: (Math.random() - 0.5) * 14,
        life,
        maxLife: life,
        shape: vfx.particleShape,
        palette: vfx.palette,
      });
    }

    return vfx;
  }

  /**
   * 2B. Disparo inicial de projéteis especiais (clarão nítido de saída em pixel art).
   */
  public spawnProjectileLaunch(
    x: number,
    y: number,
    angle: number,
    move: MoveDefinition
  ): ResolvedMoveVfx {
    const vfx = resolveMoveVfx(move);

    this.pushEffect({
      kind: 'CAST_CHARGE',
      x,
      y: y - 10,
      targetX: x,
      targetY: y - 10,
      angle,
      radius: 14 * vfx.scale,
      spread: Math.PI * 2,
      scale: vfx.scale,
      elapsed: 0,
      duration: 0.14,
      palette: vfx.palette,
      slashCount: 1,
      waveStyle: vfx.statusWaveStyle,
      auraStyle: vfx.statusSelfStyle,
      isCrit: false,
      seed: this.seedCounter++,
    });

    const sparkCount = Math.round(5 + vfx.intensity * 5);
    for (let i = 0; i < sparkCount; i++) {
      const a = angle + (Math.random() - 0.5) * 0.95;
      const spd = 90 + Math.random() * 130 * vfx.scale;
      const life = 0.16 + Math.random() * 0.14;
      this.pushParticle({
        x,
        y,
        z: 14,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        vz: 16 + Math.random() * 32,
        gravity: 110,
        size: Math.round(4 + vfx.intensity * 2),
        spin: a,
        spinSpeed: 10,
        life,
        maxLife: life,
        shape: vfx.particleShape,
        palette: vfx.palette,
      });
    }

    return vfx;
  }

  /**
   * Atualiza o rastro dinâmico de partículas (chamas, gotas, folhas girando, raios)
   * de todos os projéteis em voo — mantém taxa constante independente do FPS.
   */
  public updateProjectileTrails(projectiles: Projectile[], dt: number): void {
    for (let i = 0; i < projectiles.length; i++) {
      const proj = projectiles[i];
      proj.age = (proj.age ?? 0) + dt;

      const moveDef = proj.moveId ? getMoveById(proj.moveId) : undefined;
      const vfx = moveDef ? resolveMoveVfx(moveDef) : null;
      const preset = getElementalVfxPreset(proj.moveType ?? moveDef?.type);
      const palette = vfx ? vfx.palette : preset.palette;
      const style: ProjectileVfxStyle = proj.vfxStyle ?? vfx?.projectileStyle ?? preset.defaultProjectileStyle;
      const scale = proj.vfxScale ?? vfx?.scale ?? 1.0;
      const interval = vfx ? vfx.trailInterval : 0.036;

      proj.trailAccum = (proj.trailAccum ?? 0) + dt;
      if (proj.trailAccum < interval) continue;
      proj.trailAccum = 0;

      const moveAngle = Math.atan2(proj.vy, proj.vx);
      const backX = -Math.cos(moveAngle);
      const backY = -Math.sin(moveAngle);
      const perpX = -backY;
      const perpY = backX;

      // Fluxo contínuo e denso de chamas/energia para golpes fortes (Flamethrower, Fire Blast, Solar Beam)
      if (style === 'FLAME_STREAM') {
        const jitter = (Math.random() - 0.5) * 8 * scale;
        this.pushEffect({
          kind: 'FLAME_PUFF',
          x: proj.x + backX * 6 + perpX * jitter,
          y: proj.y - proj.z + backY * 6 + perpY * jitter,
          targetX: proj.x,
          targetY: proj.y,
          angle: moveAngle,
          radius: (proj.radius * 0.95 + 3) * Math.min(1.35, scale),
          spread: Math.PI * 2,
          scale,
          elapsed: 0,
          duration: 0.22,
          palette,
          slashCount: 1,
          waveStyle: 'ENERGY_WAVE',
          auraStyle: 'STAT_UP',
          isCrit: false,
          seed: this.seedCounter++,
        });
      }

      const trailCount = style === 'FLAME_STREAM' || style === 'WATER_JET' || style === 'LIGHTNING' ? 2 : 1;
      for (let k = 0; k < trailCount; k++) {
        const lateral = (Math.random() - 0.5) * (proj.radius * 1.15);
        const life = style === 'BUBBLE' ? 0.34 : 0.22 + Math.random() * 0.14;
        const driftSpd = 24 + Math.random() * 52;
        this.pushParticle({
          x: proj.x + backX * 4 + perpX * lateral,
          y: proj.y + backY * 4 + perpY * lateral,
          z: proj.z + (Math.random() - 0.5) * 4,
          vx: backX * driftSpd + perpX * (Math.random() - 0.5) * 46,
          vy: backY * driftSpd + perpY * (Math.random() - 0.5) * 46,
          vz: style === 'FLAME' || style === 'FLAME_STREAM' ? 35 + Math.random() * 35 : style === 'WATER_JET' || style === 'BUBBLE' ? 24 : 8,
          gravity: style === 'WATER_JET' || style === 'EARTH_SHOT' ? 170 : style === 'FLAME' || style === 'FLAME_STREAM' ? -30 : 40,
          size: Math.max(4, Math.round(4 * scale + (k === 0 ? 1 : 0))),
          spin: moveAngle + Math.random() * Math.PI,
          spinSpeed: style === 'LEAF_SPIN' || style === 'WIND_BLADE' ? 16 : 6,
          life,
          maxLife: life,
          shape: vfx?.particleShape ?? preset.particleShape,
          palette,
        });
      }
    }
  }

  /**
   * Explosão ao colidir ou dissipação nítida ao atingir o alcance máximo de um projétil.
   */
  public spawnProjectileImpact(
    proj: Projectile,
    outcome: 'HIT_FIGHTER' | 'HIT_OBSTACLE' | 'EXPIRED'
  ): void {
    const moveDef = proj.moveId ? getMoveById(proj.moveId) : undefined;
    const vfx = moveDef ? resolveMoveVfx(moveDef) : null;
    const preset = getElementalVfxPreset(proj.moveType ?? moveDef?.type);
    const palette = vfx ? vfx.palette : preset.palette;
    const scale = proj.vfxScale ?? vfx?.scale ?? 1.0;

    if (outcome === 'EXPIRED') {
      // Dissipação limpa no alcance máximo (sem desaparecer abruptamente)
      this.pushEffect({
        kind: 'DISSIPATE',
        x: proj.x,
        y: proj.y - proj.z,
        targetX: proj.x,
        targetY: proj.y - proj.z,
        angle: Math.atan2(proj.vy, proj.vx),
        radius: Math.max(12, proj.radius * 1.6 * scale),
        spread: Math.PI * 2,
        scale,
        elapsed: 0,
        duration: 0.22,
        palette,
        slashCount: 1,
        waveStyle: 'ENERGY_WAVE',
        auraStyle: 'STAT_UP',
        isCrit: false,
        seed: this.seedCounter++,
      });

      const puffs = 5;
      for (let i = 0; i < puffs; i++) {
        const a = (Math.PI * 2 * i) / puffs + Math.random() * 0.4;
        const spd = 35 + Math.random() * 55;
        const life = 0.2 + Math.random() * 0.12;
        this.pushParticle({
          x: proj.x,
          y: proj.y,
          z: proj.z,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd,
          vz: 18,
          gravity: 50,
          size: 4,
          spin: a,
          spinSpeed: 8,
          life,
          maxLife: life,
          shape: vfx?.particleShape ?? preset.particleShape,
          palette,
        });
      }
      return;
    }

    const isBig = outcome === 'HIT_FIGHTER' && (Boolean(proj.heavy) || Boolean(proj.isCrit) || (proj.typeMultiplier ?? 1) >= 2);
    this.spawnHitFeedback(
      proj.x,
      proj.y - proj.z * 0.45,
      proj.moveType ?? moveDef?.type ?? 'Normal',
      moveDef?.power ?? (proj.heavy ? 90 : 50),
      Boolean(proj.isCrit),
      proj.typeMultiplier ?? 1,
      isBig ? scale * 1.15 : scale
    );
  }

  /**
   * Feedback de impacto FireRed + Emerald: starburst branco/elemental + faíscas dinâmicas.
   */
  public spawnHitFeedback(
    x: number,
    y: number,
    moveType: string | null | undefined,
    power: number,
    isCrit = false,
    typeMultiplier = 1,
    scaleOverride?: number
  ): void {
    const preset = getElementalVfxPreset(moveType);
    const intensity = Math.max(0, Math.min(1, (power - 20) / 95));
    const scale =
      (scaleOverride ?? (0.88 + intensity * 0.5)) *
      (isCrit ? 1.25 : typeMultiplier >= 2 ? 1.16 : 1.0);

    this.pushEffect({
      kind: 'IMPACT_BURST',
      x,
      y: y - 10,
      targetX: x,
      targetY: y - 10,
      angle: Math.random() * Math.PI * 2,
      radius: (18 + intensity * 14) * scale,
      spread: Math.PI * 2,
      scale,
      elapsed: 0,
      duration: isCrit ? 0.28 : 0.22,
      palette: preset.palette,
      slashCount: 1,
      waveStyle: 'ENERGY_WAVE',
      auraStyle: 'STAT_UP',
      isCrit,
      seed: this.seedCounter++,
    });

    const count = Math.min(18, Math.round((8 + intensity * 7) * (isCrit ? 1.3 : 1)));
    for (let i = 0; i < count; i++) {
      const a = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.35;
      const spd = (75 + Math.random() * 145) * scale;
      const life = 0.2 + Math.random() * 0.18;
      this.pushParticle({
        x,
        y,
        z: 10 + Math.random() * 10,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        vz: 45 + Math.random() * 85,
        gravity: 220,
        size: Math.max(4, Math.round((4 + intensity * 2.5) * (i % 3 === 0 ? 1.25 : 1))),
        spin: a,
        spinSpeed: (Math.random() - 0.5) * 16,
        life,
        maxLife: life,
        shape: i % 4 === 0 ? 'STAR' : preset.particleShape,
        palette: preset.palette,
      });
    }
  }

  /**
   * 2C. Golpes de Status no Usuário (buffs, cura, Focus Energy, Swords Dance, Leech Seed).
   */
  public spawnStatusSelf(
    caster: Fighter,
    move: MoveDefinition,
    target?: Fighter
  ): ResolvedMoveVfx {
    const vfx = resolveMoveVfx(move);
    const auraPalette: PixelVfxPalette =
      vfx.statusSelfStyle === 'HEAL'
        ? {
            core: '#ffffff',
            bright: '#bbf7d0',
            primary: '#4ade80',
            dark: '#15803d',
            outline: '#092412',
          }
        : vfx.palette;

    this.pushEffect({
      kind: 'STATUS_AURA',
      x: caster.x,
      y: caster.y,
      targetX: caster.x,
      targetY: caster.y,
      angle: 0,
      radius: 36 * vfx.scale,
      spread: Math.PI * 2,
      scale: vfx.scale,
      elapsed: 0,
      duration: vfx.statusSelfStyle === 'SWORDS_DANCE' ? 0.56 : 0.48,
      palette: auraPalette,
      slashCount: 1,
      waveStyle: vfx.statusWaveStyle,
      auraStyle: vfx.statusSelfStyle,
      isCrit: false,
      seed: this.seedCounter++,
    });

    // Leech Seed: arremessa sementes pixeladas em arco até o oponente + orbes de cura
    if (vfx.statusSelfStyle === 'LEECH_SEED' && target) {
      this.pushEffect({
        kind: 'LEECH_SEEDS',
        x: caster.x,
        y: caster.y - 12,
        targetX: target.x,
        targetY: target.y - 12,
        angle: Math.atan2(target.y - caster.y, target.x - caster.x),
        radius: 16,
        spread: 0,
        scale: 1,
        elapsed: 0,
        duration: 0.44,
        palette: auraPalette,
        slashCount: 1,
        waveStyle: 'SPORE_CLOUD',
        auraStyle: 'LEECH_SEED',
        isCrit: false,
        seed: this.seedCounter++,
      });
    }

    const shape: ParticlePixelShape =
      vfx.statusSelfStyle === 'HEAL'
        ? 'CROSS'
        : vfx.statusSelfStyle === 'STAT_UP' || vfx.statusSelfStyle === 'CRIT_FOCUS'
        ? 'CHEVRON_UP'
        : vfx.particleShape;

    for (let i = 0; i < 10; i++) {
      const a = (Math.PI * 2 * i) / 10;
      const r = 10 + Math.random() * 18;
      const life = 0.38 + Math.random() * 0.2;
      this.pushParticle({
        x: caster.x + Math.cos(a) * r,
        y: caster.y + Math.sin(a) * r * 0.55,
        z: 4 + Math.random() * 8,
        vx: Math.cos(a) * 10,
        vy: Math.sin(a) * 6,
        vz: 68 + Math.random() * 44,
        gravity: -15,
        size: 6,
        spin: 0,
        spinSpeed: 0,
        life,
        maxLife: life,
        shape,
        palette: auraPalette,
      });
    }

    return vfx;
  }

  /**
   * 2C. Golpes de Status em Área / Cone (Growl, Tail Whip, Thunder Wave, Stun Spore, Sand-Attack).
   */
  public spawnStatusWave(
    originX: number,
    originY: number,
    angle: number,
    range: number,
    spread: number,
    move: MoveDefinition
  ): ResolvedMoveVfx {
    const vfx = resolveMoveVfx(move);

    this.pushEffect({
      kind: 'STATUS_WAVE',
      x: originX,
      y: originY,
      targetX: originX + Math.cos(angle) * range,
      targetY: originY + Math.sin(angle) * range,
      angle,
      radius: range,
      spread,
      scale: vfx.scale,
      elapsed: 0,
      duration: 0.38,
      palette: vfx.palette,
      slashCount: 3,
      waveStyle: vfx.statusWaveStyle,
      auraStyle: 'STAT_DOWN',
      isCrit: false,
      seed: this.seedCounter++,
    });

    const pCount = vfx.statusWaveStyle === 'SPORE_CLOUD' ? 14 : 9;
    for (let i = 0; i < pCount; i++) {
      const a = angle + (Math.random() - 0.5) * spread * 0.9;
      const spd = (range / 0.38) * (0.45 + Math.random() * 0.55);
      const life = 0.3 + Math.random() * 0.2;
      this.pushParticle({
        x: originX + Math.cos(a) * 14,
        y: originY + Math.sin(a) * 14,
        z: 10 + Math.random() * 12,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        vz: 14 + Math.random() * 20,
        gravity: 35,
        size: 5,
        spin: a,
        spinSpeed: 8,
        life,
        maxLife: life,
        shape: vfx.particleShape,
        palette: vfx.palette,
      });
    }

    return vfx;
  }

  /**
   * Aura descendente pixelada no alvo afetado por debuffs (Growl, Tail Whip, Leer, etc.).
   */
  public spawnStatusDebuffOnTarget(target: Fighter, move: MoveDefinition): void {
    const vfx = resolveMoveVfx(move);
    const debuffPalette: PixelVfxPalette =
      move.effect?.kind === 'STATUS'
        ? vfx.palette
        : {
            core: '#ffffff',
            bright: '#93c5fd',
            primary: '#3b82f6',
            dark: '#1d4ed8',
            outline: '#0c1c45',
          };

    this.pushEffect({
      kind: 'STATUS_AURA',
      x: target.x,
      y: target.y,
      targetX: target.x,
      targetY: target.y,
      angle: 0,
      radius: 32,
      spread: Math.PI * 2,
      scale: 1,
      elapsed: 0,
      duration: 0.44,
      palette: debuffPalette,
      slashCount: 1,
      waveStyle: vfx.statusWaveStyle,
      auraStyle: 'STAT_DOWN',
      isCrit: false,
      seed: this.seedCounter++,
    });

    const shape: ParticlePixelShape =
      move.effect?.kind === 'STATUS' ? vfx.particleShape : 'CHEVRON_DOWN';
    for (let i = 0; i < 8; i++) {
      const a = (Math.PI * 2 * i) / 8;
      const r = 10 + Math.random() * 14;
      const life = 0.36 + Math.random() * 0.16;
      this.pushParticle({
        x: target.x + Math.cos(a) * r,
        y: target.y + Math.sin(a) * r * 0.5,
        z: 34 + Math.random() * 12,
        vx: 0,
        vy: 0,
        vz: -78 - Math.random() * 26,
        gravity: 30,
        size: 6,
        spin: 0,
        spinSpeed: 0,
        life,
        maxLife: life,
        shape,
        palette: debuffPalette,
      });
    }
  }

  /**
   * Atualiza todos os efeitos e partículas com swap-and-pop O(1).
   */
  public update(dt: number): void {
    const effects = this.effects;
    for (let i = effects.length - 1; i >= 0; i--) {
      const fx = effects[i];
      fx.elapsed += dt;
      if (fx.elapsed >= fx.duration) {
        const last = effects.length - 1;
        if (i !== last) effects[i] = effects[last];
        effects.pop();
      }
    }

    const particles = this.particles;
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z = Math.max(0, p.z + p.vz * dt);
      p.vz -= p.gravity * dt;
      p.spin += p.spinSpeed * dt;
      p.life -= dt;
      if (p.life <= 0) {
        const last = particles.length - 1;
        if (i !== last) particles[i] = particles[last];
        particles.pop();
      }
    }
  }

  /**
   * Camada de solo (desenhada ABAIXO dos Pokémons): bordas de hitbox, ondas de choque,
   * ondas sonoras e anéis de aura no chão.
   */
  public renderGroundLayer(ctx: CanvasRenderingContext2D): void {
    if (this.effects.length === 0) return;

    ctx.save();
    ctx.imageSmoothingEnabled = false;

    for (let i = 0; i < this.effects.length; i++) {
      const fx = this.effects[i];
      const p = clamp01(fx.elapsed / Math.max(0.01, fx.duration));
      const fade = 1 - p;

      if (
        fx.kind === 'MELEE_SLASH' ||
        fx.kind === 'MELEE_BITE' ||
        fx.kind === 'MELEE_SPEED' ||
        fx.kind === 'MELEE_IMPACT' ||
        fx.kind === 'MELEE_WHIP'
      ) {
        // Arco nítido em pixel art alinhado exatamente à hitbox real do golpe físico
        const startA = fx.angle - fx.spread * 0.5;
        const endA = fx.angle + fx.spread * 0.5;
        ctx.globalAlpha = fade * 0.42;
        pxArcBlocks(ctx, fx.x, fx.y, fx.radius, startA, endA, 4, fx.palette.primary, fx.palette.outline);
      } else if (fx.kind === 'MELEE_SHOCKWAVE') {
        const startA = fx.angle - fx.spread * 0.5;
        const endA = fx.angle + fx.spread * 0.5;
        const waveR = Math.max(12, fx.radius * (0.25 + p * 0.75));
        ctx.globalAlpha = fade * 0.9;
        pxArcBlocks(ctx, fx.x, fx.y, waveR, startA, endA, 6, fx.palette.bright, fx.palette.outline);
        pxArcBlocks(ctx, fx.x, fx.y, waveR * 0.68, startA, endA, 4, fx.palette.primary);

        // Rachaduras pixeladas no solo dentro do cone
        ctx.globalAlpha = fade * 0.78;
        for (let rIdx = -1; rIdx <= 1; rIdx++) {
          const rayA = fx.angle + rIdx * (fx.spread * 0.28);
          const midR = fx.radius * 0.5 * p;
          const endR = fx.radius * 0.96 * Math.min(1, p * 1.3);
          const midX = fx.x + Math.cos(rayA) * midR + Math.sin(rayA) * (rIdx * 5);
          const midY = fx.y + Math.sin(rayA) * midR - Math.cos(rayA) * (rIdx * 5);
          pxSegment(ctx, fx.x + Math.cos(rayA) * 10, fx.y + Math.sin(rayA) * 10, midX, midY, 4, fx.palette.dark, fx.palette.outline);
          pxSegment(ctx, midX, midY, fx.x + Math.cos(rayA) * endR, fx.y + Math.sin(rayA) * endR, 2, fx.palette.bright, fx.palette.outline);
        }
      } else if (fx.kind === 'STATUS_WAVE') {
        const startA = fx.angle - fx.spread * 0.5;
        const endA = fx.angle + fx.spread * 0.5;

        if (fx.waveStyle === 'SONIC_WAVE') {
          // 3 arcos sonoros pixelados expandindo no cone (Growl / Screech / Tail Whip)
          for (let w = 0; w < 3; w++) {
            const wp = clamp01(p * 1.35 - w * 0.2);
            if (wp <= 0) continue;
            const r = Math.max(14, fx.radius * wp);
            ctx.globalAlpha = (1 - wp * 0.8) * fade;
            pxArcBlocks(ctx, fx.x, fx.y, r, startA, endA, 4, fx.palette.core, fx.palette.outline);
            pxArcBlocks(ctx, fx.x, fx.y, Math.max(8, r - 4), startA, endA, 2, fx.palette.primary);
          }
        } else if (fx.waveStyle === 'ELECTRIC_WAVE') {
          // Ondas elétricas zigue-zague dentro do cone (Thunder Wave)
          const r = fx.radius * (0.28 + p * 0.72);
          ctx.globalAlpha = fade * 0.95;
          const x1 = fx.x + Math.cos(startA) * r;
          const y1 = fx.y + Math.sin(startA) * r;
          const x2 = fx.x + Math.cos(endA) * r;
          const y2 = fx.y + Math.sin(endA) * r;
          pxLightningChain(ctx, x1, y1, x2, y2, 6, 8, 2, fx.seed + Math.floor(fx.elapsed * 22), fx.palette);
        } else {
          // Nuvem de esporos / areia / onda elemental no cone
          const r = Math.max(16, fx.radius * (0.22 + p * 0.78));
          ctx.globalAlpha = fade * 0.72;
          pxArcBlocks(ctx, fx.x, fx.y, r, startA, endA, 4, fx.palette.primary, fx.palette.outline);
          pxArcBlocks(ctx, fx.x, fx.y, r * 0.65, startA, endA, 4, fx.palette.bright);
        }
      } else if (fx.kind === 'STATUS_AURA') {
        const ringR = fx.radius * (0.65 + Math.sin(p * Math.PI) * 0.35);
        ctx.globalAlpha = fade * 0.9;
        pxArcBlocks(ctx, fx.x, fx.y + 5, ringR, 0, Math.PI * 2, 4, fx.palette.primary, fx.palette.outline, 0.48);
        pxArcBlocks(ctx, fx.x, fx.y + 5, ringR * 0.72, 0, Math.PI * 2, 2, fx.palette.core, undefined, 0.48);
      }
    }

    ctx.restore();
  }

  /**
   * Renderiza cada projétil em pixel art nítida de acordo com seu preset elemental e estilo.
   */
  public renderProjectile(ctx: CanvasRenderingContext2D, proj: Projectile): void {
    const moveDef = proj.moveId ? getMoveById(proj.moveId) : undefined;
    const vfx = moveDef ? resolveMoveVfx(moveDef) : null;
    const preset = getElementalVfxPreset(proj.moveType ?? moveDef?.type);
    const palette = vfx ? vfx.palette : preset.palette;
    const style: ProjectileVfxStyle = proj.vfxStyle ?? vfx?.projectileStyle ?? preset.defaultProjectileStyle;
    const scale = proj.vfxScale ?? vfx?.scale ?? 1.0;

    const px = snap2(proj.x);
    const py = snap2(proj.y - proj.z);
    const angle = Math.atan2(proj.vy, proj.vx);
    const age = proj.age ?? 0;
    const r = Math.max(6, Math.round(proj.radius * Math.max(0.88, Math.min(1.25, scale))));

    ctx.save();
    ctx.imageSmoothingEnabled = false;

    // Sombra pixelada no solo ancorando profundidade 2.5D
    ctx.fillStyle = 'rgba(8, 20, 12, 0.32)';
    const shW = Math.max(6, snap2(r * 1.6));
    const shH = Math.max(4, snap2(r * 0.65));
    ctx.fillRect(px - shW * 0.5, snap2(proj.y + 6) - shH * 0.5, shW, shH);

    switch (style) {
      case 'FLAME':
      case 'FLAME_STREAM': {
        const flicker = Math.floor(age * 24) % 3;
        const backX = -Math.cos(angle);
        const backY = -Math.sin(angle);
        const tailLen = (style === 'FLAME_STREAM' ? r * 1.7 : r * 1.1) + flicker * 2;
        // Cauda de chama atrás da cabeça
        pxDisc(ctx, px + backX * tailLen, py + backY * tailLen, Math.max(4, r * 0.65), palette.dark, palette.outline);
        pxDisc(ctx, px + backX * (tailLen * 0.5), py + backY * (tailLen * 0.5), Math.max(5, r * 0.85), palette.primary, palette.outline);
        // Cabeça de fogo vibrante + núcleo branco
        pxDisc(ctx, px, py, r + (flicker === 1 ? 2 : 0), palette.bright, palette.outline);
        pxDisc(ctx, px + Math.cos(angle) * 2, py + Math.sin(angle) * 2, Math.max(3, r * 0.52), palette.core);
        break;
      }

      case 'WATER_JET': {
        const backX = -Math.cos(angle);
        const backY = -Math.sin(angle);
        const perpX = -backY;
        const perpY = backX;
        const crestWave = Math.sin(age * 28) * 2;
        // Corpo alongado do jato de água com cristas laterais de espuma
        pxSegment(ctx, px + backX * (r * 2.1), py + backY * (r * 2.1), px, py, Math.max(6, r * 1.1), palette.primary, palette.outline);
        pxDisc(ctx, px, py, r, palette.bright, palette.outline);
        pxDisc(ctx, px + Math.cos(angle) * 2, py + Math.sin(angle) * 2, Math.max(3, r * 0.55), palette.core);
        pxRect(ctx, px + backX * r + perpX * (r * 0.7 + crestWave) - 2, py + backY * r + perpY * (r * 0.7 + crestWave) - 2, 4, 4, palette.core);
        pxRect(ctx, px + backX * r - perpX * (r * 0.7 - crestWave) - 2, py + backY * r - perpY * (r * 0.7 - crestWave) - 2, 4, 4, palette.core);
        break;
      }

      case 'BUBBLE': {
        const wobble = Math.sin(age * 18) * 1.5;
        pxDisc(ctx, px, py, r + wobble, palette.primary, palette.outline);
        pxDisc(ctx, px, py, Math.max(4, r - 2), palette.bright);
        // Brilho especular clássico de bolha GBA (quadrado branco 2x2 ou 4x4)
        const glint = r >= 10 ? 4 : 2;
        pxRect(ctx, px - r * 0.45, py - r * 0.45, glint, glint, palette.core);
        break;
      }

      case 'LEAF_SPIN': {
        const spin = age * 18;
        ctx.translate(px, py);
        ctx.rotate(spin);
        const lw = Math.max(10, r * 1.9);
        const lh = Math.max(6, r * 1.05);
        // Contorno escuro da folha afiada
        pxRect(ctx, -lw * 0.5 - 2, -lh * 0.5, lw + 4, lh, palette.outline);
        pxRect(ctx, -lw * 0.35, -lh * 0.5 - 2, lw * 0.7, lh + 4, palette.outline);
        // Corpo verde vibrante + nervura clara
        pxRect(ctx, -lw * 0.5, -lh * 0.5 + 2, lw, Math.max(2, lh - 4), palette.primary);
        pxRect(ctx, -lw * 0.3, -lh * 0.5, lw * 0.6, lh, palette.bright);
        pxRect(ctx, -lw * 0.35, -1, lw * 0.7, 2, palette.core);
        break;
      }

      case 'LIGHTNING': {
        const backX = -Math.cos(angle);
        const backY = -Math.sin(angle);
        const boltLen = r * 2.8;
        const tailX = px + backX * boltLen;
        const tailY = py + backY * boltLen;
        const flickerSeed = proj.id + Math.floor(age * 28);
        pxLightningChain(ctx, tailX, tailY, px + Math.cos(angle) * 4, py + Math.sin(angle) * 4, 4, 6 * scale, Math.max(3, r * 0.35), flickerSeed, palette);
        pxStarburst(ctx, px, py, Math.max(7, r * 0.95), 4, age * 14, palette);
        break;
      }

      case 'WIND_BLADE': {
        const spin = age * 16;
        pxArcBlocks(ctx, px, py, r * 1.1, spin - 1.3, spin + 1.3, 4, palette.bright, palette.outline);
        pxArcBlocks(ctx, px, py, r * 0.8, spin - 0.9, spin + 0.9, 2, palette.core);
        break;
      }

      case 'TOXIC_GLOB': {
        const pulse = Math.sin(age * 20) * 1.5;
        pxDisc(ctx, px, py, r + pulse, palette.primary, palette.outline);
        pxDisc(ctx, px - 2, py - 2, Math.max(3, r * 0.45), palette.bright);
        pxRect(ctx, px + 2, py - 4, 2, 2, '#bef264');
        pxRect(ctx, px - 4, py + 2, 2, 2, palette.core);
        break;
      }

      case 'ICE_SHARD': {
        ctx.translate(px, py);
        ctx.rotate(angle);
        const len = Math.max(12, r * 2.1);
        const wid = Math.max(6, r * 1.1);
        ctx.fillStyle = palette.outline;
        ctx.beginPath();
        ctx.moveTo(len * 0.65 + 2, 0);
        ctx.lineTo(0, wid * 0.5 + 2);
        ctx.lineTo(-len * 0.55 - 2, 0);
        ctx.lineTo(0, -wid * 0.5 - 2);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = palette.primary;
        ctx.beginPath();
        ctx.moveTo(len * 0.65, 0);
        ctx.lineTo(0, wid * 0.5);
        ctx.lineTo(-len * 0.55, 0);
        ctx.lineTo(0, -wid * 0.5);
        ctx.closePath();
        ctx.fill();

        pxRect(ctx, -2, -2, Math.max(4, len * 0.36), 4, palette.core);
        break;
      }

      case 'SHADOW_ORB': {
        const pulse = Math.floor(age * 16) % 2 === 0 ? 2 : 0;
        pxDisc(ctx, px, py, r + pulse, palette.primary, palette.outline);
        pxDisc(ctx, px, py, Math.max(4, r * 0.62), '#120826', palette.bright);
        pxRect(ctx, px - 2, py - 2, 4, 4, palette.core);
        break;
      }

      case 'EARTH_SHOT': {
        const spin = age * 12;
        ctx.translate(px, py);
        ctx.rotate(spin);
        const s = Math.max(10, r * 1.5);
        pxRect(ctx, -s * 0.5 - 2, -s * 0.5 - 2, s + 4, s + 4, palette.outline);
        pxRect(ctx, -s * 0.5, -s * 0.5, s, s, palette.dark);
        pxRect(ctx, -s * 0.4, -s * 0.4, s * 0.65, s * 0.55, palette.primary);
        pxRect(ctx, -s * 0.3, -s * 0.3, 4, 4, palette.bright);
        break;
      }

      case 'PSY_RING':
      default: {
        const ringPulse = (age * 18) % 4;
        pxDisc(ctx, px, py, r, palette.primary, palette.outline);
        pxArcBlocks(ctx, px, py, r + 2 + ringPulse, 0, Math.PI * 2, 2, palette.bright);
        pxDisc(ctx, px, py, Math.max(3, r * 0.48), palette.core);
        break;
      }
    }

    ctx.restore();
  }

  /**
   * Camada superior (desenhada ACIMA dos Pokémons): cortes, mordidas, clarões de cast,
   * explosões de impacto, auras subindo/descendo e partículas elementais nítidas.
   */
  public renderOverlayLayer(ctx: CanvasRenderingContext2D): void {
    if (this.effects.length === 0 && this.particles.length === 0) return;

    ctx.save();
    ctx.imageSmoothingEnabled = false;

    for (let i = 0; i < this.effects.length; i++) {
      this.drawOverlayEffect(ctx, this.effects[i]);
    }

    for (let i = 0; i < this.particles.length; i++) {
      this.drawPixelParticle(ctx, this.particles[i]);
    }

    ctx.restore();
  }

  private drawOverlayEffect(ctx: CanvasRenderingContext2D, fx: VfxEffect): void {
    const p = clamp01(fx.elapsed / Math.max(0.01, fx.duration));
    const fade = 1 - p;

    switch (fx.kind) {
      case 'CAST_CHARGE': {
        const r = Math.max(4, fx.radius * (1 - p * 0.55));
        ctx.globalAlpha = Math.sin(p * Math.PI) * 0.95;
        pxStarburst(ctx, fx.x, fx.y, r, 4, p * 4, fx.palette);
        pxArcBlocks(ctx, fx.x, fx.y, r * 1.15, 0, Math.PI * 2, 2, fx.palette.bright);
        break;
      }

      case 'MELEE_SLASH': {
        // 2 a 3 cortes pixelados escalonados varrendo exatamente o arco da hitbox
        const startA = fx.angle - fx.spread * 0.48;
        const endA = fx.angle + fx.spread * 0.48;
        const count = Math.max(2, Math.min(3, fx.slashCount));

        for (let s = 0; s < count; s++) {
          const localP = clamp01(p * 1.45 - s * 0.16);
          if (localP <= 0) continue;
          const rOffset = fx.radius * (0.62 + s * 0.16);
          const sweepHead = startA + (endA - startA) * Math.min(1, localP * 1.25);
          const sweepTail = startA + (endA - startA) * Math.max(0, localP - 0.58);
          if (sweepHead <= sweepTail) continue;

          ctx.globalAlpha = (1 - localP * 0.65) * Math.min(1, fade * 1.4);
          pxArcBlocks(ctx, fx.x, fx.y - 8, rOffset, sweepTail, sweepHead, 6, fx.palette.primary, fx.palette.outline);
          pxArcBlocks(ctx, fx.x, fx.y - 8, rOffset, sweepTail, sweepHead, 2, fx.palette.core);
        }
        break;
      }

      case 'MELEE_BITE': {
        // Mandíbulas pixeladas (presas superiores e inferiores) fechando no ponto de impacto
        const cx = fx.targetX;
        const cy = fx.targetY - 10;
        const chompP = clamp01(p * 1.7);
        const gap = Math.max(2, (1 - chompP) * 20 * fx.scale);
        const jawW = 24 * fx.scale;
        const teeth = 4;

        ctx.globalAlpha = fade * 1.15 > 1 ? 1 : fade * 1.15;
        ctx.save();
        ctx.translate(snap2(cx), snap2(cy));

        for (let t = 0; t < teeth; t++) {
          const tx = -jawW * 0.5 + (jawW / (teeth - 1)) * t;
          const fangH = (t === 0 || t === teeth - 1 ? 10 : 7) * fx.scale;
          // Presas superiores descendo
          pxRect(ctx, tx - 3, -gap - fangH - 2, 6, fangH + 2, fx.palette.outline);
          pxRect(ctx, tx - 2, -gap - fangH, 4, fangH, fx.palette.core);
          pxRect(ctx, tx - 2, -gap - fangH, 4, 3, fx.palette.bright);

          // Presas inferiores subindo
          pxRect(ctx, tx - 3, gap, 6, fangH + 2, fx.palette.outline);
          pxRect(ctx, tx - 2, gap, 4, fangH, fx.palette.core);
          pxRect(ctx, tx - 2, gap + fangH - 3, 4, 3, fx.palette.primary);
        }
        ctx.restore();

        // Clarão de mordida no instante em que fecha
        if (p >= 0.35) {
          const burstP = (p - 0.35) / 0.65;
          ctx.globalAlpha = (1 - burstP) * 0.95;
          pxStarburst(ctx, cx, cy, (14 + burstP * 10) * fx.scale, 6, fx.angle, fx.palette);
        }
        break;
      }

      case 'MELEE_SPEED': {
        // Linhas de velocidade pixeladas + seta de impacto cruzando o alcance
        const dirX = Math.cos(fx.angle);
        const dirY = Math.sin(fx.angle);
        const perpX = -dirY;
        const perpY = dirX;
        const tipDist = fx.radius * Math.min(1, 0.35 + p * 0.85);

        ctx.globalAlpha = fade * 0.95;
        for (let line = -1; line <= 1; line++) {
          const lat = line * 11 * fx.scale;
          const startD = Math.max(8, tipDist - 42 * fx.scale);
          const x1 = fx.x + dirX * startD + perpX * lat;
          const y1 = fx.y - 10 + dirY * startD + perpY * lat;
          const x2 = fx.x + dirX * tipDist + perpX * (lat * 0.4);
          const y2 = fx.y - 10 + dirY * tipDist + perpY * (lat * 0.4);
          pxSegment(ctx, x1, y1, x2, y2, line === 0 ? 4 : 2, line === 0 ? fx.palette.core : fx.palette.bright, fx.palette.outline);
        }

        const headX = fx.x + dirX * tipDist;
        const headY = fx.y - 10 + dirY * tipDist;
        pxStarburst(ctx, headX, headY, 14 * fx.scale * (1 - p * 0.3), 4, fx.angle, fx.palette);
        break;
      }

      case 'MELEE_WHIP': {
        // Chicote de vinha pixelado estalando através do cone
        const startA = fx.angle - fx.spread * 0.45;
        const endA = fx.angle + fx.spread * 0.45;
        const sweepA = startA + (endA - startA) * Math.min(1, p * 1.4);
        const tipX = fx.x + Math.cos(sweepA) * fx.radius * 0.92;
        const tipY = fx.y - 8 + Math.sin(sweepA) * fx.radius * 0.92;
        const midA = (fx.angle + sweepA) * 0.5;
        const midX = fx.x + Math.cos(midA) * fx.radius * 0.5;
        const midY = fx.y - 12 + Math.sin(midA) * fx.radius * 0.5;

        ctx.globalAlpha = fade * 0.98;
        pxSegment(ctx, fx.x, fx.y - 8, midX, midY, 4, fx.palette.dark, fx.palette.outline);
        pxSegment(ctx, midX, midY, tipX, tipY, 4, fx.palette.primary, fx.palette.outline);
        pxStarburst(ctx, tipX, tipY, 11 * fx.scale * fade, 4, sweepA, fx.palette);
        break;
      }

      case 'MELEE_IMPACT':
      case 'MELEE_SHOCKWAVE': {
        const cx = fx.targetX;
        const cy = fx.targetY - 10;
        const burstR = (16 + p * 16) * fx.scale;
        ctx.globalAlpha = fade * 0.95;
        pxStarburst(ctx, cx, cy, burstR, 6, fx.angle + p * 1.2, fx.palette);
        pxArcBlocks(ctx, cx, cy, burstR * 1.08, 0, Math.PI * 2, 4, fx.palette.bright, fx.palette.outline);
        break;
      }

      case 'FLAME_PUFF': {
        const r = Math.max(4, fx.radius * (1 - p * 0.55));
        ctx.globalAlpha = fade * 0.92;
        pxDisc(ctx, fx.x, fx.y, r, p < 0.35 ? fx.palette.bright : fx.palette.primary, fx.palette.outline);
        if (p < 0.5) {
          pxDisc(ctx, fx.x, fx.y, Math.max(2, r * 0.45), fx.palette.core);
        }
        break;
      }

      case 'IMPACT_BURST': {
        const r = fx.radius * (0.45 + p * 0.72);
        ctx.globalAlpha = fade * 0.98;
        pxStarburst(ctx, fx.x, fx.y, r, fx.isCrit ? 8 : 6, fx.angle + p * 0.8, fx.palette);
        pxArcBlocks(ctx, fx.x, fx.y, r * 1.15, 0, Math.PI * 2, fx.isCrit ? 4 : 2, fx.palette.core, fx.palette.outline);
        break;
      }

      case 'DISSIPATE': {
        const r = fx.radius * (0.4 + p * 0.65);
        ctx.globalAlpha = fade * 0.82;
        pxArcBlocks(ctx, fx.x, fx.y, r, 0, Math.PI * 2, 2, fx.palette.bright, fx.palette.outline);
        break;
      }

      case 'STATUS_AURA': {
        // Pilares de luz pixelados subindo (buff/cura) ou descendo (debuff) + espadas em Swords Dance
        ctx.globalAlpha = Math.sin(p * Math.PI) * 0.9;
        if (fx.auraStyle === 'SWORDS_DANCE') {
          for (let s = 0; s < 4; s++) {
            const a = p * Math.PI * 3.5 + (Math.PI * 2 * s) / 4;
            const sx = fx.x + Math.cos(a) * 26;
            const sy = fx.y - 16 + Math.sin(a) * 11;
            pxRect(ctx, sx - 2, sy - 10, 4, 14, fx.palette.outline);
            pxRect(ctx, sx - 1, sy - 9, 2, 11, fx.palette.core);
            pxRect(ctx, sx - 4, sy + 1, 8, 2, fx.palette.bright);
          }
        } else if (fx.auraStyle === 'PROTECT_SHIELD') {
          const shieldR = 26 * fx.scale;
          pxArcBlocks(ctx, fx.x, fx.y - 12, shieldR, 0, Math.PI * 2, 4, fx.palette.bright, fx.palette.outline);
          pxArcBlocks(ctx, fx.x, fx.y - 12, shieldR - 4, 0, Math.PI * 2, 2, fx.palette.core);
        } else {
          const isDown = fx.auraStyle === 'STAT_DOWN';
          for (let b = 0; b < 4; b++) {
            const a = (Math.PI * 2 * b) / 4 + p * 2.4;
            const bx = fx.x + Math.cos(a) * 18;
            const baseY = isDown ? fx.y - 42 + p * 38 : fx.y + 2 - p * 38;
            pxRect(ctx, bx - 2, baseY - 12, 4, 14, fx.palette.outline);
            pxRect(ctx, bx - 1, baseY - 11, 2, 12, fx.palette.core);
          }
        }
        break;
      }

      case 'LEECH_SEEDS': {
        // 3 sementes pixeladas em arco parabólico até o alvo
        for (let s = 0; s < 3; s++) {
          const sp = clamp01(p * 1.25 - s * 0.12);
          if (sp <= 0) continue;
          const sx = fx.x + (fx.targetX - fx.x) * sp;
          const sy = fx.y + (fx.targetY - fx.y) * sp - Math.sin(sp * Math.PI) * 34;
          ctx.globalAlpha = 1;
          pxDisc(ctx, sx, sy, 4, fx.palette.bright, fx.palette.outline);
          pxRect(ctx, sx - 1, sy - 1, 2, 2, fx.palette.core);
        }
        break;
      }

      default:
        break;
    }
  }

  private drawPixelParticle(ctx: CanvasRenderingContext2D, p: VfxParticle): void {
    const ratio = clamp01(p.life / Math.max(0.01, p.maxLife));
    const px = snap2(p.x);
    const py = snap2(p.y - p.z);
    const s = Math.max(2, snap2(p.size * (0.45 + ratio * 0.65)));
    const half = s * 0.5;

    ctx.globalAlpha = ratio > 0.25 ? 1 : ratio / 0.25;

    switch (p.shape) {
      case 'FLAME': {
        pxRect(ctx, px - half - 1, py - half - 1, s + 2, s + 2, p.palette.outline);
        pxRect(ctx, px - half, py - half, s, s, ratio > 0.5 ? p.palette.bright : p.palette.primary);
        if (ratio > 0.45) {
          pxRect(ctx, px - 1, py - 1, 2, 2, p.palette.core);
        }
        break;
      }

      case 'DROP': {
        pxRect(ctx, px - half - 1, py - half - 1, s + 2, s + 4, p.palette.outline);
        pxRect(ctx, px - half, py - half, s, s + 2, p.palette.primary);
        pxRect(ctx, px - 1, py - half, 2, 2, p.palette.core);
        break;
      }

      case 'LEAF': {
        // Alterna orientação horizontal/vertical em pixel art (giro nítido estilo Emerald sem rotação borrada)
        const flip = Math.floor(Math.abs(p.spin) * 2.5) % 2 === 0;
        if (flip) {
          pxRect(ctx, px - half - 1, py - 2, s + 4, 6, p.palette.outline);
          pxRect(ctx, px - half, py - 1, s + 2, 4, p.palette.primary);
          pxRect(ctx, px - 1, py - 1, Math.max(2, s * 0.5), 2, p.palette.bright);
        } else {
          pxRect(ctx, px - 2, py - half - 1, 6, s + 4, p.palette.outline);
          pxRect(ctx, px - 1, py - half, 4, s + 2, p.palette.primary);
          pxRect(ctx, px - 1, py - 1, 2, Math.max(2, s * 0.5), p.palette.bright);
        }
        break;
      }

      case 'BOLT': {
        pxRect(ctx, px - 2, py - half - 1, 6, s + 2, p.palette.outline);
        pxRect(ctx, px - 1, py - half, 2, Math.max(2, half + 1), p.palette.core);
        pxRect(ctx, px + 1, py, 2, Math.max(2, half + 1), p.palette.primary);
        break;
      }

      case 'BUBBLE': {
        pxRect(ctx, px - half - 1, py - half - 1, s + 2, s + 2, p.palette.outline);
        pxRect(ctx, px - half, py - half, s, s, p.palette.primary);
        pxRect(ctx, px - half, py - half, 2, 2, p.palette.core);
        break;
      }

      case 'CROSS': {
        // Cruz pixelada (+) para cura (Recover / Synthesis / Leech Seed)
        const arm = Math.max(4, s);
        pxRect(ctx, px - 2, py - arm * 0.5 - 1, 4, arm + 2, p.palette.outline);
        pxRect(ctx, px - arm * 0.5 - 1, py - 2, arm + 2, 4, p.palette.outline);
        pxRect(ctx, px - 1, py - arm * 0.5, 2, arm, p.palette.bright);
        pxRect(ctx, px - arm * 0.5, py - 1, arm, 2, p.palette.core);
        break;
      }

      case 'CHEVRON_UP': {
        // Seta pixelada subindo (▲) para buffs de status
        pxRect(ctx, px - 1, py - 4, 2, 2, p.palette.core);
        pxRect(ctx, px - 3, py - 2, 6, 2, p.palette.bright);
        pxRect(ctx, px - 5, py, 10, 2, p.palette.primary);
        break;
      }

      case 'CHEVRON_DOWN': {
        // Seta pixelada descendo (▼) para debuffs de status
        pxRect(ctx, px - 5, py - 2, 10, 2, p.palette.primary);
        pxRect(ctx, px - 3, py, 6, 2, p.palette.bright);
        pxRect(ctx, px - 1, py + 2, 2, 2, p.palette.core);
        break;
      }

      case 'STAR':
      case 'SHARD': {
        pxRect(ctx, px - 1, py - half - 1, 2, s + 2, p.palette.outline);
        pxRect(ctx, px - half - 1, py - 1, s + 2, 2, p.palette.outline);
        pxRect(ctx, px - 1, py - half, 2, s, p.palette.bright);
        pxRect(ctx, px - half, py - 1, s, 2, p.palette.core);
        break;
      }

      case 'RING': {
        pxRect(ctx, px - half - 1, py - half - 1, s + 2, 2, p.palette.bright);
        pxRect(ctx, px - half - 1, py + half - 1, s + 2, 2, p.palette.bright);
        pxRect(ctx, px - half - 1, py - half - 1, 2, s + 2, p.palette.primary);
        pxRect(ctx, px + half - 1, py - half - 1, 2, s + 2, p.palette.primary);
        break;
      }

      case 'SQUARE':
      default: {
        pxRect(ctx, px - half - 1, py - half - 1, s + 2, s + 2, p.palette.outline);
        pxRect(ctx, px - half, py - half, s, s, p.palette.primary);
        break;
      }
    }
  }
}
