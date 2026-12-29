import {
  Battle,
  BattleStateDTO,
  ExpRewardSummary,
  Gender,
  Move,
  OpponentType,
  PendingEvolution,
  PlayerPokemon,
  TurnEvent,
} from '../models/types.js';
import { battleRepository } from '../repositories/battle.repository.js';
import { inventoryRepository } from '../repositories/inventory.repository.js';
import { moveRepository } from '../repositories/move.repository.js';
import { pokemonRepository } from '../repositories/pokemon.repository.js';
import { speciesRepository } from '../repositories/species.repository.js';
import { evolutionService } from './evolution.service.js';
import { pokeApiService } from './pokeapi.service.js';
import { AppError } from '../utils/errors.js';
import {
  applyExperienceGain,
  calculateDamage,
  calculateExpGained,
  calculatePokemonStats,
  expForLevel,
} from '../utils/stats.js';
import { getEffectivenessLogSuffix, getTypeMultiplier } from '../utils/typeEffectiveness.js';

export interface StartBattleInput {
  playerTrainerId?: number;
  opponentType?: OpponentType;
  opponentSpeciesId?: number;
  opponentName?: string;
  opponentLevel?: number;
  trainerName?: string;
  trainerKey?: string;
}

export type BattleFinishResult = BattleStateDTO & {
  trainerReward?: { amount: number; cooldownUntil: string };
  trainerItemReward?: { name: string };
};

const TRAINER_NPC_KEYS = new Set([
  'kaien-lavaridge-gym',
  'rival-littleroot',
  'youngster-101',
  'bugcatcher-102',
  'lass-103',
  'yumi-petalburg-gym',
  'lee-rustboro-gym',
  'magnus-dewford-gym',
  'dr-zero-slateport',
  'route110-passage-guard',
]);
const TRAINER_PAYOUT_BASE = 120;
const TRAINER_PAYOUT_PER_LEVEL = 5;

export type TurnActionInput =
  | { action: 'FIGHT'; moveId: number }
  | { action: 'SWITCH'; pokemonId: number }
  | { action: 'ITEM'; itemId: number }
  | { action: 'RUN' };

const FAILED_CAPTURE_FLEE_CHANCE = 0.2;

const LEGENDARY_OR_MYTHICAL_SPECIES = new Set([
  144, 145, 146, 150, 151,
  243, 244, 245, 249, 250, 251,
  377, 378, 379, 380, 381, 382, 383, 384, 385, 386,
  480, 481, 482, 483, 484, 485, 486, 487, 488, 489, 490, 491, 492, 493,
  494, 638, 639, 640, 641, 642, 643, 644, 645, 646, 647, 648, 649,
  716, 717, 718, 719, 720, 721,
  772, 773, 774, 775, 776, 777, 778, 779, 780, 781, 782, 783, 784, 785,
  786, 787, 788, 789, 790, 791, 792, 793, 794, 795, 796, 797, 798, 799,
  800, 801, 802,
  888, 889, 890, 891, 892, 893, 894, 895, 896, 897, 898, 905,
  1001, 1002, 1003, 1004, 1005, 1006, 1007, 1008, 1009, 1010,
  1014, 1015, 1016, 1017, 1018, 1019, 1020, 1021, 1022, 1023, 1024, 1025,
]);

function speciesBaseCaptureChance(pokemon: PlayerPokemon): number {
  const speciesNumber = Number(pokemon.species.pokedex_number);
  if (LEGENDARY_OR_MYTHICAL_SPECIES.has(speciesNumber)) return 0.06;

  // O valor de experiência base diferencia espécies comuns, evoluídas e raras.
  const baseExp = Math.max(1, Number(pokemon.species.base_exp) || 64);
  if (baseExp <= 60) return 0.8;
  if (baseExp <= 90) return 0.68;
  if (baseExp <= 130) return 0.55;
  if (baseExp <= 180) return 0.42;
  if (baseExp <= 250) return 0.3;
  return 0.2;
}

function captureBallChance(
  itemName: string,
  effectValue: number,
  pokemon: PlayerPokemon,
  hpRatio: number,
): number {
  const name = itemName.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (name.includes('master') || name.includes('mestre')) return 1;
  const ballMultiplier = name.includes('ultra')
    ? 1.4
    : name.includes('great') || name.includes('grande')
      ? 1.2
      : name.includes('poke')
        ? 1
        : Math.max(1, Math.min(1.4, Number(effectValue) / 45));
  const maxChance = name.includes('ultra') ? 0.45
    : name.includes('great') || name.includes('grande') ? 0.35
      : name.includes('poke') ? 0.2 : 0.2;
  const normalizedHp = Math.max(0, Math.min(1, hpRatio));
  const healthMultiplier = 1 - normalizedHp * 0.25;
  return Math.max(0.01, Math.min(maxChance, speciesBaseCaptureChance(pokemon) * ballMultiplier * healthMultiplier));
}

function randomGender(): Gender {
  return Math.random() < 0.5 ? 'M' : 'F';
}

