import { getTypeMultiplier } from '../typeEffectiveness';
import {
  BattleStateDTO,
  BattleStatus,
  ExpRewardSummary,
  PendingEvolution,
  PlayerPokemon,
} from '../types';
import { updateEnemyAi } from './ai';
import {
  createDefaultFighterAnim,
  triggerAttackAnim,
  triggerFaintAnim,
  triggerHurtAnim,
  updateFighterAnimation,
  updateTrainerReaction,
} from './animation';
import { computeArenaBounds, generateObstacles, resolveArenaTheme } from './obstacles';
import { getTypeAccentColor } from './preload';
import {
  createAmbientParticles,
  spawnDamagePopup,
  spawnDashBurst,
  spawnFaintSmoke,
  spawnFootstepDust,
  spawnGroundDecal,
  spawnImpactBurst,
  spawnMuzzleFlash,
  spawnStatusText,
  updateParticlesAndDecals,
} from './particles';
import {
  clamp,
  computeActionDamageResult,
  computeAttackSpeedFactor,
  computeMoveSpeed,
  hitTestProjectileFighter,
  hitTestProjectileObstacles,
  isTargetInCone,
  normalizeAngle,
  resolveFighterCollisions,
  resolveFighterSeparation,
} from './physics';
import {
  applyLocalExpGain,
  calculateExpGained,
  expForLevel,
  getLevelExpProgress,
  normalizePokemonStats,
} from './progression';
import { ArenaRenderer } from './renderer';
import { ArenaHudSnapshot, ArenaState, Fighter, TeamSide } from './types';

const WORLD_WIDTH = 1280;
const WORLD_HEIGHT = 720;

const DASH_COOLDOWN = 2.1;
const DASH_DURATION = 0.2;
const DASH_SPEED = 760;
const LMB_COOLDOWN = 0.42;
const RMB_COOLDOWN = 1.85;
const Q_COOLDOWN = 4.5;

function getTypeColor(typeName: string): string {
  return getTypeAccentColor(typeName);
}

function createFighter(side: TeamSide, rawPokemon: PlayerPokemon, x: number, y: number): Fighter {
  const pokemon = normalizePokemonStats(rawPokemon);
  const hp = Math.max(0, Math.min(pokemon.max_hp, pokemon.current_hp));
  return {
    side,
    pokemon,
    x,
    y,
    z: 0,
    vx: 0,
    vy: 0,
    radius: 17,
    facingAngle: side === 'PLAYER' ? 0 : Math.PI,
    visualAngle: side === 'PLAYER' ? 0 : Math.PI,
    facingDir: side === 'PLAYER' ? 'right' : 'left',
    flipX: side === 'OPPONENT',
    tilt: 0,
    bobPhase: 0,
    animTime: 0,
    anim: createDefaultFighterAnim(),
    hp,
    trailHp: hp,
    maxHp: Math.max(1, pokemon.max_hp),
    moveSpeed: computeMoveSpeed(pokemon.speed),
    dashTimer: 0,
    dashDirX: side === 'PLAYER' ? 1 : -1,
    dashDirY: 0,
    invulnTimer: 0,
    slowTimer: 0,
    hitFlashTimer: 0,
    knockVx: 0,
    knockVy: 0,
    afterimages: [],
  };
}

export interface GameLoopCallbacks {
  onHudUpdate: (snapshot: ArenaHudSnapshot) => void;
  onBattleEnd: (payload: {
    status: BattleStatus;
    activePlayerPokemonId: number;
    playerTeamHp: Array<{ id: number; currentHp: number }>;
    opponentTeamHp: Array<{ id: number; currentHp: number }>;
    defeatedOpponents: Array<{ opponentPokemonId: number; victorPlayerPokemonId: number }>;
    durationSeconds: number;
  }) => void;
  onNotice: (message: string) => void;
}

export class ArenaGameLoop {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private renderer = new ArenaRenderer();
  private state: ArenaState;
  private callbacks: GameLoopCallbacks;
  private keysDown = new Set<string>();
  private rafId: number | null = null;
  private lastTime = 0;
  private hudEmitAccum = 0;
  private dashAfterimageAccum = 0;
  private endEmitted = false;
  private hpLevelBonusByPokemonId = new Map<number, number>();

  constructor(
    canvas: HTMLCanvasElement,
    initialData: BattleStateDTO,
    location: string | undefined,
    trainerName: string | undefined,
    callbacks: GameLoopCallbacks
  ) {
    this.canvas = canvas;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Contexto 2D do Canvas indisponível.');
    this.ctx = context;
    this.callbacks = callbacks;

    const bounds = {
      left: 120,
      right: WORLD_WIDTH - 120,
      top: 108,
      bottom: WORLD_HEIGHT - 122,
      width: WORLD_WIDTH - 240,
      height: WORLD_HEIGHT - 230,
    };

    const theme = resolveArenaTheme(location);
    const obstacles = generateObstacles(theme, bounds);

    const normalizedPlayerTeam = initialData.playerTeam.map(normalizePokemonStats);
    const normalizedOpponentTeam = initialData.opponentTeam.map(normalizePokemonStats);

    const playerTeamHp = new Map<number, number>();
    for (const p of normalizedPlayerTeam) {
      playerTeamHp.set(p.id, p.current_hp);
    }

    const opponentTeamHp = new Map<number, number>();
    for (const o of normalizedOpponentTeam) {
      opponentTeamHp.set(o.id, o.current_hp);
    }

    const activePlayerStart =
      normalizedPlayerTeam.find((p) => p.id === initialData.activePlayerPokemon.id) ??
      normalizePokemonStats(initialData.activePlayerPokemon);
    const activeOppStart =
      normalizedOpponentTeam.find((o) => o.id === initialData.activeOpponentPokemon.id) ??
      normalizePokemonStats(initialData.activeOpponentPokemon);

    const playerFighter = createFighter(
      'PLAYER',
      activePlayerStart,
      bounds.left + 96,
      bounds.top + bounds.height * 0.52
    );

    const oppFighter = createFighter(
      'OPPONENT',
      activeOppStart,
      bounds.right - 96,
      bounds.top + bounds.height * 0.48
    );

    this.state = {
      battleId: initialData.battle.id,
      opponentType: initialData.battle.opponent_type,
      trainerName: trainerName || 'Treinador Rival',
      theme,
      worldWidth: WORLD_WIDTH,
      worldHeight: WORLD_HEIGHT,
      bounds,
      status: 'ONGOING',
      countdownTimer: 3.0,
      elapsed: 0,
      hitstopTimer: 0,
      screenShake: 0,
      player: playerFighter,
      opponent: oppFighter,
      playerTrainerReact: { state: 'IDLE', timer: 0 },
      opponentTrainerReact: { state: 'IDLE', timer: 0 },
      pendingKnockoutSide: null,
      playerTeamHp,
      opponentTeamHp,
      playerTeam: normalizedPlayerTeam,
      opponentTeam: normalizedOpponentTeam,
      obstacles,
      projectiles: [],
      areaEffects: [],
      telegraphs: [],
      decals: [],
      particles: [],
      ambientParticles: createAmbientParticles(theme, WORLD_WIDTH, WORLD_HEIGHT),
      floatingTexts: [],
      mouseWorld: { x: oppFighter.x, y: oppFighter.y },
      mouseScreen: { x: 0, y: 0 },
      cooldowns: { dash: 0, lmb: 0, rmb: 0, q: 0 },
      ultimateCharge: 25,
      enemyAi: { basicCd: 1.2, heavyCd: 3.4, strafeDir: 1, strafeTimer: 1.5 },
      opponentMoveBanner: null,
      opponentMoveBannerTimer: 0,
      defeatedOpponents: [],
      expRewards: [],
      pendingEvolutions: [],
      nextEntityId: 1,
    };
  }

