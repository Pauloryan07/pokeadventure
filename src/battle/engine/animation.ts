import { clamp } from './physics';
import { Fighter, FighterAnim, TrainerReactState } from './types';

export function createDefaultFighterAnim(): FighterAnim {
  return {
    state: 'IDLE',
    stateTime: 0,
    attackTimer: 0,
    attackAngle: 0,
    attackRecoil: 1,
    hurtTimer: 0,
    faintTimer: 0,
    faintDuration: 0.72,
    dustTimer: 0,
    scaleX: 1,
    scaleY: 1,
    offsetX: 0,
    offsetY: 0,
    rotation: 0,
  };
}

export function triggerAttackAnim(fighter: Fighter, angle: number, recoil = 1): void {
  if (fighter.anim.state === 'FAINT') return;
  fighter.anim.attackTimer = 0.26;
  fighter.anim.attackAngle = angle;
  fighter.anim.attackRecoil = recoil;
  fighter.anim.state = 'ATTACK';
  fighter.anim.stateTime = 0;
  fighter.visualAngle = angle;
}

export function triggerHurtAnim(fighter: Fighter): void {
  if (fighter.anim.state === 'FAINT') return;
  fighter.anim.hurtTimer = 0.22;
  fighter.hitFlashTimer = 0.12;
  fighter.anim.state = 'HURT';
  fighter.anim.stateTime = 0;
}

export function triggerFaintAnim(fighter: Fighter): void {
  fighter.anim.state = 'FAINT';
  fighter.anim.faintTimer = fighter.anim.faintDuration;
  fighter.anim.stateTime = 0;
  fighter.vx = 0;
  fighter.vy = 0;
}

/**
 * Máquina de estados de animação 2D ancorada nos pés do Pokémon (perspectiva 3/4):
 * IDLE (respiração/balanço sutil), RUN (passada fluida), DASH (impulso),
 * ATTACK (antecipação + investida/recuo), HURT e FAINT.
 */
