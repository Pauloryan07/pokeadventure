import { Gender, OpponentType, PlayerPokemon } from '../types/battle';
import { HpBar } from './HpBar';

function GenderBadge({ gender }: { gender: Gender }) {
  if (gender === 'M') return <span className="gender-badge gender-badge--m" title="Macho">♂</span>;
  if (gender === 'F') return <span className="gender-badge gender-badge--f" title="Fêmea">♀</span>;
  return null;
}

interface OpponentCardProps {
  pokemon: PlayerPokemon;
  displayedHp: number;
  opponentType: OpponentType;
  opponentTeam: PlayerPokemon[];
}

export function OpponentStatusCard({
  pokemon,
  displayedHp,
  opponentType,
  opponentTeam,
}: OpponentCardProps) {
  return (
    <div className="hud-card hud-card--opponent">
      <div className="hud-card-top">
        <div className="hud-name-group">
          <span className="hud-name">{pokemon.nickname}</span>
          <GenderBadge gender={pokemon.gender} />
          <span className="hud-tag">
            {opponentType === 'WILD' ? 'Selvagem' : 'Treinador'}
          </span>
        </div>
        <span className="hud-level">Lv. {pokemon.level}</span>
      </div>

      <HpBar current={displayedHp} max={pokemon.max_hp} />

      <div className="hud-card-bottom">
        <div className="hud-types">
          <span className={`type-pill type-${pokemon.species.type_primary.toLowerCase()}`}>
            {pokemon.species.type_primary}
          </span>
          {pokemon.species.type_secondary && (
            <span className={`type-pill type-${pokemon.species.type_secondary.toLowerCase()}`}>
              {pokemon.species.type_secondary}
            </span>
          )}
        </div>

        {opponentType === 'TRAINER' && (
          <div className="team-dots" title="Equipe do oponente">
            {opponentTeam.map((member) => (
              <span
                key={member.id}
                className={`team-dot ${member.current_hp > 0 ? 'team-dot--alive' : 'team-dot--fainted'}`}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

interface PlayerCardProps {
  pokemon: PlayerPokemon;
  displayedHp: number;
}

export function PlayerStatusCard({ pokemon, displayedHp }: PlayerCardProps) {
  return (
    <div className="hud-card hud-card--player">
      <div className="hud-player-icon-wrap">
        <img
          src={pokemon.species.sprite_icon_url}
          alt={pokemon.nickname}
          className="hud-player-icon"
        />
      </div>
      <div className="hud-player-body">
        <div className="hud-card-top">
          <div className="hud-name-group">
            <span className="hud-name">{pokemon.nickname}</span>
            <GenderBadge gender={pokemon.gender} />
          </div>
          <span className="hud-level">Lv. {pokemon.level}</span>
        </div>

        <HpBar current={displayedHp} max={pokemon.max_hp} />

        <div className="hud-card-bottom">
          <div className="hud-types">
            <span className={`type-pill type-${pokemon.species.type_primary.toLowerCase()}`}>
              {pokemon.species.type_primary}
            </span>
            {pokemon.species.type_secondary && (
              <span className={`type-pill type-${pokemon.species.type_secondary.toLowerCase()}`}>
                {pokemon.species.type_secondary}
              </span>
            )}
          </div>
          <span className="hud-hp-numeric">
            {Math.max(0, displayedHp)} / {pokemon.max_hp}
          </span>
        </div>
      </div>
    </div>
  );
}
