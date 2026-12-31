import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuditLogModule } from '../../core/audit-log/audit-log.module';
import { TransactionRunner } from '../../core/database/transaction-runner';
import { LeagueModule } from '../league/league.module';
import { PlayersModule } from '../players/players.module';
import { TeamEntriesModule } from '../team-entries/team-entries.module';
import { TeamsModule } from '../teams/teams.module';
import { TournamentsModule } from '../tournaments/tournaments.module';
import { PlayerRosterEntriesController } from './player-roster-entries.controller';
import { RostersController } from './rosters.controller';
import { RostersRepository } from './rosters.repository';
import { RostersService } from './rosters.service';
import { RosterEntry, RosterEntrySchema } from './schemas/roster-entry.schema';

/**
 * The roster entries of a team entry. Imports `TournamentsModule` (`lockOpenTournament`),
 * `TeamEntriesModule` (the entry), `TeamsModule` (team names of a player's history) and `PlayersModule` (players and their CURP created with a proposal,
 * `lockForRoster`); none imports this one. The players module gets its roster check from
 * `RosterUsageModule`, so there is no module cycle. Exports `RostersService` for the result capture
 * (`GameReportsModule`), which this module does not import.
 */
@Module({
  imports: [
    MongooseModule.forFeature([{ name: RosterEntry.name, schema: RosterEntrySchema }]),
    AuditLogModule,
    LeagueModule,
    TournamentsModule,
    TeamEntriesModule,
    TeamsModule,
    PlayersModule,
  ],
  controllers: [RostersController, PlayerRosterEntriesController],
  providers: [RostersRepository, RostersService, TransactionRunner],
  exports: [RostersService],
})
export class RostersModule {}
