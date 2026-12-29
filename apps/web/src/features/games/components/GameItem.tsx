import type { GameResponse, GameSide } from '@baseball-tournaments/contracts/baseball';
import Badge from 'react-bootstrap/Badge';

import { useTranslation } from '../../../core/i18n/use-translation';
import { ActionButton } from '../../../core/ui/ActionButton';
import { hexColorOf } from '../../teams/team-form';
import { gameAnchorId } from '../game-form';
import { GAME_STATUS_TEXTS, GAME_STATUS_VARIANTS, type GameNames } from '../game-labels';
import { GameHistory } from './GameHistory';

export interface GameItemProps {
  game: GameResponse;
  /** Names of the teams and venues the screen knows, for the history. */
  names: GameNames;
  /** Opens the edit form; absent for an account that may not edit. Never offered for a cancelled game. */
  onEdit?: () => void;
}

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

/**
 * One game of the list: its league time and status (a badge with text, not color alone), the home and
 * the away team, each with a bar in its primary color, and the venue. The date is the heading of its
 * group, so the item only shows the time. Below them, the history of changes for every member and, for
 * the board, "Editar" (not for a cancelled game, which no longer changes). Its id (`game-<id>`) is the target of the "View game" link of a
 * double booking; `tabIndex={-1}` lets the page move the focus to it without adding it to the Tab order.
 */
export function GameItem({ game, names, onEdit }: GameItemProps) {
  const { t } = useTranslation();

  return (
    <li id={gameAnchorId(game.id)} tabIndex={-1} className="list-group-item py-3">
      <div className="d-flex flex-wrap align-items-center gap-2 mb-2">
        <span className="fw-semibold game-time">{game.startTime}</span>
        {/* The space keeps the text readable ("10:00 Programado"); flex hides it. */}{' '}
        <Badge bg={GAME_STATUS_VARIANTS[game.status]} text={game.status === 'postponed' ? 'dark' : undefined}>
          {t(GAME_STATUS_TEXTS[game.status])}
        </Badge>
      </div>
      <TeamLine side={game.home} role={t('games.home')} />
      <TeamLine side={game.away} role={t('games.away')} />
      <p className="mb-0 mt-2 small text-body-secondary text-break">{t('games.venue', { name: game.venue.name })}</p>
      <GameHistory history={game.changeHistory} names={names} />
      {onEdit === undefined || game.status === 'cancelled' ? null : (
        <ActionButton
          icon="edit"
          className="mt-2"
          onClick={onEdit}
          aria-label={t('games.editLabel', { home: game.home.team.name, away: game.away.team.name })}
        >
          {t('games.edit')}
        </ActionButton>
      )}
    </li>
  );
}