export class BattleService {
  async startBattle(input: StartBattleInput): Promise<BattleStateDTO> {
    const playerTrainerId = input.playerTrainerId ?? 1;
    const opponentType: OpponentType = input.opponentType ?? 'WILD';
    const trainerKey = opponentType === 'TRAINER' ? this.requireTrainerKey(input.trainerKey) : null;

    if (trainerKey) {
      const cooldown = await battleRepository.getTrainerCooldown(playerTrainerId, trainerKey);
      if (cooldown.remainingMs > 0) {
        const seconds = Math.ceil(cooldown.remainingMs / 1000);
        throw new AppError(`Esse treinador está descansando. Tente novamente em ${seconds} segundo${seconds === 1 ? '' : 's'}.`, 429);
      }
    }

    const playerTeam = await pokemonRepository.findByTrainer(playerTrainerId);
    if (playerTeam.length === 0) {
      throw new AppError(
        'Você ainda não possui nenhum Pokémon! Visite o Laboratório do cientista Carlos Henrique para escolher seu inicial.',
        400
      );
    }

    let activePlayer =
      playerTeam.find((p) => p.is_active && p.current_hp > 0) ||
      playerTeam.find((p) => p.current_hp > 0);

    if (!activePlayer) {
      throw new AppError(
        'Todos os Pokémon da sua equipe estão desmaiados. Cure sua equipe antes de iniciar uma nova batalha.',
        400
      );
    }

    await pokemonRepository.setActiveForTrainer(playerTrainerId, activePlayer.id);

    const allSpecies = await speciesRepository.findAll();
    if (allSpecies.length === 0) {
      throw new AppError(
        'Nenhuma espécie cadastrada em pokemon_species. Execute npm run db:seed.',
        400
      );
    }

    const baseLevel = input.opponentLevel ?? Math.max(5, activePlayer.level);
    let opponentTrainerId = 0;
    let activeOpponent: PlayerPokemon;

    if (opponentType === 'WILD') {
      opponentTrainerId = 0;

      // Busca no SQLite ou sincroniza sob demanda via PokéAPI (com fallback seguro)
      let chosenSpecies =
        input.opponentSpeciesId || input.opponentName
          ? await pokeApiService.ensureSpecies({
              pokedexNumber: input.opponentSpeciesId,
              name: input.opponentName,
            })
          : null;

      if (!chosenSpecies) {
        chosenSpecies = allSpecies[Math.floor(Math.random() * allSpecies.length)];
      }

      // Encontros selvagens iniciais entre Level 5 e Level 15
      const level = input.opponentLevel ?? 5 + Math.floor(Math.random() * 11);
      const stats = calculatePokemonStats(chosenSpecies, level);

      activeOpponent = await pokemonRepository.create({
        trainer_id: opponentTrainerId,
        species_id: chosenSpecies.id,
        nickname: chosenSpecies.name,
        level,
        exp: expForLevel(level),
        gender: randomGender(),
        current_hp: stats.max_hp,
        max_hp: stats.max_hp,
        attack: stats.attack,
        defense: stats.defense,
        sp_attack: stats.sp_attack,
        sp_defense: stats.sp_defense,
        speed: stats.speed,
        is_active: true,
        slot_position: 1,
      });
    } else {
      // Gera um ID exclusivo para o treinador oponente desta sessão
      opponentTrainerId = 1000 + Math.floor(Math.random() * 899000);
      const customRoster: Array<{ species: NonNullable<Awaited<ReturnType<typeof pokeApiService.ensureSpecies>>>; level: number }> = [];
      if (trainerKey === 'route110-passage-guard') {
        const roster = [
          [82, 'Magneton', 24], [304, 'Aron', 24], [125, 'Electabuzz', 25], [305, 'Lairon', 26],
        ] as const;
        for (const [pokedexNumber, name, level] of roster) {
          const species = await pokeApiService.ensureSpecies({ pokedexNumber, name });
          if (species) customRoster.push({ species, level });
        }
      } else if (trainerKey === 'kaien-lavaridge-gym') {
        const roster = [[59, 'Arcanine', 40], [126, 'Magmar', 38], [324, 'Torkoal', 37],
          [229, 'Houndoom', 39], [323, 'Camerupt', 38], [6, 'Charizard', 42]] as const;
        for (const [pokedexNumber, name, level] of roster) {
          const species = await pokeApiService.ensureSpecies({ pokedexNumber, name });
          if (species) customRoster.push({ species, level });
        }
      } else if (trainerKey === 'yumi-petalburg-gym') {
        const poochyena = await pokeApiService.ensureSpecies({ pokedexNumber: 261, name: 'Poochyena' });
        const purrloin = await pokeApiService.ensureSpecies({ pokedexNumber: 509, name: 'Purrloin' });
        if (poochyena) customRoster.push({ species: poochyena, level: 13 });
        if (purrloin) customRoster.push({ species: purrloin, level: 17 });
      } else if (trainerKey === 'lee-rustboro-gym') {
        const budew = await pokeApiService.ensureSpecies({ pokedexNumber: 406, name: 'Budew' });
        const bounsweet = await pokeApiService.ensureSpecies({ pokedexNumber: 761, name: 'Bounsweet' });
        const grovyle = await pokeApiService.ensureSpecies({ pokedexNumber: 253, name: 'Grovyle' });
        if (budew) customRoster.push({ species: budew, level: 14 });
        if (bounsweet) customRoster.push({ species: bounsweet, level: 17 });
        if (grovyle) customRoster.push({ species: grovyle, level: 24 });
      } else if (trainerKey === 'dr-zero-slateport') {
        const [magnezone, gligar, pawniard] = await Promise.all([
          pokeApiService.ensureSpecies({ pokedexNumber: 462, name: 'Magnezone' }),
          pokeApiService.ensureSpecies({ pokedexNumber: 207, name: 'Gligar' }),
          pokeApiService.ensureSpecies({ pokedexNumber: 624, name: 'Pawniard' }),
        ]);
        if (magnezone) customRoster.push({ species: magnezone, level: 28 });
        if (gligar) customRoster.push({ species: gligar, level: 22 });
        if (pawniard) customRoster.push({ species: pawniard, level: 19 });
      } else if (trainerKey === 'magnus-dewford-gym') {
        const lairon = await pokeApiService.ensureSpecies({ pokedexNumber: 305, name: 'Lairon' });
        const magneton = await pokeApiService.ensureSpecies({ pokedexNumber: 82, name: 'Magneton' });
        const pawniard = await pokeApiService.ensureSpecies({ pokedexNumber: 624, name: 'Pawniard' });
        const metagross = await pokeApiService.ensureSpecies({ pokedexNumber: 376, name: 'Metagross' });
        if (lairon) customRoster.push({ species: lairon, level: 22 });
        if (magneton) customRoster.push({ species: magneton, level: 23 });
        if (pawniard) customRoster.push({ species: pawniard, level: 24 });
        if (metagross) customRoster.push({ species: metagross, level: 28 });
      }
      const teamPlan =
        customRoster.length > 0
          ? customRoster
          : [...allSpecies]
              .sort(() => Math.random() - 0.5)
              .slice(0, 3)
              .map((sp, i, arr) => ({
                species: sp,
                level: Math.max(5, baseLevel + (i === arr.length - 1 ? 1 : 0)),
              }));
      const createdTeam: PlayerPokemon[] = [];

      for (let i = 0; i < teamPlan.length; i++) {
        const { species: sp, level } = teamPlan[i];
        const stats = calculatePokemonStats(sp, level);

        const created = await pokemonRepository.create({
          trainer_id: opponentTrainerId,
          species_id: sp.id,
          nickname: sp.name,
          level,
          exp: expForLevel(level),
          gender: randomGender(),
          current_hp: stats.max_hp,
          max_hp: stats.max_hp,
          attack: stats.attack,
          defense: stats.defense,
          sp_attack: stats.sp_attack,
          sp_defense: stats.sp_defense,
          speed: stats.speed,
          is_active: i === 0,
          slot_position: i + 1,
        });
        createdTeam.push(created);
      }

      activeOpponent = createdTeam[0];
    }

    const battle = await battleRepository.create({
      player_trainer_id: playerTrainerId,
      opponent_trainer_id: opponentTrainerId,
      opponent_type: opponentType,
      active_player_pokemon_id: activePlayer.id,
      active_opponent_pokemon_id: activeOpponent.id,
      trainer_key: trainerKey,
    });

    const trainerLabel = input.trainerName || 'Treinador Rival';
    const introMsg =
      opponentType === 'WILD'
        ? `Um ${activeOpponent.nickname} selvagem (Lv. ${activeOpponent.level}) apareceu!`
        : `${trainerLabel} desafiou você e enviou ${activeOpponent.nickname} (Lv. ${activeOpponent.level})!`;

    await battleRepository.addLog({
      battle_id: battle.id,
      turn_number: 1,
      actor: 'SYSTEM',
      action_type: 'SYSTEM',
      message: introMsg,
    });

    return this.getBattleState(battle.id, playerTrainerId);
  }

