import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuditLogModule } from '../../core/audit-log/audit-log.module';
import { TransactionRunner } from '../../core/database/transaction-runner';
import { LeagueModule } from '../league/league.module';
import { Umpire, UmpireSchema } from './schemas/umpire.schema';
import { UmpiresController } from './umpires.controller';
import { UmpiresRepository } from './umpires.repository';
import { UmpiresService } from './umpires.service';

/**
 * The league's umpire catalog (names only). Exports `UmpiresService` so the game assignments can call
 * `lockActiveUmpire`.
 */
@Module({
  imports: [MongooseModule.forFeature([{ name: Umpire.name, schema: UmpireSchema }]), AuditLogModule, LeagueModule],
  controllers: [UmpiresController],
  providers: [UmpiresRepository, UmpiresService, TransactionRunner],
  exports: [UmpiresService],
})
export class UmpiresModule {}
