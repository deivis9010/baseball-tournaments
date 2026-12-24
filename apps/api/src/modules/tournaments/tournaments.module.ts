import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuditLogModule } from '../../core/audit-log/audit-log.module';
import { TransactionRunner } from '../../core/database/transaction-runner';
import { CategoriesModule } from '../categories/categories.module';
import { LeagueModule } from '../league/league.module';
import { SeasonsModule } from '../seasons/seasons.module';
import { TeamEntryUsageModule } from '../team-entries/usage/team-entry-usage.module';
import { Tournament, TournamentSchema } from './schemas/tournament.schema';
import { TournamentsController } from './tournaments.controller';
import { TournamentsRepository } from './tournaments.repository';
import { TournamentsService } from './tournaments.service';

/**
 * The league's tournaments. Imports `SeasonsModule` and `CategoriesModule` for `lockOpenSeason` and
 * `lockActiveCategory`; those modules get their usage checks from `TournamentUsageModule` instead of
 * importing this one, so there is no module cycle. Exports `TournamentsService` so team entries can call
 * `lockOpenTournament` inside their transactions. `TOURNAMENT_TEAM_USAGE` (delete → 409
 * TOURNAMENT_HAS_TEAMS) comes from `TeamEntryUsageModule`, not from `TeamEntriesModule`, so the modules do
 * not import each other.
 */
@Module({
  imports: [
    MongooseModule.forFeature([{ name: Tournament.name, schema: TournamentSchema }]),
    AuditLogModule,
    LeagueModule,
    SeasonsModule,
    CategoriesModule,
    TeamEntryUsageModule,
  ],
  controllers: [TournamentsController],
  providers: [TournamentsRepository, TournamentsService, TransactionRunner],
  exports: [TournamentsService],
})
export class TournamentsModule {}