  async getTrainerCooldownStatus(playerTrainerId: number, trainerKey: string) {
    const validKey = this.requireTrainerKey(trainerKey);
    return battleRepository.getTrainerCooldown(playerTrainerId, validKey);
  }

  async getBattleState(
    battleId: number,
    trainerId?: number,
    turnEvents?: TurnEvent[],
    expRewards?: ExpRewardSummary[],
    pendingEvolutions?: PendingEvolution[]
  ): Promise<BattleStateDTO> {
    const battle = await battleRepository.findById(battleId);
    if (!battle) {
      throw new AppError(`Batalha #${battleId} não encontrada.`, 404);
    }
    if (trainerId !== undefined && battle.player_trainer_id !== trainerId) {
      throw new AppError(`Batalha #${battleId} não encontrada.`, 404);
    }

    const [activePlayerPokemon, activeOpponentPokemon, playerTeam, moves, inventory, logs] =
      await Promise.all([
        pokemonRepository.findById(battle.active_player_pokemon_id),
        pokemonRepository.findById(battle.active_opponent_pokemon_id),
        pokemonRepository.findByTrainer(battle.player_trainer_id),
        moveRepository.findAll(),
        inventoryRepository.findByTrainer(battle.player_trainer_id),
        battleRepository.getLogs(battle.id, 60),
      ]);

    if (!activePlayerPokemon || !activeOpponentPokemon) {
      throw new AppError('Pokémon ativo da batalha não encontrado.', 500);
    }

    const opponentTeam =
      battle.opponent_type === 'TRAINER'
        ? await pokemonRepository.findByTrainer(battle.opponent_trainer_id)
        : [activeOpponentPokemon];

    const mustSwitch =
      battle.status === 'ONGOING' &&
      activePlayerPokemon.current_hp <= 0 &&
      playerTeam.some((p) => p.current_hp > 0);

    return {
      battle,
      activePlayerPokemon,
      activeOpponentPokemon,
      playerTeam,
      opponentTeam,
      moves,
      inventory,
      logs,
      mustSwitch,
      turnEvents,
      expRewards,
      pendingEvolutions:
        pendingEvolutions && pendingEvolutions.length > 0 ? pendingEvolutions : undefined,
    };
  }

