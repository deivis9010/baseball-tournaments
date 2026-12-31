import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuditLogModule } from '../../core/audit-log/audit-log.module';
import { TransactionRunner } from '../../core/database/transaction-runner';
import { GamesModule } from '../games/games.module';
import { LeagueModule } from '../league/league.module';
import { PlayersModule } from '../players/players.module';
import { RostersModule } from '../rosters/rosters.module';
import { TournamentsModule } from '../tournaments/tournaments.module';
import { GameReportsController } from './game-reports.controller';
import { GameReportsRepository } from './game-reports.repository';
import { GameReportsService } from './game-reports.service';
import { GameReport, GameReportSchema } from './schemas/game-report.schema';

/**
 * The result reports of the games (the scorer's capture). Imports `TournamentsModule`
 * (`lockOpenTournament`), `GamesModule` (the game), `RostersModule` (both sides' roster entries) and
 * `PlayersModule` (their names), plus `AuditLogModule` for the submission; none of them imports this one, so there is no module cycle.
 */
@Module({
  imports: [
    MongooseModule.forFeature([{ name: GameReport.name, schema: GameReportSchema }]),
    AuditLogModule,
    LeagueModule,
    TournamentsModule,
    GamesModule,
    RostersModule,
    PlayersModule,
  ],
  controllers: [GameReportsController],
  providers: [GameReportsRepository, GameReportsService, TransactionRunner],
})
export class GameReportsModule {}