  public applyAuthoritativeRewards(
    rewards: ExpRewardSummary[],
    pendingEvolutions?: PendingEvolution[]
  ): void {
    if (rewards && rewards.length > 0) {
      this.state.expRewards = rewards;
    }
    if (pendingEvolutions && pendingEvolutions.length > 0) {
      this.state.pendingEvolutions = pendingEvolutions;
    }
    this.emitHud();
  }

  public start(): void {
    this.handleResize();
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown, true);
    window.addEventListener('keyup', this.handleKeyUp, true);
    this.canvas.addEventListener('mousemove', this.handleMouseMove);
    this.canvas.addEventListener('mousedown', this.handleMouseDown);
    this.canvas.addEventListener('contextmenu', this.handleContextMenu);

    this.lastTime = performance.now();
    this.emitHud();
    this.rafId = requestAnimationFrame(this.tick);
  }

  public destroy(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown, true);
    window.removeEventListener('keyup', this.handleKeyUp, true);
    this.canvas.removeEventListener('mousemove', this.handleMouseMove);
    this.canvas.removeEventListener('mousedown', this.handleMouseDown);
    this.canvas.removeEventListener('contextmenu', this.handleContextMenu);
  }

  public switchPlayerPokemon(pokemonId: number): void {
    if (this.state.status !== 'ONGOING' || this.state.pendingKnockoutSide) return;
    if (this.state.player.pokemon.id === pokemonId) return;

    const target = this.state.playerTeam.find((p) => p.id === pokemonId);
    if (!target) return;

    const savedHp = this.state.playerTeamHp.get(target.id) ?? target.current_hp;
    if (savedHp <= 0) {
      this.callbacks.onNotice(`${target.nickname} está desmaiado!`);
      return;
    }

    // Salva HP do atual
    this.state.playerTeamHp.set(this.state.player.pokemon.id, Math.round(this.state.player.hp));

    const { x, y } = this.state.player;
    const nextFighter = createFighter('PLAYER', { ...target, current_hp: savedHp }, x, y);
    nextFighter.invulnTimer = 0.65;
    this.state.player = nextFighter;
    this.state.playerTrainerReact = { state: 'COMMAND', timer: 0.32 };
    spawnImpactBurst(this.state, x, y, '#34d399', 16);
    spawnStatusText(this.state, x, y - 34, `VAI ${target.nickname.toUpperCase()}!`, '#34d399', 0.95);
    this.emitHud();
  }

  public attemptFlee(): void {
    if (this.state.status !== 'ONGOING') return;
    if (this.state.opponentType === 'TRAINER') {
      this.callbacks.onNotice('Não é possível fugir de uma batalha contra treinador!');
      return;
    }
    this.finish('ESCAPED');
  }

  private handleResize = (): void => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.canvas.width = Math.floor(w * dpr);
    this.canvas.height = Math.floor(h * dpr);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };

  private screenToWorld(clientX: number, clientY: number): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    const viewW = rect.width || window.innerWidth;
    const viewH = rect.height || window.innerHeight;
    const scale = Math.min(viewW / WORLD_WIDTH, viewH / WORLD_HEIGHT);
    const offsetX = (viewW - WORLD_WIDTH * scale) * 0.5;
    const offsetY = (viewH - WORLD_HEIGHT * scale) * 0.5;

    return {
      x: clamp((clientX - rect.left - offsetX) / scale, 0, WORLD_WIDTH),
      y: clamp((clientY - rect.top - offsetY) / scale, 0, WORLD_HEIGHT),
    };
  }

  private handleMouseMove = (e: MouseEvent): void => {
    this.state.mouseScreen = { x: e.clientX, y: e.clientY };
    this.state.mouseWorld = this.screenToWorld(e.clientX, e.clientY);
  };

  private handleContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  private handleMouseDown = (e: MouseEvent): void => {
    if (this.state.status !== 'ONGOING' || this.state.countdownTimer > 0.6 || this.state.pendingKnockoutSide) {
      return;
    }
    e.preventDefault();
    this.state.mouseWorld = this.screenToWorld(e.clientX, e.clientY);

    if (e.button === 0) {
      this.castLmb();
    } else if (e.button === 2) {
      this.castRmb();
    }
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    const key = e.key.toLowerCase();

    // Impede vazamento de controles para o Phaser atrás do overlay
    if (
      ['w', 'a', 's', 'd', 'q', 'e', ' ', 'escape', 'shift', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', '1', '2', '3', '4', '5', '6'].includes(key)
    ) {
      e.preventDefault();
      e.stopPropagation();
    }

    if (this.state.status !== 'ONGOING') return;

    this.keysDown.add(key);

    if (e.repeat) return;

    if (key === 'escape') {
      this.attemptFlee();
      return;
    }

    if (this.state.countdownTimer > 0.6 || this.state.pendingKnockoutSide) return;

    if (key === ' ') {
      this.castDash();
    } else if (key === 'q') {
      this.castQ();
    } else if (key === 'e') {
      this.castUltimate();
    } else if (key === 'escape') {
      this.attemptFlee();
    } else if (key >= '1' && key <= '6') {
      const idx = Number(key) - 1;
      const member = this.state.playerTeam[idx];
      if (member) this.switchPlayerPokemon(member.id);
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keysDown.delete(e.key.toLowerCase());
  };

  private getAimAngle(): number {
    return Math.atan2(
      this.state.mouseWorld.y - this.state.player.y,
      this.state.mouseWorld.x - this.state.player.x
    );
  }

  private castDash(): void {
    const p = this.state.player;
    if (this.state.cooldowns.dash > 0 || p.dashTimer > 0 || p.anim.state === 'FAINT') return;

    let dx = 0;
    let dy = 0;
    if (this.keysDown.has('w')) dy -= 1;
    if (this.keysDown.has('s')) dy += 1;
    if (this.keysDown.has('a')) dx -= 1;
    if (this.keysDown.has('d')) dx += 1;

    if (dx === 0 && dy === 0) {
      const aim = this.getAimAngle();
      dx = Math.cos(aim);
      dy = Math.sin(aim);
    } else {
      const len = Math.hypot(dx, dy) || 1;
      dx /= len;
      dy /= len;
    }

    p.dashDirX = dx;
    p.dashDirY = dy;
    p.dashTimer = DASH_DURATION;
    p.invulnTimer = DASH_DURATION + 0.08;
    this.state.cooldowns.dash = DASH_COOLDOWN;
    this.dashAfterimageAccum = 0;
    spawnDashBurst(this.state, p.x, p.y, getTypeColor(p.pokemon.species.type_primary));
    spawnGroundDecal(this.state, p.x, p.y + 4, 18, 'DUST_RING');
  }

  private pickUltimateAttackType(attacker: Fighter, defender: Fighter): string {
    const primary = attacker.pokemon.species.type_primary;
    const secondary = attacker.pokemon.species.type_secondary;
    if (!secondary) return primary;
    const defTypes = [defender.pokemon.species.type_primary, defender.pokemon.species.type_secondary];
    const multPrimary = getTypeMultiplier(primary, defTypes);
    const multSecondary = getTypeMultiplier(secondary, defTypes);
    return multSecondary > multPrimary ? secondary : primary;
  }

  private castLmb(): void {
    const p = this.state.player;
    if (this.state.cooldowns.lmb > 0 || p.anim.state === 'FAINT') return;
    const angle = this.getAimAngle();
    const attackType = p.pokemon.species.type_primary;
    const color = getTypeColor(attackType);
    const isCrit = Math.random() < 0.14;
    const hit = computeActionDamageResult({
      attacker: p,
      defender: this.state.opponent,
      power: 24,
      category: 'PHYSICAL',
      attackType,
    });
    const damage = isCrit ? Math.round(hit.damage * 1.45) : hit.damage;

    const ox = p.x + Math.cos(angle) * (p.radius + 10);
    const oy = p.y + Math.sin(angle) * (p.radius + 10);

    this.state.projectiles.push({
      id: this.state.nextEntityId++,
      owner: 'PLAYER',
      x: ox,
      y: oy,
      z: 16,
      vx: Math.cos(angle) * 650,
      vy: Math.sin(angle) * 650,
      radius: 7,
      damage,
      typeMultiplier: hit.typeMultiplier,
      isCrit,
      color,
      glowColor: color,
      knockback: 110,
      slowDuration: 0,
      life: 1.15,
      maxLife: 1.15,
      ultGain: 10,
    });

    triggerAttackAnim(p, angle, 1.0); // Lunge para frente
    spawnMuzzleFlash(this.state, ox, oy, angle, color, 14);
    this.state.playerTrainerReact = { state: 'COMMAND', timer: 0.25 };
    this.state.cooldowns.lmb = LMB_COOLDOWN / computeAttackSpeedFactor(p.pokemon.speed);
  }

  private castRmb(): void {
    const p = this.state.player;
    if (this.state.cooldowns.rmb > 0 || p.anim.state === 'FAINT') return;
    const angle = this.getAimAngle();
    const attackType = p.pokemon.species.type_secondary || p.pokemon.species.type_primary;
    const color = p.pokemon.species.type_secondary ? getTypeColor(attackType) : '#c084fc';
    const isCrit = Math.random() < 0.18;
    const hit = computeActionDamageResult({
      attacker: p,
      defender: this.state.opponent,
      power: 46,
      category: 'SPECIAL',
      attackType,
    });
    const damage = isCrit ? Math.round(hit.damage * 1.45) : hit.damage;

    const ox = p.x + Math.cos(angle) * (p.radius + 12);
    const oy = p.y + Math.sin(angle) * (p.radius + 12);

    this.state.projectiles.push({
      id: this.state.nextEntityId++,
      owner: 'PLAYER',
      x: ox,
      y: oy,
      z: 18,
      vx: Math.cos(angle) * 490,
      vy: Math.sin(angle) * 490,
      radius: 12,
      damage,
      typeMultiplier: hit.typeMultiplier,
      isCrit,
      color,
      glowColor: color,
      knockback: 270,
      slowDuration: 0,
      life: 1.45,
      maxLife: 1.45,
      ultGain: 16,
      heavy: true,
    });

    triggerAttackAnim(p, angle, -0.85); // Recuo tático de disparo pesado
    spawnMuzzleFlash(this.state, ox, oy, angle, color, 22);
    this.state.playerTrainerReact = { state: 'COMMAND', timer: 0.32 };
    this.state.screenShake = Math.max(this.state.screenShake, 0.28);
    this.state.cooldowns.rmb = RMB_COOLDOWN / computeAttackSpeedFactor(p.pokemon.speed);
  }

  private castQ(): void {
    const p = this.state.player;
    if (this.state.cooldowns.q > 0 || p.anim.state === 'FAINT') return;
    const angle = this.getAimAngle();
    const radius = 195;
    const spread = Math.PI * 0.56;

    this.state.areaEffects.push({
      id: this.state.nextEntityId++,
      owner: 'PLAYER',
      kind: 'CONE',
      x: p.x,
      y: p.y,
      angle,
      radius,
      spread,
      color: 'rgba(56, 189, 248, 0.62)',
      life: 0.34,
      maxLife: 0.34,
    });

    triggerAttackAnim(p, angle, 1.25);
    this.state.playerTrainerReact = { state: 'COMMAND', timer: 0.32 };
    spawnGroundDecal(
      this.state,
      p.x + Math.cos(angle) * 85,
      p.y + Math.sin(angle) * 85,
      36,
      'DUST_RING'
    );

    if (isTargetInCone({ originX: p.x, originY: p.y, angle, radius, spread, target: this.state.opponent })) {
      const hit = computeActionDamageResult({
        attacker: p,
        defender: this.state.opponent,
        power: 36,
        category: 'SPECIAL',
        attackType: p.pokemon.species.type_primary,
      });
      this.applyDamage(this.state.opponent, hit.damage, angle, 320, {
        slowDuration: 2.2,
        heavy: true,
        decal: 'CRATER',
        typeMultiplier: hit.typeMultiplier,
      });
      this.state.ultimateCharge = Math.min(100, this.state.ultimateCharge + 18);
      spawnStatusText(this.state, this.state.opponent.x, this.state.opponent.y - 54, 'SLOW!', '#38bdf8', 0.9);
    }

    spawnImpactBurst(this.state, p.x + Math.cos(angle) * 70, p.y + Math.sin(angle) * 70, '#38bdf8', 14);
    this.state.screenShake = Math.max(this.state.screenShake, 0.38);
    this.state.cooldowns.q = Q_COOLDOWN / computeAttackSpeedFactor(p.pokemon.speed);
  }

  private castUltimate(): void {
    const p = this.state.player;
    if (this.state.ultimateCharge < 100 || p.anim.state === 'FAINT') return;
    const angle = this.getAimAngle();
    const useSpecial = (p.pokemon.sp_attack ?? p.pokemon.attack) >= p.pokemon.attack;
    const attackType = this.pickUltimateAttackType(p, this.state.opponent);
    const hit = computeActionDamageResult({
      attacker: p,
      defender: this.state.opponent,
      power: 84,
      category: useSpecial ? 'SPECIAL' : 'PHYSICAL',
      attackType,
    });

    this.state.ultimateCharge = 0;
    this.state.screenShake = 0.9;
    this.state.hitstopTimer = 0.04;

    triggerAttackAnim(p, angle, -1.0);
    this.state.playerTrainerReact = { state: 'COMMAND', timer: 0.38 };

    this.state.areaEffects.push({
      id: this.state.nextEntityId++,
      owner: 'PLAYER',
      kind: 'RING',
      x: p.x,
      y: p.y,
      angle: 0,
      radius: 132,
      spread: Math.PI * 2,
      color: '#facc15',
      life: 0.45,
      maxLife: 0.45,
    });

    const ox = p.x + Math.cos(angle) * (p.radius + 14);
    const oy = p.y + Math.sin(angle) * (p.radius + 14);

    this.state.projectiles.push({
      id: this.state.nextEntityId++,
      owner: 'PLAYER',
      x: ox,
      y: oy,
      z: 20,
      vx: Math.cos(angle) * 730,
      vy: Math.sin(angle) * 730,
      radius: 20,
      damage: hit.damage,
      typeMultiplier: hit.typeMultiplier,
      isCrit: true,
      color: '#facc15',
      glowColor: '#facc15',
      knockback: 440,
      slowDuration: 1.5,
      life: 1.6,
      maxLife: 1.6,
      ultGain: 0,
      heavy: true,
      isUltimate: true,
    });

    spawnMuzzleFlash(this.state, ox, oy, angle, '#facc15', 30);
    spawnGroundDecal(this.state, p.x, p.y + 4, 42, 'SCORCH');
    spawnStatusText(this.state, p.x, p.y - 54, 'ULTIMATE!', '#facc15', 1.15);
    spawnImpactBurst(this.state, p.x, p.y, '#facc15', 22);
  }

  private applyDamage(
    target: Fighter,
    damage: number,
    hitAngle: number,
    knockback: number,
    opts?: {
      slowDuration?: number;
      isCrit?: boolean;
      heavy?: boolean;
      decal?: 'SCORCH' | 'CRATER';
      typeMultiplier?: number;
    }
  ): void {
    if (target.hp <= 0 || target.invulnTimer > 0 || target.anim.state === 'FAINT') return;

    const mult = opts?.typeMultiplier ?? 1;
    target.hp = Math.max(0, target.hp - damage);
    target.knockVx += Math.cos(hitAngle) * knockback;
    target.knockVy += Math.sin(hitAngle) * knockback;
    if (opts?.slowDuration && opts.slowDuration > 0) {
      target.slowTimer = Math.max(target.slowTimer, opts.slowDuration);
    }

    triggerHurtAnim(target);

    if (target.side === 'PLAYER') {
      this.state.playerTeamHp.set(target.pokemon.id, Math.round(target.hp));
      this.state.playerTrainerReact = { state: 'FLINCH', timer: 0.28 };
    } else {
      this.state.opponentTeamHp.set(target.pokemon.id, Math.round(target.hp));
      this.state.opponentTrainerReact = { state: 'FLINCH', timer: 0.28 };
    }

    // Hitstop (~35–50ms) e screen shake proporcional ao dano/impacto
    if (opts?.heavy || opts?.isCrit || mult >= 2 || target.hp <= 0) {
      this.state.hitstopTimer = Math.max(this.state.hitstopTimer, target.hp <= 0 ? 0.055 : 0.038);
    }
    const shakeStrength = clamp(damage / 28, 0.22, 0.95);
    this.state.screenShake = Math.max(this.state.screenShake, shakeStrength);

    if (opts?.decal) {
      spawnGroundDecal(this.state, target.x, target.y + 6, opts.heavy ? 34 : 24, opts.decal);
    }

    const burstColor =
      mult >= 2 ? '#4ade80' : target.side === 'PLAYER' ? '#fb7185' : '#fde047';
    spawnImpactBurst(this.state, target.x, target.y, burstColor, opts?.heavy || mult >= 2 ? 18 : 11);
    spawnDamagePopup(
      this.state,
      target.x,
      target.y,
      damage,
      Boolean(opts?.isCrit),
      target.side === 'PLAYER',
      mult
    );

    if (mult >= 2) {
      spawnStatusText(
        this.state,
        target.x,
        target.y - 60,
        mult >= 4 ? 'SUPER EFETIVO 4x!' : 'SUPER EFETIVO!',
        '#4ade80',
        0.92
      );
    } else if (mult <= 0.5) {
      spawnStatusText(
        this.state,
        target.x,
        target.y - 60,
        'POUCO EFETIVO',
        '#94a3b8',
        0.8
      );
    }

    if (target.hp <= 0) {
      triggerFaintAnim(target);
      spawnFaintSmoke(this.state, target.x, target.y);
      this.state.pendingKnockoutSide = target.side;
      this.emitHud();
    }
  }

  private grantKnockoutExp(knockedOpponent: Fighter): void {
    const victor = this.state.player;
    const oppId = knockedOpponent.pokemon.id;
    if (this.state.defeatedOpponents.some((d) => d.opponentPokemonId === oppId)) return;

    this.state.defeatedOpponents.push({
      opponentPokemonId: oppId,
      victorPlayerPokemonId: victor.pokemon.id,
    });

    const expGained = calculateExpGained(
      this.state.opponentType,
      knockedOpponent.pokemon.species,
      knockedOpponent.pokemon.level
    );

    const { updated, reward } = applyLocalExpGain(
      { ...victor.pokemon, current_hp: Math.round(victor.hp) },
      expGained
    );

    victor.pokemon = updated;
    victor.maxHp = updated.max_hp;
    victor.hp = updated.current_hp;
    victor.trailHp = Math.max(victor.trailHp, victor.hp);
    victor.moveSpeed = computeMoveSpeed(updated.speed);

    const teamIdx = this.state.playerTeam.findIndex((m) => m.id === updated.id);
    if (teamIdx >= 0) {
      this.state.playerTeam[teamIdx] = updated;
    }
    this.state.playerTeamHp.set(updated.id, Math.round(victor.hp));
    if (reward.statGains.max_hp > 0) {
      this.hpLevelBonusByPokemonId.set(
        updated.id,
        (this.hpLevelBonusByPokemonId.get(updated.id) ?? 0) + reward.statGains.max_hp
      );
    }

    const existing = this.state.expRewards.find((r) => r.pokemonId === reward.pokemonId);
    if (existing) {
      existing.expGained += reward.expGained;
      existing.expAfter = reward.expAfter;
      existing.levelAfter = reward.levelAfter;
      existing.leveledUp = existing.levelAfter > existing.levelBefore;
      existing.statGains.max_hp += reward.statGains.max_hp;
      existing.statGains.attack += reward.statGains.attack;
      existing.statGains.defense += reward.statGains.defense;
      existing.statGains.sp_attack += reward.statGains.sp_attack;
      existing.statGains.sp_defense += reward.statGains.sp_defense;
      existing.statGains.speed += reward.statGains.speed;
    } else {
      this.state.expRewards.push(reward);
    }

    spawnStatusText(this.state, victor.x, victor.y - 44, `+${expGained} EXP`, '#38bdf8', 0.95);
    if (reward.leveledUp) {
      spawnImpactBurst(this.state, victor.x, victor.y, '#fde047', 22);
      spawnStatusText(this.state, victor.x, victor.y - 66, `LEVEL UP! NV.${updated.level}`, '#fde047', 1.15);
    }
  }

  private resolvePendingKnockout(side: TeamSide): void {
    this.state.pendingKnockoutSide = null;
    const knocked = side === 'PLAYER' ? this.state.player : this.state.opponent;

    if (side === 'OPPONENT') {
      this.grantKnockoutExp(knocked);

      const nextOpp = this.state.opponentTeam.find(
        (m) => m.id !== knocked.pokemon.id && (this.state.opponentTeamHp.get(m.id) ?? m.current_hp) > 0
      );

      if (nextOpp && this.state.opponentType === 'TRAINER') {
        const hp = this.state.opponentTeamHp.get(nextOpp.id) ?? nextOpp.current_hp;
        const fresh = createFighter(
          'OPPONENT',
          { ...nextOpp, current_hp: hp },
          this.state.bounds.right - 110,
          this.state.bounds.top + this.state.bounds.height * 0.48
        );
        fresh.invulnTimer = 0.85;
        this.state.opponent = fresh;
        this.state.opponentTrainerReact = { state: 'COMMAND', timer: 0.35 };
        this.state.opponentMoveBanner = `${this.state.trainerName.toUpperCase()} ENVIOU ${nextOpp.nickname.toUpperCase()}`;
        this.state.opponentMoveBannerTimer = 2.4;
        spawnImpactBurst(this.state, fresh.x, fresh.y, '#fb7185', 20);
        this.emitHud();
        return;
      }

      this.finish('PLAYER_WON');
    } else {
      const nextPlayer = this.state.playerTeam.find(
        (m) => m.id !== knocked.pokemon.id && (this.state.playerTeamHp.get(m.id) ?? m.current_hp) > 0
      );

      if (nextPlayer) {
        const hp = this.state.playerTeamHp.get(nextPlayer.id) ?? nextPlayer.current_hp;
        const fresh = createFighter(
          'PLAYER',
          { ...nextPlayer, current_hp: hp },
          this.state.bounds.left + 110,
          this.state.bounds.top + this.state.bounds.height * 0.52
        );
        fresh.invulnTimer = 0.9;
        this.state.player = fresh;
        this.state.playerTrainerReact = { state: 'COMMAND', timer: 0.35 };
        spawnImpactBurst(this.state, fresh.x, fresh.y, '#34d399', 20);
        spawnStatusText(this.state, fresh.x, fresh.y - 42, `VAI ${nextPlayer.nickname.toUpperCase()}!`, '#34d399', 1.0);
        this.emitHud();
        return;
      }

      this.finish('OPPONENT_WON');
    }
  }

  private finish(status: BattleStatus): void {
    if (this.endEmitted) return;
    this.endEmitted = true;
    this.state.status = status;
    this.state.playerTeamHp.set(this.state.player.pokemon.id, Math.round(this.state.player.hp));
    this.state.opponentTeamHp.set(this.state.opponent.pokemon.id, Math.round(this.state.opponent.hp));
    this.emitHud();

    this.callbacks.onBattleEnd({
      status,
      activePlayerPokemonId: this.state.player.pokemon.id,
      playerTeamHp: Array.from(this.state.playerTeamHp.entries()).map(([id, currentHp]) => {
        const bonus = this.hpLevelBonusByPokemonId.get(id) ?? 0;
        const preLevelHp = currentHp > 0 ? Math.max(1, Math.round(currentHp) - bonus) : 0;
        return { id, currentHp: preLevelHp };
      }),
      opponentTeamHp: Array.from(this.state.opponentTeamHp.entries()).map(([id, currentHp]) => ({
        id,
        currentHp: Math.max(0, Math.round(currentHp)),
      })),
      defeatedOpponents: this.state.defeatedOpponents,
      durationSeconds: this.state.elapsed,
    });
  }

  private tick = (now: number): void => {
    const rawDt = (now - this.lastTime) / 1000;
    this.lastTime = now;
    // Clamp rígido de deltaTime (evita saltos de física após troca de aba ou picos isolados)
    const dt = rawDt > 0.25 ? 0.016 : Math.min(0.033, Math.max(0.001, rawDt));

    this.update(dt);
    this.renderer.render(this.ctx, this.state);

    this.hudEmitAccum += dt;
    if (this.hudEmitAccum >= 0.05) {
      this.hudEmitAccum = 0;
      this.emitHud();
    }

    this.rafId = requestAnimationFrame(this.tick);
  };

  private update(dt: number): void {
    const s = this.state;

    // Hitstop micro-pausa de impacto (mantém screen shake e partículas respirando!)
    if (s.hitstopTimer > 0) {
      s.hitstopTimer = Math.max(0, s.hitstopTimer - dt);
      s.screenShake = Math.max(0, s.screenShake - dt * 1.4);
      return;
    }

    s.screenShake = Math.max(0, s.screenShake - dt * 2.6);
    updateTrainerReaction(s.playerTrainerReact, dt);
    updateTrainerReaction(s.opponentTrainerReact, dt);

    // Deslize suave do rastro de dano nas barras de HP (fighting-game trail)
    this.updateTrailHp(s.player, dt);
    this.updateTrailHp(s.opponent, dt);

    if (s.opponentMoveBannerTimer > 0) {
      s.opponentMoveBannerTimer = Math.max(0, s.opponentMoveBannerTimer - dt);
      if (s.opponentMoveBannerTimer === 0) s.opponentMoveBanner = null;
    }

    if (s.status === 'ONGOING') {
      // Contagem regressiva 3..2..1..GO!
      if (s.countdownTimer > 0) {
        s.countdownTimer = Math.max(0, s.countdownTimer - dt);
        updateFighterAnimation(s.player, dt, () => {});
        updateFighterAnimation(s.opponent, dt, () => {});
        if (s.countdownTimer > 0.6) {
          updateParticlesAndDecals(s, dt);
          return;
        }
      }

      // Aguarda animação de desmaio (FAINT) concluir antes da troca/fim
      if (s.pendingKnockoutSide) {
        const fainted = s.pendingKnockoutSide === 'PLAYER' ? s.player : s.opponent;
        updateFighterAnimation(fainted, dt, () => {});
        updateParticlesAndDecals(s, dt);
        if (fainted.anim.faintTimer <= 0) {
          this.resolvePendingKnockout(s.pendingKnockoutSide);
        }
        return;
      }

      s.elapsed += dt;
      s.cooldowns.dash = Math.max(0, s.cooldowns.dash - dt);
      s.cooldowns.lmb = Math.max(0, s.cooldowns.lmb - dt);
      s.cooldowns.rmb = Math.max(0, s.cooldowns.rmb - dt);
      s.cooldowns.q = Math.max(0, s.cooldowns.q - dt);
      s.ultimateCharge = Math.min(100, s.ultimateCharge + dt * 3.5);

      this.updatePlayerMovement(dt);

      updateEnemyAi(s, dt, {
        spawnProjectile: (opts) => {
          s.projectiles.push({
            id: s.nextEntityId++,
            owner: opts.owner,
            x: opts.x,
            y: opts.y,
            z: 18,
            vx: Math.cos(opts.angle) * opts.speed,
            vy: Math.sin(opts.angle) * opts.speed,
            radius: opts.radius,
            damage: opts.damage,
            typeMultiplier: opts.typeMultiplier,
            color: opts.color,
            glowColor: opts.glowColor,
            knockback: opts.knockback,
            slowDuration: 0,
            life: opts.life,
            maxLife: opts.life,
            ultGain: 0,
          });
          triggerAttackAnim(s.opponent, opts.angle, 0.9);
          spawnMuzzleFlash(s, opts.x, opts.y, opts.angle, opts.color, 14);
          s.opponentTrainerReact = { state: 'COMMAND', timer: 0.28 };
        },
        announceMove: (moveName) => {
          s.opponentMoveBanner = moveName;
          s.opponentMoveBannerTimer = 1.9;
        },
      });

      this.integrateFighter(s.player, dt);
      this.updateOpponentVisualFacing(dt);
      this.integrateFighter(s.opponent, dt);
      resolveFighterSeparation(s.player, s.opponent);
      resolveFighterCollisions(s.player, s.obstacles, s.bounds);
      resolveFighterCollisions(s.opponent, s.obstacles, s.bounds);

      this.updateTelegraphs(dt);
      this.updateProjectiles(dt);
    }

    updateParticlesAndDecals(s, dt);
  }

  private updateTrailHp(f: Fighter, dt: number): void {
    if (f.trailHp > f.hp) {
      const diff = f.trailHp - f.hp;
      f.trailHp = Math.max(f.hp, f.trailHp - Math.max(f.maxHp * 0.28, diff * 2.2) * dt);
    } else {
      f.trailHp = f.hp;
    }
  }

  private updatePlayerMovement(dt: number): void {
    const p = this.state.player;
    const aimAngle = this.getAimAngle();
    let targetVx = 0;
    let targetVy = 0;
    p.facingAngle = aimAngle;
    p.flipX = this.state.mouseWorld.x < p.x;

    if (p.dashTimer > 0) {
      p.dashTimer = Math.max(0, p.dashTimer - dt);
      p.vx = p.dashDirX * DASH_SPEED;
      p.vy = p.dashDirY * DASH_SPEED;
      p.visualAngle = Math.atan2(p.dashDirY, p.dashDirX);
      this.dashAfterimageAccum += dt;
      if (this.dashAfterimageAccum >= 0.034) {
        this.dashAfterimageAccum = 0;
        p.afterimages.push({
          x: p.x,
          y: p.y,
          z: p.z,
          alpha: 0.9,
          flipX: p.flipX,
          facingDir: p.facingDir,
          facingAngle: p.visualAngle,
          animState: 'DASH',
          pokedexNumber: p.pokemon.species.pokedex_number,
          tintColor: getTypeColor(p.pokemon.species.type_primary),
          frameIdx: Math.floor(p.animTime * 14),
        });
      }
      return;
    }

    let ix = 0;
    let iy = 0;
    if (this.keysDown.has('w')) iy -= 1;
    if (this.keysDown.has('s')) iy += 1;
    if (this.keysDown.has('a')) ix -= 1;
    if (this.keysDown.has('d')) ix += 1;

    if (ix !== 0 || iy !== 0) {
      const len = Math.hypot(ix, iy);
      const slowFactor = p.slowTimer > 0 ? 0.55 : 1;
      targetVx = (ix / len) * p.moveSpeed * slowFactor;
      targetVy = (iy / len) * p.moveSpeed * slowFactor;

      if (Math.abs(ix) >= Math.abs(iy)) {
        p.facingDir = ix > 0 ? 'right' : 'left';
      } else {
        p.facingDir = iy > 0 ? 'down' : 'up';
      }

      if (p.anim.attackTimer > 0) {
        p.visualAngle = p.anim.attackAngle;
      } else {
        const moveAngle = Math.atan2(iy, ix);
        p.visualAngle = normalizeAngle(p.visualAngle + normalizeAngle(moveAngle - p.visualAngle) * Math.min(1, dt * 18));
      }
    } else {
      const mdx = this.state.mouseWorld.x - p.x;
      const mdy = this.state.mouseWorld.y - p.y;
      if (Math.abs(mdx) >= Math.abs(mdy)) {
        p.facingDir = mdx >= 0 ? 'right' : 'left';
      } else {
        p.facingDir = mdy >= 0 ? 'down' : 'up';
      }

      const targetAngle = p.anim.attackTimer > 0 ? p.anim.attackAngle : aimAngle;
      p.visualAngle = normalizeAngle(p.visualAngle + normalizeAngle(targetAngle - p.visualAngle) * Math.min(1, dt * 16));
    }

    const rate = ix !== 0 || iy !== 0 ? 18 : 15;
    const blend = 1 - Math.exp(-rate * dt);
    p.vx += (targetVx - p.vx) * blend;
    p.vy += (targetVy - p.vy) * blend;

    if (Math.hypot(p.vx, p.vy) < 2 && targetVx === 0 && targetVy === 0) {
      p.vx = 0;
      p.vy = 0;
    }
  }

  private updateOpponentVisualFacing(dt: number): void {
    const opp = this.state.opponent;
    if (opp.anim.state === 'FAINT') return;
    if (opp.anim.attackTimer > 0) {
      opp.visualAngle = opp.anim.attackAngle;
      return;
    }
    const speed = Math.hypot(opp.vx, opp.vy);
    const targetAngle = speed > 55 ? Math.atan2(opp.vy, opp.vx) : opp.facingAngle;
    opp.visualAngle = normalizeAngle(
      opp.visualAngle + normalizeAngle(targetAngle - opp.visualAngle) * Math.min(1, dt * 12)
    );
  }

  private integrateFighter(f: Fighter, dt: number): void {
    f.invulnTimer = Math.max(0, f.invulnTimer - dt);
    f.slowTimer = Math.max(0, f.slowTimer - dt);
    f.hitFlashTimer = Math.max(0, f.hitFlashTimer - dt);

    f.x += (f.vx + f.knockVx) * dt;
    f.y += (f.vy + f.knockVy) * dt;

    // Amortecimento do knockback
    const damp = Math.pow(0.04, dt);
    f.knockVx *= damp;
    f.knockVy *= damp;

    updateFighterAnimation(f, dt, (dx, dy) => spawnFootstepDust(this.state, dx, dy));

    for (let i = f.afterimages.length - 1; i >= 0; i--) {
      f.afterimages[i].alpha -= dt * 4.2;
      if (f.afterimages[i].alpha <= 0) f.afterimages.splice(i, 1);
    }
  }

  private updateTelegraphs(dt: number): void {
    const s = this.state;
    for (let i = s.telegraphs.length - 1; i >= 0; i--) {
      const t = s.telegraphs[i];
      t.elapsed += dt;
      if (t.elapsed < t.duration) continue;

      // Detona o golpe telegrafado
      const target = t.owner === 'OPPONENT' ? s.player : s.opponent;
      s.areaEffects.push({
        id: s.nextEntityId++,
        owner: t.owner,
        kind: t.kind === 'CONE' ? 'CONE' : 'RING',
        x: t.x,
        y: t.y,
        angle: t.angle,
        radius: t.radius,
        spread: t.spread,
        color: '#ef4444',
        life: 0.32,
        maxLife: 0.32,
      });

      spawnGroundDecal(s, t.x, t.y + 4, Math.min(46, t.radius * 0.55), t.kind === 'CIRCLE' ? 'CRATER' : 'SCORCH');
      if (t.owner === 'OPPONENT') {
        triggerAttackAnim(s.opponent, t.angle, 1.2);
      }

      const hit =
        t.kind === 'CONE'
          ? isTargetInCone({ originX: t.x, originY: t.y, angle: t.angle, radius: t.radius, spread: t.spread, target })
          : Math.hypot(target.x - t.x, target.y - t.y) <= t.radius + target.radius;

      if (hit) {
        const hitAngle = Math.atan2(target.y - t.y, target.x - t.x);
        this.applyDamage(target, t.damage, hitAngle, t.knockback, {
          heavy: true,
          typeMultiplier: t.typeMultiplier,
        });
      }

      spawnImpactBurst(s, t.x, t.y, '#ef4444', 16);
      s.telegraphs.splice(i, 1);
    }
  }

  private updateProjectiles(dt: number): void {
    const s = this.state;
    for (let i = s.projectiles.length - 1; i >= 0; i--) {
      const proj = s.projectiles[i];
      proj.x += proj.vx * dt;
      proj.y += proj.vy * dt;
      proj.life -= dt;

      // Saiu da quadra ou expirou
      if (
        proj.life <= 0 ||
        proj.x < s.bounds.left - 10 ||
        proj.x > s.bounds.right + 10 ||
        proj.y < s.bounds.top - 10 ||
        proj.y > s.bounds.bottom + 10
      ) {
        s.projectiles.splice(i, 1);
        continue;
      }

      // Colisão com obstáculos (cobertura real!)
      const hitObs = hitTestProjectileObstacles(proj, s.obstacles);
      if (hitObs) {
        spawnImpactBurst(s, proj.x, proj.y, proj.color, proj.heavy ? 14 : 8);
        if (proj.heavy || proj.isUltimate) {
          spawnGroundDecal(s, proj.x, proj.y + 6, proj.isUltimate ? 38 : 22, 'SCORCH');
        }
        s.projectiles.splice(i, 1);
        continue;
      }

      // Colisão com alvo
      const target = proj.owner === 'PLAYER' ? s.opponent : s.player;
      if (hitTestProjectileFighter(proj, target)) {
        const hitAngle = Math.atan2(proj.vy, proj.vx);
        this.applyDamage(target, proj.damage, hitAngle, proj.knockback, {
          slowDuration: proj.slowDuration,
          isCrit: proj.isCrit,
          heavy: proj.heavy || proj.isUltimate,
          decal: proj.isUltimate ? 'SCORCH' : proj.heavy ? 'CRATER' : undefined,
          typeMultiplier: proj.typeMultiplier,
        });
        if (proj.owner === 'PLAYER' && proj.ultGain > 0) {
          s.ultimateCharge = Math.min(100, s.ultimateCharge + proj.ultGain);
        }
        s.projectiles.splice(i, 1);
      }
    }
  }

  private emitHud(): void {
    const s = this.state;
    const pExp = s.player.pokemon.exp ?? expForLevel(s.player.pokemon.level);
    const expProg = getLevelExpProgress(s.player.pokemon.level, pExp);
    const atkSpeed = computeAttackSpeedFactor(s.player.pokemon.speed);
    const defTypes = [
      s.opponent.pokemon.species.type_primary,
      s.opponent.pokemon.species.type_secondary,
    ];
    const primaryType = s.player.pokemon.species.type_primary;
    const secondaryType = s.player.pokemon.species.type_secondary || primaryType;
    const ultType = this.pickUltimateAttackType(s.player, s.opponent);
    const primaryMult = getTypeMultiplier(primaryType, defTypes);
    const secondaryMult = getTypeMultiplier(secondaryType, defTypes);
    const ultMult = getTypeMultiplier(ultType, defTypes);

    this.callbacks.onHudUpdate({
      elapsedSeconds: s.elapsed,
      opponentType: s.opponentType,
      theme: s.theme,
      status: s.status,
      player: {
        pokemon: s.player.pokemon,
        hp: Math.ceil(s.player.hp),
        trailHp: Math.ceil(s.player.trailHp),
        maxHp: s.player.maxHp,
        exp: pExp,
        expInLevel: expProg.currentInLevel,
        expNeededForNext: expProg.neededForNext,
        expPct: expProg.pct,
      },
      opponent: {
        pokemon: s.opponent.pokemon,
        hp: Math.ceil(s.opponent.hp),
        trailHp: Math.ceil(s.opponent.trailHp),
        maxHp: s.opponent.maxHp,
      },
      playerTeam: s.playerTeam.map((m) => ({
        pokemon: m,
        hp: Math.ceil(m.id === s.player.pokemon.id ? s.player.hp : s.playerTeamHp.get(m.id) ?? m.current_hp),
        maxHp: m.max_hp,
        active: m.id === s.player.pokemon.id,
      })),
      opponentTeam: s.opponentTeam.map((m) => ({
        pokemon: m,
        hp: Math.ceil(m.id === s.opponent.pokemon.id ? s.opponent.hp : s.opponentTeamHp.get(m.id) ?? m.current_hp),
        maxHp: m.max_hp,
        active: m.id === s.opponent.pokemon.id,
      })),
      opponentMoveBanner: s.opponentMoveBanner,
      abilities: [
        {
          key: 'SPACE',
          keyLabel: 'SPACE',
          name: 'Dash',
          typeColor: '#38bdf8',
          cooldown: s.cooldowns.dash,
          maxCooldown: DASH_COOLDOWN,
        },
        {
          key: 'LMB',
          keyLabel: 'LMB',
          name: 'DISPARO',
          typeColor: getTypeColor(primaryType),
          cooldown: s.cooldowns.lmb,
          maxCooldown: LMB_COOLDOWN / atkSpeed,
          effectivenessMultiplier: primaryMult,
        },
        {
          key: 'RMB',
          keyLabel: 'RMB',
          name: 'ESFERA',
          typeColor: s.player.pokemon.species.type_secondary
            ? getTypeColor(secondaryType)
            : '#c084fc',
          cooldown: s.cooldowns.rmb,
          maxCooldown: RMB_COOLDOWN / atkSpeed,
          effectivenessMultiplier: secondaryMult,
        },
        {
          key: 'Q',
          keyLabel: 'Q',
          name: 'Onda Tática',
          typeColor: '#06b6d4',
          cooldown: s.cooldowns.q,
          maxCooldown: Q_COOLDOWN / atkSpeed,
          effectivenessMultiplier: primaryMult,
        },
        {
          key: 'E',
          keyLabel: 'E',
          name: 'ULTIMATE',
          typeColor: '#e5c158',
          cooldown: 0,
          maxCooldown: 1,
          charge: Math.floor(s.ultimateCharge),
          effectivenessMultiplier: ultMult,
        },
      ],
      statusMessage: null,
      expRewards: s.expRewards.length > 0 ? s.expRewards : undefined,
      pendingEvolutions: s.pendingEvolutions.length > 0 ? s.pendingEvolutions : undefined,
    });
  }
}
