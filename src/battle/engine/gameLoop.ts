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

const WORLD_WIDTH = 1280;
const WORLD_HEIGHT = 720;

const DASH_COOLDOWN = 2.1;
const DASH_DURATION = 0.2;
const DASH_SPEED = 760;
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
  return TYPE_COLORS[typeName.toLowerCase()] || '#38bdf8';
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
    radius: 26,
    facingAngle: side === 'PLAYER' ? 0 : Math.PI,
    flipX: side === 'OPPONENT',
    tilt: 0,
    bobPhase: 0,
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
      bounds.left + 110,
      bounds.top + bounds.height * 0.52
    );

    const oppFighter = createFighter(
      'OPPONENT',
      initialData.activeOpponentPokemon,
      bounds.right - 110,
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
      mouseScreen: { x: 0, y: 0 },
      cooldowns: { dash: 0, lmb: 0, rmb: 0, q: 0 },
      ultimateCharge: 25,
      enemyAi: { basicCd: 1.2, heavyCd: 3.4, strafeDir: 1, strafeTimer: 1.5 },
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
      this.callbacks.onNotice(`${target.nickname} está desmaiado!`);
      return;
    }

    // Salva HP do atual
    this.state.playerTeamHp.set(this.state.player.pokemon.id, Math.round(this.state.player.hp));

    const { x, y } = this.state.player;
    const nextFighter = createFighter('PLAYER', { ...target, current_hp: savedHp }, x, y);
    nextFighter.invulnTimer = 0.6;
    this.state.player = nextFighter;
    this.spawnBurst(x, y, '#38bdf8', 18);
    this.spawnText(x, y - 48, `Vai, ${target.nickname}!`, '#38bdf8', 1.1);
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
    if (this.state.status !== 'ONGOING') return;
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
      z: 18,
      vx: Math.cos(angle) * 620,
      vy: Math.sin(angle) * 620,
      radius: 9,
      damage,
      color,
      glowColor: color,
      knockback: 110,
      slowDuration: 0,
      life: 1.15,
      maxLife: 1.15,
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
      x: p.x + Math.cos(angle) * (p.radius + 12),
      y: p.y + Math.sin(angle) * (p.radius + 12),
      z: 20,
      vx: Math.cos(angle) * 470,
      vy: Math.sin(angle) * 470,
      radius: 16,
      damage,
      color: '#f59e0b',
      glowColor: 'rgba(245, 158, 11, 0.85)',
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
      color: 'rgba(56, 189, 248, 0.85)',
      life: 0.34,
      maxLife: 0.34,
    });

    if (isTargetInCone({ originX: p.x, originY: p.y, angle, radius, spread, target: this.state.opponent })) {
      const damage = computeActionDamage({ attacker: p, defender: this.state.opponent, power: 36 });
      this.applyDamage(this.state.opponent, damage, angle, 320, 2.2);
      this.state.ultimateCharge = Math.min(100, this.state.ultimateCharge + 18);
      this.spawnText(this.state.opponent.x, this.state.opponent.y - 54, 'LENTO!', '#38bdf8', 0.95);
    }

    this.spawnBurst(p.x + Math.cos(angle) * 70, p.y + Math.sin(angle) * 70, '#38bdf8', 16);
    this.state.screenShake = Math.max(this.state.screenShake, 0.35);
    this.state.cooldowns.q = Q_COOLDOWN;
  }

  private castUltimate(): void {
    if (this.state.ultimateCharge < 100) return;
    const p = this.state.player;
    const angle = this.getAimAngle();
    const damage = computeActionDamage({ attacker: p, defender: this.state.opponent, power: 82 });

    this.state.ultimateCharge = 0;
    this.state.screenShake = 0.85;

    // Anel explosivo ao redor + projétil massivo ultimate
    this.state.areaEffects.push({
      id: this.state.nextEntityId++,
      owner: 'PLAYER',
      kind: 'RING',
      x: p.x,
      y: p.y,
      angle: 0,
      radius: 135,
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
      z: 22,
      vx: Math.cos(angle) * 720,
      vy: Math.sin(angle) * 720,
      radius: 26,
      damage,
      color: '#facc15',
      glowColor: 'rgba(250, 204, 21, 0.95)',
      knockback: 420,
      slowDuration: 1.5,
      life: 1.6,
      maxLife: 1.6,
      ultGain: 0,
      isUltimate: true,
    });

    this.spawnText(p.x, p.y - 68, 'SUPER IMPACTO!', '#facc15', 1.2);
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
      target.x + (Math.random() - 0.5) * 20,
      target.y - 44,
      `-${damage}`,
      target.side === 'PLAYER' ? '#fb7185' : '#fef08a',
      damage >= 18 ? 1.25 : 1.0
    );

    if (target.hp <= 0) {
      this.handleKnockout(target.side);
    }
  }

  private handleKnockout(side: TeamSide): void {
    const knocked = side === 'PLAYER' ? this.state.player : this.state.opponent;
    this.spawnBurst(knocked.x, knocked.y, '#ffffff', 28);
    this.state.screenShake = 0.7;

    if (side === 'OPPONENT') {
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
        fresh.invulnTimer = 0.8;
        this.state.opponent = fresh;
        this.state.opponentMoveBanner = `${this.state.trainerName} enviou ${nextOpp.nickname}!`;
        this.state.opponentMoveBannerTimer = 2.4;
        this.spawnBurst(fresh.x, fresh.y, '#f43f5e', 24);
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
        this.spawnBurst(fresh.x, fresh.y, '#38bdf8', 24);
        this.spawnText(fresh.x, fresh.y - 52, `Vai, ${nextPlayer.nickname}!`, '#38bdf8', 1.15);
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
      const spd = 60 + Math.random() * 190;
      const maxLife = 0.28 + Math.random() * 0.28;
      this.state.particles.push({
        x,
        y,
        z: 14 + Math.random() * 12,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        vz: 40 + Math.random() * 80,
        size: 3 + Math.random() * 4.5,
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
      life: 0.9,
      maxLife: 0.9,
    });
  }

  private tick = (now: number): void => {
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;

    this.update(dt);
    this.renderer.render(this.ctx, this.state, window.innerWidth, window.innerHeight);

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
    p.facingAngle = this.getAimAngle();
    p.flipX = this.state.mouseWorld.x < p.x;

    if (p.dashTimer > 0) {
      p.dashTimer = Math.max(0, p.dashTimer - dt);
      p.vx = p.dashDirX * DASH_SPEED;
      p.vy = p.dashDirY * DASH_SPEED;
      p.afterimages.push({
        x: p.x,
        y: p.y,
        z: p.z,
        alpha: 0.75,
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

    if (ix !== 0 || iy !== 0) {
      const len = Math.hypot(ix, iy);
      const slowFactor = p.slowTimer > 0 ? 0.55 : 1;
      p.vx = (ix / len) * p.moveSpeed * slowFactor;
      p.vy = (iy / len) * p.moveSpeed * slowFactor;
    } else {
      p.vx = 0;
      p.vy = 0;
    }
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

    const moving = Math.hypot(f.vx, f.vy) > 15;
    f.bobPhase += dt * (moving ? 14 : 4.2);
    f.z = f.dashTimer > 0 ? 14 : moving ? Math.abs(Math.sin(f.bobPhase)) * 7 : Math.sin(f.bobPhase) * 2.5 + 2.5;

    const targetTilt = clamp((f.vx / 320) * 0.14, -0.16, 0.16);
    f.tilt += (targetTilt - f.tilt) * Math.min(1, dt * 12);

    for (let i = f.afterimages.length - 1; i >= 0; i--) {
      f.afterimages[i].alpha -= dt * 3.8;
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

      const hit =
        t.kind === 'CONE'
          ? isTargetInCone({ originX: t.x, originY: t.y, angle: t.angle, radius: t.radius, spread: t.spread, target })
          : Math.hypot(target.x - t.x, target.y - t.y) <= t.radius + target.radius;

      if (hit) {
        const hitAngle = Math.atan2(target.y - t.y, target.x - t.x);
        this.applyDamage(target, t.damage, hitAngle, t.knockback);
        s.screenShake = Math.max(s.screenShake, 0.45);
      }

      this.spawnBurst(t.x, t.y, '#ef4444', 16);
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
        this.spawnBurst(proj.x, proj.y, proj.color, 9);
        s.projectiles.splice(i, 1);
        continue;
      }

      // Colisão com alvo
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
    const pColor = getTypeColor(s.player.pokemon.species.type_primary);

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
          name: 'Dash',
          typeColor: '#38bdf8',
          cooldown: s.cooldowns.dash,
          maxCooldown: DASH_COOLDOWN,
        },
        {
          key: 'LMB',
          keyLabel: 'LMB',
          name: 'Disparo Rápido',
          typeColor: pColor,
          cooldown: s.cooldowns.lmb,
          maxCooldown: LMB_COOLDOWN,
        },
        {
          key: 'RMB',
          keyLabel: 'RMB',
          name: 'Esfera Pesada',
          typeColor: '#f59e0b',
          cooldown: s.cooldowns.rmb,
          maxCooldown: RMB_COOLDOWN,
        },
        {
          key: 'Q',
          keyLabel: 'Q',
          name: 'Onda Tática',
          typeColor: '#06b6d4',
          cooldown: s.cooldowns.q,
          maxCooldown: Q_COOLDOWN,
        },
        {
          key: 'E',
          keyLabel: 'E',
          name: 'Super Impacto',
          typeColor: '#eab308',
          cooldown: 0,
          maxCooldown: 1,
          charge: Math.floor(s.ultimateCharge),
        },
      ],
      statusMessage: null,
    });
  }
}
