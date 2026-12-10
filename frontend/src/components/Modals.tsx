import { BattleLog, InventoryItem, OpponentType, PlayerPokemon } from '../types/battle';
import { HpBar } from './HpBar';
import { PokeballIcon, PotionIcon } from './Icons';

interface ModalShellProps {
  title: string;
  subtitle?: string;
  canClose?: boolean;
  onClose: () => void;
  children: React.ReactNode;
}

function ModalShell({ title, subtitle, canClose = true, onClose, children }: ModalShellProps) {
  return (
    <div className="modal-backdrop" onClick={canClose ? onClose : undefined}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <header className="modal-header">
          <div>
            <h3>{title}</h3>
            {subtitle && <p className="modal-subtitle">{subtitle}</p>}
          </div>
          {canClose && (
            <button type="button" className="modal-close-btn" onClick={onClose} aria-label="Fechar">
              ✕
            </button>
          )}
        </header>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

interface PokemonModalProps {
  team: PlayerPokemon[];
  activePokemonId: number;
  mustSwitch: boolean;
  disabled: boolean;
  onSelect: (pokemonId: number) => void;
  onClose: () => void;
}

export function PokemonModal({
  team,
  activePokemonId,
  mustSwitch,
  disabled,
  onSelect,
  onClose,
}: PokemonModalProps) {
  return (
    <ModalShell
      title="Equipe Pokémon"
      subtitle={
        mustSwitch
          ? 'Seu Pokémon desmaiou! Escolha o próximo Pokémon para entrar em campo.'
          : 'Escolha um Pokémon para trocar em campo (consome o turno).'
      }
      canClose={!mustSwitch}
      onClose={onClose}
    >
      <div className="party-grid">
        {team.map((member) => {
          const isCurrent = member.id === activePokemonId;
          const isFainted = member.current_hp <= 0;
          const blocked = disabled || isCurrent || isFainted;

          return (
            <button
              key={member.id}
              type="button"
              className={`party-slot ${isCurrent ? 'party-slot--active' : ''} ${
                isFainted ? 'party-slot--fainted' : ''
              }`}
              disabled={blocked}
              onClick={() => onSelect(member.id)}
            >
              <img
                src={member.species.sprite_icon_url}
                alt={member.nickname}
                className="party-icon"
              />
              <div className="party-info">
                <div className="party-top">
                  <strong>{member.nickname}</strong>
                  <span>Lv. {member.level}</span>
                </div>
                <HpBar current={member.current_hp} max={member.max_hp} size="sm" />
                <div className="party-bottom">
                  <span className="party-hp-text">
                    {member.current_hp} / {member.max_hp} HP
                  </span>
                  {isCurrent && <span className="status-chip status-chip--active">Em campo</span>}
                  {isFainted && <span className="status-chip status-chip--fainted">Desmaiado</span>}
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </ModalShell>
  );
}

interface BagModalProps {
  items: InventoryItem[];
  opponentType: OpponentType;
  disabled: boolean;
  onUseItem: (itemId: number) => void;
  onClose: () => void;
}

export function BagModal({ items, opponentType, disabled, onUseItem, onClose }: BagModalProps) {
  return (
    <ModalShell
      title="Mochila"
      subtitle="Selecione um item para usar nesta rodada."
      onClose={onClose}
    >
      <div className="bag-list">
        {items.map((item) => {
          const isPokeballAgainstTrainer =
            item.category === 'POKEBALL' && opponentType === 'TRAINER';
          const outOfStock = item.quantity <= 0;

          return (
            <button
              key={item.id}
              type="button"
              className="bag-row"
              disabled={disabled || outOfStock || isPokeballAgainstTrainer}
              onClick={() => onUseItem(item.id)}
            >
              <div className={`bag-icon-box bag-icon-box--${item.category.toLowerCase()}`}>
                {item.category === 'POKEBALL' ? (
                  <PokeballIcon className="icon-md" />
                ) : (
                  <PotionIcon className="icon-md" />
                )}
              </div>
              <div className="bag-details">
                <div className="bag-title-line">
                  <strong>{item.name}</strong>
                  <span className="bag-qty">x{item.quantity}</span>
                </div>
                <p className="bag-desc">
                  {isPokeballAgainstTrainer
                    ? 'Indisponível contra Pokémon de outro treinador.'
                    : item.description || `Efeito: ${item.effect_value}`}
                </p>
              </div>
            </button>
          );
        })}
      </div>
    </ModalShell>
  );
}

interface InfoModalProps {
  player: PlayerPokemon;
  opponent: PlayerPokemon;
  onClose: () => void;
}

export function InfoModal({ player, opponent, onClose }: InfoModalProps) {
  return (
    <ModalShell
      title="Informações de Batalha"
      subtitle="Comparativo de atributos dos Pokémon ativos em campo."
      onClose={onClose}
    >
      <div className="info-compare-grid">
        <section className="info-panel info-panel--player">
          <div className="info-panel-head">
            <img src={player.species.sprite_front_url} alt={player.nickname} className="info-sprite" />
            <div>
              <span className="info-side-label">SEU POKÉMON</span>
              <h4>{player.nickname}</h4>
              <p>Lv. {player.level} · #{String(player.species.pokedex_number).padStart(3, '0')}</p>
            </div>
          </div>
          <div className="info-types">
            <span className={`type-pill type-${player.species.type_primary.toLowerCase()}`}>
              {player.species.type_primary}
            </span>
            {player.species.type_secondary && (
              <span className={`type-pill type-${player.species.type_secondary.toLowerCase()}`}>
                {player.species.type_secondary}
              </span>
            )}
          </div>
          <dl className="stat-list">
            <div><dt>HP</dt><dd>{player.current_hp} / {player.max_hp}</dd></div>
            <div><dt>ATK</dt><dd>{player.attack}</dd></div>
            <div><dt>DEF</dt><dd>{player.defense}</dd></div>
            <div><dt>SPD</dt><dd>{player.speed}</dd></div>
          </dl>
        </section>

        <section className="info-panel info-panel--opponent">
          <div className="info-panel-head">
            <img src={opponent.species.sprite_front_url} alt={opponent.nickname} className="info-sprite" />
            <div>
              <span className="info-side-label">OPONENTE</span>
              <h4>{opponent.nickname}</h4>
              <p>Lv. {opponent.level} · #{String(opponent.species.pokedex_number).padStart(3, '0')}</p>
            </div>
          </div>
          <div className="info-types">
            <span className={`type-pill type-${opponent.species.type_primary.toLowerCase()}`}>
              {opponent.species.type_primary}
            </span>
            {opponent.species.type_secondary && (
              <span className={`type-pill type-${opponent.species.type_secondary.toLowerCase()}`}>
                {opponent.species.type_secondary}
              </span>
            )}
          </div>
          <dl className="stat-list">
            <div><dt>HP</dt><dd>{Math.round((opponent.current_hp / Math.max(1, opponent.max_hp)) * 100)}%</dd></div>
            <div><dt>ATK</dt><dd>{opponent.attack}</dd></div>
            <div><dt>DEF</dt><dd>{opponent.defense}</dd></div>
            <div><dt>SPD</dt><dd>{opponent.speed}</dd></div>
          </dl>
        </section>
      </div>
    </ModalShell>
  );
}

interface LogModalProps {
  logs: BattleLog[];
  onClose: () => void;
}

export function LogModal({ logs, onClose }: LogModalProps) {
  return (
    <ModalShell title="Histórico da Batalha" subtitle="Registro completo de todas as rodadas." onClose={onClose}>
      <ul className="log-history-list">
        {logs.map((entry) => (
          <li key={entry.id} className={`log-history-item log-history-item--${entry.actor.toLowerCase()}`}>
            <span className="log-turn-badge">T{entry.turn_number}</span>
            <span>{entry.message}</span>
          </li>
        ))}
      </ul>
    </ModalShell>
  );
}
