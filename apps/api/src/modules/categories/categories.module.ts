import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuditLogModule } from '../../core/audit-log/audit-log.module';
import { TransactionRunner } from '../../core/database/transaction-runner';
import { LeagueModule } from '../league/league.module';
import { CategoriesController } from './categories.controller';
import { CategoriesRepository } from './categories.repository';
import { CategoriesService } from './categories.service';
import { CATEGORY_USAGE, NoCategoryUsage } from './category-usage';
import { Category, CategorySchema } from './schemas/category.schema';

/**
 * The league's category catalog. Exports `CategoriesService` so tournaments can call
 * `assertActiveInLeague`. `CATEGORY_USAGE` is `NoCategoryUsage` until a module that references
 * categories (tournaments) provides the real check.
 */
@Module({
  imports: [MongooseModule.forFeature([{ name: Category.name, schema: CategorySchema }]), AuditLogModule, LeagueModule],
  controllers: [CategoriesController],
  providers: [
    CategoriesRepository,
    CategoriesService,
    TransactionRunner,
    { provide: CATEGORY_USAGE, useClass: NoCategoryUsage },
  ],
  exports: [CategoriesService],
})
export class CategoriesModule {}
