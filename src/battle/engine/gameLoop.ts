import { BattleStateDTO, BattleStatus, PlayerPokemon } from '../types';
import { updateEnemyAi } from './ai';
import { generateObstacles, resolveArenaTheme } from './obstacles';
import {
  clamp,
  computeActionDamage,
  computeMoveSpeed,
  hitTestProjectileFighter,
  hitTestProjectileObstacles,
  isTargetInCone,
  resolveFighterCollisions,
  resolveFighterSeparation,
} from './physics';
import { ArenaRenderer } from './renderer';
import { ArenaHudSnapshot, ArenaState, Fighter, TeamSide } from './types';

const DASH_COOLDOWN = 2.1;
const DASH_DURATION = 0.2;
const DASH_SPEED = 780;
const LMB_COOLDOWN = 0.42;
const RMB_COOLDOWN = 1.85;
const Q_COOLDOWN = 4.5;

const TYPE_COLORS: Record<string, string> = {
  normal: '#94a3b8',
  fire: '#f97316',
  water: '#3b82f6',
  grass: '#22c55e',
  electric: '#eab308',
  bug: '#84cc16',
  flying: '#38bdf8',
  poison: '#a855f7',
  ground: '#ca8a04',
  rock: '#78716c',
  psychic: '#ec4899',
  ghost: '#6366f1',
  fighting: '#dc2626',
  dark: '#475569',
  fairy: '#f472b6',
};

function getTypeColor(typeName: string): string {
  return TYPE_COLORS[typeName.toLowerCase()] || '#22c55e';
}

function computeArenaBounds(w: number, h: number) {
  const sideMargin = Math.max(88, Math.round(w * 0.085));
  const topMargin = Math.max(106, Math.round(h * 0.15));
  const bottomMargin = Math.max(92, Math.round(h * 0.13));
  return {
    left: sideMargin,
    right: w - sideMargin,
    top: topMargin,
    bottom: h - bottomMargin,
    width: Math.max(320, w - sideMargin * 2),
    height: Math.max(220, h - topMargin - bottomMargin),
  };
}

