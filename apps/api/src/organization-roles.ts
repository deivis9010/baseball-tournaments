import { LEAGUE_ROLES } from '@baseball-tournaments/contracts/baseball';
import type { OrganizationRolesOptions } from './core/organizations/organizations.types';

/**
 * Composition: the core treats organization roles as opaque strings; the app registers the league
 * roles (`board` administers and may assign team managers: `manager` is delegable). Shared by `AppModule` and the command-line entry points, which live
 * outside `core/` and so may import the baseball contracts.
 */
export const ORGANIZATION_ROLES_OPTIONS: OrganizationRolesOptions = {
  roles: Object.values(LEAGUE_ROLES),
  adminRoles: [LEAGUE_ROLES.BOARD],
  delegableRoles: [LEAGUE_ROLES.MANAGER],
};