export function updateFighterAnimation(
  fighter: Fighter,
  dt: number,
  onFootstepDust: (x: number, y: number) => void
): void {
  const a = fighter.anim;
  fighter.animTime += dt;
  a.stateTime += dt;

  // Decrementa timers de estados temporários
  if (a.attackTimer > 0) a.attackTimer = Math.max(0, a.attackTimer - dt);
  if (a.hurtTimer > 0) a.hurtTimer = Math.max(0, a.hurtTimer - dt);

  const speed = Math.hypot(fighter.vx, fighter.vy);
  const isMoving = speed > 14;
  const smoothScale = Math.min(1, dt * 18);

  // Prioridade de transição de estados: FAINT > HURT > DASH > ATTACK > RUN > IDLE
  if (a.state === 'FAINT') {
    a.faintTimer = Math.max(0, a.faintTimer - dt);
    const p = 1 - a.faintTimer / Math.max(0.01, a.faintDuration);
    a.scaleX = clamp(1 + p * 0.2, 0.4, 1.25);
    a.scaleY = clamp(1 - p * 0.76, 0.14, 1);
    a.offsetX = Math.sin(p * 20) * (1 - p) * 2.8;
    a.offsetY = p * 7;
    a.rotation = (fighter.flipX ? -1 : 1) * p * 0.42;
    fighter.z = 0;
    return;
  }

  if (a.hurtTimer > 0) {
    a.state = 'HURT';
    const t = a.hurtTimer / 0.22;
    const shake = Math.sin(fighter.animTime * 72) * 3.8 * t;
    a.offsetX = shake;
    a.offsetY = 0;
    a.scaleX = 1 + 0.11 * t;
    a.scaleY = 1 - 0.11 * t;
    a.rotation = (fighter.flipX ? 1 : -1) * 0.14 * t;
    fighter.z = 2.2 * t;
    return;
  }

  if (fighter.dashTimer > 0) {
    a.state = 'DASH';
    a.scaleX += (1.18 - a.scaleX) * Math.min(1, dt * 24);
    a.scaleY += (0.86 - a.scaleY) * Math.min(1, dt * 24);
    a.offsetX = 0;
    a.offsetY = 0;
    const targetDashRot = clamp(fighter.dashDirX * 0.15, -0.16, 0.16);
    a.rotation += (targetDashRot - a.rotation) * Math.min(1, dt * 24);
    fighter.z += (9.5 - fighter.z) * Math.min(1, dt * 22);
    return;
  }

  if (a.attackTimer > 0) {
    a.state = 'ATTACK';
    const progress = 1 - a.attackTimer / 0.26; // 0 -> 1
    // Fase 1 (0..0.24): antecipação curta; Fase 2 (0.24..1): lunge/recuo elástico
    let thrust: number;
    if (progress < 0.24) {
      const p1 = progress / 0.24;
      thrust = -p1 * 4.5;
      a.scaleX = 1 - p1 * 0.08;
      a.scaleY = 1 + p1 * 0.09;
    } else {
      const p2 = (progress - 0.24) / 0.76;
      const curve = Math.sin(p2 * Math.PI);
      thrust = curve * 12 * a.attackRecoil;
      a.scaleX = 1 + curve * 0.12;
      a.scaleY = 1 - curve * 0.08;
    }
    a.offsetX = Math.cos(a.attackAngle) * thrust;
    a.offsetY = Math.sin(a.attackAngle) * thrust * 0.72;
    a.rotation = clamp(Math.cos(a.attackAngle) * 0.12 * a.attackRecoil, -0.15, 0.15);
    fighter.z = 3.2;
    return;
  }

  if (isMoving) {
    a.state = 'RUN';
    const strideRate = 9.5 + clamp(speed / 190, 0, 1) * 5.0;
    fighter.bobPhase += dt * strideRate;
    const wave = Math.sin(fighter.bobPhase);
    const hop = Math.abs(wave);
    fighter.z += (hop * 4.4 - fighter.z) * Math.min(1, dt * 20);

    // Compressão elástica sutil ao tocar o solo para manter pixel art limpa
    const landingSquash = 1 - hop;
    const targetSX = 1 + landingSquash * 0.055 - hop * 0.028;
    const targetSY = 1 - landingSquash * 0.05 + hop * 0.04;
    a.scaleX += (targetSX - a.scaleX) * smoothScale;
    a.scaleY += (targetSY - a.scaleY) * smoothScale;
    a.offsetX *= Math.max(0, 1 - dt * 18);
    a.offsetY *= Math.max(0, 1 - dt * 18);

    // Inclinação sutil na direção do movimento
    const targetRot = clamp((fighter.vx / Math.max(95, fighter.moveSpeed)) * 0.11, -0.12, 0.12);
    a.rotation += (targetRot - a.rotation) * Math.min(1, dt * 14);

    // Poeira/grama rítmica nos pés
    a.dustTimer -= dt;
    if (a.dustTimer <= 0) {
      a.dustTimer = speed > 155 ? 0.16 : 0.21;
      const footX = fighter.x - (fighter.vx / Math.max(1, speed)) * 8;
      const footY = fighter.y + 4;
      onFootstepDust(footX, footY);
    }
    return;
  }

  // IDLE: respiração e balanço orgânico suaves ancorados nos pés
  a.state = 'IDLE';
  fighter.bobPhase += dt * 3.8;
  const breath = Math.sin(fighter.bobPhase);
  const sway = Math.sin(fighter.bobPhase * 0.5);
  const targetSY = 1 + breath * 0.065;
  const targetSX = 1 - breath * 0.045;
  a.scaleY += (targetSY - a.scaleY) * smoothScale;
  a.scaleX += (targetSX - a.scaleX) * smoothScale;
  a.offsetX *= Math.max(0, 1 - dt * 14);
  a.offsetY += (-Math.max(0, breath) * 2.0 - a.offsetY) * Math.min(1, dt * 12);
  a.rotation += (sway * 0.032 - a.rotation) * Math.min(1, dt * 10);
  fighter.z += (0 - fighter.z) * Math.min(1, dt * 16);
}

export function updateTrainerReaction(
  react: { state: TrainerReactState; timer: number },
  dt: number
): void {
  if (react.timer > 0) {
    react.timer = Math.max(0, react.timer - dt);
    if (react.timer === 0) {
      react.state = 'IDLE';
    }
  }
}
