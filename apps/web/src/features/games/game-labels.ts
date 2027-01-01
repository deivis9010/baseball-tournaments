import {
  GAME_RESULT_CHANGE_REASONS,
  GAME_STATUSES,
  type GameChange,
  type GameChangeField,
  type GameResultChangeReason,
  type GameResponse,
  type GameStatus,
  leagueDateTimeOf,
  type LeagueDateTime,
} from '@baseball-tournaments/contracts/baseball';

import type { TranslationKey } from '../../core/i18n/types';
import type { GameStatusTarget } from './game-status';

/** Text of each game status. A status without a text fails typecheck. */
export const GAME_STATUS_TEXTS: Readonly<Record<GameStatus, TranslationKey>> = {
  scheduled: 'games.status.scheduled',
  postponed: 'games.status.postponed',
  cancelled: 'games.status.cancelled',
  submitted: 'games.status.submitted',
  returned: 'games.status.returned',
  published: 'games.status.published',
};

/** Text of the status badge of a game: a postponed game says its date is to be defined again. */
export const GAME_BADGE_TEXTS: Readonly<Record<GameStatus, TranslationKey>> = {
  scheduled: 'games.status.scheduled',
  postponed: 'games.badge.postponed',
  cancelled: 'games.status.cancelled',
  submitted: 'games.status.submitted',
  returned: 'games.status.returned',
  published: 'games.status.published',
};

/** Text of the button that moves a game to each status ("Reprogramar" puts a postponed one back). */
export const GAME_STATUS_ACTION_TEXTS: Readonly<Record<GameStatusTarget, TranslationKey>> = {
  scheduled: 'games.statusChange.scheduled.action',
  postponed: 'games.statusChange.postponed.action',
  cancelled: 'games.statusChange.cancelled.action',
};

/** Whether a stored value is a game status (a history value comes from the API as text). */
export function isGameStatus(value: string): value is GameStatus {
  return (Object.values(GAME_STATUSES) as readonly string[]).includes(value);
}

/**
 * Bootstrap color of the status badge; the badge always carries its text too. A result in review is
 * `info` (submitted) or `warning` (returned to the scorer); a published one is `primary`.
 */
export const GAME_STATUS_VARIANTS: Readonly<
  Record<GameStatus, 'success' | 'warning' | 'secondary' | 'info' | 'primary'>
> = {
  scheduled: 'success',
  postponed: 'warning',
  cancelled: 'secondary',
  submitted: 'info',
  returned: 'warning',
  published: 'primary',
};

/** Statuses whose badge color is light, so the badge needs dark text to keep its contrast. */
export const GAME_DARK_TEXT_STATUSES: readonly GameStatus[] = ['postponed', 'submitted', 'returned'];

/** The games of one league date. */
export interface GameDay {
  /** Calendar date `YYYY-MM-DD` on the league's wall clock. */
  readonly date: string;
  readonly games: readonly GameResponse[];
}

/**
 * The games grouped by their league date (`startDate`), days and games in start order (by date and
 * time, as text: both are zero-padded), whatever order they came in.
 */
export function groupGamesByDate(games: readonly GameResponse[]): GameDay[] {
  const keyOf = (game: GameResponse): string => `${game.startDate} ${game.startTime}`;
  const sorted = [...games].sort((a, b) => (keyOf(a) < keyOf(b) ? -1 : keyOf(a) > keyOf(b) ? 1 : 0));
  const days = new Map<string, GameResponse[]>();
  for (const game of sorted) {
    const day = days.get(game.startDate);
    if (day === undefined) {
      days.set(game.startDate, [game]);
    } else {
      day.push(game);
    }
  }
  return [...days].map(([date, dayGames]) => ({ date, games: dayGames }));
}

/** Name of each field of the history. A field without a name fails typecheck. */
export const GAME_CHANGE_FIELD_TEXTS: Readonly<Record<GameChangeField, TranslationKey>> = {
  startsAt: 'games.history.fields.startsAt',
  venueId: 'games.history.fields.venueId',
  homeEntryId: 'games.history.fields.homeEntryId',
  awayEntryId: 'games.history.fields.awayEntryId',
  status: 'games.history.fields.status',
  result: 'games.history.fields.result',
};

/** Names the screen knows, to write the ids of the history for people. */
export interface GameNames {
  /** Team name by team entry id. */
  readonly teams: ReadonlyMap<string, string>;
  /** Venue name by venue id. */
  readonly venues: ReadonlyMap<string, string>;
}

/**
 * The names of the teams and venues of the games on screen, plus the entries and venues of the form when
 * the account loaded them. An id of the history that is in none of them is drawn with a generic text.
 */
export function gameNamesOf(
  games: readonly GameResponse[],
  entries: readonly { readonly id: string; readonly team: { readonly name: string } }[],
  venues: readonly { readonly id: string; readonly name: string }[],
): GameNames {
  const teams = new Map<string, string>();
  const venueNames = new Map<string, string>();
  for (const game of games) {
    teams.set(game.home.entryId, game.home.team.name);
    teams.set(game.away.entryId, game.away.team.name);
    venueNames.set(game.venue.id, game.venue.name);
  }
  for (const entry of entries) {
    teams.set(entry.id, entry.team.name);
  }
  for (const venue of venues) {
    venueNames.set(venue.id, venue.name);
  }
  return { teams, venues: venueNames };
}

/** The league date and time of an ISO instant, or `undefined` for a value that is not one. */
export function leagueDateTimeOfInstant(instant: string): LeagueDateTime | undefined {
  const time = Date.parse(instant);
  return Number.isNaN(time) ? undefined : leagueDateTimeOf(new Date(time));
}

/** The changes of one edit: they share the instant and the reason. */
export interface GameChangeGroup {
  readonly at: string;
  readonly reason: string;
  readonly changes: readonly GameChange[];
}

/**
 * The history grouped by edit (consecutive items with the same `at` and `reason`), newest edit first;
 * inside an edit the fields keep the API's order (status first, then start, venue, home, away).
 */
export function groupGameChanges(history: readonly GameChange[]): GameChangeGroup[] {
  const groups: { at: string; reason: string; changes: GameChange[] }[] = [];
  for (const change of history) {
    const last = groups.at(-1);
    if (last?.at === change.at && last.reason === change.reason) {
      last.changes.push(change);
    } else {
      groups.push({ at: change.at, reason: change.reason, changes: [change] });
    }
  }
  return groups.reverse();
}

/**
 * Text of each reason code the result flow writes in a game's history. A new code without a text fails
 * typecheck (`satisfies`), so the history never shows a raw code of the app.
 */
export const GAME_RESULT_REASON_TEXTS = {
  resultSubmitted: 'games.history.resultSubmitted',
  resultReturned: 'games.history.resultReturned',
  resultPublished: 'games.history.resultPublished',
  resultCorrected: 'games.history.resultCorrected',
} as const satisfies Readonly<Record<GameResultChangeReason, TranslationKey>>;

const RESULT_REASONS: readonly string[] = Object.values(GAME_RESULT_CHANGE_REASONS);

/** Whether a history reason is a code of the result flow (and not a person's text). */
export function isGameResultChangeReason(reason: string): reason is GameResultChangeReason {
  return RESULT_REASONS.includes(reason);
}
