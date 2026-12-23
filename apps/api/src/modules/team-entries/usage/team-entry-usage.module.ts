import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { TOURNAMENT_TEAM_USAGE } from '../../tournaments/tournament-team-usage';
import { TeamEntry, TeamEntrySchema } from '../schemas/team-entry.schema';
import { TeamEntryTournamentUsage } from './team-entry-usage';

/**
 * The usage check team entries provide to tournaments, bound to its port: `TOURNAMENT_TEAM_USAGE`.
 * `TournamentsModule` imports this module, not `TeamEntriesModule`, which imports it (for
 * `lockOpenTournament`): so there is no module cycle. It registers only the `TeamEntry` model
 * (registering it in `TeamEntriesModule` too reuses the same compiled model).
 */
@Module({
  imports: [MongooseModule.forFeature([{ name: TeamEntry.name, schema: TeamEntrySchema }])],
  providers: [{ provide: TOURNAMENT_TEAM_USAGE, useClass: TeamEntryTournamentUsage }],
  exports: [TOURNAMENT_TEAM_USAGE],
})
export class TeamEntryUsageModule {}