  async executeTurn(battleId: number, input: TurnActionInput, trainerId: number): Promise<BattleStateDTO> {
    const battle = await battleRepository.findById(battleId);
    if (!battle) {
      throw new AppError(`Batalha #${battleId} não encontrada.`, 404);
    }
    if (battle.player_trainer_id !== trainerId) throw new AppError(`Batalha #${battleId} não encontrada.`, 404);

    if (battle.status !== 'ONGOING') {
      throw new AppError(`Esta batalha já foi encerrada (status: ${battle.status}).`, 400);
    }

    let activePlayer = await pokemonRepository.findById(battle.active_player_pokemon_id);
    let activeOpponent = await pokemonRepository.findById(battle.active_opponent_pokemon_id);
    const playerTeam = await pokemonRepository.findByTrainer(battle.player_trainer_id);
    const moves = await moveRepository.findAll();

    if (!activePlayer || !activeOpponent) {
      throw new AppError('Estado inválido da batalha: Pokémon ativo ausente.', 500);
    }
    const battleSpeed = (pokemon: PlayerPokemon) => {
      const base = Math.max(1, pokemon.speed);
      return pokemon.held_item === 'Amuleto de Agilidade' ? Math.floor(base * 1.2) : base;
    };

    const turnNumber = battle.current_turn;
    const events: TurnEvent[] = [];
    const pendingEvolutions: PendingEvolution[] = [];

    const recordEvent = async (ev: TurnEvent) => {
      events.push(ev);
      await battleRepository.addLog({
        battle_id: battle.id,
        turn_number: turnNumber,
        actor: ev.actor,
        action_type: ev.actionType,
        message: ev.message,
      });
    };

    // Caso o Pokémon ativo do jogador esteja desmaiado, obriga troca sem ataque do oponente
    if (activePlayer.current_hp <= 0) {
      if (input.action !== 'SWITCH') {
        throw new AppError('Seu Pokémon ativo desmaiou! Escolha outro Pokémon da equipe.', 400);
      }

      const nextPokemon = playerTeam.find((p) => p.id === input.pokemonId);
      if (!nextPokemon) {
        throw new AppError('Pokémon escolhido não pertence à sua equipe.', 400);
      }
      if (nextPokemon.current_hp <= 0) {
        throw new AppError(`${nextPokemon.nickname} está desmaiado e não pode entrar em campo.`, 400);
      }

      await pokemonRepository.setActiveForTrainer(battle.player_trainer_id, nextPokemon.id);
      await battleRepository.updateState(battle.id, {
        active_player_pokemon_id: nextPokemon.id,
        current_turn: turnNumber + 1,
      });

      await recordEvent({
        actor: 'PLAYER',
        actionType: 'SWITCH',
        message: `Vai, ${nextPokemon.nickname}!`,
        playerHpAfter: nextPokemon.current_hp,
        opponentHpAfter: activeOpponent.current_hp,
      });

      return this.getBattleState(battle.id, trainerId, events, undefined, pendingEvolutions);
    }

    const opponentMove = this.pickOpponentMove(moves, battle.trainer_key, activeOpponent.species.pokedex_number);
    let battleEnded = false;

    const handlePlayerKnockout = async () => {
      await recordEvent({
        actor: 'SYSTEM',
        actionType: 'SYSTEM',
        message: `${activePlayer!.nickname} desmaiou!`,
        target: 'PLAYER',
        fainted: true,
        playerHpAfter: 0,
        opponentHpAfter: activeOpponent!.current_hp,
      });

      const refreshedTeam = await pokemonRepository.findByTrainer(battle.player_trainer_id);
      const hasHealthy = refreshedTeam.some((p) => p.current_hp > 0);
      if (!hasHealthy) {
        await battleRepository.updateState(battle.id, { status: 'OPPONENT_WON' });
        await recordEvent({
          actor: 'SYSTEM',
          actionType: 'SYSTEM',
          message: 'Todos os seus Pokémon desmaiaram! Você perdeu a batalha.',
        });
        battleEnded = true;
      }
    };

    const handleOpponentKnockout = async () => {
      await recordEvent({
        actor: 'SYSTEM',
        actionType: 'SYSTEM',
        message: `${activeOpponent!.nickname} inimigo desmaiou!`,
        target: 'OPPONENT',
        fainted: true,
        playerHpAfter: activePlayer!.current_hp,
        opponentHpAfter: 0,
      });

      // Concede EXP da Gen 3 (FireRed) ao Pokémon ativo do jogador
      const expGained = calculateExpGained({
        opponentType: battle.opponent_type,
        opponentSpecies: activeOpponent!.species,
        opponentLevel: activeOpponent!.level,
      });
      const prog = applyExperienceGain({
        species: activePlayer!.species,
        currentLevel: activePlayer!.level,
        currentExp: activePlayer!.exp,
        currentHp: activePlayer!.current_hp,
        expGained,
        genetics: activePlayer!,
      });
      await pokemonRepository.updateProgression(activePlayer!.id, {
        level: prog.levelAfter,
        exp: prog.expAfter,
        current_hp: prog.newCurrentHp,
        max_hp: prog.newStats.max_hp,
        attack: prog.newStats.attack,
        defense: prog.newStats.defense,
        sp_attack: prog.newStats.sp_attack,
        sp_defense: prog.newStats.sp_defense,
        speed: prog.newStats.speed,
      });
      activePlayer = (await pokemonRepository.findById(activePlayer!.id)) ?? activePlayer;
      if (prog.leveledUp && activePlayer) {
        const evo = await evolutionService.checkPendingEvolution(activePlayer);
        if (evo && !pendingEvolutions.some((e) => e.pokemonId === evo.pokemonId)) {
          pendingEvolutions.push(evo);
        }
      }
      await recordEvent({
        actor: 'SYSTEM',
        actionType: 'SYSTEM',
        message: prog.leveledUp
          ? `${activePlayer!.nickname} ganhou ${expGained} EXP e subiu para o Nv. ${prog.levelAfter}!`
          : `${activePlayer!.nickname} ganhou ${expGained} EXP!`,
        playerHpAfter: activePlayer!.current_hp,
        opponentHpAfter: 0,
      });

      if (battle.opponent_type === 'TRAINER') {
        const oppTeam = await pokemonRepository.findByTrainer(battle.opponent_trainer_id);
        const nextOpp = oppTeam.find((p) => p.current_hp > 0);
        if (nextOpp) {
          await pokemonRepository.setActiveForTrainer(battle.opponent_trainer_id, nextOpp.id);
          await battleRepository.updateState(battle.id, {
            active_opponent_pokemon_id: nextOpp.id,
          });
          activeOpponent = nextOpp;
          await recordEvent({
            actor: 'OPPONENT',
            actionType: 'SWITCH',
            message: `O Treinador Rival enviou ${nextOpp.nickname} (Lv. ${nextOpp.level})!`,
            playerHpAfter: activePlayer!.current_hp,
            opponentHpAfter: nextOpp.current_hp,
          });
          return;
        }
      }

      await battleRepository.updateState(battle.id, { status: 'PLAYER_WON' });
      await recordEvent({
        actor: 'SYSTEM',
        actionType: 'SYSTEM',
        message: `Vitória! Você venceu a batalha contra ${activeOpponent!.nickname}!`,
      });
      battleEnded = true;
    };

    const executeAttack = async (
      actor: 'PLAYER' | 'OPPONENT',
      move: Move,
      defenderGuarding: boolean
    ): Promise<{ guarded: boolean; targetFainted: boolean }> => {
      const attacker = actor === 'PLAYER' ? activePlayer! : activeOpponent!;
      const defender = actor === 'PLAYER' ? activeOpponent! : activePlayer!;
      const targetSide = actor === 'PLAYER' ? 'OPPONENT' : 'PLAYER';

      if (move.category === 'STATUS' || move.power === 0) {
        await recordEvent({
          actor,
          actionType: 'FIGHT',
          message: `${attacker.nickname} usou ${move.name} e assumiu postura defensiva!`,
          playerHpAfter: activePlayer!.current_hp,
          opponentHpAfter: activeOpponent!.current_hp,
        });
        return { guarded: true, targetFainted: false };
      }

      const hitRoll = Math.random() * 100;
      if (hitRoll > move.accuracy) {
        await recordEvent({
          actor,
          actionType: 'FIGHT',
          message: `${attacker.nickname} usou ${move.name}, mas errou o alvo!`,
          playerHpAfter: activePlayer!.current_hp,
          opponentHpAfter: activeOpponent!.current_hp,
        });
        return { guarded: false, targetFainted: false };
      }

      const isSpecial = move.category === 'SPECIAL';
      const defenderTypes = [defender.species.type_primary, defender.species.type_secondary];
      const attackType =
        move.type && move.type.toLowerCase() !== 'normal'
          ? move.type
          : attacker.species.type_primary;
      const typeMultiplier = getTypeMultiplier(attackType, defenderTypes);
      const damage = calculateDamage({
        attackerLevel: attacker.level,
        attackerAttack: isSpecial ? attacker.sp_attack : attacker.attack,
        defenderDefense: isSpecial ? defender.sp_defense : defender.defense,
        movePower: move.power,
        defenderGuarding,
        attackType,
        defenderTypes,
      });

      const newHp = Math.max(0, defender.current_hp - damage);
      defender.current_hp = newHp;
      await pokemonRepository.updateHp(defender.id, newHp);

      const effectivenessSuffix = getEffectivenessLogSuffix(typeMultiplier);
      await recordEvent({
        actor,
        actionType: 'FIGHT',
        message: `${attacker.nickname} usou ${move.name}! Causou ${damage} de dano.${effectivenessSuffix}`,
        damage,
        target: targetSide,
        playerHpAfter: activePlayer!.current_hp,
        opponentHpAfter: activeOpponent!.current_hp,
      });

      if (newHp <= 0) {
        if (targetSide === 'OPPONENT') {
          await handleOpponentKnockout();
        } else {
          await handlePlayerKnockout();
        }
        return { guarded: false, targetFainted: true };
      }

      return { guarded: false, targetFainted: false };
    };

    // =========================================================================
    // AÇÃO 1: FUGIR (Prioridade sobre ataque do oponente)
    // =========================================================================
    if (input.action === 'RUN') {
      if (battle.opponent_type === 'TRAINER') {
        await recordEvent({
          actor: 'PLAYER',
          actionType: 'RUN',
          message: 'Não é possível fugir de uma batalha contra treinador!',
          playerHpAfter: activePlayer.current_hp,
          opponentHpAfter: activeOpponent.current_hp,
        });
      } else {
        const escapeChance =
          battleSpeed(activePlayer) >= battleSpeed(activeOpponent)
            ? 1
            : Math.min(0.95, 0.5 + (battleSpeed(activePlayer) / battleSpeed(activeOpponent)) * 0.4);

        if (Math.random() <= escapeChance) {
          await battleRepository.updateState(battle.id, { status: 'ESCAPED' });
          await recordEvent({
            actor: 'PLAYER',
            actionType: 'RUN',
            message: 'Você fugiu da batalha em segurança!',
            escaped: true,
            playerHpAfter: activePlayer.current_hp,
            opponentHpAfter: activeOpponent.current_hp,
          });
          return this.getBattleState(battle.id, trainerId, events, undefined, pendingEvolutions);
        }

        await recordEvent({
          actor: 'PLAYER',
          actionType: 'RUN',
          message: 'Você tentou fugir, mas o Pokémon selvagem bloqueou o caminho!',
          playerHpAfter: activePlayer.current_hp,
          opponentHpAfter: activeOpponent.current_hp,
        });
      }

      // Oponente age após tentativa falha de fuga
      if (!battleEnded) {
        await executeAttack('OPPONENT', opponentMove, false);
      }
    }

    // =========================================================================
    // AÇÃO 2: TROCAR POKÉMON (Prioridade sobre ataque do oponente)
    // =========================================================================
    else if (input.action === 'SWITCH') {
      const target = playerTeam.find((p) => p.id === input.pokemonId);
      if (!target) {
        throw new AppError('Pokémon não encontrado na sua equipe.', 400);
      }
      if (target.id === activePlayer.id) {
        throw new AppError(`${target.nickname} já está em campo!`, 400);
      }
      if (target.current_hp <= 0) {
        throw new AppError(`${target.nickname} está desmaiado e não pode lutar.`, 400);
      }

      const oldName = activePlayer.nickname;
      await pokemonRepository.setActiveForTrainer(battle.player_trainer_id, target.id);
      await battleRepository.updateState(battle.id, {
        active_player_pokemon_id: target.id,
      });
      activePlayer = target;

      await recordEvent({
        actor: 'PLAYER',
        actionType: 'SWITCH',
        message: `Volte, ${oldName}! Vai, ${target.nickname}!`,
        playerHpAfter: activePlayer.current_hp,
        opponentHpAfter: activeOpponent.current_hp,
      });

      // Oponente ataca o Pokémon recém-enviado
      await executeAttack('OPPONENT', opponentMove, false);
    }

    // =========================================================================
    // AÇÃO 3: USAR ITEM DA MOCHILA (Prioridade sobre ataque do oponente)
    // =========================================================================
    else if (input.action === 'ITEM') {
      const item = await inventoryRepository.findById(input.itemId);
      if (!item || item.trainer_id !== battle.player_trainer_id) {
        throw new AppError('Item não encontrado na sua mochila.', 404);
      }
      if (item.quantity <= 0) {
        throw new AppError(`Você não possui mais ${item.name} na mochila.`, 400);
      }

      if (item.category === 'POTION') {
        if (activePlayer.current_hp >= activePlayer.max_hp) {
          throw new AppError(`O HP de ${activePlayer.nickname} já está no máximo!`, 400);
        }

        await inventoryRepository.decrementQuantity(item.id);
        const beforeHp = activePlayer.current_hp;
        const newHp = Math.min(activePlayer.max_hp, beforeHp + item.effect_value);
        const healed = newHp - beforeHp;
        activePlayer.current_hp = newHp;
        await pokemonRepository.updateHp(activePlayer.id, newHp);

        await recordEvent({
          actor: 'PLAYER',
          actionType: 'ITEM',
          message: `Você usou ${item.name} em ${activePlayer.nickname} e recuperou ${healed} de HP!`,
          heal: healed,
          target: 'PLAYER',
          playerHpAfter: activePlayer.current_hp,
          opponentHpAfter: activeOpponent.current_hp,
        });

        await executeAttack('OPPONENT', opponentMove, false);
      } else if (item.category === 'POKEBALL') {
        if (battle.opponent_type === 'TRAINER') {
          throw new AppError('Você não pode capturar o Pokémon de outro treinador!', 400);
        }
        await inventoryRepository.decrementQuantity(item.id);
        const hpRatio = activeOpponent.current_hp / Math.max(1, activeOpponent.max_hp);
        const catchChance = captureBallChance(item.name, item.effect_value, activeOpponent, hpRatio);

        if (Math.random() < catchChance) {
          let transferred: boolean;
          if (playerTeam.length >= 6) {
            const stored = await pokemonRepository.findStoredByTrainer(battle.player_trainer_id);
            const occupied = new Set(stored.map((pokemon) => `${pokemon.box_number}:${pokemon.box_position}`));
            let boxNumber = 1;
            let boxPosition = 1;
            while (occupied.has(`${boxNumber}:${boxPosition}`)) {
              boxPosition += 1;
              if (boxPosition > 30) { boxNumber += 1; boxPosition = 1; }
            }
            transferred = await pokemonRepository.transferToTrainerBox(
              activeOpponent.id,
              battle.opponent_trainer_id,
              battle.player_trainer_id,
              boxNumber,
              boxPosition,
            );
          } else {
            const occupiedSlots = new Set(playerTeam.map((pokemon) => pokemon.slot_position));
            const slotPosition = [1, 2, 3, 4, 5, 6].find((slot) => !occupiedSlots.has(slot)) ?? playerTeam.length + 1;
            transferred = await pokemonRepository.transferToTrainer(
              activeOpponent.id,
              battle.opponent_trainer_id,
              battle.player_trainer_id,
              slotPosition,
            );
          }
          if (!transferred) throw new AppError('Não foi possível guardar o Pokémon capturado na sua equipe.', 500);
          await battleRepository.updateState(battle.id, { status: 'PLAYER_WON' });
          await recordEvent({
            actor: 'PLAYER',
            actionType: 'ITEM',
        message: playerTeam.length >= 6
          ? `Você lançou ${item.name}... Sucesso! ${activeOpponent.nickname} foi capturado e enviado ao PC!`
          : `Você lançou ${item.name}... Sucesso! ${activeOpponent.nickname} foi capturado!`,
            caught: true,
            target: 'OPPONENT',
            playerHpAfter: activePlayer.current_hp,
            opponentHpAfter: activeOpponent.current_hp,
          });
          return this.getBattleState(battle.id, trainerId, events, undefined, pendingEvolutions);
        }

        const fled = Math.random() < FAILED_CAPTURE_FLEE_CHANCE;
        if (fled) {
          await battleRepository.markCaptureFled(battle.id);
          await battleRepository.updateState(battle.id, { status: 'ESCAPED' });
          await recordEvent({
            actor: 'SYSTEM',
            actionType: 'SYSTEM',
            message: `${activeOpponent.nickname} escapou da Poké Bola e fugiu. Não será possível tentar novamente.`,
            escaped: true,
            target: 'OPPONENT',
            playerHpAfter: activePlayer.current_hp,
            opponentHpAfter: activeOpponent.current_hp,
          });
          return this.getBattleState(battle.id, trainerId, events, undefined, pendingEvolutions);
        }

        await recordEvent({
          actor: 'PLAYER',
          actionType: 'ITEM',
          message: `Você lançou ${item.name}, mas ${activeOpponent.nickname} escapou da bola. Ainda é possível tentar novamente.`,
          target: 'OPPONENT',
          playerHpAfter: activePlayer.current_hp,
          opponentHpAfter: activeOpponent.current_hp,
        });

        await executeAttack('OPPONENT', opponentMove, false);
      } else {
        throw new AppError(`Categoria de item "${item.category}" ainda não suportada.`, 400);
      }
    }

    // =========================================================================
    // AÇÃO 4: LUTAR (Ordem definida por Speed; empate = 50/50)
    // =========================================================================
    else if (input.action === 'FIGHT') {
      const playerMove = await moveRepository.findById(input.moveId);
      if (!playerMove) {
        throw new AppError('Ataque selecionado não encontrado.', 404);
      }

      let playerGoesFirst: boolean;
      if (battleSpeed(activePlayer) > battleSpeed(activeOpponent)) {
        playerGoesFirst = true;
      } else if (battleSpeed(activeOpponent) > battleSpeed(activePlayer)) {
        playerGoesFirst = false;
      } else {
        playerGoesFirst = Math.random() < 0.5;
      }

      if (playerGoesFirst) {
        const firstResult = await executeAttack('PLAYER', playerMove, false);
        if (!firstResult.targetFainted && !battleEnded) {
          await executeAttack('OPPONENT', opponentMove, firstResult.guarded);
        }
      } else {
        const firstResult = await executeAttack('OPPONENT', opponentMove, false);
        if (!firstResult.targetFainted && !battleEnded) {
          await executeAttack('PLAYER', playerMove, firstResult.guarded);
        }
      }
    }

    if (!battleEnded) {
      await battleRepository.updateState(battle.id, {
        current_turn: turnNumber + 1,
      });
    }

    return this.getBattleState(battle.id, trainerId, events, undefined, pendingEvolutions);
  }

