import { leaguePath } from '../leagues/league-paths';

/** Last segment of the scorer's "my games" screen, under the league route. */
export const MY_GAMES_SEGMENT = 'my-games';

/** Path of "my games" in a league (scorer). The id is encoded: it comes from the address. */
export function myGamesPath(leagueId: string): string {
  return `${leaguePath(leagueId)}/${MY_GAMES_SEGMENT}`;
}
