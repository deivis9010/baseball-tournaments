import {
  GAME_TIEBREAK_METHODS,
  type GameParticipantInput,
  type GameResultInput,
  type GameTiebreakMethod,
  ROSTER_ENTRY_STATUSES,
  type RosterEntryStatus,
} from '@baseball-tournaments/contracts/baseball';

/*
 * Pure rules of a captured report (`docs/domain/rules.md`, result capture). No Nest, no database: the
 * service passes the input, the two sides of the game, the tournament's tiebreak setting and the
 * roster entries it read.
 */

/**
 * What breaks the rules of a draft, in the order they are checked (the first wins):
 *
 * - `tiebreakWithoutTie`: a tiebreak when the runs differ → 400 VALIDATION_FAILED on `result.tiebreak`
 *   (the tiebreak is a field that must not be there, not a tie).
 * - `tied`: equal runs without a tiebreak whose winner is one of the two sides → 400 GAME_RESULT_TIED.
 * - `participantsInvalid`: a participant of neither side, a side without participants, or a roster entry
 *   twice → 400 GAME_PARTICIPANTS_INVALID.
 * - `tiebreakNotAllowed`: a coin toss in a tournament that only plays extra innings → 409
 *   GAME_TIEBREAK_NOT_ALLOWED (a conflict with the tournament's settings, after the input's own rules).
 */
export type ReportRuleViolation = 'tiebreakWithoutTie' | 'tied' | 'participantsInvalid' | 'tiebreakNotAllowed';

/** The two team entries of the game (lowercase ids, as stored). */
export interface ReportSides {
  readonly homeEntryId: string;
  readonly awayEntryId: string;
}

/** A draft as the rules read it: the result and the participants sent. */
export interface ReportRuleInput {
  readonly result: GameResultInput;
  readonly participants: readonly GameParticipantInput[];
}

/** The first rule a draft breaks (see `ReportRuleViolation`), or `null`. */
export function findReportRuleViolation(
  input: ReportRuleInput,
  sides: ReportSides,
  tiebreakMethod: GameTiebreakMethod,
): ReportRuleViolation | null {
  const { result } = input;
  const tied = result.homeRuns === result.awayRuns;
  if (!tied && result.tiebreak !== undefined) return 'tiebreakWithoutTie';
  if (tied && !isSide(result.tiebreak?.winnerEntryId, sides)) return 'tied';
  if (!areParticipantsValid(input.participants, sides)) return 'participantsInvalid';
  if (tied && tiebreakMethod === GAME_TIEBREAK_METHODS.EXTRA_INNINGS) return 'tiebreakNotAllowed';
  return null;
}

function isSide(entryId: string | undefined, sides: ReportSides): boolean {
  return entryId === sides.homeEntryId || entryId === sides.awayEntryId;
}

/** At least one participant per side, every one of a side, and no roster entry twice. */
function areParticipantsValid(participants: readonly GameParticipantInput[], sides: ReportSides): boolean {
  if (!participants.every(({ teamEntryId }) => isSide(teamEntryId, sides))) return false;
  if (new Set(participants.map(({ rosterEntryId }) => rosterEntryId)).size !== participants.length) return false;
  const ofSide = (entryId: string): boolean => participants.some(({ teamEntryId }) => teamEntryId === entryId);
  return ofSide(sides.homeEntryId) && ofSide(sides.awayEntryId);
}

/** What the eligibility rule reads of a roster entry. */
export interface ParticipantRosterEntry {
  readonly id: string;
  readonly teamEntryId: string;
  readonly status: RosterEntryStatus;
  /** League date of the release (`YYYY-MM-DD`), on a released entry. */
  readonly to?: string;
}

/**
 * Whether a roster entry may play a game on `gameDate` (`YYYY-MM-DD`, league calendar): a `proposed` or
 * `approved` entry, or one `released` on or after that date (it was still on the roster that day). A
 * rejected or provisional entry never plays.
 */
