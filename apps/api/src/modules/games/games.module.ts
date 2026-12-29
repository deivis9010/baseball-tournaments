import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuditLogModule } from '../../core/audit-log/audit-log.module';
import { TransactionRunner } from '../../core/database/transaction-runner';
import { LeagueModule } from '../league/league.module';
import { TeamEntriesModule } from '../team-entries/team-entries.module';
import { TournamentsModule } from '../tournaments/tournaments.module';
import { VenuesModule } from '../venues/venues.module';
import { GamesController } from './games.controller';
import { GamesRepository } from './games.repository';
import { GamesService } from './games.service';
import { Game, GameSchema } from './schemas/game.schema';

/**
 * The games of a tournament. Imports `TournamentsModule` (`lockOpenTournament`), `TeamEntriesModule`
 * (both sides with their teams) and `VenuesModule` (`lockActiveVenue` and the venue's name); none of
 * them imports this one, so there is no module cycle.
 */
@Module({
  imports: [
    MongooseModule.forFeature([{ name: Game.name, schema: GameSchema }]),
    AuditLogModule,
    LeagueModule,
    TournamentsModule,
    TeamEntriesModule,
    VenuesModule,
  ],
  controllers: [GamesController],
  providers: [GamesRepository, GamesService, TransactionRunner],
})
export class GamesModule {}
