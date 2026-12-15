import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuditLogModule } from '../../core/audit-log/audit-log.module';
import { TransactionRunner } from '../../core/database/transaction-runner';
import { LeagueModule } from '../league/league.module';
import { TournamentUsageModule } from '../tournaments/usage/tournament-usage.module';
import { CategoriesController } from './categories.controller';
import { CategoriesRepository } from './categories.repository';
import { CategoriesService } from './categories.service';
import { Category, CategorySchema } from './schemas/category.schema';

/**
 * The league's category catalog. Exports `CategoriesService` so tournaments can call
 * `lockActiveCategory`. `CATEGORY_USAGE` (delete → 409 CATEGORY_IN_USE) comes from
 * `TournamentUsageModule`, not from `TournamentsModule`, so the modules do not import each other.
 */
@Module({
  imports: [
    MongooseModule.forFeature([{ name: Category.name, schema: CategorySchema }]),
    AuditLogModule,
    LeagueModule,
    TournamentUsageModule,
  ],
  controllers: [CategoriesController],
  providers: [CategoriesRepository, CategoriesService, TransactionRunner],
  exports: [CategoriesService],
})
export class CategoriesModule {}
