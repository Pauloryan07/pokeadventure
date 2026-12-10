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
  fighter.anim.attackTimer = 0.24;
  fighter.anim.attackAngle = angle;
  fighter.anim.attackRecoil = recoil;
  fighter.anim.state = 'ATTACK';
  fighter.anim.stateTime = 0;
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
 * Máquina de estados de animação 2D ancorada nos pés do Pokémon:
 * IDLE, RUN, DASH, ATTACK, HURT e FAINT.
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
  const isMoving = speed > 22;

  // Prioridade de transição de estados: FAINT > HURT > DASH > ATTACK > RUN > IDLE
  if (a.state === 'FAINT') {
    a.faintTimer = Math.max(0, a.faintTimer - dt);
    const p = 1 - a.faintTimer / Math.max(0.01, a.faintDuration);
    a.scaleX = clamp(1 + p * 0.22, 0.4, 1.3);
    a.scaleY = clamp(1 - p * 0.78, 0.12, 1);
    a.offsetX = Math.sin(p * 22) * (1 - p) * 3;
    a.offsetY = p * 8;
    a.rotation = (fighter.flipX ? -1 : 1) * p * 0.45;
    fighter.z = 0;
    return;
  }

  if (a.hurtTimer > 0) {
    a.state = 'HURT';
    const t = a.hurtTimer / 0.22;
    const shake = Math.sin(fighter.animTime * 75) * 4.5 * t;
    a.offsetX = shake;
    a.offsetY = 0;
    a.scaleX = 1 + 0.14 * t;
    a.scaleY = 1 - 0.14 * t;
    a.rotation = (fighter.flipX ? 1 : -1) * 0.18 * t;
    fighter.z = 2 * t;
    return;
  }

  if (fighter.dashTimer > 0) {
    a.state = 'DASH';
    a.scaleX = 1.24;
    a.scaleY = 0.82;
    a.offsetX = 0;
    a.offsetY = 0;
    a.rotation = clamp(fighter.dashDirX * 0.18, -0.2, 0.2);
    fighter.z = 11;
    return;
  }

  if (a.attackTimer > 0) {
    a.state = 'ATTACK';
    const progress = 1 - a.attackTimer / 0.24; // 0 -> 1
    // Fase 1 (0..0.28): antecipação curta; Fase 2 (0.28..1): lunge/recuo elástico
    let thrust: number;
    if (progress < 0.28) {
      thrust = -(progress / 0.28) * 5;
      a.scaleX = 0.9;
      a.scaleY = 1.12;
    } else {
      const p2 = (progress - 0.28) / 0.72;
      const curve = Math.sin(p2 * Math.PI);
      thrust = curve * 13 * a.attackRecoil;
      a.scaleX = 1 + curve * 0.16;
      a.scaleY = 1 - curve * 0.11;
    }
    a.offsetX = Math.cos(a.attackAngle) * thrust;
    a.offsetY = Math.sin(a.attackAngle) * thrust * 0.75;
    a.rotation = clamp(Math.cos(a.attackAngle) * 0.14 * a.attackRecoil, -0.18, 0.18);
    fighter.z = 4;
    return;
  }

  if (isMoving) {
    a.state = 'RUN';
    fighter.bobPhase += dt * 14.5;
    const wave = Math.sin(fighter.bobPhase);
    const hop = Math.abs(wave);
    fighter.z = hop * 6.8;

    // Compressão elástica ao tocar o chão (hop próximo de 0) e leve esticamento no topo
    const landingSquash = 1 - hop;
    a.scaleX = 1 + landingSquash * 0.09 - hop * 0.04;
    a.scaleY = 1 - landingSquash * 0.08 + hop * 0.06;
    a.offsetX = 0;
    a.offsetY = 0;

    // Inclinação sutil na direção do movimento (±6°–10°)
    const targetRot = clamp((fighter.vx / Math.max(120, fighter.moveSpeed)) * 0.15, -0.17, 0.17);
    a.rotation += (targetRot - a.rotation) * Math.min(1, dt * 16);

    // Poeira/grama rítmica nos pés
    a.dustTimer -= dt;
    if (a.dustTimer <= 0) {
      a.dustTimer = 0.16;
      const footX = fighter.x - (fighter.vx / Math.max(1, speed)) * 8;
      const footY = fighter.y + 4;
      onFootstepDust(footX, footY);
    }
    return;
  }

  // IDLE: respiração suave ancorada nos pés
  a.state = 'IDLE';
  fighter.bobPhase += dt * 3.8;
  const breath = Math.sin(fighter.bobPhase);
  a.scaleY = 1 + breath * 0.052;
  a.scaleX = 1 - breath * 0.042;
  a.offsetX *= Math.max(0, 1 - dt * 14);
  a.offsetY *= Math.max(0, 1 - dt * 14);
  a.rotation += (0 - a.rotation) * Math.min(1, dt * 12);
  fighter.z = 0;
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
