import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuditLogModule } from '../../core/audit-log/audit-log.module';
import { CryptoModule } from '../../core/crypto/crypto.module';
import { TransactionRunner } from '../../core/database/transaction-runner';
import { LeagueModule } from '../league/league.module';
import { PlayerCurpSearchController } from './identity/player-curp-search.controller';
import { PlayerIdentityController } from './identity/player-identity.controller';
import { PlayerIdentityRepository } from './identity/player-identity.repository';
import { PlayerIdentityService } from './identity/player-identity.service';
import { PlayerIdentity, PlayerIdentitySchema } from './identity/schemas/player-identity.schema';
import { PlayersController } from './players.controller';
import { PlayersRepository } from './players.repository';
import { PlayersService } from './players.service';
import { Player, PlayerSchema } from './schemas/player.schema';

/** The league's players (the people) and, apart, their identities (the encrypted CURP). */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Player.name, schema: PlayerSchema },
      { name: PlayerIdentity.name, schema: PlayerIdentitySchema },
    ]),
    AuditLogModule,
    CryptoModule,
    LeagueModule,
  ],
  // The search first: its literal `players/search-by-curp` must be matched before any `players/:id`.
  controllers: [PlayerCurpSearchController, PlayersController, PlayerIdentityController],
  providers: [PlayersRepository, PlayersService, PlayerIdentityRepository, PlayerIdentityService, TransactionRunner],
})
export class PlayersModule {}
