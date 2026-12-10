import { Move } from '../types/battle';
import { BagIcon, FightIcon, InfoIcon, PokeballIcon, RunIcon } from './Icons';

interface ActionMenuProps {
  mode: 'MAIN' | 'FIGHT';
  moves: Move[];
  disabled: boolean;
  mustSwitch: boolean;
  onSelectFightMenu: () => void;
  onSelectMove: (moveId: number) => void;
  onBackToMain: () => void;
  onOpenPokemon: () => void;
  onOpenBag: () => void;
  onRun: () => void;
  onOpenInfo: () => void;
}

export function ActionMenu({
  mode,
  moves,
  disabled,
  mustSwitch,
  onSelectFightMenu,
  onSelectMove,
  onBackToMain,
  onOpenPokemon,
  onOpenBag,
  onRun,
  onOpenInfo,
}: ActionMenuProps) {
  return (
    <div className="action-menu-wrapper">
      <div className="action-menu-top-bar">
        <button
          type="button"
          className="info-pill-btn"
          onClick={onOpenInfo}
          title="Ver status detalhados do Pokémon ativo"
        >
          <InfoIcon className="icon-sm" />
          <span>Info</span>
        </button>
      </div>

      {mode === 'MAIN' ? (
        <div className="pill-stack" role="menu" aria-label="Menu de ações de batalha">
          <button
            type="button"
            className="action-pill action-pill--fight"
            disabled={disabled || mustSwitch}
            onClick={onSelectFightMenu}
          >
            <span className="pill-arrow" aria-hidden="true">›</span>
            <span className="pill-text">Lutar</span>
            <span className="pill-icon-badge">
              <FightIcon className="icon-md" />
            </span>
          </button>

          <button
            type="button"
            className={`action-pill action-pill--pokemon ${mustSwitch ? 'action-pill--pulse' : ''}`}
            disabled={disabled}
            onClick={onOpenPokemon}
          >
            <span className="pill-arrow" aria-hidden="true">›</span>
            <span className="pill-text">Pokémon</span>
            <span className="pill-icon-badge">
              <PokeballIcon className="icon-md" />
            </span>
          </button>

          <button
            type="button"
            className="action-pill action-pill--bag"
            disabled={disabled || mustSwitch}
            onClick={onOpenBag}
          >
            <span className="pill-arrow" aria-hidden="true">›</span>
            <span className="pill-text">Mochila</span>
            <span className="pill-icon-badge">
              <BagIcon className="icon-md" />
            </span>
          </button>

          <button
            type="button"
            className="action-pill action-pill--run"
            disabled={disabled || mustSwitch}
            onClick={onRun}
          >
            <span className="pill-arrow" aria-hidden="true">›</span>
            <span className="pill-text">Fugir</span>
            <span className="pill-icon-badge">
              <RunIcon className="icon-md" />
            </span>
          </button>
        </div>
      ) : (
        <div className="fight-submenu">
          <div className="move-grid">
            {moves.slice(0, 4).map((move) => (
              <button
                key={move.id}
                type="button"
                className="move-pill"
                disabled={disabled}
                onClick={() => onSelectMove(move.id)}
              >
                <div className="move-pill-header">
                  <span className="move-name">{move.name}</span>
                  <span className={`type-pill type-${move.type.toLowerCase()}`}>{move.type}</span>
                </div>
                <div className="move-pill-meta">
                  <span>{move.category === 'STATUS' ? 'Status' : `Poder ${move.power}`}</span>
                  <span>Prec. {move.accuracy}%</span>
                </div>
              </button>
            ))}
          </div>
          <button type="button" className="back-pill-btn" onClick={onBackToMain} disabled={disabled}>
            ← Voltar
          </button>
        </div>
      )}
    </div>
  );
}
