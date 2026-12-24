import type { ClientSession } from 'mongoose';

/**
 * Port that tells whether a player is on the roster of one of some teams. `PlayerIdentityService` asks it
 * before a manager saves a player's first CURP, so the module that owns the roster entries provides the
 * real implementation under `PLAYER_ROSTER_ACCESS` without the players module importing it
 * (`RosterEntryPlayerAccess`, bound by `RosterUsageModule`).
 */
export interface PlayerRosterAccess {
  /** True when `playerId` of `leagueId` has an active roster entry (proposed or approved) with one of `teamIds`. */
  isActiveOnTeams(
    leagueId: string,
    playerId: string,
    teamIds: readonly string[],
    session?: ClientSession,
  ): Promise<boolean>;
}

/** Injection token of the `PlayerRosterAccess` port. */
export const PLAYER_ROSTER_ACCESS = Symbol('PlayerRosterAccess');
