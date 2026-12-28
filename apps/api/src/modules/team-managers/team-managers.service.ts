import { LEAGUE_ROLES, LEAGUE_SCOPE_TYPES } from '@baseball-tournaments/contracts/baseball';
import type { MembershipScope, PaginatedResponse } from '@baseball-tournaments/contracts/core';
import { Injectable } from '@nestjs/common';
import type { PageRequest } from '../../common/database/page';
import type { AuditContext } from '../../core/audit-log/audit-actor';
import { TransactionRunner } from '../../core/database/transaction-runner';
import { OrganizationsService } from '../../core/organizations/organizations.service';
import type {
  ActiveAccountRecord,
  DelegatedMembershipFilter,
  DelegatedMembershipRecord,
} from '../../core/organizations/organizations.types';
import { LeagueContextService } from '../league/league-context.service';
import { TeamsService } from '../teams/teams.service';
import type { AssignTeamManagerInput } from './team-managers.types';

/**
 * The managers of a team, assigned by the board. A manager is a core membership of the delegable role
 * `manager` scoped to the team (`{ type: 'team', id }`, the team's stored lowercase id): the core finds
 * the account, writes the membership and its audit entry (`membership.created` / `membership.deleted`,
 * field names only); this service checks the team and fixes role and scope, so a request can never
 * grant another role or scope.
 *
 * Every method takes the league of the route first and reads the team filtered by it, so a team of
 * another league is the same 404 as a missing one. Accounts are created by a super admin only; this
 * only links an existing, active account.
 *
 * Assigning runs in one transaction: it checks the league, locks the team (`lockActiveTeam`, so a
 * concurrent deactivation conflicts instead of both committing) and calls the core with the same
 * session. The unique membership index decides a duplicate.
 *
 * Errors: missing organization → 404 ORGANIZATION_NOT_FOUND; missing team → 404 TEAM_NOT_FOUND; inactive
 * team (assign only) → 409 TEAM_INACTIVE; no active account with that email → 404 USER_NOT_FOUND; already
 * manager of the team → 409 MEMBERSHIP_EXISTS; a membership that is not a manager of this team → 404
 * MEMBERSHIP_NOT_FOUND.
 */
@Injectable()
export class TeamManagersService {
  constructor(
    private readonly organizations: OrganizationsService,
    private readonly leagueContext: LeagueContextService,
    private readonly teams: TeamsService,
    private readonly transactions: TransactionRunner,
  ) {}

  /** Makes the account with `input.email` a manager of an active team of the league. */
  async assign(
    leagueId: string,
    teamId: string,
    input: AssignTeamManagerInput,
    context: AuditContext,
  ): Promise<DelegatedMembershipRecord> {
    return this.transactions.run(async (session) => {
      await this.leagueContext.assertLeagueExists(leagueId, session);
      const team = await this.teams.lockActiveTeam(leagueId, teamId, session);
      return this.organizations.addDelegatedMembership(
        leagueId,
        { email: input.email, ...managersOf(team.id) },
        context,
        session,
      );
    });
  }

  /**
   * The active account with `email`, so the board can check it before assigning it. Reads only: the team
   * may be inactive, and a missing team or league is the same 404 as on the other routes.
   */
  async findCandidate(leagueId: string, teamId: string, email: string): Promise<ActiveAccountRecord> {
    await this.leagueContext.assertLeagueExists(leagueId);
    await this.teams.findById(leagueId, teamId);
    return this.organizations.findActiveAccount(leagueId, email);
  }

  /** Removes a manager of the team (the team may be inactive); any other membership answers 404. */
  async remove(leagueId: string, teamId: string, membershipId: string, context: AuditContext): Promise<void> {
    const team = await this.teams.findById(leagueId, teamId);
    await this.organizations.removeDelegatedMembership(leagueId, membershipId, managersOf(team.id), context);
  }

  /** One page of the team's managers, oldest assignment first, each with its account. */
  async findPage(
    leagueId: string,
    teamId: string,
    request: PageRequest,
  ): Promise<PaginatedResponse<DelegatedMembershipRecord>> {
    const team = await this.teams.findById(leagueId, teamId);
    return this.organizations.listDelegatedMemberships(leagueId, managersOf(team.id), request);
  }
}

/** The role and scope of the managers of a team; `teamId` is the stored (lowercase) id. */
function managersOf(teamId: string): DelegatedMembershipFilter & { readonly scope: MembershipScope } {
  return { role: LEAGUE_ROLES.MANAGER, scope: { type: LEAGUE_SCOPE_TYPES.TEAM, id: teamId } };
}
