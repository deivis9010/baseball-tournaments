import { tournamentGamesPath } from '../tournaments/tournament-labels';

/** Last segment of the review screen, under `tournaments/:tournamentId/games/:gameId`. */
export const REVIEW_SEGMENT = 'review';

/** Path of the board's review of a game's result. Ids are encoded: they come from the address. */
export function gameReviewPath(leagueId: string, tournamentId: string, gameId: string): string {
  return `${tournamentGamesPath(leagueId, tournamentId)}/${encodeURIComponent(gameId)}/${REVIEW_SEGMENT}`;
}

/** Last segment of the board's correction of a published result, under `tournaments/:tournamentId/games/:gameId`. */
export const CORRECTION_SEGMENT = 'correction';

/** Path of the board's correction of a published result. Ids are encoded: they come from the address. */
export function gameCorrectionPath(leagueId: string, tournamentId: string, gameId: string): string {
  return `${tournamentGamesPath(leagueId, tournamentId)}/${encodeURIComponent(gameId)}/${CORRECTION_SEGMENT}`;
}