  async finishBattle(
    battleId: number,
    input: {
      status: 'PLAYER_WON' | 'OPPONENT_WON' | 'ESCAPED';
      activePlayerPokemonId?: number;
      playerTeamHp?: Array<{ id: number; currentHp: number }>;
      opponentTeamHp?: Array<{ id: number; currentHp: number }>;
      defeatedOpponents?: Array<{ opponentPokemonId: number; victorPlayerPokemonId: number }>;
      durationSeconds?: number;
      summary?: string;
    },
    trainerId: number
  ): Promise<BattleFinishResult> {
    const battle = await battleRepository.findById(battleId);
    if (!battle) {
      throw new AppError(`Batalha #${battleId} não encontrada.`, 404);
    }
    if (battle.player_trainer_id !== trainerId) throw new AppError(`Batalha #${battleId} não encontrada.`, 404);

    const [playerPokemon, opponentPokemon] = await Promise.all([
      pokemonRepository.findByTrainer(battle.player_trainer_id),
      pokemonRepository.findByTrainer(battle.opponent_trainer_id),
    ]);
    const playerIds = new Set(playerPokemon.map((pokemon) => pokemon.id));
    const opponentIds = new Set(opponentPokemon.map((pokemon) => pokemon.id));

    const wasOngoing = battle.status === 'ONGOING';

    if (input.playerTeamHp) {
      for (const entry of input.playerTeamHp) {
        if (!playerIds.has(entry.id)) continue;
        await pokemonRepository.updateHp(entry.id, entry.currentHp);
      }
    }

    if (input.opponentTeamHp) {
      for (const entry of input.opponentTeamHp) {
        if (!opponentIds.has(entry.id)) continue;
        await pokemonRepository.updateHp(entry.id, entry.currentHp);
      }
    }

    if (input.activePlayerPokemonId) {
      await pokemonRepository.setActiveForTrainer(
        battle.player_trainer_id,
        input.activePlayerPokemonId
      );
    }

    // Calcula e persiste EXP + Level Up (Gen 3 / FireRed) apenas uma vez ao encerrar batalha ONGOING
    const expRewards: ExpRewardSummary[] = [];
    const pendingEvolutions: PendingEvolution[] = [];
    let trainerOpponentTeam: PlayerPokemon[] = [];
    if (wasOngoing) {
      const activeOpp = await pokemonRepository.findById(battle.active_opponent_pokemon_id);
      const opponentTeam =
        battle.opponent_type === 'TRAINER'
          ? await pokemonRepository.findByTrainer(battle.opponent_trainer_id)
          : activeOpp
          ? [activeOpp]
          : [];
      if (battle.opponent_type === 'TRAINER') trainerOpponentTeam = opponentTeam;
      const opponentById = new Map(opponentTeam.map((o) => [o.id, o]));
      const playerTeam = await pokemonRepository.findByTrainer(battle.player_trainer_id);
      const playerById = new Map(playerTeam.map((p) => [p.id, p]));
      const fallbackVictorId = input.activePlayerPokemonId ?? battle.active_player_pokemon_id;

      // Lista deduplicada de oponentes derrotados
      const awards: Array<{ opponent: PlayerPokemon; victorId: number }> = [];
      const seenOppIds = new Set<number>();

      if (input.defeatedOpponents && input.defeatedOpponents.length > 0) {
        for (const item of input.defeatedOpponents) {
          if (seenOppIds.has(item.opponentPokemonId)) continue;
          const opp = opponentById.get(item.opponentPokemonId);
          if (!opp) continue;
          seenOppIds.add(item.opponentPokemonId);
          const victorId = playerById.has(item.victorPlayerPokemonId)
            ? item.victorPlayerPokemonId
            : fallbackVictorId;
          awards.push({ opponent: opp, victorId });
        }
      } else if (input.status === 'PLAYER_WON') {
        for (const opp of opponentTeam) {
          if (seenOppIds.has(opp.id)) continue;
          seenOppIds.add(opp.id);
          awards.push({ opponent: opp, victorId: fallbackVictorId });
        }
      }

      // Agrupa EXP por Pokémon do jogador para preservar múltiplos level ups de forma exata
      const expByPlayerId = new Map<number, number>();
      for (const award of awards) {
        const gained = calculateExpGained({
          opponentType: battle.opponent_type,
          opponentSpecies: award.opponent.species,
          opponentLevel: award.opponent.level,
        });
        expByPlayerId.set(award.victorId, (expByPlayerId.get(award.victorId) ?? 0) + gained);
      }

      const expShareHolders = playerPokemon.filter((pokemon) =>
        (pokemon.held_item ?? '').toLowerCase().replace(/[^a-z]/g, '') === 'expshare');
      for (const [recipientId, totalExpGained] of [...expByPlayerId.entries()]) {
        if (totalExpGained <= 0) continue;
        const sharedExp = Math.max(1, Math.floor(totalExpGained / 2));
        for (const holder of expShareHolders) {
          if (holder.id === recipientId) continue;
          expByPlayerId.set(holder.id, (expByPlayerId.get(holder.id) ?? 0) + sharedExp);
        }
      }

      for (const [playerPokemonId, totalExpGained] of expByPlayerId.entries()) {
        const target = playerById.get(playerPokemonId);
        if (!target || totalExpGained <= 0) continue;

        const prog = applyExperienceGain({
          species: target.species,
          currentLevel: target.level,
          currentExp: target.exp,
          currentHp: target.current_hp,
          expGained: totalExpGained,
          genetics: target,
        });

        await pokemonRepository.updateProgression(target.id, {
          level: prog.levelAfter,
          exp: prog.expAfter,
          current_hp: prog.newCurrentHp,
          max_hp: prog.newStats.max_hp,
          attack: prog.newStats.attack,
          defense: prog.newStats.defense,
          sp_attack: prog.newStats.sp_attack,
          sp_defense: prog.newStats.sp_defense,
          speed: prog.newStats.speed,
        });

        if (prog.leveledUp) {
          const updatedTarget = await pokemonRepository.findById(target.id);
          if (updatedTarget) {
            const pendingEvo = await evolutionService.checkPendingEvolution(updatedTarget);
            if (pendingEvo) {
              pendingEvolutions.push(pendingEvo);
            }
          }
        }

        expRewards.push({
          pokemonId: target.id,
          nickname: target.nickname,
          spriteUrl: target.species.sprite_front_url,
          expGained: totalExpGained,
          expBefore: prog.expBefore,
          expAfter: prog.expAfter,
          levelBefore: prog.levelBefore,
          levelAfter: prog.levelAfter,
          leveledUp: prog.leveledUp,
          statGains: prog.statGains,
        });

        await battleRepository.addLog({
          battle_id: battle.id,
          turn_number: battle.current_turn,
          actor: 'SYSTEM',
          action_type: 'SYSTEM',
          message: prog.leveledUp
            ? `${target.nickname} ganhou ${totalExpGained} EXP e subiu do Nv. ${prog.levelBefore} para o Nv. ${prog.levelAfter}!`
            : `${target.nickname} ganhou ${totalExpGained} EXP!`,
        });
      }
    }

    let trainerReward: BattleFinishResult['trainerReward'];
    let trainerItemReward: BattleFinishResult['trainerItemReward'];
    if (wasOngoing && input.status === 'PLAYER_WON' && battle.opponent_type === 'TRAINER' && battle.trainer_key) {
      const trainerLevelTotal = trainerOpponentTeam.reduce((total, pokemon) => total + pokemon.level, 0);
      // Keep early trainer prizes modest while scaling up with the team's total level.
      const requestedReward = battle.trainer_key === 'magnus-dewford-gym'
        ? 1500
        : TRAINER_PAYOUT_BASE + trainerLevelTotal * TRAINER_PAYOUT_PER_LEVEL;
      const awarded = await battleRepository.awardTrainerVictory({
        battleId: battle.id,
        playerTrainerId: trainerId,
        trainerKey: battle.trainer_key,
        requestedReward,
      });
      if (awarded) {
        trainerReward = { amount: awarded.amount, cooldownUntil: awarded.availableAt };
        if (battle.trainer_key === 'kaien-lavaridge-gym') {
          const itemName = 'Pedra-Chave Mega';
          await inventoryRepository.upsert({
            trainer_id: trainerId, name: itemName, category: 'STATUS',
            effect_value: 0, quantity: 1, description: 'Pedra-chave recebida de Kaien.',
          });
          trainerItemReward = { name: itemName };
        } else if (battle.trainer_key === 'lee-rustboro-gym') {
          const itemName = 'TM Bullet Seed';
          await inventoryRepository.upsert({
            trainer_id: trainerId,
            name: itemName,
            category: 'STATUS',
            effect_value: 0,
            quantity: 1,
            description: 'Ensina o golpe Bullet Seed a um Pokémon compatível.',
          });
          trainerItemReward = { name: itemName };
        } else if (battle.trainer_key === 'magnus-dewford-gym') {
          const itemName = 'TM Metal Claw';
          await inventoryRepository.upsert({
            trainer_id: trainerId,
            name: itemName,
            category: 'STATUS',
            effect_value: 0,
            quantity: 1,
            description: 'Ensina o golpe Metal Claw a um Pokémon compatível.',
          });
          trainerItemReward = { name: itemName };
        }
        await battleRepository.addLog({
          battle_id: battle.id,
          turn_number: battle.current_turn,
          actor: 'SYSTEM',
          action_type: 'SYSTEM',
          message: `Você recebeu ₽ ${new Intl.NumberFormat('pt-BR').format(awarded.amount)} por vencer o treinador!`,
        });
      }
    }

    await battleRepository.updateState(battle.id, {
      status: input.status,
      active_player_pokemon_id: input.activePlayerPokemonId ?? battle.active_player_pokemon_id,
    });

    const durationNote =
      input.durationSeconds !== undefined ? ` (${Math.round(input.durationSeconds)}s)` : '';
    const defaultMsg =
      input.status === 'PLAYER_WON'
        ? `Vitória na Arena em Tempo Real${durationNote}!`
        : input.status === 'OPPONENT_WON'
        ? `Derrota na Arena em Tempo Real${durationNote}.`
        : `Você fugiu da Arena em segurança${durationNote}.`;

    await battleRepository.addLog({
      battle_id: battle.id,
      turn_number: battle.current_turn,
      actor: 'SYSTEM',
      action_type: 'SYSTEM',
      message: input.summary || defaultMsg,
    });

    const state = await this.getBattleState(battle.id, trainerId, undefined, expRewards, pendingEvolutions);
    return {
      ...state,
      ...(trainerReward ? { trainerReward } : {}),
      ...(trainerItemReward ? { trainerItemReward } : {}),
    };
  }

