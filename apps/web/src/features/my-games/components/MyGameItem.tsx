import '../../games/games.css';

import { type GameSide, isGameCapturable, type MyGameResponse } from '@baseball-tournaments/contracts/baseball';

import { formatCalendarDate } from '../../../core/dates/calendar-date';
import { useTranslation } from '../../../core/i18n/use-translation';
import { ActionLink } from '../../../core/ui/ActionButton';
import { gameCapturePath } from '../../game-capture/game-capture-paths';
import { useLeague } from '../../leagues/league-context';
import { hexColorOf } from '../../teams/team-form';

interface TeamLineProps {
  side: GameSide;
  /** "Local" or "Visitante", read before the team's name. */
  role: string;
}

/** One side of the game: a bar in the team's primary color (decorative) and its role and name in text. */
function TeamLine({ side, role }: TeamLineProps) {
  // Only a valid `#rrggbb` reaches the style; otherwise the bar keeps the neutral color.
  const hex = hexColorOf(side.team.colors.primary);
  return (
    <div className="d-flex align-items-center gap-2">
      <span aria-hidden="true" className="game-team-bar" style={hex ? { backgroundColor: hex } : undefined} />
      <span className="small text-body-secondary">{role}</span>
      <span className="fw-semibold text-break">{side.team.name}</span>
    </div>
  );
}

export interface MyGameItemProps {
  game: MyGameResponse;
}

/**
 * One game of "my games": its league date and time (the league's wall clock, as the games list shows
 * it), the home and the away team with a bar in their primary color, the venue and the tournament. The
 * group it sits in says its status, so it has no badge. A game to capture or returned links to its
 * capture ("Capturar"); the link's name also says which game, so the links of a list differ.
 */
export function MyGameItem({ game }: MyGameItemProps) {
  const { t, locale } = useTranslation();
  const league = useLeague();
  const date = formatCalendarDate(game.startDate, locale);

  return (
    <li className="list-group-item py-3">
      <p className="fw-semibold game-time mb-2">{t('myGames.when', { date, time: game.startTime })}</p>
      <TeamLine side={game.home} role={t('myGames.home')} />
      <TeamLine side={game.away} role={t('myGames.away')} />
      <p className="mb-0 mt-2 small text-body-secondary text-break">{t('myGames.venue', { name: game.venue.name })}</p>
      <p className="mb-0 small text-body-secondary text-break">
        {t('myGames.tournament', { name: game.tournament.name })}
      </p>
      {isGameCapturable(game.status) ? (
        <ActionLink
          to={gameCapturePath(league.id, game.tournament.id, game.id)}
          icon="edit"
          className="mt-3"
          aria-label={t('myGames.captureLabel', { away: game.away.team.name, home: game.home.team.name, date })}
        >
          {t('myGames.capture')}
        </ActionLink>
      ) : null}
    </li>
  );
}
