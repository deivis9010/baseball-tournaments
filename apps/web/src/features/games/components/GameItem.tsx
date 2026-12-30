import { type GameResponse, type GameSide, isGameResultLocked } from '@baseball-tournaments/contracts/baseball';
import Badge from 'react-bootstrap/Badge';

import { useTranslation } from '../../../core/i18n/use-translation';
import { ActionButton } from '../../../core/ui/ActionButton';
import type { ActionIconName } from '../../../core/ui/ActionIcon';
import { hexColorOf } from '../../teams/team-form';
import { gameAnchorId } from '../game-form';
import {
  GAME_BADGE_TEXTS,
  GAME_DARK_TEXT_STATUSES,
  GAME_STATUS_ACTION_TEXTS,
  GAME_STATUS_VARIANTS,
  type GameNames,
} from '../game-labels';
import { type GameStatusTarget, statusTargetsOf } from '../game-status';
import { GameHistory } from './GameHistory';

export interface GameItemProps {
  game: GameResponse;
  /** Names of the teams and venues the screen knows, for the history. */
  names: GameNames;
  /**
   * Opens the edit form; absent for an account that may not edit. Never offered for a cancelled game or
   * one whose result is in review (`submitted`, `returned`, `published`).
   */
  onEdit?: () => void;
  /**
   * Opens the confirmation of a status change; absent for an account that may not change it. The item
   * offers the changes `GAME_STATUS_TRANSITIONS` allows from the game's status.
   */
  onStatusChange?: (target: GameStatusTarget) => void;
}

/** Icon of the button of each status change. */
const STATUS_ACTION_ICONS: Readonly<Record<GameStatusTarget, ActionIconName>> = {
  postponed: 'pause',
  scheduled: 'play',
  cancelled: 'close',
};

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
 * the away team, each with a bar in its primary color, the venue and, when assigned, the umpires' names and the scorer (the API only sends the scorer to the board and the super admin). The date is the heading of its
 * group, so the item only shows the time. Below them, the history of changes for every member and, for
 * the board, "Editar" and the status changes the game allows ("Posponer", "Reprogramar", "Cancelar"),
 * none for a cancelled game, which no longer changes, nor for one whose result is in review (its schedule
 * is locked). A postponed game's badge says its date is to be
 * defined. Its id (`game-<id>`) is the target of the "View game" link of a
 * double booking; `tabIndex={-1}` lets the page move the focus to it without adding it to the Tab order.
 */
export function GameItem({ game, names, onEdit, onStatusChange }: GameItemProps) {
  const { t } = useTranslation();
  const teams = { home: game.home.team.name, away: game.away.team.name };
  const editable = onEdit !== undefined && game.status !== 'cancelled' && !isGameResultLocked(game.status);
  const targets = onStatusChange === undefined ? [] : statusTargetsOf(game);

  return (
    <li id={gameAnchorId(game.id)} tabIndex={-1} className="list-group-item py-3">
      <div className="d-flex flex-wrap align-items-center gap-2 mb-2">
        <span className="fw-semibold game-time">{game.startTime}</span>
        {/* The space keeps the text readable ("10:00 Programado"); flex hides it. */}{' '}
        <Badge
          bg={GAME_STATUS_VARIANTS[game.status]}
          text={GAME_DARK_TEXT_STATUSES.includes(game.status) ? 'dark' : undefined}
        >
          {t(GAME_BADGE_TEXTS[game.status])}
        </Badge>
      </div>
      <TeamLine side={game.home} role={t('games.home')} />
      <TeamLine side={game.away} role={t('games.away')} />
      <p className="mb-0 mt-2 small text-body-secondary text-break">{t('games.venue', { name: game.venue.name })}</p>
      {game.umpires.length === 0 ? null : (
        <p className="mb-0 small text-body-secondary text-break">
          {t('games.umpires', { names: game.umpires.map(({ name }) => name).join(', ') })}
        </p>
      )}
      {game.scorer === undefined ? null : (
        <p className="mb-0 small text-body-secondary text-break">
          {t('games.scorer', { name: game.scorer.displayName ?? game.scorer.email })}
        </p>
      )}
      <GameHistory history={game.changeHistory} names={names} />
      {editable || targets.length > 0 ? (
        <div className="action-group mt-2">
          {editable ? (
            <ActionButton icon="edit" onClick={onEdit} aria-label={t('games.editLabel', teams)}>
              {t('games.edit')}
            </ActionButton>
          ) : null}
          {targets.map((target) => (
            <ActionButton
              key={target}
              icon={STATUS_ACTION_ICONS[target]}
              variant={target === 'cancelled' ? 'danger' : 'outline'}
              onClick={() => onStatusChange?.(target)}
              aria-label={t('games.statusChange.actionLabel', {
                action: t(GAME_STATUS_ACTION_TEXTS[target]),
                ...teams,
              })}
            >
              {t(GAME_STATUS_ACTION_TEXTS[target])}
            </ActionButton>
          ))}
        </div>
      ) : null}
    </li>
  );
}
