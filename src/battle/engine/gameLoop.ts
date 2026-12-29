import { playMoveAnimation } from '../moveAnimation';
import { getMoveById, getMoveCooldown, getMoveRangeSpec, MoveDefinition } from '../movesData';
import {
  COMBAT_SLOTS,
  ensurePokemonMoves,
  syncLevelUpMoves,
} from '../movesStore';
import {
  formatPokemonTypePT,
  getTypeMultiplier,
  getTypePalette,
} from '../typeEffectiveness';
import {
  BattleStateDTO,
  BattleStatus,
  ExpRewardSummary,
  PendingEvolution,
  PlayerPokemon,
} from '../types';
import {
  chooseBestOpponentReplacement,
  createEnemyAiState,
  enterEnemySwitchingState,
  finishEnemySwitchingState,
  TrainerSwitchReason,
  updateEnemyAi,
} from './ai';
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
  spawnStatusText,
  updateParticlesAndDecals,
} from './particles';
import {
  clamp,
  computeActionDamageResult,
  computeDashSpeed,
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
import {
  ArenaHudSnapshot,
  ArenaState,
  ArenaTheme,
  BattleMoveBarSlot,
  FacingDir,
  Fighter,
  SwitchTransition,
  TeamSide,
} from './types';
import { BattleVfxManager } from './vfxManager';
import { resolveMoveVfx } from './vfxPresets';
import type {
  PvpAttackPayload,
  PvpBattleEndPayload,
  PvpDamagePayload,
  PvpDashPayload,
  PvpStateUpdatePayload,
  PvpSwitchPayload,
} from '../../pvp/pvpTypes';

const DASH_COOLDOWN = 2.0; // Interno (sem barra ou indicador visual)
const DASH_DURATION = 0.19;
const INPUT_BUFFER_WINDOW = 0.135; // 135ms de input buffer para Espaço/Dash e ataques
const PVP_STATE_SEND_INTERVAL = 0.04; // 25 ticks/s de sincronização de posição/estado

// Parâmetros configuráveis de troca de Pokémon, efeito de Pokébola e invulnerabilidade (i-frames)
const PLAYER_SWITCH_COOLDOWN = 6.0;
const SWITCH_RECALL_DURATION = 0.24;
const SWITCH_DEPLOY_DURATION = 0.30;
const SWITCH_INVULN_DURATION = 1.0; // 0.8s a 1.2s configurável

const HIGH_CRIT_MOVE_IDS = new Set([
  'slash',
  'razor-leaf',
  'leaf-blade',
  'blaze-kick',
  'crabhammer',
  'air-cutter',
  'karate-chop',
]);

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
    moveSpeed: computeMoveSpeed(pokemon.speed, pokemon.species.base_speed),
    dashTimer: 0,
    dashDirX: side === 'PLAYER' ? 1 : -1,
    dashDirY: 0,
    invulnTimer: 0,
    slowTimer: 0,
    stunTimer: 0,
    hitFlashTimer: 0,
    knockVx: 0,
    knockVy: 0,
    afterimages: [],
  };
}

export interface PvpLoopConfig {
  roomCode: string;
  localSide: 'HOST' | 'GUEST';
  localPlayerId: number;
  opponentPlayerId: number;
  opponentUsername: string;
  arenaTheme: ArenaTheme;
  isConnected?: () => boolean;
  emitStateUpdate: (payload: PvpStateUpdatePayload) => void;
  emitDash: (payload: PvpDashPayload) => void;
  emitAttack: (payload: PvpAttackPayload) => void;
  emitDamage: (payload: PvpDamagePayload) => void;
  emitSwitch: (payload: PvpSwitchPayload) => void;
  emitForfeit: (roomCode: string) => void;
}

interface RemoteOpponentTarget {
  x: number;
  y: number;
  vx: number;
  vy: number;
  z: number;
  facingAngle: number;
  visualAngle: number;
  facingDir: FacingDir;
  flipX: boolean;
  lastSeq: number;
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
  private vfx = new BattleVfxManager();
  private state: ArenaState;
  private callbacks: GameLoopCallbacks;
  private pvp: PvpLoopConfig | null = null;
  private pvpRemoteTarget: RemoteOpponentTarget | null = null;
  private pvpStateEmitAccum = 0;
  private pvpSeq = 0;
  private pvpRemoteDashAfterimageAccum = 0;
  private keysDown = new Set<string>();
  private rafId: number | null = null;
  private lastTime = 0;
  private hudEmitAccum = 0;
  private hudDirty = false;
  private dashAfterimageAccum = 0;
  private dashBufferTimer = 0;
  private voidHoleSpawnTimer = 2.2;
  private voidHoleHitCooldown = { PLAYER: 0, OPPONENT: 0 };
  private metalSmokeHitCooldown = { PLAYER: 0, OPPONENT: 0 };
  private bufferedMove: { slotIndex: number; aimAtOpponent: boolean; timer: number } | null = null;
  private endEmitted = false;
  private hpLevelBonusByPokemonId = new Map<number, number>();
  private newlyUnlockedMovesByPokemonId = new Map<number, string[]>();
  private destroyed = false;
  private megaXTriggered = false;
  private megaXIntroActive = false;
  private megaXIntroFrame: HTMLIFrameElement | null = null;
  private megaXIntroMessageHandler: ((event: MessageEvent) => void) | null = null;
  private megaXIntroTimeout: number | null = null;
  private pendingMegaXTarget: Fighter | null = null;

  constructor(
    canvas: HTMLCanvasElement,
    initialData: BattleStateDTO,
    location: string | undefined,
    trainerName: string | undefined,
    callbacks: GameLoopCallbacks,
    pvpConfig?: PvpLoopConfig,
    trainerKey?: string,
    playerCharacterId?: string
  ) {
    this.canvas = canvas;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Contexto 2D do Canvas indisponível.');
    this.ctx = context;
    this.callbacks = callbacks;
    this.pvp = pvpConfig ?? null;

    const worldWidth = Math.max(640, window.innerWidth);
    const worldHeight = Math.max(420, window.innerHeight);
    const bounds = computeArenaBounds(worldWidth, worldHeight);

    const theme = trainerKey === 'kaien-lavaridge-gym' ? 'CAVE' : trainerKey === 'magnus-dewford-gym'
      ? 'METAL_GYM'
      : pvpConfig ? pvpConfig.arenaTheme : resolveArenaTheme(location);
    const obstacles = theme === 'METAL_GYM' ? [] : generateObstacles(theme, bounds);

    const normalizedPlayerTeam = initialData.playerTeam.map(normalizePokemonStats);
    const normalizedOpponentTeam = initialData.opponentTeam.map(normalizePokemonStats);

    for (const p of normalizedPlayerTeam) {
      ensurePokemonMoves(p);
    }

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

    const playerOnRight = pvpConfig?.localSide === 'GUEST';
    const playerSpawnX = playerOnRight ? bounds.right - 96 : bounds.left + 96;
    const playerSpawnY = bounds.top + bounds.height * (playerOnRight ? 0.48 : 0.52);
    const oppSpawnX = playerOnRight ? bounds.left + 96 : bounds.right - 96;
    const oppSpawnY = bounds.top + bounds.height * (playerOnRight ? 0.52 : 0.48);

    const playerFighter = createFighter('PLAYER', activePlayerStart, playerSpawnX, playerSpawnY);
    const oppFighter = createFighter('OPPONENT', activeOppStart, oppSpawnX, oppSpawnY);

    if (playerOnRight) {
      playerFighter.facingAngle = Math.PI;
      playerFighter.visualAngle = Math.PI;
      playerFighter.facingDir = 'left';
      playerFighter.flipX = true;
      playerFighter.dashDirX = -1;

      oppFighter.facingAngle = 0;
      oppFighter.visualAngle = 0;
      oppFighter.facingDir = 'right';
      oppFighter.flipX = false;
      oppFighter.dashDirX = 1;
    }

    if (pvpConfig) {
      this.pvpRemoteTarget = {
        x: oppFighter.x,
        y: oppFighter.y,
        vx: 0,
        vy: 0,
        z: 0,
        facingAngle: oppFighter.facingAngle,
        visualAngle: oppFighter.visualAngle,
        facingDir: oppFighter.facingDir,
        flipX: oppFighter.flipX,
        lastSeq: -1,
      };
    }

    this.state = {
      battleId: initialData.battle.id,
      opponentType: initialData.battle.opponent_type,
      trainerKey,
      trainerName: pvpConfig?.opponentUsername || trainerName || 'Treinador Rival',
      playerCharacterId,
      theme,
      worldWidth,
      worldHeight,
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
      playerSwitchAnim: null,
      opponentSwitchAnim: null,
      pendingKnockoutSide: null,
      playerTeamHp,
      opponentTeamHp,
      playerTeam: normalizedPlayerTeam,
      opponentTeam: normalizedOpponentTeam,
      obstacles,
      projectiles: [],
      areaEffects: [],
      voidHoles: [],
      metalSmokeClouds: [],
      metalSmokeSpawnTimer: 2.2,
      telegraphs: [],
      decals: [],
      particles: [],
      ambientParticles: createAmbientParticles(theme, worldWidth, worldHeight),
      floatingTexts: [],
      mouseWorld: { x: oppFighter.x, y: oppFighter.y },
      mouseScreen: { x: oppFighter.x, y: oppFighter.y },
      aimPreview: {
        hasPhysical: true,
        hasSpecial: false,
        physicalRange: 94,
        specialRange: 500,
      },
      hoveredMoveSlot: null,
      cooldowns: { dash: 0, switch: 0, lmb: 0, rmb: 0, q: 0 },
      moveCooldowns: [0, 0, 0, 0],
      moveMaxCooldowns: [2.5, 2.5, 2.5, 2.5],
      playerBuffs: { attackMult: 1, defenseMult: 1, speedMult: 1, critBonus: 0 },
      opponentDebuffs: { defenseMult: 1, attackMult: 1 },
      ultimateCharge: 25,
      enemyAi: createEnemyAiState(),
      opponentMoveBanner: null,
      opponentMoveBannerTimer: 0,
      defeatedOpponents: [],
      expRewards: [],
      pendingEvolutions: [],
      pvpLocalSide: pvpConfig?.localSide,
      pvpOpponentName: pvpConfig?.opponentUsername,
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
    this.refreshAimPreview();
    this.handleResize();
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown, true);
    window.addEventListener('keyup', this.handleKeyUp, true);
    window.addEventListener('blur', this.handleWindowBlur);
    window.addEventListener('contextmenu', this.handleContextMenu, true);
    this.canvas.addEventListener('mousemove', this.handleMouseMove);
    this.canvas.addEventListener('mousedown', this.handleMouseDown);

    this.lastTime = performance.now();
    this.emitHud();
    this.rafId = requestAnimationFrame(this.tick);
  }

