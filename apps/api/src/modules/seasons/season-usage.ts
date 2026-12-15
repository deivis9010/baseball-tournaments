import type { ClientSession } from 'mongoose';

/**
 * Port that tells whether a season has tournaments. `SeasonsService` asks it inside the delete
 * transaction, so the module that owns tournaments provides the real implementation under
 * `SEASON_USAGE` without changing the service (`TournamentSeasonUsage`, bound by `TournamentUsageModule`).
 */
export interface SeasonUsage {
  /** True when `seasonId` of `leagueId` has any tournament. Reads with `session` (the delete's transaction). */
  hasTournaments(leagueId: string, seasonId: string, session: ClientSession): Promise<boolean>;
}

/** Injection token of the `SeasonUsage` port. */
export const SEASON_USAGE = Symbol('SeasonUsage');