function createFighter(side: TeamSide, pokemon: PlayerPokemon, x: number, y: number): Fighter {
  return {
    side,
    pokemon,
    x,
    y,
    z: 0,
    vx: 0,
    vy: 0,
    radius: 17, // Hitbox compacta proporcional à altura visual (~40px)
    facingAngle: side === 'PLAYER' ? 0 : Math.PI,
    facingDir: side === 'PLAYER' ? 'right' : 'left',
    flipX: side === 'OPPONENT',
    tilt: 0,
    bobPhase: 0,
    animTime: 0,
    hp: Math.max(0, pokemon.current_hp),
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
  private endEmitted = false;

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

    const worldWidth = Math.max(640, window.innerWidth);
    const worldHeight = Math.max(420, window.innerHeight);
    const bounds = computeArenaBounds(worldWidth, worldHeight);

    const theme = resolveArenaTheme(location);
    const obstacles = generateObstacles(theme, bounds);

    const playerTeamHp = new Map<number, number>();
    for (const p of initialData.playerTeam) {
      playerTeamHp.set(p.id, p.current_hp);
    }

    const opponentTeamHp = new Map<number, number>();
    for (const o of initialData.opponentTeam) {
      opponentTeamHp.set(o.id, o.current_hp);
    }

    const playerFighter = createFighter(
      'PLAYER',
      initialData.activePlayerPokemon,
      bounds.left + 96,
      bounds.top + bounds.height * 0.52
    );

    const oppFighter = createFighter(
      'OPPONENT',
      initialData.activeOpponentPokemon,
      bounds.right - 96,
      bounds.top + bounds.height * 0.48
    );

    this.state = {
      battleId: initialData.battle.id,
      opponentType: initialData.battle.opponent_type,
      trainerName: trainerName || 'Treinador Rival',
      theme,
      worldWidth,
      worldHeight,
      bounds,
      status: 'ONGOING',
      countdownTimer: 3.0,
      elapsed: 0,
      screenShake: 0,
      player: playerFighter,
      opponent: oppFighter,
      playerTeamHp,
      opponentTeamHp,
      playerTeam: initialData.playerTeam,
      opponentTeam: initialData.opponentTeam,
      obstacles,
      projectiles: [],
      areaEffects: [],
      telegraphs: [],
      particles: [],
      floatingTexts: [],
      mouseWorld: { x: oppFighter.x, y: oppFighter.y },
      mouseScreen: { x: oppFighter.x, y: oppFighter.y },
      cooldowns: { dash: 0, lmb: 0, rmb: 0, q: 0 },
      ultimateCharge: 25,
      enemyAi: { basicCd: 1.1, heavyCd: 3.2, strafeDir: 1, strafeTimer: 1.5 },
      opponentMoveBanner: null,
      opponentMoveBannerTimer: 0,
      nextEntityId: 1,
    };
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
    if (this.state.status !== 'ONGOING') return;
    if (this.state.player.pokemon.id === pokemonId) return;

    const target = this.state.playerTeam.find((p) => p.id === pokemonId);
    if (!target) return;

    const savedHp = this.state.playerTeamHp.get(target.id) ?? target.current_hp;
    if (savedHp <= 0) {
      this.callbacks.onNotice(`${target.nickname.toUpperCase()} ESTA DESMAIADO!`);
      return;
    }

    this.state.playerTeamHp.set(this.state.player.pokemon.id, Math.round(this.state.player.hp));

    const { x, y } = this.state.player;
    const nextFighter = createFighter('PLAYER', { ...target, current_hp: savedHp }, x, y);
    nextFighter.invulnTimer = 0.6;
    this.state.player = nextFighter;
    this.spawnBurst(x, y, '#38bdf8', 16);
    this.spawnText(x, y - 34, `VAI ${target.nickname.toUpperCase()}!`, '#38bdf8', 1.0);
    this.emitHud();
  }

  public attemptFlee(): void {
    if (this.state.status !== 'ONGOING') return;
    if (this.state.opponentType === 'TRAINER') {
      this.callbacks.onNotice('NAO E POSSIVEL FUGIR DE UM TREINADOR!');
      return;
    }
    this.finish('ESCAPED');
  }

  private handleResize = (): void => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(640, window.innerWidth);
    const h = Math.max(420, window.innerHeight);

    this.canvas.width = Math.floor(w * dpr);
    this.canvas.height = Math.floor(h * dpr);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.ctx.imageSmoothingEnabled = false;

    this.state.worldWidth = w;
    this.state.worldHeight = h;
    this.state.bounds = computeArenaBounds(w, h);
    this.state.obstacles = generateObstacles(this.state.theme, this.state.bounds);

    resolveFighterCollisions(this.state.player, this.state.obstacles, this.state.bounds);
    resolveFighterCollisions(this.state.opponent, this.state.obstacles, this.state.bounds);
  };

  private handleMouseMove = (e: MouseEvent): void => {
    const rect = this.canvas.getBoundingClientRect();
    const x = clamp(e.clientX - rect.left, 0, this.state.worldWidth);
    const y = clamp(e.clientY - rect.top, 0, this.state.worldHeight);
    this.state.mouseScreen = { x: e.clientX, y: e.clientY };
    this.state.mouseWorld = { x, y };
  };

  private handleContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  private handleMouseDown = (e: MouseEvent): void => {
    if (this.state.status !== 'ONGOING' || this.state.countdownTimer > 0.6) return;
    e.preventDefault();
    const rect = this.canvas.getBoundingClientRect();
    this.state.mouseWorld = {
      x: clamp(e.clientX - rect.left, 0, this.state.worldWidth),
      y: clamp(e.clientY - rect.top, 0, this.state.worldHeight),
    };

    if (e.button === 0) {
      this.castLmb();
    } else if (e.button === 2) {
      this.castRmb();
    }
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    const key = e.key.toLowerCase();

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

    if (this.state.countdownTimer > 0.6) return;

    if (key === ' ') {
      this.castDash();
    } else if (key === 'q') {
      this.castQ();
    } else if (key === 'e') {
      this.castUltimate();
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
    if (this.state.cooldowns.dash > 0 || this.state.player.dashTimer > 0) return;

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

    this.state.player.dashDirX = dx;
    this.state.player.dashDirY = dy;
    this.state.player.dashTimer = DASH_DURATION;
    this.state.player.invulnTimer = DASH_DURATION + 0.08;
    this.state.cooldowns.dash = DASH_COOLDOWN;
    this.spawnBurst(this.state.player.x, this.state.player.y, '#38bdf8', 10);
  }

  private castLmb(): void {
    if (this.state.cooldowns.lmb > 0) return;
    const p = this.state.player;
    const angle = this.getAimAngle();
    const color = getTypeColor(p.pokemon.species.type_primary);
    const damage = computeActionDamage({ attacker: p, defender: this.state.opponent, power: 24 });

    this.state.projectiles.push({
      id: this.state.nextEntityId++,
      owner: 'PLAYER',
      x: p.x + Math.cos(angle) * (p.radius + 8),
      y: p.y + Math.sin(angle) * (p.radius + 8),
      z: 16,
      vx: Math.cos(angle) * 640,
      vy: Math.sin(angle) * 640,
      radius: 7,
      damage,
      color,
      glowColor: color,
      knockback: 115,
      slowDuration: 0,
      life: 1.2,
      maxLife: 1.2,
      ultGain: 10,
    });

    this.state.cooldowns.lmb = LMB_COOLDOWN;
  }

  private castRmb(): void {
    if (this.state.cooldowns.rmb > 0) return;
    const p = this.state.player;
    const angle = this.getAimAngle();
    const damage = computeActionDamage({ attacker: p, defender: this.state.opponent, power: 46 });

    this.state.projectiles.push({
      id: this.state.nextEntityId++,
      owner: 'PLAYER',
      x: p.x + Math.cos(angle) * (p.radius + 10),
      y: p.y + Math.sin(angle) * (p.radius + 10),
      z: 18,
      vx: Math.cos(angle) * 480,
      vy: Math.sin(angle) * 480,
      radius: 12,
      damage,
      color: '#a855f7',
      glowColor: '#a855f7',
      knockback: 260,
      slowDuration: 0,
      life: 1.45,
      maxLife: 1.45,
      ultGain: 16,
    });

    this.state.screenShake = Math.max(this.state.screenShake, 0.25);
    this.state.cooldowns.rmb = RMB_COOLDOWN;
  }

  private castQ(): void {
    if (this.state.cooldowns.q > 0) return;
    const p = this.state.player;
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
      color: 'rgba(56, 189, 248, 0.65)',
      life: 0.34,
      maxLife: 0.34,
    });

    if (isTargetInCone({ originX: p.x, originY: p.y, angle, radius, spread, target: this.state.opponent })) {
      const damage = computeActionDamage({ attacker: p, defender: this.state.opponent, power: 36 });
      this.applyDamage(this.state.opponent, damage, angle, 310, 2.2);
      this.state.ultimateCharge = Math.min(100, this.state.ultimateCharge + 18);
      this.spawnText(this.state.opponent.x, this.state.opponent.y - 46, 'SLOW!', '#38bdf8', 0.95);
    }

    this.spawnBurst(p.x + Math.cos(angle) * 70, p.y + Math.sin(angle) * 70, '#38bdf8', 14);
    this.state.screenShake = Math.max(this.state.screenShake, 0.32);
    this.state.cooldowns.q = Q_COOLDOWN;
  }

  private castUltimate(): void {
    if (this.state.ultimateCharge < 100) return;
    const p = this.state.player;
    const angle = this.getAimAngle();
    const damage = computeActionDamage({ attacker: p, defender: this.state.opponent, power: 82 });

    this.state.ultimateCharge = 0;
    this.state.screenShake = 0.85;

    this.state.areaEffects.push({
      id: this.state.nextEntityId++,
      owner: 'PLAYER',
      kind: 'RING',
      x: p.x,
      y: p.y,
      angle: 0,
      radius: 130,
      spread: Math.PI * 2,
      color: '#facc15',
      life: 0.45,
      maxLife: 0.45,
    });

    this.state.projectiles.push({
      id: this.state.nextEntityId++,
      owner: 'PLAYER',
      x: p.x + Math.cos(angle) * (p.radius + 14),
      y: p.y + Math.sin(angle) * (p.radius + 14),
      z: 20,
      vx: Math.cos(angle) * 720,
      vy: Math.sin(angle) * 720,
      radius: 20,
      damage,
      color: '#facc15',
      glowColor: '#facc15',
      knockback: 420,
      slowDuration: 1.5,
      life: 1.6,
      maxLife: 1.6,
      ultGain: 0,
      isUltimate: true,
    });

    this.spawnText(p.x, p.y - 52, 'ULTIMATE!', '#facc15', 1.15);
    this.spawnBurst(p.x, p.y, '#facc15', 24);
  }

  private applyDamage(
    target: Fighter,
    damage: number,
    hitAngle: number,
    knockback: number,
    slowDuration = 0
  ): void {
    if (target.hp <= 0 || target.invulnTimer > 0) return;

    target.hp = Math.max(0, target.hp - damage);
    target.hitFlashTimer = 0.16;
    target.knockVx += Math.cos(hitAngle) * knockback;
    target.knockVy += Math.sin(hitAngle) * knockback;
    if (slowDuration > 0) {
      target.slowTimer = Math.max(target.slowTimer, slowDuration);
    }

    if (target.side === 'PLAYER') {
      this.state.playerTeamHp.set(target.pokemon.id, Math.round(target.hp));
    } else {
      this.state.opponentTeamHp.set(target.pokemon.id, Math.round(target.hp));
    }

    this.spawnBurst(target.x, target.y, target.side === 'PLAYER' ? '#ef4444' : '#facc15', 12);
    this.spawnText(
      target.x + (Math.random() - 0.5) * 18,
      target.y - 36,
      `-${damage}`,
      target.side === 'PLAYER' ? '#fb7185' : '#fef08a',
      damage >= 18 ? 1.2 : 1.0
    );

    if (target.hp <= 0) {
      this.handleKnockout(target.side);
    }
  }

  private handleKnockout(side: TeamSide): void {
    const knocked = side === 'PLAYER' ? this.state.player : this.state.opponent;
    this.spawnBurst(knocked.x, knocked.y, '#ffffff', 24);
    this.state.screenShake = 0.65;

    if (side === 'OPPONENT') {
      const nextOpp = this.state.opponentTeam.find(
        (m) => m.id !== knocked.pokemon.id && (this.state.opponentTeamHp.get(m.id) ?? m.current_hp) > 0
      );

      if (nextOpp && this.state.opponentType === 'TRAINER') {
        const hp = this.state.opponentTeamHp.get(nextOpp.id) ?? nextOpp.current_hp;
        const fresh = createFighter(
          'OPPONENT',
          { ...nextOpp, current_hp: hp },
          this.state.bounds.right - 96,
          this.state.bounds.top + this.state.bounds.height * 0.48
        );
        fresh.invulnTimer = 0.8;
        this.state.opponent = fresh;
        this.state.opponentMoveBanner = `${this.state.trainerName.toUpperCase()} ENVIOU ${nextOpp.nickname.toUpperCase()}`;
        this.state.opponentMoveBannerTimer = 2.4;
        this.spawnBurst(fresh.x, fresh.y, '#f43f5e', 20);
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
          this.state.bounds.left + 96,
          this.state.bounds.top + this.state.bounds.height * 0.52
        );
        fresh.invulnTimer = 0.9;
        this.state.player = fresh;
        this.spawnBurst(fresh.x, fresh.y, '#38bdf8', 20);
        this.spawnText(fresh.x, fresh.y - 42, `VAI ${nextPlayer.nickname.toUpperCase()}!`, '#38bdf8', 1.0);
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
      playerTeamHp: Array.from(this.state.playerTeamHp.entries()).map(([id, currentHp]) => ({
        id,
        currentHp: Math.max(0, Math.round(currentHp)),
      })),
      opponentTeamHp: Array.from(this.state.opponentTeamHp.entries()).map(([id, currentHp]) => ({
        id,
        currentHp: Math.max(0, Math.round(currentHp)),
      })),
      durationSeconds: this.state.elapsed,
    });
  }

  private spawnBurst(x: number, y: number, color: string, count: number): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 65 + Math.random() * 190;
      const maxLife = 0.26 + Math.random() * 0.24;
      this.state.particles.push({
        x,
        y,
        z: 12 + Math.random() * 12,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        vz: 45 + Math.random() * 85,
        size: 4 + Math.random() * 4,
        color,
        life: maxLife,
        maxLife,
      });
    }
  }

  private spawnText(x: number, y: number, text: string, color: string, scale = 1): void {
    this.state.floatingTexts.push({
      x,
      y,
      z: 24,
      text,
      color,
      scale,
      life: 0.85,
      maxLife: 0.85,
    });
  }

  private tick = (now: number): void => {
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;

    this.update(dt);
    this.renderer.render(this.ctx, this.state);

    this.hudEmitAccum += dt;
    if (this.hudEmitAccum >= 0.08) {
      this.hudEmitAccum = 0;
      this.emitHud();
    }

    this.rafId = requestAnimationFrame(this.tick);
  };

  private update(dt: number): void {
    const s = this.state;

    s.screenShake = Math.max(0, s.screenShake - dt * 2.4);

    if (s.opponentMoveBannerTimer > 0) {
      s.opponentMoveBannerTimer = Math.max(0, s.opponentMoveBannerTimer - dt);
      if (s.opponentMoveBannerTimer === 0) s.opponentMoveBanner = null;
    }

    if (s.status === 'ONGOING') {
      if (s.countdownTimer > 0) {
        s.countdownTimer = Math.max(0, s.countdownTimer - dt);
        s.player.animTime += dt;
        s.opponent.animTime += dt;
        if (s.countdownTimer > 0.6) {
          this.updateAreaEffects(dt);
          this.updateParticles(dt);
          this.updateFloatingTexts(dt);
          return;
        }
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
            z: 16,
            vx: Math.cos(opts.angle) * opts.speed,
            vy: Math.sin(opts.angle) * opts.speed,
            radius: opts.radius,
            damage: opts.damage,
            color: opts.color,
            glowColor: opts.glowColor,
            knockback: opts.knockback,
            slowDuration: 0,
            life: opts.life,
            maxLife: opts.life,
            ultGain: 0,
          });
        },
        announceMove: (moveName) => {
          s.opponentMoveBanner = moveName;
          s.opponentMoveBannerTimer = 1.9;
        },
      });

      this.integrateFighter(s.player, dt);
      this.integrateFighter(s.opponent, dt);
      resolveFighterSeparation(s.player, s.opponent);
      resolveFighterCollisions(s.player, s.obstacles, s.bounds);
      resolveFighterCollisions(s.opponent, s.obstacles, s.bounds);

      this.updateTelegraphs(dt);
      this.updateProjectiles(dt);
    }

    this.updateAreaEffects(dt);
    this.updateParticles(dt);
    this.updateFloatingTexts(dt);
  }

  private updatePlayerMovement(dt: number): void {
    const p = this.state.player;
    const aimAngle = this.getAimAngle();
    p.facingAngle = aimAngle;
    p.flipX = this.state.mouseWorld.x < p.x;

    if (p.dashTimer > 0) {
      p.dashTimer = Math.max(0, p.dashTimer - dt);
      p.vx = p.dashDirX * DASH_SPEED;
      p.vy = p.dashDirY * DASH_SPEED;
      p.afterimages.push({
        x: p.x,
        y: p.y,
        z: p.z,
        alpha: 0.72,
        flipX: p.flipX,
        spriteUrl: p.pokemon.species.sprite_front_url,
      });
      return;
    }

    let ix = 0;
    let iy = 0;
    if (this.keysDown.has('w')) iy -= 1;
    if (this.keysDown.has('s')) iy += 1;
    if (this.keysDown.has('a')) ix -= 1;
    if (this.keysDown.has('d')) ix += 1;

    let targetVx = 0;
    let targetVy = 0;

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
    } else {
      const mdx = this.state.mouseWorld.x - p.x;
      const mdy = this.state.mouseWorld.y - p.y;
      if (Math.abs(mdx) >= Math.abs(mdy)) {
        p.facingDir = mdx >= 0 ? 'right' : 'left';
      } else {
        p.facingDir = mdy >= 0 ? 'down' : 'up';
      }
    }

    // Aceleração e desaceleração suaves (60 FPS fluidos sem sensação travada)
    const rate = ix !== 0 || iy !== 0 ? 18 : 15;
    const blend = 1 - Math.exp(-rate * dt);
    p.vx += (targetVx - p.vx) * blend;
    p.vy += (targetVy - p.vy) * blend;

    if (Math.hypot(p.vx, p.vy) < 2 && targetVx === 0 && targetVy === 0) {
      p.vx = 0;
      p.vy = 0;
    }
  }

  private integrateFighter(f: Fighter, dt: number): void {
    f.animTime += dt;
    f.invulnTimer = Math.max(0, f.invulnTimer - dt);
    f.slowTimer = Math.max(0, f.slowTimer - dt);
    f.hitFlashTimer = Math.max(0, f.hitFlashTimer - dt);

    f.x += (f.vx + f.knockVx) * dt;
    f.y += (f.vy + f.knockVy) * dt;

    const damp = Math.pow(0.03, dt);
    f.knockVx *= damp;
    f.knockVy *= damp;

    const speedNow = Math.hypot(f.vx, f.vy);
    const moving = speedNow > 24;
    f.bobPhase += dt * (moving ? 13.5 : 4.2);
    f.z =
      f.dashTimer > 0
        ? 12
        : moving
        ? Math.abs(Math.sin(f.bobPhase)) * 6.5
        : Math.sin(f.bobPhase) * 2.2 + 2.2;

    const targetTilt = clamp((f.vx / 320) * 0.11, -0.12, 0.12);
    f.tilt += (targetTilt - f.tilt) * Math.min(1, dt * 14);

    for (let i = f.afterimages.length - 1; i >= 0; i--) {
      f.afterimages[i].alpha -= dt * 4.5;
      if (f.afterimages[i].alpha <= 0) f.afterimages.splice(i, 1);
    }
  }

  private updateTelegraphs(dt: number): void {
    const s = this.state;
    for (let i = s.telegraphs.length - 1; i >= 0; i--) {
      const t = s.telegraphs[i];
      t.elapsed += dt;
      if (t.elapsed < t.duration) continue;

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

      const hit =
        t.kind === 'CONE'
          ? isTargetInCone({ originX: t.x, originY: t.y, angle: t.angle, radius: t.radius, spread: t.spread, target })
          : Math.hypot(target.x - t.x, target.y - t.y) <= t.radius + target.radius;

      if (hit) {
        const hitAngle = Math.atan2(target.y - t.y, target.x - t.x);
        this.applyDamage(target, t.damage, hitAngle, t.knockback);
        s.screenShake = Math.max(s.screenShake, 0.45);
      }

      this.spawnBurst(t.x, t.y, '#ef4444', 14);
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

      if (
        proj.life <= 0 ||
        proj.x < s.bounds.left - 8 ||
        proj.x > s.bounds.right + 8 ||
        proj.y < s.bounds.top - 8 ||
        proj.y > s.bounds.bottom + 8
      ) {
        s.projectiles.splice(i, 1);
        continue;
      }

      const hitObs = hitTestProjectileObstacles(proj, s.obstacles);
      if (hitObs) {
        this.spawnBurst(proj.x, proj.y, proj.color, 9);
        s.projectiles.splice(i, 1);
        continue;
      }

      const target = proj.owner === 'PLAYER' ? s.opponent : s.player;
      if (hitTestProjectileFighter(proj, target)) {
        const hitAngle = Math.atan2(proj.vy, proj.vx);
        this.applyDamage(target, proj.damage, hitAngle, proj.knockback, proj.slowDuration);
        if (proj.owner === 'PLAYER' && proj.ultGain > 0) {
          s.ultimateCharge = Math.min(100, s.ultimateCharge + proj.ultGain);
        }
        if (proj.isUltimate) {
          s.screenShake = Math.max(s.screenShake, 0.8);
        }
        s.projectiles.splice(i, 1);
      }
    }
  }

  private updateAreaEffects(dt: number): void {
    for (let i = this.state.areaEffects.length - 1; i >= 0; i--) {
      this.state.areaEffects[i].life -= dt;
      if (this.state.areaEffects[i].life <= 0) this.state.areaEffects.splice(i, 1);
    }
  }

  private updateParticles(dt: number): void {
    for (let i = this.state.particles.length - 1; i >= 0; i--) {
      const p = this.state.particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z = Math.max(0, p.z + p.vz * dt);
      p.vz -= 240 * dt;
      p.life -= dt;
      if (p.life <= 0) this.state.particles.splice(i, 1);
    }
  }

  private updateFloatingTexts(dt: number): void {
    for (let i = this.state.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.state.floatingTexts[i];
      ft.z += 38 * dt;
      ft.life -= dt;
      if (ft.life <= 0) this.state.floatingTexts.splice(i, 1);
    }
  }

  private emitHud(): void {
    const s = this.state;

    this.callbacks.onHudUpdate({
      elapsedSeconds: s.elapsed,
      opponentType: s.opponentType,
      theme: s.theme,
      status: s.status,
      player: {
        pokemon: s.player.pokemon,
        hp: Math.ceil(s.player.hp),
        maxHp: s.player.maxHp,
      },
      opponent: {
        pokemon: s.opponent.pokemon,
        hp: Math.ceil(s.opponent.hp),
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
          name: 'DASH',
          typeColor: '#d6c7a9',
          cooldown: s.cooldowns.dash,
          maxCooldown: DASH_COOLDOWN,
        },
        {
          key: 'LMB',
          keyLabel: 'LMB',
          name: 'DISPARO',
          typeColor: '#22c55e',
          cooldown: s.cooldowns.lmb,
          maxCooldown: LMB_COOLDOWN,
        },
        {
          key: 'RMB',
          keyLabel: 'RMB',
          name: 'ESFERA',
          typeColor: '#a855f7',
          cooldown: s.cooldowns.rmb,
          maxCooldown: RMB_COOLDOWN,
        },
        {
          key: 'Q',
          keyLabel: 'Q',
          name: 'ONDA',
          typeColor: '#38bdf8',
          cooldown: s.cooldowns.q,
          maxCooldown: Q_COOLDOWN,
        },
        {
          key: 'E',
          keyLabel: 'E',
          name: 'ULTIMATE',
          typeColor: '#facc15',
          cooldown: 0,
          maxCooldown: 1,
          charge: Math.floor(s.ultimateCharge),
        },
      ],
      statusMessage: null,
    });
  }
}
