import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuditLogModule } from '../../core/audit-log/audit-log.module';
import { TransactionRunner } from '../../core/database/transaction-runner';
import { LeagueModule } from '../league/league.module';
import { PlayersController } from './players.controller';
import { PlayersRepository } from './players.repository';
import { PlayersService } from './players.service';
import { Player, PlayerSchema } from './schemas/player.schema';

/** The league's players (the people). Rosters and identities will reference them by id. */
@Module({
  imports: [MongooseModule.forFeature([{ name: Player.name, schema: PlayerSchema }]), AuditLogModule, LeagueModule],
  controllers: [PlayersController],
  providers: [PlayersRepository, PlayersService, TransactionRunner],
})
export class PlayersModule {}
