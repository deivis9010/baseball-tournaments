import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuditLogModule } from '../../core/audit-log/audit-log.module';
import { TransactionRunner } from '../../core/database/transaction-runner';
import { LeagueModule } from '../league/league.module';
import { NoSeasonUsage, SEASON_USAGE } from './season-usage';
import { SeasonsController } from './seasons.controller';
import { SeasonsRepository } from './seasons.repository';
import { SeasonsService } from './seasons.service';
import { Season, SeasonSchema } from './schemas/season.schema';

/**
 * The league's seasons. Exports `SeasonsService` so tournaments can call `lockOpenSeason` inside their
 * transactions. `SEASON_USAGE` is `NoSeasonUsage` until the tournaments module provides the real check.
 */
@Module({
  imports: [MongooseModule.forFeature([{ name: Season.name, schema: SeasonSchema }]), AuditLogModule, LeagueModule],
  controllers: [SeasonsController],
  providers: [SeasonsRepository, SeasonsService, TransactionRunner, { provide: SEASON_USAGE, useClass: NoSeasonUsage }],
  exports: [SeasonsService],
})
export class SeasonsModule {}
