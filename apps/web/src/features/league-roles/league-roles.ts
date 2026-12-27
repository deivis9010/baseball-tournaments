import { LEAGUE_ROLES } from '@baseball-tournaments/contracts/baseball';

/**
 * The roles the super admin lists and assigns on the roles screen, in order. Managers are assigned on
 * each team (with a team scope), not here.
 */
export const ADMIN_LEAGUE_ROLES = [LEAGUE_ROLES.BOARD, LEAGUE_ROLES.SCORER] as const;

export type AdminLeagueRole = (typeof ADMIN_LEAGUE_ROLES)[number];
