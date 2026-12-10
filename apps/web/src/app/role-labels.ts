import { LEAGUE_ROLES, type LeagueRole } from '@baseball-tournaments/contracts/baseball';

import type { RoleLabelResolver } from '../core/auth/role-labels';
import type { TranslationKey } from '../core/i18n/types';

/** Text of each league role. A role without a text fails typecheck. */
const LEAGUE_ROLE_LABELS: Readonly<Record<LeagueRole, TranslationKey>> = {
  [LEAGUE_ROLES.BOARD]: 'roles.board',
  [LEAGUE_ROLES.SCORER]: 'roles.scorer',
  [LEAGUE_ROLES.MANAGER]: 'roles.manager',
};

const KNOWN_LEAGUE_ROLES: readonly string[] = Object.values(LEAGUE_ROLES);

function isLeagueRole(role: string): role is LeagueRole {
  return KNOWN_LEAGUE_ROLES.includes(role);
}

/**
 * Names the organization roles for the generic "my account" page: the organizations of this app are
 * leagues, so their roles are the league roles. Any other value gets the page's generic text.
 */
export const leagueRoleLabel: RoleLabelResolver = (role) => (isLeagueRole(role) ? LEAGUE_ROLE_LABELS[role] : undefined);