  public destroy(): void {
    this.destroyed = true;
    this.closeMegaXIntro();
    this.vfx.clear();
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown, true);
    window.removeEventListener('keyup', this.handleKeyUp, true);
    window.removeEventListener('blur', this.handleWindowBlur);
    window.removeEventListener('contextmenu', this.handleContextMenu, true);
    this.canvas.removeEventListener('mousemove', this.handleMouseMove);
    this.canvas.removeEventListener('mousedown', this.handleMouseDown);
  }

  public setHoveredMoveSlot(slotIndex: number | null): void {
    this.state.hoveredMoveSlot = slotIndex;
    this.refreshAimPreview();
  }

  private refreshAimPreview(): void {
    const moveState = ensurePokemonMoves(this.state.player.pokemon);
    let hasPhysical = false;
    let hasSpecial = false;
    let physicalRange = 94;
    let specialRange = 500;

    for (const slot of moveState.equipped) {
      if (!slot) continue;
      const def = getMoveById(slot.moveId);
      if (!def) continue;
      const spec = getMoveRangeSpec(def);
      if (def.category === 'physical') {
        hasPhysical = true;
        physicalRange = Math.max(physicalRange, spec.range);
      } else if (def.category === 'special') {
        hasSpecial = true;
        specialRange = Math.max(specialRange, spec.range);
      }
    }

    let highlightCategory: 'physical' | 'special' | 'status' | undefined;
    let highlightRange: number | undefined;
    let highlightColor: string | undefined;

    if (this.state.hoveredMoveSlot !== null) {
      const hoveredSlot = moveState.equipped[this.state.hoveredMoveSlot];
      const hoveredDef = hoveredSlot ? getMoveById(hoveredSlot.moveId) : undefined;
      if (hoveredDef) {
        const spec = getMoveRangeSpec(hoveredDef);
        highlightCategory = hoveredDef.category;
        highlightRange = spec.range;
        highlightColor = getTypePalette(hoveredDef.type).accent;
      }
    }

    this.state.aimPreview = {
      hasPhysical,
      hasSpecial,
      physicalRange,
      specialRange,
      highlightCategory,
      highlightRange,
      highlightColor,
    };
  }

  public switchPlayerPokemon(pokemonId: number): void {
    if (
      this.state.status !== 'ONGOING' ||
      this.state.countdownTimer > 0.6 ||
      this.state.pendingKnockoutSide ||
      this.state.playerSwitchAnim
    ) {
      return;
    }
    if (this.state.player.pokemon.id === pokemonId) return;

    // Regra de cooldown de troca manual do jogador (desmaio ignora este cooldown em resolvePendingKnockout)
    if (this.state.cooldowns.switch > 0.01) {
      this.callbacks.onNotice(
        `Troca em recarga (${this.state.cooldowns.switch.toFixed(1)}s).`
      );
      return;
    }

    const target = this.state.playerTeam.find((p) => p.id === pokemonId);
    if (!target) return;

    const savedHp = this.state.playerTeamHp.get(target.id) ?? target.current_hp;
    if (savedHp <= 0) {
      this.callbacks.onNotice(`${target.nickname} está desmaiado!`);
      return;
    }

    // Salva HP do Pokémon ativo e aplica cooldown obrigatório após troca manual
    this.state.playerTeamHp.set(this.state.player.pokemon.id, Math.round(this.state.player.hp));
    this.state.cooldowns.switch = PLAYER_SWITCH_COOLDOWN;
    this.startSwitchTransition('PLAYER', target, false);

    if (this.pvp) {
      const norm = this.toNormalizedPos(this.state.player.x, this.state.player.y);
      this.pvp.emitSwitch({
        roomCode: this.pvp.roomCode,
        pokemonId: target.id,
        fromKnockout: false,
        nx: norm.nx,
        ny: norm.ny,
        ts: Date.now(),
      });
    }
  }

  private startOpponentTacticalSwitch(targetPokemonId: number, reason: TrainerSwitchReason): void {
    if (
      this.state.status !== 'ONGOING' ||
      this.state.opponentType !== 'TRAINER' ||
      this.state.pendingKnockoutSide ||
      this.state.opponentSwitchAnim
    ) {
      finishEnemySwitchingState(this.state.enemyAi);
      return;
    }

    const target = this.state.opponentTeam.find((m) => m.id === targetPokemonId);
    const savedHp = target ? (this.state.opponentTeamHp.get(target.id) ?? target.current_hp) : 0;
    if (!target || savedHp <= 0 || target.id === this.state.opponent.pokemon.id) {
      finishEnemySwitchingState(this.state.enemyAi);
      return;
    }

    this.state.opponentTeamHp.set(
      this.state.opponent.pokemon.id,
      Math.round(this.state.opponent.hp)
    );

    const oldName = this.state.opponent.pokemon.nickname.toUpperCase();
    const reasonTag = reason === 'TYPE_DISADVANTAGE' ? 'TROCA TÁTICA' : 'RECUO';
    this.state.opponentMoveBanner = `${this.state.trainerName.toUpperCase()} (${reasonTag}): VOLTE ${oldName}!`;
    this.state.opponentMoveBannerTimer = 2.0;

    this.startSwitchTransition('OPPONENT', target, false);
  }

  private startSwitchTransition(
    side: TeamSide,
    target: PlayerPokemon,
    fromKnockout: boolean,
    spawnOverride?: { x: number; y: number }
  ): void {
    const active = side === 'PLAYER' ? this.state.player : this.state.opponent;
    const x = spawnOverride ? spawnOverride.x : active.x;
    const y = spawnOverride ? spawnOverride.y : active.y;
    const accentColor = getTypeColor(target.species.type_primary);

    if (side === 'PLAYER') {
      this.state.playerTrainerReact = { state: 'COMMAND', timer: 0.42 };
    } else {
      this.state.opponentTrainerReact = { state: 'COMMAND', timer: 0.42 };
      this.state.telegraphs = this.state.telegraphs.filter((t) => t.owner !== 'OPPONENT');
    }

    const transition: SwitchTransition = {
      side,
      phase: fromKnockout ? 'DEPLOY' : 'RECALL',
      elapsed: 0,
      recallDuration: fromKnockout ? 0 : SWITCH_RECALL_DURATION,
      deployDuration: SWITCH_DEPLOY_DURATION,
      x,
      y,
      targetPokemonId: target.id,
      fromKnockout,
      swapped: false,
      accentColor,
    };

    if (fromKnockout) {
      // Após desmaio: pula o recolhimento e já abre a Pokébola para o substituto
      this.applySwitchedFighter(transition, target);
      transition.swapped = true;
      if (side === 'OPPONENT') {
        enterEnemySwitchingState(this.state.enemyAi, this.state.opponent, false);
      }
    } else {
      // Recolhimento rápido com flash vermelho e proteção imediata durante o feixe
      active.vx = 0;
      active.vy = 0;
      active.knockVx = 0;
      active.knockVy = 0;
      active.dashTimer = 0;
      active.invulnTimer = Math.max(
        active.invulnTimer,
        SWITCH_RECALL_DURATION + SWITCH_DEPLOY_DURATION + SWITCH_INVULN_DURATION
      );
      spawnImpactBurst(this.state, x, y, '#ef4444', 10);
    }

    if (side === 'PLAYER') {
      this.state.playerSwitchAnim = transition;
    } else {
      this.state.opponentSwitchAnim = transition;
    }

    this.emitHud();
  }

  private applySwitchedFighter(sw: SwitchTransition, target: PlayerPokemon): void {
    const isPlayer = sw.side === 'PLAYER';
    const hpMap = isPlayer ? this.state.playerTeamHp : this.state.opponentTeamHp;
    const savedHp = Math.max(1, hpMap.get(target.id) ?? target.current_hp);
    const nextFighter = createFighter(sw.side, { ...target, current_hp: savedHp }, sw.x, sw.y);

    // Invulnerabilidade (i-frames) durante a abertura da Pokébola + tempo configurável após entrar
    nextFighter.invulnTimer = sw.deployDuration + SWITCH_INVULN_DURATION;

    // Orienta o novo Pokémon imediatamente na direção do adversário
    const other = isPlayer ? this.state.opponent : this.state.player;
    const faceAngle = Math.atan2(other.y - nextFighter.y, other.x - nextFighter.x);
    nextFighter.facingAngle = faceAngle;
    nextFighter.visualAngle = faceAngle;
    nextFighter.flipX = Math.cos(faceAngle) < 0;

    if (isPlayer) {
      ensurePokemonMoves(nextFighter.pokemon);
      this.state.player = nextFighter;
      this.state.moveCooldowns = [0, 0, 0, 0];
      this.state.playerBuffs = { attackMult: 1, defenseMult: 1, speedMult: 1, critBonus: 0 };
      this.refreshAimPreview();
      spawnStatusText(
        this.state,
        sw.x,
        sw.y - 40,
        `VAI ${target.nickname.toUpperCase()}!`,
        '#34d399',
        0.95
      );
    } else {
      this.state.opponent = nextFighter;
      this.state.opponentMoveBanner = `${this.state.trainerName.toUpperCase()} ENVIOU ${target.nickname.toUpperCase()}!`;
      this.state.opponentMoveBannerTimer = 2.4;
      spawnStatusText(
        this.state,
        sw.x,
        sw.y - 40,
        `VAI ${target.nickname.toUpperCase()}!`,
        '#fb7185',
        0.95
      );
    }

    // Flash branco/vermelho + partículas de abertura da Pokébola
    this.state.areaEffects.push({
      id: this.state.nextEntityId++,
      owner: sw.side,
      kind: 'FLASH',
      x: sw.x,
      y: sw.y,
      angle: 0,
      radius: 36,
      spread: Math.PI * 2,
      color: '#ef4444',
      life: 0.18,
      maxLife: 0.18,
    });
    spawnImpactBurst(this.state, sw.x, sw.y, '#ffffff', 12);
    spawnImpactBurst(this.state, sw.x, sw.y, '#ef4444', 10);
  }

  private updateSwitchTransitions(dt: number): void {
    if (this.state.playerSwitchAnim) {
      this.stepSwitchTransition(this.state.playerSwitchAnim, dt);
    }
    if (this.state.opponentSwitchAnim) {
      this.stepSwitchTransition(this.state.opponentSwitchAnim, dt);
    }
  }

  private stepSwitchTransition(sw: SwitchTransition, dt: number): void {
    const isPlayer = sw.side === 'PLAYER';
    const active = isPlayer ? this.state.player : this.state.opponent;
    active.vx = 0;
    active.vy = 0;
    active.knockVx = 0;
    active.knockVy = 0;
    active.dashTimer = 0;
    sw.x = active.x;
    sw.y = active.y;
    sw.elapsed += dt;

    if (sw.phase === 'RECALL' && sw.elapsed >= sw.recallDuration) {
      const team = isPlayer ? this.state.playerTeam : this.state.opponentTeam;
      const target = team.find((m) => m.id === sw.targetPokemonId);
      if (target && !sw.swapped) {
        this.applySwitchedFighter(sw, target);
        sw.swapped = true;
      }
      sw.phase = 'DEPLOY';
      sw.elapsed = 0;
      this.emitHud();
      return;
    }

    if (sw.phase === 'DEPLOY' && sw.elapsed >= sw.deployDuration) {
      const deployed = isPlayer ? this.state.player : this.state.opponent;
      // Garante o tempo completo configurável de invulnerabilidade (i-frames) pós-entrada
      deployed.invulnTimer = Math.max(deployed.invulnTimer, SWITCH_INVULN_DURATION);

      if (isPlayer) {
        this.state.playerSwitchAnim = null;
      } else {
        this.state.opponentSwitchAnim = null;
        finishEnemySwitchingState(this.state.enemyAi);
      }
      this.emitHud();
    }
  }

  public attemptFlee(): void {
    if (this.state.status !== 'ONGOING') return;
    if (this.pvp) {
      if (this.pvp.isConnected && !this.pvp.isConnected()) {
        this.state.pvpEndReason = 'DISCONNECT';
        this.finish('OPPONENT_WON');
        return;
      }
      this.pvp.emitForfeit(this.pvp.roomCode);
      this.callbacks.onNotice('Você desistiu da batalha PvP.');
      return;
    }
    if (this.state.opponentType === 'TRAINER') {
      this.callbacks.onNotice('Não é possível fugir de uma batalha contra treinador!');
      return;
    }
    this.finish('ESCAPED');
  }

  private toNormalizedPos(x: number, y: number): { nx: number; ny: number } {
    const b = this.state.bounds;
    return {
      nx: clamp((x - b.left) / Math.max(1, b.width), 0, 1),
      ny: clamp((y - b.top) / Math.max(1, b.height), 0, 1),
    };
  }

  private fromNormalizedPos(nx: number, ny: number): { x: number; y: number } {
    const b = this.state.bounds;
    return {
      x: b.left + clamp(nx, 0, 1) * b.width,
      y: b.top + clamp(ny, 0, 1) * b.height,
    };
  }

  private sendLocalStateUpdate(): void {
    if (!this.pvp || this.state.status !== 'ONGOING') return;
    const p = this.state.player;
    const norm = this.toNormalizedPos(p.x, p.y);
    this.pvp.emitStateUpdate({
      roomCode: this.pvp.roomCode,
      nx: norm.nx,
      ny: norm.ny,
      vx: p.vx,
      vy: p.vy,
      z: p.z,
      facingAngle: p.facingAngle,
      visualAngle: p.visualAngle,
      facingDir: p.facingDir,
      flipX: p.flipX,
      animState: p.anim.state,
      hp: Math.round(p.hp),
      maxHp: p.maxHp,
      activePokemonId: p.pokemon.id,
      seq: ++this.pvpSeq,
      ts: Date.now(),
    });
  }

  public applyRemoteStateUpdate(payload: PvpStateUpdatePayload): void {
    if (!this.pvp || !this.pvpRemoteTarget || payload.roomCode !== this.pvp.roomCode) return;
    if (payload.seq <= this.pvpRemoteTarget.lastSeq) return;

    const pos = this.fromNormalizedPos(payload.nx, payload.ny);
    this.pvpRemoteTarget.x = pos.x;
    this.pvpRemoteTarget.y = pos.y;
    this.pvpRemoteTarget.vx = payload.vx;
    this.pvpRemoteTarget.vy = payload.vy;
    this.pvpRemoteTarget.z = payload.z;
    this.pvpRemoteTarget.facingAngle = payload.facingAngle;
    this.pvpRemoteTarget.visualAngle = payload.visualAngle;
    this.pvpRemoteTarget.facingDir = payload.facingDir;
    this.pvpRemoteTarget.flipX = payload.flipX;
    this.pvpRemoteTarget.lastSeq = payload.seq;
  }

  public applyRemoteDash(payload: PvpDashPayload): void {
    if (!this.pvp || payload.roomCode !== this.pvp.roomCode || this.state.status !== 'ONGOING') return;
    const opp = this.state.opponent;
    const pos = this.fromNormalizedPos(payload.nx, payload.ny);
    if (this.pvpRemoteTarget) {
      this.pvpRemoteTarget.x = pos.x;
      this.pvpRemoteTarget.y = pos.y;
    }
    opp.anim.attackTimer = 0;
    opp.anim.hurtTimer = 0;
    opp.dashDirX = payload.dirX;
    opp.dashDirY = payload.dirY;
    opp.dashTimer = Math.max(0.08, payload.duration || DASH_DURATION);
    opp.invulnTimer = Math.max(opp.invulnTimer, opp.dashTimer + 0.08);
    opp.visualAngle = Math.atan2(payload.dirY, payload.dirX);
    this.pvpRemoteDashAfterimageAccum = 0;
    spawnDashBurst(this.state, opp.x, opp.y, getTypeColor(opp.pokemon.species.type_primary));
    spawnGroundDecal(this.state, opp.x, opp.y + 4, 18, 'DUST_RING');
  }

  public applyRemoteAttack(payload: PvpAttackPayload): void {
    if (!this.pvp || payload.roomCode !== this.pvp.roomCode || this.state.status !== 'ONGOING') return;
    const opp = this.state.opponent;
    const move = getMoveById(payload.moveId);
    if (!move) return;

    const pos = this.fromNormalizedPos(payload.nx, payload.ny);
    const angle = payload.aimAngle;
    const palette = getTypePalette(move.type);
    const moveVfx = resolveMoveVfx(move);
    const rangeSpec = getMoveRangeSpec(move);

    const animRecoil =
      move.category === 'physical'
        ? 0.95 + moveVfx.intensity * 0.45
        : move.category === 'special'
        ? -(0.55 + moveVfx.intensity * 0.35)
        : 0.35;

    triggerAttackAnim(opp, angle, animRecoil);
    this.state.opponentTrainerReact = { state: 'COMMAND', timer: 0.28 };
    this.state.opponentMoveBanner = `${opp.pokemon.nickname.toUpperCase()}: ${move.name.toUpperCase()}`;
    this.state.opponentMoveBannerTimer = 1.9;
    spawnStatusText(this.state, opp.x, opp.y - 46, move.name.toUpperCase(), palette.accent, 0.8);

    if (move.category !== 'physical') {
      this.vfx.spawnCastCharge(opp, move, angle);
    }

    if (move.category === 'status' || move.power <= 0) {
      if (rangeSpec.kind === 'SELF') {
        this.vfx.spawnStatusSelf(opp, move, this.state.player);
        if (payload.healAmount && payload.healAmount > 0 && opp.hp > 0) {
          opp.hp = Math.min(opp.maxHp, opp.hp + payload.healAmount);
          opp.trailHp = Math.max(opp.trailHp, opp.hp);
          this.state.opponentTeamHp.set(opp.pokemon.id, Math.round(opp.hp));
          spawnStatusText(this.state, opp.x, opp.y - 44, `+${payload.healAmount} HP`, '#4ade80', 0.95);
        }
      } else {
        const radius = rangeSpec.range > 0 ? rangeSpec.range : 210;
        const spread = rangeSpec.spread > 0 ? rangeSpec.spread : Math.PI * 0.56;
        this.vfx.spawnStatusWave(pos.x, pos.y, angle, radius, spread, move);
      }
      return;
    }

    if (rangeSpec.kind === 'MELEE') {
      if (rangeSpec.lungeImpulse > 0) {
        spawnDashBurst(this.state, opp.x, opp.y, moveVfx.palette.primary);
      }
      this.vfx.spawnMeleeAttack(opp, move, pos.x, pos.y, angle, rangeSpec.range, rangeSpec.spread);
      return;
    }

    // Projétil remoto visual (dano confirmado autoritativamente por `pvp:damage`)
    const isHeavy = move.power >= 80;
    const isPriority = (move.priority ?? 0) > 0;
    const speed = isPriority ? 780 : isHeavy ? 520 : 640;
    const radius = isHeavy ? 15 : move.power >= 60 ? 11 : 8;
    const maxLife = Math.max(0.55, rangeSpec.range / speed);
    const ox = pos.x + Math.cos(angle) * (opp.radius + 11);
    const oy = pos.y + Math.sin(angle) * (opp.radius + 11);

    this.state.projectiles.push({
      id: this.state.nextEntityId++,
      owner: 'OPPONENT',
      x: ox,
      y: oy,
      z: 17,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      radius,
      damage: 0,
      isCrit: payload.isCrit,
      color: moveVfx.palette.primary,
      glowColor: moveVfx.palette.bright,
      knockback: 0,
      slowDuration: 0,
      life: maxLife,
      maxLife,
      ultGain: 0,
      heavy: isHeavy,
      moveId: move.id,
      moveType: move.type,
      movePower: move.power,
      vfxStyle: moveVfx.projectileStyle,
      vfxScale: moveVfx.scale,
      age: 0,
      trailAccum: 0,
      visualOnly: true,
    });
    this.vfx.spawnProjectileLaunch(ox, oy, angle, move);
  }

  public applyRemoteDamage(payload: PvpDamagePayload): void {
    if (!this.pvp || payload.roomCode !== this.pvp.roomCode || this.state.status !== 'ONGOING') return;

    const isLocalTarget = payload.targetPlayerId === this.pvp.localPlayerId;
    const target = isLocalTarget ? this.state.player : this.state.opponent;
    const authoritativeHp =
      typeof payload.remainingHp === 'number'
        ? Math.max(0, Math.min(target.maxHp, payload.remainingHp))
        : Math.max(0, target.hp - payload.damage);

    if (isLocalTarget) {
      this.state.playerTeamHp.set(payload.targetPokemonId, Math.round(authoritativeHp));
      // Dano recebido pelo jogador local (confirmado pelo servidor) apenas se o Pokémon alvo ainda estiver em campo
      if (target.pokemon.id === payload.targetPokemonId) {
        this.applyDamageInternal(
          target,
          payload.damage,
          payload.hitAngle,
          payload.knockback,
          {
            slowDuration: payload.slowDuration,
            isCrit: payload.isCrit,
            heavy: payload.heavy,
            decal: payload.decal,
            typeMultiplier: payload.typeMultiplier,
            moveType: payload.moveType,
            movePower: payload.movePower,
            hitShake: payload.hitShake,
          },
          authoritativeHp,
          true
        );
      }
      if (
        payload.attackerHealAmount &&
        payload.attackerHealAmount > 0 &&
        this.state.opponent.hp > 0
      ) {
        const opp = this.state.opponent;
        const nextOppHp =
          typeof payload.attackerRemainingHp === 'number'
            ? Math.min(opp.maxHp, payload.attackerRemainingHp)
            : Math.min(opp.maxHp, opp.hp + payload.attackerHealAmount);
        opp.hp = nextOppHp;
        opp.trailHp = Math.max(opp.trailHp, opp.hp);
        this.state.opponentTeamHp.set(opp.pokemon.id, Math.round(opp.hp));
        spawnStatusText(this.state, opp.x, opp.y - 40, `+${payload.attackerHealAmount} HP`, '#4ade80', 0.82);
      }
      this.hudDirty = true;
    } else {
      // Confirmação autoritativa de HP no oponente (feedback visual já foi exibido no acerto)
      this.state.opponentTeamHp.set(payload.targetPokemonId, Math.round(authoritativeHp));
      if (target.pokemon.id === payload.targetPokemonId) {
        target.hp = authoritativeHp;
        if (target.hp <= 0 && target.anim.state !== 'FAINT') {
          triggerFaintAnim(target);
          spawnFaintSmoke(this.state, target.x, target.y);
        }
      }
      if (typeof payload.attackerRemainingHp === 'number' && this.state.player.hp > 0) {
        this.state.player.hp = Math.min(this.state.player.maxHp, payload.attackerRemainingHp);
        this.state.player.trailHp = Math.max(this.state.player.trailHp, this.state.player.hp);
        this.state.playerTeamHp.set(this.state.player.pokemon.id, Math.round(this.state.player.hp));
      }
      this.hudDirty = true;
    }
  }

  public applyRemoteSwitch(payload: PvpSwitchPayload): void {
    if (!this.pvp || payload.roomCode !== this.pvp.roomCode || this.state.status !== 'ONGOING') return;
    const target = this.state.opponentTeam.find((m) => m.id === payload.pokemonId);
    if (!target) return;

    if (this.state.pendingKnockoutSide === 'OPPONENT') {
      this.state.pendingKnockoutSide = null;
    }

    const pos = this.fromNormalizedPos(payload.nx, payload.ny);
    if (this.pvpRemoteTarget) {
      this.pvpRemoteTarget.x = pos.x;
      this.pvpRemoteTarget.y = pos.y;
      this.pvpRemoteTarget.vx = 0;
      this.pvpRemoteTarget.vy = 0;
    }

    if (!payload.fromKnockout) {
      this.state.opponentTeamHp.set(this.state.opponent.pokemon.id, Math.round(this.state.opponent.hp));
    }
    this.startSwitchTransition('OPPONENT', target, payload.fromKnockout, pos);
  }

  public applyRemoteBattleEnd(payload: PvpBattleEndPayload): void {
    if (!this.pvp || payload.roomCode !== this.pvp.roomCode) return;
    this.state.pvpEndReason = payload.reason;
    this.state.pendingKnockoutSide = null;
    const status: BattleStatus =
      payload.winnerPlayerId === this.pvp.localPlayerId ? 'PLAYER_WON' : 'OPPONENT_WON';
    this.finish(status);
  }

  private handleResize = (): void => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(640, window.innerWidth);
    const h = Math.max(420, window.innerHeight);
    const prevW = this.state.worldWidth || w;
    const prevH = this.state.worldHeight || h;

    this.canvas.width = Math.floor(window.innerWidth * dpr);
    this.canvas.height = Math.floor(window.innerHeight * dpr);
    this.canvas.style.width = `${window.innerWidth}px`;
    this.canvas.style.height = `${window.innerHeight}px`;

    const scaleX = window.innerWidth / w;
    const scaleY = window.innerHeight / h;
    this.ctx.setTransform(dpr * scaleX, 0, 0, dpr * scaleY, 0, 0);

    if (w !== prevW || h !== prevH) {
      const rx = w / prevW;
      const ry = h / prevH;
      this.state.worldWidth = w;
      this.state.worldHeight = h;
      this.state.bounds = computeArenaBounds(w, h);
      this.state.obstacles = generateObstacles(this.state.theme, this.state.bounds);

      for (const fighter of [this.state.player, this.state.opponent]) {
        fighter.x = clamp(
          fighter.x * rx,
          this.state.bounds.left + fighter.radius,
          this.state.bounds.right - fighter.radius
        );
        fighter.y = clamp(
          fighter.y * ry,
          this.state.bounds.top + fighter.radius,
          this.state.bounds.bottom - fighter.radius
        );
      }
      if (this.pvpRemoteTarget) {
        this.pvpRemoteTarget.x = clamp(
          this.pvpRemoteTarget.x * rx,
          this.state.bounds.left + this.state.opponent.radius,
          this.state.bounds.right - this.state.opponent.radius
        );
        this.pvpRemoteTarget.y = clamp(
          this.pvpRemoteTarget.y * ry,
          this.state.bounds.top + this.state.opponent.radius,
          this.state.bounds.bottom - this.state.opponent.radius
        );
      }
      this.state.ambientParticles = createAmbientParticles(this.state.theme, w, h);
    }
  };

  private screenToWorld(clientX: number, clientY: number): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    const viewW = Math.max(1, rect.width || window.innerWidth);
    const viewH = Math.max(1, rect.height || window.innerHeight);

    return {
      x: clamp(((clientX - rect.left) / viewW) * this.state.worldWidth, 0, this.state.worldWidth),
      y: clamp(((clientY - rect.top) / viewH) * this.state.worldHeight, 0, this.state.worldHeight),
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
    if (
      this.megaXIntroActive ||
      this.state.status !== 'ONGOING' ||
      this.state.countdownTimer > 0.78 ||
      this.state.pendingKnockoutSide
    ) {
      return;
    }
    e.preventDefault();
    this.state.mouseWorld = this.screenToWorld(e.clientX, e.clientY);

    // Slot 0 = Botão Esquerdo (Botão E), Slot 1 = Botão Direito (Botão D)
    if (e.button === 0) {
      this.triggerEquippedMove(0, false);
    } else if (e.button === 2) {
      this.triggerEquippedMove(1, false);
    }
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    const key = e.key.toLowerCase();
    const isSpace = e.code === 'Space' || key === ' ';

    // Impede vazamento de controles para o Phaser atrás do overlay
    if (
      isSpace ||
      [
        'w', 'a', 's', 'd', 'q', 'e', 'escape', 'shift', 'tab',
        'arrowup', 'arrowdown', 'arrowleft', 'arrowright',
      ].includes(key)
    ) {
      e.preventDefault();
      e.stopPropagation();
    }

    if (this.megaXIntroActive || this.state.status !== 'ONGOING') return;

    this.keysDown.add(isSpace ? ' ' : key);

    if (e.repeat) return;

    if (key === 'escape') {
      this.attemptFlee();
      return;
    }

    if (this.state.countdownTimer > 0.78 || this.state.pendingKnockoutSide) return;

    // Slot 2 = Tecla Q, Slot 3 = Tecla E, Espaço = Dash (captura imediata no keydown + buffer curto)
    if (isSpace) {
      this.castDash();
    } else if (key === 'q') {
      this.triggerEquippedMove(2, false);
    } else if (key === 'e') {
      this.triggerEquippedMove(3, false);
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    const key = e.key.toLowerCase();
    const isSpace = e.code === 'Space' || key === ' ';
    this.keysDown.delete(isSpace ? ' ' : key);
  };

  private handleWindowBlur = (): void => {
    this.keysDown.clear();
    this.dashBufferTimer = 0;
    this.bufferedMove = null;
  };

  private getAimAngle(aimAtOpponent = false): number {
    if (aimAtOpponent) {
      return Math.atan2(
        this.state.opponent.y - this.state.player.y,
        this.state.opponent.x - this.state.player.x
      );
    }
    return Math.atan2(
      this.state.mouseWorld.y - this.state.player.y,
      this.state.mouseWorld.x - this.state.player.x
    );
  }

  private canExecuteDashNow(): boolean {
    const p = this.state.player;
    return (
      this.state.status === 'ONGOING' &&
      this.state.countdownTimer <= 0.6 &&
      !this.state.pendingKnockoutSide &&
      !this.state.playerSwitchAnim &&
      this.state.hitstopTimer <= 0 &&
      this.state.cooldowns.dash <= 0.001 &&
      p.dashTimer <= 0 &&
      p.anim.state !== 'FAINT'
    );
  }

  public castDash(): void {
    const p = this.state.player;
    if (
      this.state.status !== 'ONGOING' ||
      this.state.countdownTimer > 0.78 ||
      this.state.pendingKnockoutSide ||
      p.anim.state === 'FAINT'
    ) {
      return;
    }

    if (!this.canExecuteDashNow()) {
      this.dashBufferTimer = INPUT_BUFFER_WINDOW;
      return;
    }

    this.executeDashNow();
  }

  private executeDashNow(): void {
    const p = this.state.player;
    this.dashBufferTimer = 0;

    // Cancela imediatamente travas residuais do fim de ataque/recuo ou knockback para resposta instantânea
    p.anim.attackTimer = 0;
    p.anim.hurtTimer = 0;
    p.knockVx = 0;
    p.knockVy = 0;

    let dx = 0;
    let dy = 0;
    if (this.keysDown.has('w') || this.keysDown.has('arrowup')) dy -= 1;
    if (this.keysDown.has('s') || this.keysDown.has('arrowdown')) dy += 1;
    if (this.keysDown.has('a') || this.keysDown.has('arrowleft')) dx -= 1;
    if (this.keysDown.has('d') || this.keysDown.has('arrowright')) dx += 1;

    if (dx === 0 && dy === 0) {
      const aim = this.getAimAngle();
      dx = Math.cos(aim);
      dy = Math.sin(aim);
    } else {
      const len = Math.hypot(dx, dy) || 1;
      dx /= len;
      dy /= len;
    }

    const dashSpeed = computeDashSpeed(p.moveSpeed);
    p.dashDirX = dx;
    p.dashDirY = dy;
    p.dashTimer = DASH_DURATION;
    p.invulnTimer = Math.max(p.invulnTimer, DASH_DURATION + 0.08);
    p.vx = dx * dashSpeed;
    p.vy = dy * dashSpeed;
    p.visualAngle = Math.atan2(dy, dx);
    this.state.cooldowns.dash = DASH_COOLDOWN;
    this.dashAfterimageAccum = 0;
    this.hudDirty = true;
    spawnDashBurst(this.state, p.x, p.y, getTypeColor(p.pokemon.species.type_primary));
    spawnGroundDecal(this.state, p.x, p.y + 4, 18, 'DUST_RING');

    if (this.pvp) {
      const norm = this.toNormalizedPos(p.x, p.y);
      this.pvp.emitDash({
        roomCode: this.pvp.roomCode,
        nx: norm.nx,
        ny: norm.ny,
        dirX: dx,
        dirY: dy,
        duration: DASH_DURATION,
        ts: Date.now(),
      });
    }
  }

  public triggerEquippedMove(slotIndex: number, aimAtOpponent = false): void {
    const p = this.state.player;
    if (
      this.state.status !== 'ONGOING' ||
      this.state.countdownTimer > 0.78 ||
      this.state.pendingKnockoutSide ||
      p.anim.state === 'FAINT'
    ) {
      return;
    }
    if (slotIndex < 0 || slotIndex > 3) return;

    const moveState = ensurePokemonMoves(p.pokemon);
    const slot = moveState.equipped[slotIndex];
    if (!slot) {
      if (this.state.countdownTimer <= 0.6) {
        const desc = COMBAT_SLOTS[slotIndex];
        if (desc) this.callbacks.onNotice(`Slot ${desc.label} está vazio! Configure na aba Moves.`);
      }
      return;
    }

    const move = getMoveById(slot.moveId);
    if (!move) return;

    const blockedByState =
      this.state.countdownTimer > 0.6 ||
      Boolean(this.state.playerSwitchAnim) ||
      this.state.hitstopTimer > 0 ||
      this.state.moveCooldowns[slotIndex] > 0.01;

    if (blockedByState) {
      this.bufferedMove = { slotIndex, aimAtOpponent, timer: INPUT_BUFFER_WINDOW };
      return;
    }

    this.bufferedMove = null;
    this.executeMoveImmediate(slotIndex, move, aimAtOpponent);
  }

  private flushBufferedInputs(): void {
    if (this.dashBufferTimer > 0 && this.canExecuteDashNow()) {
      this.executeDashNow();
    }

    if (this.bufferedMove) {
      const bm = this.bufferedMove;
      const p = this.state.player;
      if (
        this.state.status === 'ONGOING' &&
        this.state.countdownTimer <= 0.6 &&
        !this.state.pendingKnockoutSide &&
        !this.state.playerSwitchAnim &&
        this.state.hitstopTimer <= 0 &&
        p.anim.state !== 'FAINT' &&
        this.state.moveCooldowns[bm.slotIndex] <= 0.01
      ) {
        this.bufferedMove = null;
        const moveState = ensurePokemonMoves(p.pokemon);
        const slot = moveState.equipped[bm.slotIndex];
        const move = slot ? getMoveById(slot.moveId) : undefined;
        if (move) {
          this.executeMoveImmediate(bm.slotIndex, move, bm.aimAtOpponent);
        }
      }
    }
  }

  private executeMoveImmediate(
    slotIndex: number,
    move: MoveDefinition,
    aimAtOpponent: boolean
  ): void {
    // Inicia o cooldown individual apenas deste slot (proporcional à força do golpe)
    const cd = getMoveCooldown(move);
    this.state.moveCooldowns[slotIndex] = cd;
    this.state.moveMaxCooldowns[slotIndex] = cd;
    this.hudDirty = true;

    const p = this.state.player;
    const opp = this.state.opponent;
    const fireAngle = this.getAimAngle(aimAtOpponent);
    const palette = getTypePalette(move.type);
    const moveVfx = resolveMoveVfx(move);

    // Feedback imediato + execução instantânea no mesmo frame (sem timer bloqueante)
    const animRecoil =
      move.category === 'physical'
        ? 0.95 + moveVfx.intensity * 0.45
        : move.category === 'special'
        ? -(0.55 + moveVfx.intensity * 0.35)
        : 0.35;
    triggerAttackAnim(p, fireAngle, animRecoil);
    if (move.category !== 'physical') {
      this.vfx.spawnCastCharge(p, move, fireAngle);
    }
    this.state.playerTrainerReact = { state: 'COMMAND', timer: 0.28 };
    this.callbacks.onNotice(`${p.pokemon.nickname} usou ${move.name}!`);
    spawnStatusText(this.state, p.x, p.y - 46, move.name.toUpperCase(), palette.accent, 0.8);

    void playMoveAnimation(
      move.id,
      { side: 'PLAYER', pokemon: p.pokemon, element: null },
      { side: 'OPPONENT', pokemon: opp.pokemon, element: null }
    );

    if (this.destroyed || this.state.player.hp <= 0 || this.state.opponent.hp <= 0) {
      return;
    }

    const activePlayer = this.state.player;
    const activeOpp = this.state.opponent;
    const rangeSpec = getMoveRangeSpec(move);

    // 3A. Golpes de status (cura, buff no usuário ou onda direcional)
    if (move.category === 'status' || move.power <= 0) {
      const hpBefore = activePlayer.hp;
      this.applyRealTimeStatusMove(move, activePlayer, activeOpp, fireAngle, palette.accent, rangeSpec.range, rangeSpec.spread);
      const healed = Math.max(0, Math.round(activePlayer.hp - hpBefore));
      if (this.pvp) {
        const norm = this.toNormalizedPos(activePlayer.x, activePlayer.y);
        this.pvp.emitAttack({
          roomCode: this.pvp.roomCode,
          moveId: move.id,
          nx: norm.nx,
          ny: norm.ny,
          aimAngle: fireAngle,
          isCrit: false,
          healAmount: healed > 0 ? healed : undefined,
          ts: Date.now(),
        });
      }
      return;
    }

    // 3B. Cálculo de dano (Físico ou Especial)
    const hit = computeActionDamageResult({
      attacker: activePlayer,
      defender: activeOpp,
      power: move.power,
      category: move.category === 'special' ? 'SPECIAL' : 'PHYSICAL',
      attackType: move.type,
    });

    const stab =
      formatPokemonTypePT(activePlayer.pokemon.species.type_primary) === move.type ||
      (activePlayer.pokemon.species.type_secondary &&
        formatPokemonTypePT(activePlayer.pokemon.species.type_secondary) === move.type)
        ? 1.25
        : 1.0;

    const critChance =
      0.08 + this.state.playerBuffs.critBonus + (HIGH_CRIT_MOVE_IDS.has(move.id) ? 0.14 : 0);
    const isCrit = Math.random() < Math.min(0.55, critChance);
    const buffFactor = this.state.playerBuffs.attackMult * this.state.opponentDebuffs.defenseMult;
    const finalDamage = Math.max(
      1,
      Math.round(hit.damage * stab * buffFactor * (isCrit ? 1.45 : 1.0))
    );

    const isHeavy = move.power >= 80;
    const knockback = isHeavy ? 320 : move.power >= 60 ? 210 : 135;
    const slowDuration =
      move.effect?.kind === 'STATUS' ||
      (move.effect?.kind === 'STAT_TARGET' && move.effect.stat === 'speed')
        ? 2.0
        : 0;
    const healAttackerPct = move.effect?.kind === 'HEAL' ? move.effect.healPct : undefined;

    // 3C. ATAQUES FÍSICOS (MELEE): curto alcance corpo a corpo mirado no cursor
    if (rangeSpec.kind === 'MELEE') {
      if (this.pvp) {
        const norm = this.toNormalizedPos(activePlayer.x, activePlayer.y);
        this.pvp.emitAttack({
          roomCode: this.pvp.roomCode,
          moveId: move.id,
          nx: norm.nx,
          ny: norm.ny,
          aimAngle: fireAngle,
          isCrit,
          ts: Date.now(),
        });
      }

      if (rangeSpec.lungeImpulse > 0) {
        activePlayer.knockVx += Math.cos(fireAngle) * rangeSpec.lungeImpulse;
        activePlayer.knockVy += Math.sin(fireAngle) * rangeSpec.lungeImpulse;
        spawnDashBurst(this.state, activePlayer.x, activePlayer.y, moveVfx.palette.primary);
      }

      // VFX em pixel art (cortes, mordidas, ondas de choque, rastro de velocidade) alinhado 1:1 à hitbox
      this.vfx.spawnMeleeAttack(
        activePlayer,
        move,
        activePlayer.x,
        activePlayer.y,
        fireAngle,
        rangeSpec.range,
        rangeSpec.spread
      );

      const distToOpp = Math.hypot(activeOpp.x - activePlayer.x, activeOpp.y - activePlayer.y);
      const inMeleeArc =
        isTargetInCone({
          originX: activePlayer.x,
          originY: activePlayer.y,
          angle: fireAngle,
          radius: rangeSpec.range,
          spread: rangeSpec.spread,
          target: activeOpp,
        }) || distToOpp <= activePlayer.radius + activeOpp.radius + 14;

      if (inMeleeArc) {
        const drainHealAmt =
          healAttackerPct && healAttackerPct > 0 && activePlayer.hp > 0
            ? Math.max(1, Math.round(finalDamage * healAttackerPct))
            : undefined;
        this.applyDamage(activeOpp, finalDamage, fireAngle, knockback, {
          slowDuration,
          isCrit,
          heavy: isHeavy,
          decal: isHeavy || moveVfx.meleeStyle === 'SHOCKWAVE' ? moveVfx.decalKind : undefined,
          typeMultiplier: hit.typeMultiplier,
          moveType: move.type,
          movePower: move.power,
          hitShake: moveVfx.hitShake,
          attackerHealAmount: drainHealAmt,
        });
        if (drainHealAmt && activePlayer.hp > 0) {
          activePlayer.hp = Math.min(activePlayer.maxHp, activePlayer.hp + drainHealAmt);
          activePlayer.trailHp = Math.max(activePlayer.trailHp, activePlayer.hp);
          this.state.playerTeamHp.set(activePlayer.pokemon.id, Math.round(activePlayer.hp));
          spawnStatusText(this.state, activePlayer.x, activePlayer.y - 40, `+${drainHealAmt} HP`, '#4ade80', 0.82);
        }
      }
      return;
    }

    // 3D. ATAQUES ESPECIAIS (RANGED): longo alcance disparado na direção do cursor
    const isPriority = (move.priority ?? 0) > 0;
    const speed = isPriority ? 780 : isHeavy ? 520 : 640;
    const radius = isHeavy ? 15 : move.power >= 60 ? 11 : 8;
    const maxLife = Math.max(0.55, rangeSpec.range / speed);

    const ox = activePlayer.x + Math.cos(fireAngle) * (activePlayer.radius + 11);
    const oy = activePlayer.y + Math.sin(fireAngle) * (activePlayer.radius + 11);

    this.state.projectiles.push({
      id: this.state.nextEntityId++,
      owner: 'PLAYER',
      x: ox,
      y: oy,
      z: 17,
      vx: Math.cos(fireAngle) * speed,
      vy: Math.sin(fireAngle) * speed,
      radius,
      damage: finalDamage,
      typeMultiplier: hit.typeMultiplier,
      isCrit,
      color: moveVfx.palette.primary,
      glowColor: moveVfx.palette.bright,
      knockback,
      slowDuration,
      life: maxLife,
      maxLife,
      ultGain: 0,
      heavy: isHeavy,
      healAttackerPct,
      moveId: move.id,
      moveType: move.type,
      movePower: move.power,
      vfxStyle: moveVfx.projectileStyle,
      vfxScale: moveVfx.scale,
      age: 0,
      trailAccum: 0,
    });

    this.vfx.spawnProjectileLaunch(ox, oy, fireAngle, move);
    if (isHeavy) {
      this.state.screenShake = Math.max(this.state.screenShake, Math.min(0.45, moveVfx.hitShake * 0.55));
    }

    if (this.pvp) {
      const norm = this.toNormalizedPos(activePlayer.x, activePlayer.y);
      this.pvp.emitAttack({
        roomCode: this.pvp.roomCode,
        moveId: move.id,
        nx: norm.nx,
        ny: norm.ny,
        aimAngle: fireAngle,
        isCrit,
        ts: Date.now(),
      });
    }
  }

  private applyRealTimeStatusMove(
    move: MoveDefinition,
    attacker: Fighter,
    defender: Fighter,
    angle: number,
    color: string,
    waveRange: number,
    waveSpread: number
  ): void {
    const effect = move.effect;
    if (!effect) {
      spawnStatusText(this.state, attacker.x, attacker.y - 34, 'NADA ACONTECEU', '#cbd5e1', 0.78);
      return;
    }

    if (effect.kind === 'HEAL') {
      const healAmt = Math.max(1, Math.round(attacker.maxHp * (effect.healPct ?? 0.5)));
      const before = attacker.hp;
      attacker.hp = Math.min(attacker.maxHp, attacker.hp + healAmt);
      attacker.trailHp = Math.max(attacker.trailHp, attacker.hp);
      this.state.playerTeamHp.set(attacker.pokemon.id, Math.round(attacker.hp));
      const gained = Math.round(attacker.hp - before);
      this.vfx.spawnStatusSelf(attacker, move, defender);
      spawnStatusText(
        this.state,
        attacker.x,
        attacker.y - 44,
        gained > 0 ? `+${gained} HP` : 'HP CHEIO',
        '#4ade80',
        0.95
      );
      this.emitHud();
      return;
    }

    if (effect.kind === 'CRIT_UP') {
      this.state.playerBuffs.critBonus = Math.min(0.35, this.state.playerBuffs.critBonus + 0.14);
      this.vfx.spawnStatusSelf(attacker, move, defender);
      spawnStatusText(this.state, attacker.x, attacker.y - 46, 'CRÍTICO ↑', '#facc15', 0.92);
      return;
    }

    if (effect.kind === 'STAT_SELF') {
      if (effect.stat === 'speed') {
        this.state.playerBuffs.speedMult = Math.min(1.45, this.state.playerBuffs.speedMult + 0.15);
      } else if (effect.stat === 'defense' || effect.stat === 'sp_defense') {
        this.state.playerBuffs.defenseMult = Math.min(1.5, this.state.playerBuffs.defenseMult + 0.15);
      } else {
        this.state.playerBuffs.attackMult = Math.min(1.75, this.state.playerBuffs.attackMult + 0.18);
      }
      this.vfx.spawnStatusSelf(attacker, move, defender);
      spawnStatusText(this.state, attacker.x, attacker.y - 46, `${move.name.toUpperCase()} ↑`, color, 0.9);
      return;
    }

    // STAT_TARGET ou STATUS: ondas sonoras, esporos ou estática alinhados ao cone real
    const radius = waveRange > 0 ? waveRange : 210;
    const spread = waveSpread > 0 ? waveSpread : Math.PI * 0.56;
    this.vfx.spawnStatusWave(attacker.x, attacker.y, angle, radius, spread, move);

    const hitInCone =
      isTargetInCone({ originX: attacker.x, originY: attacker.y, angle, radius, spread, target: defender }) ||
      Math.hypot(defender.x - attacker.x, defender.y - attacker.y) <= attacker.radius + defender.radius + 22;

    if (hitInCone) {
      this.vfx.spawnStatusDebuffOnTarget(defender, move);
      if (effect.kind === 'STAT_TARGET') {
        if (effect.stat === 'defense' || effect.stat === 'sp_defense') {
          this.state.opponentDebuffs.defenseMult = Math.min(1.6, this.state.opponentDebuffs.defenseMult + 0.16);
        } else if (effect.stat === 'attack') {
          this.state.opponentDebuffs.attackMult = Math.max(0.65, this.state.opponentDebuffs.attackMult - 0.12);
        } else {
          defender.slowTimer = Math.max(defender.slowTimer, 2.4);
        }
        spawnStatusText(this.state, defender.x, defender.y - 52, `${move.name.toUpperCase()} ↓`, color, 0.88);
      } else if (effect.kind === 'STATUS') {
        defender.slowTimer = Math.max(defender.slowTimer, 3.0);
        const statusTick = Math.max(2, Math.round(defender.maxHp * 0.08));
        this.applyDamage(defender, statusTick, angle, 90, {
          slowDuration: 2.6,
          moveType: move.type,
          movePower: 35,
          hitShake: 0.24,
        });
        const label =
          effect.status === 'BURN'
            ? 'QUEIMADO!'
            : effect.status === 'PARALYSIS'
            ? 'PARALISADO!'
            : effect.status === 'POISON'
            ? 'ENVENENADO!'
            : 'SONO!';
        spawnStatusText(this.state, defender.x, defender.y - 62, label, '#facc15', 0.9);
      }
    }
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
      decal?: 'SCORCH' | 'CRATER' | 'DUST_RING';
      typeMultiplier?: number;
      moveType?: string;
      movePower?: number;
      hitShake?: number;
      attackerHealAmount?: number;
    }
  ): void {
    if (this.pvp) {
      // Em PvP, dano contra o jogador local só é aplicado via `pvp:damage` autoritativo do servidor
      if (target.side === 'PLAYER') return;
      if (target.hp <= 0 || target.invulnTimer > 0 || target.anim.state === 'FAINT') return;

      this.pvp.emitDamage({
        roomCode: this.pvp.roomCode,
        targetPlayerId: this.pvp.opponentPlayerId,
        targetPokemonId: target.pokemon.id,
        damage: Math.max(1, Math.round(damage)),
        hitAngle,
        knockback,
        slowDuration: opts?.slowDuration,
        isCrit: opts?.isCrit,
        heavy: opts?.heavy,
        typeMultiplier: opts?.typeMultiplier,
        moveType: opts?.moveType,
        movePower: opts?.movePower,
        hitShake: opts?.hitShake,
        decal: opts?.decal,
        attackerHealAmount: opts?.attackerHealAmount,
      });
    }

    this.applyDamageInternal(target, damage, hitAngle, knockback, opts);
  }

  private applyDamageInternal(
    target: Fighter,
    damage: number,
    hitAngle: number,
    knockback: number,
    opts?: {
      slowDuration?: number;
      isCrit?: boolean;
      heavy?: boolean;
      decal?: 'SCORCH' | 'CRATER' | 'DUST_RING';
      typeMultiplier?: number;
      moveType?: string;
      movePower?: number;
      hitShake?: number;
    },
    authoritativeHpOverride?: number,
    bypassInvuln = false
  ): void {
    if (target.hp <= 0 || (!bypassInvuln && target.invulnTimer > 0) || target.anim.state === 'FAINT') return;

    const previousHp = target.hp;
    const mult = opts?.typeMultiplier ?? 1;
    const adjustedDamage =
      authoritativeHpOverride !== undefined
        ? Math.max(1, Math.round(damage))
        : target.side === 'PLAYER'
        ? Math.max(
            1,
            Math.round(
              (damage * this.state.opponentDebuffs.attackMult) / this.state.playerBuffs.defenseMult
            )
          )
        : damage;
    target.hp =
      authoritativeHpOverride !== undefined
        ? Math.max(0, Math.min(target.maxHp, authoritativeHpOverride))
        : Math.max(0, target.hp - adjustedDamage);
    const megaXThreshold = target.maxHp * 0.5;
    const isKaienCharizard =
      !this.pvp &&
      this.state.trainerKey === 'kaien-lavaridge-gym' &&
      target.side === 'OPPONENT' &&
      target.pokemon.species.pokedex_number === 6;
    if (
      !this.megaXTriggered &&
      isKaienCharizard &&
      target.hp <= megaXThreshold
    ) {
      // Um golpe letal que cruza a marca não pode pular a transformação: segura o HP em 50%.
      if (previousHp > megaXThreshold) {
        target.hp = Math.max(1, Math.ceil(megaXThreshold));
      }
      this.megaXTriggered = true;
      this.playMegaXIntro(target);
    }
    target.knockVx += Math.cos(hitAngle) * knockback;
    target.knockVy += Math.sin(hitAngle) * knockback;
    if (opts?.slowDuration && opts.slowDuration > 0) {
      target.slowTimer = Math.max(target.slowTimer, opts.slowDuration);
    }

    triggerHurtAnim(target);
    // Flash branco nítido proporcional à intensidade do impacto
    target.hitFlashTimer = Math.max(target.hitFlashTimer, opts?.heavy || opts?.isCrit ? 0.14 : 0.1);

    if (target.side === 'PLAYER') {
      this.state.playerTeamHp.set(target.pokemon.id, Math.round(target.hp));
      this.state.playerTrainerReact = { state: 'FLINCH', timer: 0.28 };
    } else {
      this.state.opponentTeamHp.set(target.pokemon.id, Math.round(target.hp));
      this.state.opponentTrainerReact = { state: 'FLINCH', timer: 0.28 };
    }

    // Hitstop (~35–55ms) e hit-shake proporcional à força do golpe e ao dano
    if (opts?.heavy || opts?.isCrit || mult >= 2 || target.hp <= 0) {
      this.state.hitstopTimer = Math.max(this.state.hitstopTimer, target.hp <= 0 ? 0.055 : 0.038);
    }
    const powerShake = opts?.hitShake ?? clamp(adjustedDamage / 28, 0.22, 0.85);
    const shakeStrength = clamp(
      Math.max(adjustedDamage / 28, powerShake) * (opts?.isCrit ? 1.25 : mult >= 2 ? 1.15 : 1),
      0.2,
      0.95
    );
    this.state.screenShake = Math.max(this.state.screenShake, shakeStrength);

    if (opts?.decal) {
      spawnGroundDecal(this.state, target.x, target.y + 6, opts.heavy ? 34 : 24, opts.decal);
    }

    // Impacto FireRed + Emerald em pixel art (starburst branco + partículas do elemento)
    this.vfx.spawnHitFeedback(
      target.x,
      target.y,
      opts?.moveType,
      opts?.movePower ?? (opts?.heavy ? 85 : 45),
      Boolean(opts?.isCrit),
      mult
    );
    spawnDamagePopup(
      this.state,
      target.x,
      target.y,
      adjustedDamage,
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
      // Em PvP, apenas o desmaio do Pokémon local aciona a fila local de substituição (não congela o jogador ao nocautear o oponente)
      if (!this.pvp || target.side === 'PLAYER') {
        this.state.pendingKnockoutSide = target.side;
      }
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

    const levelBefore = victor.pokemon.level;
    const { updated, reward } = applyLocalExpGain(
      { ...victor.pokemon, current_hp: Math.round(victor.hp) },
      expGained
    );

    victor.pokemon = updated;
    victor.maxHp = updated.max_hp;
    victor.hp = updated.current_hp;
    victor.trailHp = Math.max(victor.trailHp, victor.hp);
    victor.moveSpeed = computeMoveSpeed(updated.speed, updated.species.base_speed);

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

      const moveSync = syncLevelUpMoves(updated, levelBefore, updated.level);
      this.refreshAimPreview();
      if (moveSync.newlyUnlocked.length > 0) {
        const names = moveSync.newlyUnlocked.map((m) => m.name);
        const prev = this.newlyUnlockedMovesByPokemonId.get(updated.id) ?? [];
        this.newlyUnlockedMovesByPokemonId.set(updated.id, [...prev, ...names]);
        const autoNames = new Set(moveSync.autoEquipped.map((m) => m.id));
        const first = moveSync.newlyUnlocked[0];
        this.callbacks.onNotice(
          autoNames.has(first.id)
            ? `${updated.nickname} aprendeu ${names.join(', ')} e equipou automaticamente!`
            : `${updated.nickname} desbloqueou ${names.join(', ')}! Equipe na aba Moves.`
        );
        spawnStatusText(this.state, victor.x, victor.y - 88, `NOVO GOLPE: ${first.name.toUpperCase()}!`, '#4ade80', 0.92);
      }
    }
  }

  private resolvePendingKnockout(side: TeamSide): void {
    this.state.pendingKnockoutSide = null;
    const knocked = side === 'PLAYER' ? this.state.player : this.state.opponent;

    if (this.pvp) {
      if (side === 'OPPONENT') {
        // Em PvP, o oponente remoto decide a troca (`pvp:switch`) ou o servidor encerra via `pvp:battle_end`
        return;
      }

      const nextPlayer = this.state.playerTeam.find(
        (m) => m.id !== knocked.pokemon.id && (this.state.playerTeamHp.get(m.id) ?? m.current_hp) > 0
      );

      if (nextPlayer) {
        this.state.cooldowns.switch = 0;
        const onRight = this.pvp.localSide === 'GUEST';
        const spawnPos = {
          x: onRight ? this.state.bounds.right - 110 : this.state.bounds.left + 110,
          y: this.state.bounds.top + this.state.bounds.height * (onRight ? 0.48 : 0.52),
        };
        this.startSwitchTransition('PLAYER', nextPlayer, true, spawnPos);
        const norm = this.toNormalizedPos(spawnPos.x, spawnPos.y);
        this.pvp.emitSwitch({
          roomCode: this.pvp.roomCode,
          pokemonId: nextPlayer.id,
          fromKnockout: true,
          nx: norm.nx,
          ny: norm.ny,
          ts: Date.now(),
        });
      }
      // Se não há Pokémon vivo restante, o servidor já emitiu `pvp:battle_end`
      return;
    }

    if (side === 'OPPONENT') {
      this.grantKnockoutExp(knocked);

      // Exceção de Desmaio: troca imediata do treinador inimigo ignorando o cooldown de troca
      if (this.state.opponentType === 'TRAINER') {
        const nextOpp = chooseBestOpponentReplacement(this.state, knocked.pokemon.id);
        if (nextOpp) {
          this.startSwitchTransition('OPPONENT', nextOpp, true, {
            x: this.state.bounds.right - 110,
            y: this.state.bounds.top + this.state.bounds.height * 0.48,
          });
          return;
        }
      }

      this.finish('PLAYER_WON');
    } else {
      const nextPlayer = this.state.playerTeam.find(
        (m) => m.id !== knocked.pokemon.id && (this.state.playerTeamHp.get(m.id) ?? m.current_hp) > 0
      );

      // Exceção de Desmaio: troca imediata do jogador ignorando o cooldown de troca
      if (nextPlayer) {
        this.state.cooldowns.switch = 0;
        this.startSwitchTransition('PLAYER', nextPlayer, true, {
          x: this.state.bounds.left + 110,
          y: this.state.bounds.top + this.state.bounds.height * 0.52,
        });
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

  private playMegaXIntro(target: Fighter): void {
    this.megaXIntroActive = true;
    this.pendingMegaXTarget = target;
    // Carrega as animações direcionais do Mega X durante a cena de transformação.
    void this.renderer.preloadDirectionalForm(6, 1);

    const frame = document.createElement('iframe');
    frame.src = '/assets/animations/charizard-mega-x-intro.html';
    frame.title = 'Transformação do Charizard em Mega Charizard X';
    frame.setAttribute('aria-hidden', 'true');
    Object.assign(frame.style, {
      position: 'fixed',
      inset: '0',
      width: '100vw',
      height: '100vh',
      border: '0',
      zIndex: '2147483000',
      background: '#000',
    });
    this.megaXIntroFrame = frame;
    this.megaXIntroMessageHandler = (event: MessageEvent) => {
      if (event.source === frame.contentWindow && event.data?.type === 'charizard-mega-x-intro-done') {
        this.finishMegaXIntro();
      }
    };
    window.addEventListener('message', this.megaXIntroMessageHandler);
    document.body.appendChild(frame);
    this.megaXIntroTimeout = window.setTimeout(() => this.finishMegaXIntro(), 19000);
  }

  private finishMegaXIntro(): void {
    if (!this.megaXIntroActive) return;
    if (this.pendingMegaXTarget) {
      this.pendingMegaXTarget.visualOverrideUrl = undefined;
      this.pendingMegaXTarget.visualOverrideFormId = 1;
    }
    this.closeMegaXIntro();
    this.emitHud();
  }

  private closeMegaXIntro(): void {
    if (this.megaXIntroMessageHandler) {
      window.removeEventListener('message', this.megaXIntroMessageHandler);
      this.megaXIntroMessageHandler = null;
    }
    if (this.megaXIntroTimeout !== null) {
      window.clearTimeout(this.megaXIntroTimeout);
      this.megaXIntroTimeout = null;
    }
    this.megaXIntroFrame?.remove();
    this.megaXIntroFrame = null;
    this.pendingMegaXTarget = null;
    this.megaXIntroActive = false;
  }

  private tick = (now: number): void => {
    const rawDt = (now - this.lastTime) / 1000;
    this.lastTime = now;
    // Clamp rígido de deltaTime (evita saltos de física após troca de aba ou picos isolados)
    const dt = rawDt > 0.25 ? 0.016 : Math.min(0.033, Math.max(0.001, rawDt));

    this.update(dt);
    this.renderer.render(this.ctx, this.state, this.vfx);

    this.hudEmitAccum += dt;
    if (this.hudDirty || this.hudEmitAccum >= 0.05) {
      this.hudEmitAccum = 0;
      this.hudDirty = false;
      this.emitHud();
    }

    this.rafId = requestAnimationFrame(this.tick);
  };

  private update(dt: number): void {
    const s = this.state;
    if (this.megaXIntroActive) return;

    // Atualiza timers do input buffer mesmo durante hitstop curto
    if (this.dashBufferTimer > 0) {
      this.dashBufferTimer = Math.max(0, this.dashBufferTimer - dt);
    }
    if (this.bufferedMove) {
      this.bufferedMove.timer -= dt;
      if (this.bufferedMove.timer <= 0) {
        this.bufferedMove = null;
      }
    }

    // Hitstop micro-pausa de impacto (mantém screen shake respirando!)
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
          this.vfx.update(dt);
          return;
        }
      }

      // Aguarda animação de desmaio (FAINT) concluir antes da troca/fim
      if (s.pendingKnockoutSide) {
        const fainted = s.pendingKnockoutSide === 'PLAYER' ? s.player : s.opponent;
        updateFighterAnimation(fainted, dt, () => {});
        if (this.pvp && s.pendingKnockoutSide === 'PLAYER') {
          this.updateSwitchTransitions(dt);
          this.updateRemoteOpponent(dt);
          this.integrateRemoteOpponentTimers(s.opponent, dt);
        }
        updateParticlesAndDecals(s, dt);
        this.vfx.update(dt);
        if (fainted.anim.faintTimer <= 0) {
          this.resolvePendingKnockout(s.pendingKnockoutSide);
        }
        return;
      }

      s.elapsed += dt;
      s.cooldowns.dash = Math.max(0, s.cooldowns.dash - dt);
      if (!s.playerSwitchAnim) {
        s.cooldowns.switch = Math.max(0, s.cooldowns.switch - dt);
      }
      for (let i = 0; i < 4; i++) {
        s.moveCooldowns[i] = Math.max(0, s.moveCooldowns[i] - dt);
      }

      this.updateSwitchTransitions(dt);
      this.flushBufferedInputs();
      this.updatePlayerMovement(dt);

      if (this.pvp) {
        // Modo PvP: IA desativada; oponente remoto controlado via eventos WebSocket com interpolação suave
        this.updateRemoteOpponent(dt);
      } else {
        updateEnemyAi(s, dt, {
          spawnProjectile: (opts) => {
            const moveVfx = resolveMoveVfx(opts.move);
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
              color: moveVfx.palette.primary,
              glowColor: moveVfx.palette.bright,
              knockback: opts.knockback,
              slowDuration: opts.slowDuration,
              life: opts.life,
              maxLife: opts.life,
              ultGain: 0,
              heavy: opts.heavy,
              moveId: opts.move.id,
              moveType: opts.move.type,
              movePower: opts.move.power,
              vfxStyle: moveVfx.projectileStyle,
              vfxScale: moveVfx.scale,
              age: 0,
              trailAccum: 0,
            });
            this.vfx.spawnProjectileLaunch(opts.x, opts.y, opts.angle, opts.move);
          },
          executeConeAttack: (opts) => {
            const moveVfx = resolveMoveVfx(opts.move);
            if (opts.move.category === 'status') {
              this.vfx.spawnStatusWave(opts.x, opts.y, opts.angle, opts.radius, opts.spread, opts.move);
            } else {
              this.vfx.spawnMeleeAttack(
                s.opponent,
                opts.move,
                opts.x,
                opts.y,
                opts.angle,
                opts.radius,
                opts.spread
              );
            }

            spawnGroundDecal(
              s,
              opts.x,
              opts.y + 4,
              Math.min(44, opts.radius * 0.5),
              opts.heavy ? 'CRATER' : moveVfx.decalKind
            );

            const hit = isTargetInCone({
              originX: opts.x,
              originY: opts.y,
              angle: opts.angle,
              radius: opts.radius,
              spread: opts.spread,
              target: s.player,
            });

            if (hit) {
              if (opts.move.category === 'status') {
                this.vfx.spawnStatusDebuffOnTarget(s.player, opts.move);
              }
              const hitAngle = Math.atan2(s.player.y - opts.y, s.player.x - opts.x);
              this.applyDamage(s.player, opts.damage, hitAngle, opts.knockback, {
                slowDuration: opts.slowDuration,
                heavy: opts.heavy,
                typeMultiplier: opts.typeMultiplier,
                moveType: opts.move.type,
                movePower: opts.move.power,
                hitShake: moveVfx.hitShake,
              });
            }
          },
          onSelfMove: (opts) => {
            this.vfx.spawnStatusSelf(s.opponent, opts.move, s.player);
            const fxColor = opts.healedAmount > 0 ? '#4ade80' : opts.color;
            spawnStatusText(s, opts.x, opts.y - 44, opts.label, fxColor, 0.9);
          },
          onDashStart: (opts) => {
            spawnDashBurst(s, opts.x, opts.y, opts.color);
            spawnGroundDecal(s, opts.x, opts.y + 4, 18, 'DUST_RING');
          },
          onAttackWindup: (move, angle) => {
            if (move.category !== 'physical') {
              this.vfx.spawnCastCharge(s.opponent, move, angle);
            }
          },
          onAttackStart: (angle, recoil) => {
            triggerAttackAnim(s.opponent, angle, recoil);
            s.opponentTrainerReact = { state: 'COMMAND', timer: 0.28 };
          },
          requestSwitch: (targetPokemonId, reason) => {
            this.startOpponentTacticalSwitch(targetPokemonId, reason);
          },
          announceMove: (moveName) => {
            s.opponentMoveBanner = moveName;
            s.opponentMoveBannerTimer = 1.9;
          },
        });
      }

      this.integrateFighter(s.player, dt);
      if (this.pvp) {
        this.integrateRemoteOpponentTimers(s.opponent, dt);
      } else {
        this.updateOpponentVisualFacing(dt);
        this.integrateFighter(s.opponent, dt);
      }
      resolveFighterSeparation(s.player, s.opponent);
      resolveFighterCollisions(s.player, s.obstacles, s.bounds);
      resolveFighterCollisions(s.opponent, s.obstacles, s.bounds);
      if (s.theme === 'DARK_GYM' && s.trainerKey !== 'magnus-dewford-gym') {
        this.updateDarkVoidHoles(dt);
      }
      if (s.trainerKey === 'magnus-dewford-gym') {
        this.updateMetalSmokeClouds(dt);
      }

      if (this.pvp) {
        this.pvpStateEmitAccum += dt;
        if (this.pvpStateEmitAccum >= PVP_STATE_SEND_INTERVAL) {
          this.pvpStateEmitAccum = 0;
          this.sendLocalStateUpdate();
        }
      }

      this.updateTelegraphs(dt);
      this.updateProjectiles(dt);
      this.vfx.updateProjectileTrails(s.projectiles, dt);
    }

    updateParticlesAndDecals(s, dt);
    this.vfx.update(dt);
  }

  private updateDarkVoidHoles(dt: number): void {
    const s = this.state;
    this.voidHoleHitCooldown.PLAYER = Math.max(0, this.voidHoleHitCooldown.PLAYER - dt);
    this.voidHoleHitCooldown.OPPONENT = Math.max(0, this.voidHoleHitCooldown.OPPONENT - dt);

    this.voidHoleSpawnTimer -= dt;
    if (this.voidHoleSpawnTimer <= 0 && s.voidHoles.length < 4) {
      this.voidHoleSpawnTimer = 3.2;
      const margin = 48;
      for (let attempt = 0; attempt < 12; attempt++) {
        const hx = s.bounds.left + margin + Math.random() * Math.max(40, s.bounds.width - margin * 2);
        const hy = s.bounds.top + margin + Math.random() * Math.max(40, s.bounds.height - margin * 2);
        const nearObs = s.obstacles.some((o) => Math.hypot(hx - o.x, hy - o.y) < o.radius + 38);
        const nearHole = s.voidHoles.some((h) => Math.hypot(hx - h.x, hy - h.y) < h.radius + 46);
        if (!nearObs && !nearHole) {
          s.voidHoles.push({
            id: s.nextEntityId++,
            x: hx,
            y: hy,
            radius: 26,
            warmup: 0.75,
            life: 6.5,
            maxLife: 6.5,
          });
          break;
        }
      }
    }

    for (let i = s.voidHoles.length - 1; i >= 0; i--) {
      const hole = s.voidHoles[i];
      if (hole.warmup > 0) {
        hole.warmup = Math.max(0, hole.warmup - dt);
        continue;
      }
      hole.life -= dt;
      if (hole.life <= 0) {
        s.voidHoles.splice(i, 1);
        continue;
      }
      for (const fighter of [s.player, s.opponent]) {
        if (fighter.hp <= 0 || fighter.dashTimer > 0 || fighter.invulnTimer > 0) continue;
        if (this.voidHoleHitCooldown[fighter.side] > 0) continue;
        const dist = Math.hypot(fighter.x - hole.x, fighter.y - hole.y);
        if (dist < hole.radius + fighter.radius * 0.35) {
          this.voidHoleHitCooldown[fighter.side] = 1.05;
          const dmg = Math.max(4, Math.round(fighter.pokemon.max_hp * 0.11));
          const pushAngle = Math.atan2(fighter.y - hole.y, fighter.x - hole.x);
          this.applyDamage(fighter, dmg, pushAngle, 140, {
            moveType: 'Sombrio',
            slowDuration: 0.45,
          });
        }
      }
    }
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
    if (this.state.playerSwitchAnim) {
      p.vx = 0;
      p.vy = 0;
      p.dashTimer = 0;
      return;
    }
    const aimAngle = this.getAimAngle();
    let targetVx = 0;
    let targetVy = 0;
    p.facingAngle = aimAngle;
    p.flipX = this.state.mouseWorld.x < p.x;

    if (p.dashTimer > 0) {
      p.dashTimer = Math.max(0, p.dashTimer - dt);
      const dashSpeed = computeDashSpeed(p.moveSpeed);
      p.vx = p.dashDirX * dashSpeed;
      p.vy = p.dashDirY * dashSpeed;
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
    if (this.keysDown.has('w') || this.keysDown.has('arrowup')) iy -= 1;
    if (this.keysDown.has('s') || this.keysDown.has('arrowdown')) iy += 1;
    if (this.keysDown.has('a') || this.keysDown.has('arrowleft')) ix -= 1;
    if (this.keysDown.has('d') || this.keysDown.has('arrowright')) ix += 1;

    if (p.stunTimer > 0) {
      targetVx = 0;
      targetVy = 0;
      p.vx = 0;
      p.vy = 0;
    } else if (ix !== 0 || iy !== 0) {
      const len = Math.hypot(ix, iy);
      const slowFactor = p.slowTimer > 0 ? 0.55 : 1;
      const speedBuff = this.state.playerBuffs.speedMult;
      targetVx = (ix / len) * p.moveSpeed * slowFactor * speedBuff;
      targetVy = (iy / len) * p.moveSpeed * slowFactor * speedBuff;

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
    if (opp.dashTimer > 0) {
      opp.visualAngle = Math.atan2(opp.dashDirY, opp.dashDirX);
      return;
    }
    if (opp.anim.attackTimer > 0) {
      opp.visualAngle = opp.anim.attackAngle;
      return;
    }
    if (this.state.enemyAi.state === 'ATTACKING' && this.state.enemyAi.attackWindupTimer > 0) {
      opp.visualAngle = normalizeAngle(
        opp.visualAngle + normalizeAngle(opp.facingAngle - opp.visualAngle) * Math.min(1, dt * 20)
      );
      return;
    }
    const speed = Math.hypot(opp.vx, opp.vy);
    const targetAngle = speed > 26 ? Math.atan2(opp.vy, opp.vx) : opp.facingAngle;
    opp.visualAngle = normalizeAngle(
      opp.visualAngle + normalizeAngle(targetAngle - opp.visualAngle) * Math.min(1, dt * 12)
    );
  }

  private updateRemoteOpponent(dt: number): void {
    const opp = this.state.opponent;
    const target = this.pvpRemoteTarget;
    if (!target || this.state.opponentSwitchAnim || opp.anim.state === 'FAINT') return;

    if (opp.dashTimer > 0) {
      opp.dashTimer = Math.max(0, opp.dashTimer - dt);
      this.pvpRemoteDashAfterimageAccum += dt;
      if (this.pvpRemoteDashAfterimageAccum >= 0.036) {
        this.pvpRemoteDashAfterimageAccum = 0;
        opp.afterimages.push({
          x: opp.x,
          y: opp.y,
          z: opp.z,
          alpha: 0.88,
          flipX: opp.flipX,
          facingDir: opp.facingDir,
          facingAngle: opp.visualAngle,
          animState: 'DASH',
          pokedexNumber: opp.pokemon.species.pokedex_number,
          tintColor: getTypeColor(opp.pokemon.species.type_primary),
          frameIdx: Math.floor(opp.animTime * 14),
        });
      }
    }

    // Interpolação exponencial suave (lerp independente de FPS) para compensar latência de rede
    const distToTarget = Math.hypot(target.x - opp.x, target.y - opp.y);
    if (distToTarget > 240) {
      opp.x = target.x;
      opp.y = target.y;
      opp.z = target.z;
    } else {
      const rate = opp.dashTimer > 0 ? 26 : 18;
      const alpha = 1 - Math.exp(-rate * dt);
      opp.x += (target.x - opp.x) * alpha;
      opp.y += (target.y - opp.y) * alpha;
      opp.z += (target.z - opp.z) * alpha;
    }

    opp.vx = target.vx;
    opp.vy = target.vy;
    opp.facingAngle = target.facingAngle;
    opp.facingDir = target.facingDir;
    opp.flipX = target.flipX;
    opp.visualAngle = normalizeAngle(
      opp.visualAngle + normalizeAngle(target.visualAngle - opp.visualAngle) * Math.min(1, dt * 18)
    );
  }

  private integrateRemoteOpponentTimers(f: Fighter, dt: number): void {
    f.invulnTimer = Math.max(0, f.invulnTimer - dt);
    f.slowTimer = Math.max(0, f.slowTimer - dt);
    f.stunTimer = Math.max(0, f.stunTimer - dt);
    f.hitFlashTimer = Math.max(0, f.hitFlashTimer - dt);

    const damp = Math.pow(0.04, dt);
    f.knockVx *= damp;
    f.knockVy *= damp;

    updateFighterAnimation(f, dt, (dx, dy) => spawnFootstepDust(this.state, dx, dy));

    for (let i = f.afterimages.length - 1; i >= 0; i--) {
      f.afterimages[i].alpha -= dt * 4.2;
      if (f.afterimages[i].alpha <= 0) f.afterimages.splice(i, 1);
    }
  }

  private integrateFighter(f: Fighter, dt: number): void {
    f.invulnTimer = Math.max(0, f.invulnTimer - dt);
    f.slowTimer = Math.max(0, f.slowTimer - dt);
    f.stunTimer = Math.max(0, f.stunTimer - dt);
    f.hitFlashTimer = Math.max(0, f.hitFlashTimer - dt);
    if (f.stunTimer > 0) {
      f.vx = 0;
      f.vy = 0;
    }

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

  private updateMetalSmokeClouds(dt: number): void {
    const s = this.state;
    s.metalSmokeSpawnTimer -= dt;
    if (s.metalSmokeSpawnTimer <= 0 && s.metalSmokeClouds.length < 3) {
      const margin = 64;
      const minX = s.bounds.left + margin;
      const maxX = Math.max(minX + 20, s.bounds.right - margin);
      const minY = s.bounds.top + margin;
      const maxY = Math.max(minY + 20, s.bounds.bottom - margin);

      let gx = minX + Math.random() * (maxX - minX);
      let gy = minY + Math.random() * (maxY - minY);
      // Evita nascer exatamente em cima do player ou oponente
      for (let attempt = 0; attempt < 6; attempt++) {
        const cx = minX + Math.random() * (maxX - minX);
        const cy = minY + Math.random() * (maxY - minY);
        const dPlayer = Math.hypot(cx - s.player.x, cy - s.player.y);
        const dOpp = Math.hypot(cx - s.opponent.x, cy - s.opponent.y);
        const nearCloud = s.metalSmokeClouds.some((cloud) => Math.hypot(cx - cloud.x, cy - cloud.y) < cloud.radius + 64);
        if (dPlayer > 85 && dOpp > 85 && !nearCloud) {
          gx = cx;
          gy = cy;
          break;
        }
      }

      s.metalSmokeClouds.push({
        id: Math.floor(s.elapsed * 1000) + s.metalSmokeClouds.length + Math.floor(Math.random() * 1000),
        x: gx,
        y: gy,
        radius: 82 + Math.random() * 24,
        age: 0,
        duration: 999_999,
        persistent: true,
      });
      s.metalSmokeSpawnTimer = 3.0 + Math.random() * 2.0;
    }

    this.metalSmokeHitCooldown.PLAYER = Math.max(0, this.metalSmokeHitCooldown.PLAYER - dt);
    this.metalSmokeHitCooldown.OPPONENT = Math.max(0, this.metalSmokeHitCooldown.OPPONENT - dt);
    for (let i = s.metalSmokeClouds.length - 1; i >= 0; i--) {
      const cloud = s.metalSmokeClouds[i];
      cloud.age += dt;
      if (!cloud.persistent && cloud.age >= cloud.duration) {
        s.metalSmokeClouds.splice(i, 1);
        continue;
      }

      // A fumaça do ginásio aparece gradualmente e permanece no campo.
      const isActive = cloud.persistent ? cloud.age >= 0.55 : cloud.age >= 0.55 && cloud.age <= cloud.duration - 0.45;
      if (!isActive) continue;

      const fighters = [s.player, s.opponent];
      for (const fighter of fighters) {
        if (fighter.hp <= 0 || this.metalSmokeHitCooldown[fighter.side] > 0) continue;
        const dist = Math.hypot(fighter.x - cloud.x, fighter.y - cloud.y);
        if (dist <= cloud.radius + fighter.radius * 0.45) {
          const smokeDamage = Math.max(1, Math.ceil(fighter.maxHp * 0.05));
          this.metalSmokeHitCooldown[fighter.side] = 1.25;
          this.applyDamageInternal(
            fighter,
            smokeDamage,
            0,
            0,
            { moveType: 'steel', movePower: 20, hitShake: 0.22 },
            undefined,
            true,
          );
          spawnStatusText(s, fighter.x, fighter.y - 62, `FUMAÇA! -${smokeDamage} HP`, '#aeb4c2', 0.9);
        }
      }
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

      // Saiu da quadra ou atingiu o alcance máximo -> dissipação elemental limpa
      if (
        proj.life <= 0 ||
        proj.x < s.bounds.left - 10 ||
        proj.x > s.bounds.right + 10 ||
        proj.y < s.bounds.top - 10 ||
        proj.y > s.bounds.bottom + 10
      ) {
        this.vfx.spawnProjectileImpact(proj, 'EXPIRED');
        s.projectiles.splice(i, 1);
        continue;
      }

      // Colisão com obstáculos (cobertura real!)
      const hitObs = hitTestProjectileObstacles(proj, s.obstacles);
      if (hitObs) {
        this.vfx.spawnProjectileImpact(proj, 'HIT_OBSTACLE');
        if (proj.heavy || proj.isUltimate) {
          spawnGroundDecal(s, proj.x, proj.y + 6, proj.isUltimate ? 38 : 22, 'SCORCH');
        }
        s.projectiles.splice(i, 1);
        continue;
      }

      // Colisão com alvo
      const target = proj.owner === 'PLAYER' ? s.opponent : s.player;
      if (target.hp > 0 && target.anim.state !== 'FAINT' && hitTestProjectileFighter(proj, target)) {
        if (proj.visualOnly) {
          this.vfx.spawnProjectileImpact(proj, 'HIT_FIGHTER');
          s.projectiles.splice(i, 1);
          continue;
        }
        const hitAngle = Math.atan2(proj.vy, proj.vx);
        const drainHealAmt =
          proj.owner === 'PLAYER' && proj.healAttackerPct && proj.healAttackerPct > 0 && s.player.hp > 0
            ? Math.max(1, Math.round(proj.damage * proj.healAttackerPct))
            : undefined;
        this.applyDamage(target, proj.damage, hitAngle, proj.knockback, {
          slowDuration: proj.slowDuration,
          isCrit: proj.isCrit,
          heavy: proj.heavy || proj.isUltimate,
          decal: proj.isUltimate ? 'SCORCH' : proj.heavy ? 'CRATER' : undefined,
          typeMultiplier: proj.typeMultiplier,
          moveType: proj.moveType,
          movePower: proj.movePower,
          hitShake: proj.movePower ? Math.min(0.92, 0.2 + Math.max(0, (proj.movePower - 25) / 90) * 0.62) : undefined,
          attackerHealAmount: drainHealAmt,
        });
        if (drainHealAmt && s.player.hp > 0) {
          s.player.hp = Math.min(s.player.maxHp, s.player.hp + drainHealAmt);
          s.player.trailHp = Math.max(s.player.trailHp, s.player.hp);
          s.playerTeamHp.set(s.player.pokemon.id, Math.round(s.player.hp));
          spawnStatusText(s, s.player.x, s.player.y - 40, `+${drainHealAmt} HP`, '#4ade80', 0.82);
        }
        s.projectiles.splice(i, 1);
      }
    }
  }

  private emitHud(): void {
    const s = this.state;
    const pExp = s.player.pokemon.exp ?? expForLevel(s.player.pokemon.level);
    const expProg = getLevelExpProgress(s.player.pokemon.level, pExp);
    const defTypes = [
      s.opponent.pokemon.species.type_primary,
      s.opponent.pokemon.species.type_secondary,
    ];

    const moveState = ensurePokemonMoves(s.player.pokemon);
    const moves: Array<BattleMoveBarSlot | null> = COMBAT_SLOTS.map((slotDesc) => {
      const slot = moveState.equipped[slotDesc.index];
      if (!slot) return null;
      const def = getMoveById(slot.moveId);
      if (!def) return null;
      const pal = getTypePalette(def.type);
      const effMult = def.power > 0 ? getTypeMultiplier(def.type, defTypes) : undefined;
      const rangeLabel: 'PERTO' | 'LONGE' | 'STATUS' =
        def.category === 'physical' ? 'PERTO' : def.category === 'special' ? 'LONGE' : 'STATUS';
      const baseCd = getMoveCooldown(def);
      return {
        slotIndex: slotDesc.index,
        keyLabel: slotDesc.label,
        keyHint: slotDesc.hint,
        moveId: def.id,
        name: def.name,
        type: def.type,
        typeBg: pal.bg,
        typeAccent: pal.accent,
        category: def.category,
        rangeLabel,
        power: def.power,
        cooldown: s.moveCooldowns[slotDesc.index] ?? 0,
        maxCooldown: s.moveMaxCooldowns[slotDesc.index] || baseCd,
        effectivenessMultiplier: effMult,
        description: def.description,
      };
    });

    const newlyUnlockedMoves: Record<number, string[]> = {};
    for (const [pokeId, list] of this.newlyUnlockedMovesByPokemonId.entries()) {
      if (list.length > 0) newlyUnlockedMoves[pokeId] = list;
    }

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
      playerSwitchCooldown: s.cooldowns.switch,
      playerSwitchMaxCooldown: PLAYER_SWITCH_COOLDOWN,
      playerSwitching: Boolean(s.playerSwitchAnim),
      opponentMoveBanner: s.opponentMoveBanner,
      dash: {
        cooldown: s.cooldowns.dash,
        maxCooldown: DASH_COOLDOWN,
      },
      moves,
      abilities: [],
      statusMessage: null,
      expRewards: s.expRewards.length > 0 ? s.expRewards : undefined,
      newlyUnlockedMoves: Object.keys(newlyUnlockedMoves).length > 0 ? newlyUnlockedMoves : undefined,
      pendingEvolutions: s.pendingEvolutions.length > 0 ? s.pendingEvolutions : undefined,
      pvpOpponentName: s.pvpOpponentName,
      pvpEndReason: s.pvpEndReason,
    });
  }
}
