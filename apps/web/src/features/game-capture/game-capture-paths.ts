import { tournamentGamesPath } from '../tournaments/tournament-labels';

/** Route param that carries the game id on the capture screen. */
export const GAME_ID_PARAM = 'gameId';

/** Last segment of the capture screen, under `tournaments/:tournamentId/games/:gameId`. */
export const CAPTURE_SEGMENT = 'capture';

/** Path of the capture screen of a game (assigned scorer). Ids are encoded: they come from the address. */
export function gameCapturePath(leagueId: string, tournamentId: string, gameId: string): string {
  return `${tournamentGamesPath(leagueId, tournamentId)}/${encodeURIComponent(gameId)}/${CAPTURE_SEGMENT}`;
}
