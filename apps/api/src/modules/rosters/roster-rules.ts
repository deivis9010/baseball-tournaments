import { ROSTER_ENTRY_STATUSES, type TournamentSettings } from '@baseball-tournaments/contracts/baseball';
import type { RosterEntryRecord } from './rosters.types';

/** Where a proposal wants to put the player. */
export interface RosterTarget {
  readonly seasonId: string;
  readonly tournamentId: string;
  readonly teamEntryId: string;
  readonly settings: Pick<TournamentSettings, 'transfersPerPlayer' | 'oneCategoryPerSeason'>;
}

/** The first roster rule a proposal breaks, and the entry it clashes with. */
export type RosterRuleViolation =
  | { readonly rule: 'alreadyRegistered'; readonly entry: RosterEntryRecord }
  | { readonly rule: 'transferLimit' }
  | { readonly rule: 'oneCategoryPerSeason' };

/**
 * The first rule broken by adding the player to `target`, given every entry the player has in the league
 * (`docs/domain/rules.md`, rosters), or `null`. In this order:
 *
 * 1. `alreadyRegistered`: an active entry (proposed or approved) in the tournament, with any team, the
 *    same one included: one team per player and tournament.
 * 2. `transferLimit`: the distinct teams of the player's non-rejected entries in the tournament, the
 *    target's included, exceed `transfersPerPlayer + 1` (with 0, a player released from one team cannot
 *    join another). Coming back to a team the player was on is not a change.
 * 3. `oneCategoryPerSeason` (only when the target's setting is on): an active entry in another tournament
 *    of the same season.
 *
 * Pure: the service reads the entries in its transaction, after locking the player.
 */
export function findRosterRuleViolation(
  entries: readonly RosterEntryRecord[],
  target: RosterTarget,
): RosterRuleViolation | null {
  const inTournament = entries.filter(({ tournamentId }) => tournamentId === target.tournamentId);
  const active = inTournament.find((entry) => entry.active);
  if (active !== undefined) return { rule: 'alreadyRegistered', entry: active };
  const teams = new Set(
    inTournament
      .filter(({ status }) => status !== ROSTER_ENTRY_STATUSES.REJECTED)
      .map(({ teamEntryId }) => teamEntryId),
  );
  teams.add(target.teamEntryId);
  if (teams.size > target.settings.transfersPerPlayer + 1) return { rule: 'transferLimit' };
  if (
    target.settings.oneCategoryPerSeason &&
    entries.some(
      (entry) => entry.active && entry.seasonId === target.seasonId && entry.tournamentId !== target.tournamentId,
    )
  ) {
    return { rule: 'oneCategoryPerSeason' };
  }
  return null;
}
