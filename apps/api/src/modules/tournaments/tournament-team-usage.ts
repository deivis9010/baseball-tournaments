import type { ClientSession } from 'mongoose';

/**
 * Port that tells whether a tournament has registered teams. `TournamentsService` asks it inside the
 * delete transaction, so the module that owns the registrations provides the real implementation under
 * `TOURNAMENT_TEAM_USAGE` without the tournaments module importing it (`TeamEntryTournamentUsage`, bound
 * by `TeamEntryUsageModule`).
 */
export interface TournamentTeamUsage {
  /** True when `tournamentId` of `leagueId` has any team entry. Reads with `session` (the delete's transaction). */
  hasTeams(leagueId: string, tournamentId: string, session: ClientSession): Promise<boolean>;
}

/** Injection token of the `TournamentTeamUsage` port. */
export const TOURNAMENT_TEAM_USAGE = Symbol('TournamentTeamUsage');
