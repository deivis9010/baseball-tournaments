import type { GameResponse, GameStatus } from '@baseball-tournaments/contracts/baseball';

import type { TranslationKey } from '../../core/i18n/types';

/** Text of each game status. A status without a text fails typecheck. */
export const GAME_STATUS_TEXTS: Readonly<Record<GameStatus, TranslationKey>> = {
  scheduled: 'games.status.scheduled',
  postponed: 'games.status.postponed',
  cancelled: 'games.status.cancelled',
};

/** Bootstrap color of the status badge; the badge always carries its text too. */
export const GAME_STATUS_VARIANTS: Readonly<Record<GameStatus, 'success' | 'warning' | 'secondary'>> = {
  scheduled: 'success',
  postponed: 'warning',
  cancelled: 'secondary',
};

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
