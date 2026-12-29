import type { TournamentRecord } from '../tournaments/tournaments.types';

/** What a game rule needs of the game: its two team entries and its league date. */
export interface GameSlot {
  readonly homeEntryId: string;
  readonly awayEntryId: string;
  /** Calendar date `YYYY-MM-DD` on the league's wall clock. */
  readonly startDate: string;
}

/** The first schedule rule a game breaks. */
export type GameRuleViolation = 'teamsSame' | 'dateOutsideTournament';

/**
 * The first rule broken by scheduling `game` in `tournament` (`docs/domain/rules.md`, games), or `null`.
 * In this order:
 *
 * 1. `teamsSame`: home and away are the same team entry (ids compared in lowercase, as stored).
 * 2. `dateOutsideTournament`: the league date is before `startsOn` or after `endsOn`. A past date is
 *    allowed (a game entered after it was played); the board extends `endsOn` for make-up games.
 *
 * Pure, with no reads, so the service and the future schedule generator apply the same rules. Whether
 * the entries and the venue exist is checked by the caller, after these rules.
 */
export function findGameRuleViolation(
  game: GameSlot,
  tournament: Pick<TournamentRecord, 'startsOn' | 'endsOn'>,
): GameRuleViolation | null {
  if (game.homeEntryId.toLowerCase() === game.awayEntryId.toLowerCase()) return 'teamsSame';
  // Zero-padded YYYY-MM-DD strings sort as dates, so a string comparison is a date comparison.
  if (game.startDate < tournament.startsOn || game.startDate > tournament.endsOn) return 'dateOutsideTournament';
  return null;
}
