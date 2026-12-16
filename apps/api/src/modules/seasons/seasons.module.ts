import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuditLogModule } from '../../core/audit-log/audit-log.module';
import { TransactionRunner } from '../../core/database/transaction-runner';
import { LeagueModule } from '../league/league.module';
import { TournamentUsageModule } from '../tournaments/usage/tournament-usage.module';
import { SeasonsController } from './seasons.controller';
import { SeasonsRepository } from './seasons.repository';
import { SeasonsService } from './seasons.service';
import { Season, SeasonSchema } from './schemas/season.schema';

/**
 * The league's seasons. Exports `SeasonsService` so tournaments can call `lockOpenSeason` inside their
 * transactions. `SEASON_USAGE` (delete → 409 SEASON_HAS_TOURNAMENTS) comes from `TournamentUsageModule`,
 * not from `TournamentsModule`, so the modules do not import each other.
 */
@Module({
  imports: [
    MongooseModule.forFeature([{ name: Season.name, schema: SeasonSchema }]),
    AuditLogModule,
    LeagueModule,
    TournamentUsageModule,
  ],
  controllers: [SeasonsController],
  providers: [SeasonsRepository, SeasonsService, TransactionRunner],
  exports: [SeasonsService],
})
export class SeasonsModule {}
