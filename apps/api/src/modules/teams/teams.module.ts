import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuditLogModule } from '../../core/audit-log/audit-log.module';
import { TransactionRunner } from '../../core/database/transaction-runner';
import { LeagueModule } from '../league/league.module';
import { Team, TeamSchema } from './schemas/team.schema';
import { TeamsController } from './teams.controller';
import { TeamsRepository } from './teams.repository';
import { TeamsService } from './teams.service';

/**
 * The league's teams (the clubs). Exports `TeamsService` so team entries can call `lockActiveTeam`
 * inside their transactions and read the registered teams; rosters will reference them by id too.
 */
@Module({
  imports: [MongooseModule.forFeature([{ name: Team.name, schema: TeamSchema }]), AuditLogModule, LeagueModule],
  controllers: [TeamsController],
  providers: [TeamsRepository, TeamsService, TransactionRunner],
  exports: [TeamsService],
})
export class TeamsModule {}
