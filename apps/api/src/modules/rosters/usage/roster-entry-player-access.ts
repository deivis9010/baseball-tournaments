import { Injectable } from '@nestjs/common';
import type { ClientSession } from 'mongoose';
import type { PlayerRosterAccess } from '../../players/identity/player-roster-access';
import { RostersRepository } from '../rosters.repository';

/**
 * `PLAYER_ROSTER_ACCESS`: a player is on a team's roster while an active entry (proposed or approved)
 * of the league points to the player and that team. One existence query on the `{ leagueId, playerId }`
 * prefix of the player index, run with the caller's session.
 */
@Injectable()
export class RosterEntryPlayerAccess implements PlayerRosterAccess {
  constructor(private readonly repository: RostersRepository) {}

  isActiveOnTeams(
    leagueId: string,
    playerId: string,
    teamIds: readonly string[],
    session?: ClientSession,
  ): Promise<boolean> {
    return this.repository.isActiveOnTeams(leagueId, playerId, teamIds, session);
  }
}
