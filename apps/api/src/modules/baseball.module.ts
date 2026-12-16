import { Module } from '@nestjs/common';
import { CategoriesModule } from './categories/categories.module';
import { LeagueModule } from './league/league.module';
import { SeasonsModule } from './seasons/seasons.module';
import { TournamentsModule } from './tournaments/tournaments.module';
import { VenuesModule } from './venues/venues.module';

/**
 * Every module of the baseball domain, so the composition root registers the domain with one import.
 * Later areas (teams) are added here.
 */
@Module({
  imports: [LeagueModule, CategoriesModule, SeasonsModule, TournamentsModule, VenuesModule],
})
export class BaseballModule {}
