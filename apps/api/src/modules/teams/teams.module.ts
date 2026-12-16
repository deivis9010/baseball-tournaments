import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuditLogModule } from '../../core/audit-log/audit-log.module';
import { TransactionRunner } from '../../core/database/transaction-runner';
import { LeagueModule } from '../league/league.module';
import { Team, TeamSchema } from './schemas/team.schema';
import { TeamsController } from './teams.controller';
import { TeamsRepository } from './teams.repository';
import { TeamsService } from './teams.service';

/** The league's teams (the clubs). Tournament registrations and rosters will reference them by id. */
@Module({
  imports: [MongooseModule.forFeature([{ name: Team.name, schema: TeamSchema }]), AuditLogModule, LeagueModule],
  controllers: [TeamsController],
  providers: [TeamsRepository, TeamsService, TransactionRunner],
})
export class TeamsModule {}
