import { Module } from '@nestjs/common';
import { AppearancesModule } from './appearances/appearances.module';
import { CategoriesModule } from './categories/categories.module';
import { GameReportsModule } from './game-reports/game-reports.module';
import { GamesModule } from './games/games.module';
import { LeagueModule } from './league/league.module';
import { PlayersModule } from './players/players.module';
import { RostersModule } from './rosters/rosters.module';
import { ScorersModule } from './scorers/scorers.module';
import { SeasonsModule } from './seasons/seasons.module';
import { TeamEntriesModule } from './team-entries/team-entries.module';
import { TeamManagersModule } from './team-managers/team-managers.module';
import { TeamsModule } from './teams/teams.module';
import { TournamentsModule } from './tournaments/tournaments.module';
import { UmpiresModule } from './umpires/umpires.module';
import { VenuesModule } from './venues/venues.module';

/**
 * Every module of the baseball domain, so the composition root registers the domain with one import.
 * Later areas are added here.
 */
@Module({
  imports: [
    LeagueModule,
    CategoriesModule,
    SeasonsModule,
    TournamentsModule,
    VenuesModule,
    UmpiresModule,
    TeamsModule,
    TeamEntriesModule,
    TeamManagersModule,
    PlayersModule,
    RostersModule,
    GamesModule,
    GameReportsModule,
    AppearancesModule,
    ScorersModule,
  ],
})
export class BaseballModule {}
