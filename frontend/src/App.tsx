import { useEffect, useState } from 'react';
import { ActionMenu } from './components/ActionMenu';
import { LogIcon, PokeballIcon } from './components/Icons';
import { BagModal, InfoModal, LogModal, PokemonModal } from './components/Modals';
import { OpponentStatusCard, PlayerStatusCard } from './components/StatusCard';
import { battleApi } from './services/api';
import { BattleStateDTO, OpponentType, TurnEvent } from './types/battle';

type SpriteAnim = 'idle' | 'attack' | 'hit' | 'heal' | 'faint';
type ActiveModal = 'NONE' | 'POKEMON' | 'BAG' | 'INFO' | 'LOGS';

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function App() {
  const [battleState, setBattleState] = useState<BattleStateDTO | null>(null);
  const [displayedPlayerHp, setDisplayedPlayerHp] = useState(0);
  const [displayedOpponentHp, setDisplayedOpponentHp] = useState(0);
  const [dialogue, setDialogue] = useState('Escolha um modo para iniciar a batalha Pokémon!');
  const [menuMode, setMenuMode] = useState<'MAIN' | 'FIGHT'>('MAIN');
  const [activeModal, setActiveModal] = useState<ActiveModal>('NONE');
  const [isBusy, setIsBusy] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [playerAnim, setPlayerAnim] = useState<SpriteAnim>('idle');
  const [opponentAnim, setOpponentAnim] = useState<SpriteAnim>('idle');

  useEffect(() => {
    if (!errorBanner) return;
    const timer = setTimeout(() => setErrorBanner(null), 4500);
    return () => clearTimeout(timer);
  }, [errorBanner]);

  async function playTurnSequence(nextState: BattleStateDTO) {
    const events: TurnEvent[] = nextState.turnEvents || [];

    if (events.length === 0) {
      setBattleState(nextState);
      setDisplayedPlayerHp(nextState.activePlayerPokemon.current_hp);
      setDisplayedOpponentHp(nextState.activeOpponentPokemon.current_hp);
      const lastLog = nextState.logs[nextState.logs.length - 1];
      if (lastLog) setDialogue(lastLog.message);
      return;
    }

    for (const ev of events) {
      setDialogue(ev.message);

      if (ev.actionType === 'FIGHT' && ev.damage && ev.damage > 0) {
        if (ev.actor === 'PLAYER') {
          setPlayerAnim('attack');
          await sleep(220);
          setPlayerAnim('idle');
          setOpponentAnim('hit');
          if (ev.opponentHpAfter !== undefined) setDisplayedOpponentHp(ev.opponentHpAfter);
          await sleep(460);
          setOpponentAnim('idle');
        } else {
          setOpponentAnim('attack');
          await sleep(220);
          setOpponentAnim('idle');
          setPlayerAnim('hit');
          if (ev.playerHpAfter !== undefined) setDisplayedPlayerHp(ev.playerHpAfter);
          await sleep(460);
          setPlayerAnim('idle');
        }
      } else if (ev.heal && ev.heal > 0) {
        setPlayerAnim('heal');
        if (ev.playerHpAfter !== undefined) setDisplayedPlayerHp(ev.playerHpAfter);
        await sleep(650);
        setPlayerAnim('idle');
      } else if (ev.fainted) {
        if (ev.target === 'PLAYER') {
          setPlayerAnim('faint');
          setDisplayedPlayerHp(0);
        } else if (ev.target === 'OPPONENT') {
          setOpponentAnim('faint');
          setDisplayedOpponentHp(0);
        }
        await sleep(700);
      } else {
        if (ev.playerHpAfter !== undefined) setDisplayedPlayerHp(ev.playerHpAfter);
        if (ev.opponentHpAfter !== undefined) setDisplayedOpponentHp(ev.opponentHpAfter);
        await sleep(650);
      }
    }

    setBattleState(nextState);
    setDisplayedPlayerHp(nextState.activePlayerPokemon.current_hp);
    setDisplayedOpponentHp(nextState.activeOpponentPokemon.current_hp);
    setPlayerAnim(nextState.activePlayerPokemon.current_hp <= 0 ? 'faint' : 'idle');
    setOpponentAnim(nextState.activeOpponentPokemon.current_hp <= 0 ? 'faint' : 'idle');

    if (nextState.mustSwitch) {
      setActiveModal('POKEMON');
    }
  }

  async function handleStartBattle(opponentType: OpponentType) {
    setIsBusy(true);
    setErrorBanner(null);
    setMenuMode('MAIN');
    setActiveModal('NONE');
    setPlayerAnim('idle');
    setOpponentAnim('idle');

    try {
      const state = await battleApi.startBattle(opponentType);
      setBattleState(state);
      setDisplayedPlayerHp(state.activePlayerPokemon.current_hp);
      setDisplayedOpponentHp(state.activeOpponentPokemon.current_hp);
      const intro = state.logs[state.logs.length - 1]?.message || 'A batalha começou!';
      setDialogue(intro);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Erro ao iniciar batalha.');
    } finally {
      setIsBusy(false);
    }
  }

  async function handleHealTeam() {
    setIsBusy(true);
    setErrorBanner(null);
    try {
      const res = await battleApi.healTeam();
      setDialogue(res.message);
      if (battleState) {
        const refreshed = await battleApi.getBattle(battleState.battle.id);
        setBattleState(refreshed);
        setDisplayedPlayerHp(refreshed.activePlayerPokemon.current_hp);
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Erro ao curar equipe.');
    } finally {
      setIsBusy(false);
    }
  }

  async function runAction(actionFn: () => Promise<BattleStateDTO>) {
    setIsBusy(true);
    setErrorBanner(null);
    setMenuMode('MAIN');
    setActiveModal('NONE');

    try {
      const nextState = await actionFn();
      await playTurnSequence(nextState);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Erro ao executar ação.');
    } finally {
      setIsBusy(false);
    }
  }

  const isOngoing = battleState?.battle.status === 'ONGOING';

  return (
    <div className="arena-viewport">
      {/* Camadas visuais do cenário da arena */}
      <div className="arena-sky" />
      <div className="arena-hills" />
      <div className="arena-field">
        <div className="arena-court-line" />
        <div className="arena-center-ring" />
      </div>

      {/* Barra superior discreta */}
      <header className="arena-topbar">
        <div className="arena-brand">
          <span className="brand-ball">
            <PokeballIcon className="icon-sm" />
          </span>
          <div>
            <h1>PokeAdventure Arena</h1>
            {battleState && (
              <span className="turn-counter">
                Turno {battleState.battle.current_turn} ·{' '}
                {battleState.battle.opponent_type === 'WILD'
                  ? 'Batalha Selvagem'
                  : 'Batalha vs Treinador'}
              </span>
            )}
          </div>
        </div>

        <div className="topbar-actions">
          {battleState && (
            <button
              type="button"
              className="ghost-btn"
              onClick={() => setActiveModal('LOGS')}
              title="Ver histórico completo"
            >
              <LogIcon className="icon-sm" />
              <span>Log</span>
            </button>
          )}
          <button
            type="button"
            className="ghost-btn"
            disabled={isBusy}
            onClick={() => handleStartBattle('WILD')}
          >
            + Selvagem
          </button>
          <button
            type="button"
            className="ghost-btn"
            disabled={isBusy}
            onClick={() => handleStartBattle('TRAINER')}
          >
            + Treinador
          </button>
        </div>
      </header>

      {errorBanner && (
        <div className="error-toast" role="alert">
          <span>{errorBanner}</span>
          <button type="button" onClick={() => setErrorBanner(null)}>✕</button>
        </div>
      )}

      {/* Tela inicial antes de começar uma batalha */}
      {!battleState ? (
        <main className="lobby-overlay">
          <div className="lobby-card">
            <div className="lobby-badge">SISTEMA DE BATALHA POR TURNOS</div>
            <h2>Pronto para entrar na arena?</h2>
            <p>
              Motor de turnos em tempo real conectado ao MySQL e sincronizado com a PokéAPI.
              Escolha o tipo de confronto para começar.
            </p>
            <div className="lobby-actions">
              <button
                type="button"
                className="primary-cta primary-cta--wild"
                disabled={isBusy}
                onClick={() => handleStartBattle('WILD')}
              >
                {isBusy ? 'Carregando...' : 'Batalha Selvagem'}
              </button>
              <button
                type="button"
                className="primary-cta primary-cta--trainer"
                disabled={isBusy}
                onClick={() => handleStartBattle('TRAINER')}
              >
                {isBusy ? 'Carregando...' : 'Desafiar Treinador (3x6)'}
              </button>
            </div>
            <button
              type="button"
              className="heal-link-btn"
              disabled={isBusy}
              onClick={handleHealTeam}
            >
              Curar equipe no Centro Pokémon
            </button>
          </div>
        </main>
      ) : (
        <>
          {/* Palco Central: Pokémon frente a frente */}
          <main className="battle-stage">
            {/* Oponente: Topo Direito */}
            <section className="combatant-zone combatant-zone--opponent">
              <OpponentStatusCard
                pokemon={battleState.activeOpponentPokemon}
                displayedHp={displayedOpponentHp}
                opponentType={battleState.battle.opponent_type}
                opponentTeam={battleState.opponentTeam}
              />

              <div className="sprite-platform sprite-platform--opponent">
                <div className="platform-shadow" />
                <img
                  key={battleState.activeOpponentPokemon.id}
                  src={battleState.activeOpponentPokemon.species.sprite_front_url}
                  alt={battleState.activeOpponentPokemon.nickname}
                  className={`pokemon-sprite pokemon-sprite--opponent anim-${opponentAnim}`}
                />
              </div>
            </section>

            {/* Jogador: Base Esquerda */}
            <section className="combatant-zone combatant-zone--player">
              <div className="sprite-platform sprite-platform--player">
                <div className="platform-shadow platform-shadow--lg" />
                <img
                  key={battleState.activePlayerPokemon.id}
                  src={battleState.activePlayerPokemon.species.sprite_back_url}
                  alt={battleState.activePlayerPokemon.nickname}
                  className={`pokemon-sprite pokemon-sprite--player anim-${playerAnim}`}
                />
              </div>
            </section>
          </main>

          {/* HUD Inferior: Card do Jogador + Diálogo à esquerda | Menu de Ações à direita */}
          <footer className="battle-hud-bottom">
            <div className="hud-left-column">
              <PlayerStatusCard
                pokemon={battleState.activePlayerPokemon}
                displayedHp={displayedPlayerHp}
              />

              <div className="dialogue-box" aria-live="polite">
                <div className="dialogue-indicator" />
                <p className="dialogue-text">{dialogue}</p>
              </div>
            </div>

            <div className="hud-right-column">
              {isOngoing ? (
                <ActionMenu
                  mode={menuMode}
                  moves={battleState.moves}
                  disabled={isBusy}
                  mustSwitch={battleState.mustSwitch}
                  onSelectFightMenu={() => setMenuMode('FIGHT')}
                  onSelectMove={(moveId) =>
                    runAction(() => battleApi.executeFight(battleState.battle.id, moveId))
                  }
                  onBackToMain={() => setMenuMode('MAIN')}
                  onOpenPokemon={() => setActiveModal('POKEMON')}
                  onOpenBag={() => setActiveModal('BAG')}
                  onRun={() => runAction(() => battleApi.executeRun(battleState.battle.id))}
                  onOpenInfo={() => setActiveModal('INFO')}
                />
              ) : (
                <div className="battle-end-panel">
                  <div className={`end-status-pill end-status--${battleState.battle.status.toLowerCase()}`}>
                    {battleState.battle.status === 'PLAYER_WON' && 'VITÓRIA!'}
                    {battleState.battle.status === 'OPPONENT_WON' && 'DERROTA'}
                    {battleState.battle.status === 'ESCAPED' && 'FUGA CONCLUÍDA'}
                  </div>
                  <div className="end-actions">
                    <button
                      type="button"
                      className="primary-cta primary-cta--wild"
                      disabled={isBusy}
                      onClick={() => handleStartBattle('WILD')}
                    >
                      Nova Batalha Selvagem
                    </button>
                    <button
                      type="button"
                      className="primary-cta primary-cta--trainer"
                      disabled={isBusy}
                      onClick={() => handleStartBattle('TRAINER')}
                    >
                      Desafiar Treinador
                    </button>
                    <button
                      type="button"
                      className="heal-link-btn"
                      disabled={isBusy}
                      onClick={handleHealTeam}
                    >
                      Curar Equipe (Centro Pokémon)
                    </button>
                  </div>
                </div>
              )}
            </div>
          </footer>

          {/* Modais */}
          {activeModal === 'POKEMON' && (
            <PokemonModal
              team={battleState.playerTeam}
              activePokemonId={battleState.activePlayerPokemon.id}
              mustSwitch={battleState.mustSwitch}
              disabled={isBusy}
              onSelect={(pokemonId) =>
                runAction(() => battleApi.executeSwitch(battleState.battle.id, pokemonId))
              }
              onClose={() => setActiveModal('NONE')}
            />
          )}

          {activeModal === 'BAG' && (
            <BagModal
              items={battleState.inventory}
              opponentType={battleState.battle.opponent_type}
              disabled={isBusy}
              onUseItem={(itemId) =>
                runAction(() => battleApi.executeItem(battleState.battle.id, itemId))
              }
              onClose={() => setActiveModal('NONE')}
            />
          )}

          {activeModal === 'INFO' && (
            <InfoModal
              player={battleState.activePlayerPokemon}
              opponent={battleState.activeOpponentPokemon}
              onClose={() => setActiveModal('NONE')}
            />
          )}

          {activeModal === 'LOGS' && (
            <LogModal logs={battleState.logs} onClose={() => setActiveModal('NONE')} />
          )}
        </>
      )}
    </div>
  );
}

export default App;
