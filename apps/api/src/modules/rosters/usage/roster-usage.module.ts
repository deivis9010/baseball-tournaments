import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { PLAYER_ROSTER_ACCESS } from '../../players/identity/player-roster-access';
import { RostersRepository } from '../rosters.repository';
import { RosterEntry, RosterEntrySchema } from '../schemas/roster-entry.schema';
import { RosterEntryPlayerAccess } from './roster-entry-player-access';

/**
 * The roster check rosters provide to players, bound to its port: `PLAYER_ROSTER_ACCESS`.
 * `PlayersModule` imports this module, not `RostersModule`, which imports `PlayersModule` (to create
 * players and their CURP with a proposal): so there is no module cycle. It registers only the
 * `RosterEntry` model (registering it in `RostersModule` too reuses the same compiled model).
 */
@Module({
  imports: [MongooseModule.forFeature([{ name: RosterEntry.name, schema: RosterEntrySchema }])],
  providers: [RostersRepository, { provide: PLAYER_ROSTER_ACCESS, useClass: RosterEntryPlayerAccess }],
  exports: [PLAYER_ROSTER_ACCESS],
})
export class RosterUsageModule {}
