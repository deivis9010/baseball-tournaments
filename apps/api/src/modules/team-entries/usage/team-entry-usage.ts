import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { ClientSession, Model } from 'mongoose';
import type { TournamentTeamUsage } from '../../tournaments/tournament-team-usage';
import { TeamEntry } from '../schemas/team-entry.schema';

/**
 * `TOURNAMENT_TEAM_USAGE`: a tournament has teams while any entry of the league points to it. An
 * existence query on the `teamEntries` collection (repository work), filtered by the league and run with
 * the caller's session, so the delete transaction of a tournament sees the same snapshot it writes in.
 * It uses the `{ leagueId, tournamentId }` prefix of the unique index.
 */
@Injectable()
export class TeamEntryTournamentUsage implements TournamentTeamUsage {
  constructor(@InjectModel(TeamEntry.name) private readonly teamEntryModel: Model<TeamEntry>) {}

  async hasTeams(leagueId: string, tournamentId: string, session: ClientSession): Promise<boolean> {
    return (await this.teamEntryModel.exists({ leagueId, tournamentId }).session(session).exec()) !== null;
  }
}
