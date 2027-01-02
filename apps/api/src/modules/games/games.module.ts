import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuditLogModule } from '../../core/audit-log/audit-log.module';
import { TransactionRunner } from '../../core/database/transaction-runner';
import { LeagueModule } from '../league/league.module';
import { TeamEntriesModule } from '../team-entries/team-entries.module';
import { TournamentsModule } from '../tournaments/tournaments.module';
import { UmpiresModule } from '../umpires/umpires.module';
import { VenuesModule } from '../venues/venues.module';
import { GamesController } from './games.controller';
import { GamesRepository } from './games.repository';
import { GamesService } from './games.service';
import { MyGamesController } from './my-games.controller';
import { MyGamesService } from './my-games.service';
import { Game, GameSchema } from './schemas/game.schema';

/**
 * The games of a tournament. Imports `TournamentsModule` (`lockOpenTournament`), `TeamEntriesModule`
 * (both sides with their teams), `VenuesModule` (`lockActiveVenue` and the venue's name) and
 * `UmpiresModule` (the umpire locks and names); none of them imports this one, so there is no module cycle.
 * `MyGamesController` serves the scorer's "my games" across the league's tournaments. Exports
 * `GamesService` for the result capture (`GameReportsModule`), which this module does not import.
 */
@Module({
  imports: [
    MongooseModule.forFeature([{ name: Game.name, schema: GameSchema }]),
    AuditLogModule,
    LeagueModule,
    TournamentsModule,
    TeamEntriesModule,
    VenuesModule,
    UmpiresModule,
  ],
  controllers: [GamesController, MyGamesController],
  providers: [GamesRepository, GamesService, MyGamesService, TransactionRunner],
  exports: [GamesService],
})
export class GamesModule {}
