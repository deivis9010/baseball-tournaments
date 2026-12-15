import { Module } from '@nestjs/common';
import { LeagueModule } from './league/league.module';

/**
 * Every module of the baseball domain, so the composition root registers the domain with one import.
 * Later areas (categories, seasons, tournaments, venues, teams) are added here.
 */
@Module({
  imports: [LeagueModule],
})
export class BaseballModule {}