export function mayPlayOn(entry: Pick<ParticipantRosterEntry, 'status' | 'to'>, gameDate: string): boolean {
  switch (entry.status) {
    case ROSTER_ENTRY_STATUSES.PROPOSED:
    case ROSTER_ENTRY_STATUSES.APPROVED:
      return true;
    case ROSTER_ENTRY_STATUSES.RELEASED:
      return (entry.to ?? '') >= gameDate;
    default:
      return false;
  }
}

/**
 * The first participant (in the order sent) whose roster entry is not one of `entries` of its own side or
 * may not play on `gameDate` (`mayPlayOn`), as its `rosterEntryId`; `null` when every one may play.
 * `entries` are the roster entries of both sides.
 */
export function findIneligibleParticipant(
  participants: readonly GameParticipantInput[],
  entries: readonly ParticipantRosterEntry[],
  gameDate: string,
): string | null {
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const ineligible = participants.find(({ teamEntryId, rosterEntryId }) => {
    const entry = byId.get(rosterEntryId);
    return entry?.teamEntryId !== teamEntryId || !mayPlayOn(entry, gameDate);
  });
  return ineligible?.rosterEntryId ?? null;
}

/**
 * The team that won a result that passed `findReportRuleViolation`: the side with more runs, or the
 * coin-toss winner on a tie. A tie without a tiebreak never gets here (the rules refuse it first).
 */
export function winnerOf(result: GameResultInput, sides: ReportSides): string {
  if (result.homeRuns > result.awayRuns) return sides.homeEntryId;
  if (result.awayRuns > result.homeRuns) return sides.awayEntryId;
  if (result.tiebreak === undefined) throw new Error('A tied result without a tiebreak has no winner');
  return result.tiebreak.winnerEntryId;
}

/**
 * The roster entries (in the order sent) of the first player marked through more than one entry, or
 * `null`. A player transferred between the two teams of the game may be on both rosters that day, but
 * plays the game once: one appearance per player and game. Participants whose entry is not in `entries`
 * are skipped (`findIneligibleParticipant` refuses them).
 */
export function findRepeatedPlayer(
  participants: readonly GameParticipantInput[],
  entries: readonly { readonly id: string; readonly playerId: string }[],
): string[] | null {
  const playerOf = new Map(entries.map((entry) => [entry.id, entry.playerId]));
  const byPlayer = new Map<string, string[]>();
  for (const { rosterEntryId } of participants) {
    const playerId = playerOf.get(rosterEntryId);
    if (playerId === undefined) continue;
    const ids = byPlayer.get(playerId) ?? [];
    ids.push(rosterEntryId);
    byPlayer.set(playerId, ids);
  }
  return [...byPlayer.values()].find((ids) => ids.length > 1) ?? null;
}

/** What a correction compares of a report: the result and each participant's side, entry and sheet number. */
export interface ComparableReport {
  readonly result: GameResultInput;
  readonly participants: readonly GameParticipantInput[];
}

/** The parts of a report a correction may change, as the audit names them. */
export type CorrectedReportField = 'result' | 'participants';

/**
 * The parts of `next` that differ from `previous`, in the order result, participants; `[]` when the
 * correction changes nothing (400 GAME_CORRECTION_UNCHANGED). The result compares the runs, the innings, the
 * type and the coin-toss winner; the participants compare the set of side, roster entry and sheet number
 * (absent and empty are the same), in any order.
 */
export function correctedFields(previous: ComparableReport, next: ComparableReport): CorrectedReportField[] {
  const resultKey = ({ result }: ComparableReport): string =>
    JSON.stringify([
      result.homeRuns,
      result.awayRuns,
      result.inningsPlayed,
      result.type,
      result.tiebreak?.winnerEntryId ?? null,
    ]);
  const participantsKey = ({ participants }: ComparableReport): string =>
    JSON.stringify(
      participants
        .map(({ teamEntryId, rosterEntryId, sheetNumber }) => [rosterEntryId, teamEntryId, sheetNumber ?? ''])
        .sort(([left = ''], [right = '']) => left.localeCompare(right)),
    );
  return [
    ...(resultKey(previous) === resultKey(next) ? [] : (['result'] as const)),
    ...(participantsKey(previous) === participantsKey(next) ? [] : (['participants'] as const)),
  ];
}