  private requireTrainerKey(key: string | undefined): string {
    if (!key || !TRAINER_NPC_KEYS.has(key)) throw new AppError('Treinador inválido.', 400);
    return key;
  }

  async captureAfterVictory(
    battleId: number,
    itemId: number,
    trainerId: number
  ): Promise<{ success: boolean; fled: boolean; pokemon?: PlayerPokemon }> {
    const battle = await battleRepository.findById(battleId);
    if (!battle || battle.player_trainer_id !== trainerId) {
      throw new AppError(`Batalha #${battleId} não encontrada.`, 404);
    }
    if (battle.opponent_type !== 'WILD' || battle.status !== 'PLAYER_WON') {
      throw new AppError('Só é possível capturar um Pokémon selvagem derrotado.', 400);
    }
    if (await battleRepository.hasCaptureFled(battle.id)) {
      throw new AppError('O Pokémon fugiu e não é mais possível tentar capturá-lo.', 409);
    }

    const [target, playerTeam, item] = await Promise.all([
      pokemonRepository.findById(battle.active_opponent_pokemon_id),
      pokemonRepository.findByTrainer(trainerId),
      inventoryRepository.findById(itemId),
    ]);
    if (!target || target.trainer_id !== battle.opponent_trainer_id || target.current_hp > 0) {
      throw new AppError('Este Pokémon não está mais disponível para captura.', 400);
    }
    if (!item || item.trainer_id !== trainerId || item.category !== 'POKEBALL' || item.quantity <= 0) {
      throw new AppError('Você não possui essa Poké Bola na mochila.', 400);
    }

    const consumed = await inventoryRepository.decrementQuantity(item.id);
    if (!consumed) throw new AppError('Não há mais unidades dessa Poké Bola.', 400);

    // A espécie define a dificuldade; HP baixo e bolas melhores aumentam a chance.
    const chance = captureBallChance(
      item.name,
      item.effect_value,
      target,
      target.current_hp / Math.max(1, target.max_hp),
    );
    const success = Math.random() < chance;
    const fled = !success && Math.random() < FAILED_CAPTURE_FLEE_CHANCE;
    if (fled) await battleRepository.markCaptureFled(battle.id);
    let caughtPokemon: PlayerPokemon | undefined;

    if (success) {
      let transferred: boolean;
      if (playerTeam.length >= 6) {
        const stored = await pokemonRepository.findStoredByTrainer(trainerId);
        const occupied = new Set(stored.map((pokemon) => `${pokemon.box_number}:${pokemon.box_position}`));
        let boxNumber = 1;
        let boxPosition = 1;
        while (occupied.has(`${boxNumber}:${boxPosition}`)) {
          boxPosition += 1;
          if (boxPosition > 30) { boxNumber += 1; boxPosition = 1; }
        }
        transferred = await pokemonRepository.transferToTrainerBox(
          target.id,
          battle.opponent_trainer_id,
          trainerId,
          boxNumber,
          boxPosition
        );
      } else {
        const occupiedSlots = new Set(playerTeam.map((pokemon) => pokemon.slot_position));
        const slotPosition = [1, 2, 3, 4, 5, 6].find((slot) => !occupiedSlots.has(slot)) ?? playerTeam.length + 1;
        transferred = await pokemonRepository.transferToTrainer(
          target.id,
          battle.opponent_trainer_id,
          trainerId,
          slotPosition
        );
      }
      if (!transferred) throw new AppError('Não foi possível adicionar o Pokémon ao seu time.', 409);

      // Um Pokémon capturado não deve entrar no time desmaiado.
      await pokemonRepository.updateHp(target.id, Math.max(1, Math.ceil(target.max_hp * 0.1)));
      caughtPokemon = await pokemonRepository.findById(target.id) ?? undefined;
    }

    await battleRepository.addLog({
      battle_id: battle.id,
      turn_number: battle.current_turn,
      actor: 'PLAYER',
      action_type: 'ITEM',
      message: success
        ? `${target.nickname} foi capturado após a batalha${playerTeam.length >= 6 ? ' e enviado ao PC' : ''}!`
        : fled
          ? `${target.nickname} escapou da Poké Bola e fugiu. Não será possível tentar novamente.`
          : `${target.nickname} escapou da Poké Bola. Ainda é possível tentar novamente.`,
    });

    return { success, fled, pokemon: caughtPokemon };
  }

