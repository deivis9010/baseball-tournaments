import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuditLogModule } from '../../core/audit-log/audit-log.module';
import { TransactionRunner } from '../../core/database/transaction-runner';
import { LeagueModule } from '../league/league.module';
import { TeamsModule } from '../teams/teams.module';
import { TournamentsModule } from '../tournaments/tournaments.module';
import { TeamEntry, TeamEntrySchema } from './schemas/team-entry.schema';
import { TeamEntriesController } from './team-entries.controller';
import { TeamEntriesRepository } from './team-entries.repository';
import { TeamEntriesService } from './team-entries.service';

/**
 * The teams registered in a tournament (team entries). Imports `TournamentsModule` and `TeamsModule` for
 * `lockOpenTournament`, `lockActiveTeam` and the teams an entry shows; neither imports this one, so
 * there is no module cycle. Exports `TeamEntriesService` for the games (`findViews`) and the teams a manager manages
 * (`TeamManagersModule`). Rosters will hang off an entry.
 */
@Module({
  imports: [
    MongooseModule.forFeature([{ name: TeamEntry.name, schema: TeamEntrySchema }]),
    AuditLogModule,
    LeagueModule,
    TournamentsModule,
    TeamsModule,
  ],
  controllers: [TeamEntriesController],
  providers: [TeamEntriesRepository, TeamEntriesService, TransactionRunner],
  exports: [TeamEntriesService],
})
export class TeamEntriesModule {}
