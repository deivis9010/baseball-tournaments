import { Module } from '@nestjs/common';
import { LeagueContextService } from './league-context.service';

/**
 * Base of the baseball domain: the league context the other domain modules use. Needs
 * `OrganizationsService`, which `OrganizationsModule` provides globally.
 */
@Module({
  providers: [LeagueContextService],
  exports: [LeagueContextService],
})
export class LeagueModule {}
