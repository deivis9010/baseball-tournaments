import { LEAGUE_ROLES } from '@baseball-tournaments/contracts/baseball';
import { Injectable } from '@nestjs/common';
import { OrganizationsService } from '../../core/organizations/organizations.service';
import type { RoleMemberRecord } from '../../core/organizations/organizations.types';
import { LeagueContextService } from '../league/league-context.service';

/**
 * The scorers of a league, for the board to pick the scorer of a game. A scorer is a core membership of
 * the league with the `scorer` role (granted by a super admin); this service only fixes the role and
 * asks the core for the active accounts that hold it. It stores nothing of its own.
 *
 * Errors: missing organization (a super admin passes the route policy for any id) → 404
 * ORGANIZATION_NOT_FOUND.
 */
@Injectable()
export class ScorersService {
  constructor(
    private readonly leagueContext: LeagueContextService,
    private readonly organizations: OrganizationsService,
  ) {}

  /** The active scorer accounts of the league, sorted by display name, then email. */
  async list(leagueId: string): Promise<RoleMemberRecord[]> {
    await this.leagueContext.assertLeagueExists(leagueId);
    return this.organizations.listMembershipsOfRole(leagueId, LEAGUE_ROLES.SCORER);
  }
}
