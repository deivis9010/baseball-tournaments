import { Module } from '@nestjs/common';
import { LeagueContextService } from './league-context.service';
import { TeamAccessService } from './team-access.service';

/**
 * Base of the baseball domain: the league context and the team access checks (`TeamAccessService`)
 * the other domain modules use. Needs `OrganizationsService`, which `OrganizationsModule` provides globally.
 */
@Module({
  providers: [LeagueContextService, TeamAccessService],
  exports: [LeagueContextService, TeamAccessService],
})
export class LeagueModule {}