  private pickOpponentMove(moves: Move[], trainerKey?: string | null, speciesId?: number): Move {
    if (moves.length === 0) {
      return {
        id: 0,
        name: 'Investida',
        type: 'Normal',
        power: 40,
        accuracy: 100,
        category: 'PHYSICAL',
        description: null,
      };
    }

    if (trainerKey === 'lee-rustboro-gym') {
      const rosterMoveNames: Record<number, string[]> = {
        406: ['absorb', 'stun spore', 'growth'],
        761: ['razor leaf', 'rapid spin', 'play nice'],
        253: ['absorb', 'quick attack', 'fury cutter', 'leaf blade'],
      };
      const allowed = new Set((rosterMoveNames[speciesId ?? -1] ?? []).map((name) => name.replace(/[^a-z]/gi, '').toLowerCase()));
      const gymMoves = moves.filter((move) => allowed.has(move.name.replace(/[^a-z]/gi, '').toLowerCase()));
      if (gymMoves.length > 0) return gymMoves[Math.floor(Math.random() * gymMoves.length)];
    }

    const attackMoves = moves.filter((m) => m.power > 0);
    const statusMoves = moves.filter((m) => m.power === 0);

    // IA simples: 85% de chance de atacar, 15% de usar Defesa se disponível
    if (statusMoves.length > 0 && Math.random() < 0.15) {
      return statusMoves[Math.floor(Math.random() * statusMoves.length)];
    }

    const poolToPick = attackMoves.length > 0 ? attackMoves : moves;
    return poolToPick[Math.floor(Math.random() * poolToPick.length)];
  }
}

export const battleService = new BattleService();
