/**
 * Baseball domain contracts (league roles; tournaments, teams, games... as the domain modules start
 * sharing request and response shapes). This entry may import `../core`, never the other way round.
 */
export { LEAGUE_ROLES } from './roles.js';
export type { LeagueMembership, LeagueRole } from './roles.js';
