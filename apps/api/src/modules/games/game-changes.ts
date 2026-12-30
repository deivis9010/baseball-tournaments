import { GAME_CHANGE_FIELDS, type GameChangeField, type GameStatus } from '@baseball-tournaments/contracts/baseball';
import type { GameChangeRecord, GameSchedule } from './games.types';

/** One field that an edit really changes, before it gets its instant, actor and reason. */
export interface GameChangeDraft {
  readonly field: GameChangeField;
  /** The stored value: an ISO instant for `startsAt`, a status for `status`, an id for the others. */
  readonly from: string;
  readonly to: string;
}

/** What an edit asks to change: each field absent keeps the stored one. Ids in lowercase. */
export interface GameScheduleChanges {
  readonly startsAt?: Date;
  readonly venueId?: string;
  readonly homeEntryId?: string;
  readonly awayEntryId?: string;
}

/** The game as it would be after the edit: every field asked for replaces the stored one. */
export function resultingSchedule(current: GameSchedule, changes: GameScheduleChanges): GameSchedule {
  return {
    startsAt: changes.startsAt ?? current.startsAt,
    venueId: changes.venueId ?? current.venueId,
    homeEntryId: changes.homeEntryId ?? current.homeEntryId,
    awayEntryId: changes.awayEntryId ?? current.awayEntryId,
  };
}

/** The fields of the schedule, in the order the history lists them. */
const SCHEDULE_FIELDS = [
  GAME_CHANGE_FIELDS.STARTS_AT,
  GAME_CHANGE_FIELDS.VENUE_ID,
  GAME_CHANGE_FIELDS.HOME_ENTRY_ID,
  GAME_CHANGE_FIELDS.AWAY_ENTRY_ID,
] as const satisfies readonly (keyof GameSchedule)[];

type ScheduleField = (typeof SCHEDULE_FIELDS)[number];

/** A field of the schedule as the history stores it: the instant in ISO 8601 (UTC), an id as it is. */
function historyValue(schedule: GameSchedule, field: ScheduleField): string {
  return field === GAME_CHANGE_FIELDS.STARTS_AT ? schedule.startsAt.toISOString() : schedule[field];
}

/**
 * The fields of the schedule whose value differs between `current` and `next`, in the order start,
 * venue, home, away, each with the previous and the new value. Instants are compared by time
 * and ids as text (both are stored in lowercase), so a field sent with its stored value is no change.
 * Swapping home and away changes both sides. An empty list is a request that changes nothing.
 */
export function diffGameSchedule(current: GameSchedule, next: GameSchedule): GameChangeDraft[] {
  return SCHEDULE_FIELDS.flatMap((field): GameChangeDraft[] => {
    const from = historyValue(current, field);
    const to = historyValue(next, field);
    return from === to ? [] : [{ field, from, to }];
  });
}

/** The history item of a status change; a status change always changes the status. */
export function statusDraft(from: GameStatus, to: GameStatus): GameChangeDraft {
  return { field: GAME_CHANGE_FIELDS.STATUS, from, to };
}

/** The history items of one request: every draft with the same instant, actor and reason. */
export function toGameChangeRecords(
  drafts: readonly GameChangeDraft[],
  at: Date,
  actorId: string,
  reason: string,
): GameChangeRecord[] {
  return drafts.map((draft) => ({ ...draft, at, actorId, reason }));
}

/** Whether the drafts move the start of the game. */
export function changesStart(drafts: readonly GameChangeDraft[]): boolean {
  return drafts.some(({ field }) => field === GAME_CHANGE_FIELDS.STARTS_AT);
}

/** Whether the drafts change the venue of the game. */
export function changesVenue(drafts: readonly GameChangeDraft[]): boolean {
  return drafts.some(({ field }) => field === GAME_CHANGE_FIELDS.VENUE_ID);
}

/** Whether the drafts change either side of the game. */
export function changesTeams(drafts: readonly GameChangeDraft[]): boolean {
  return drafts.some(
    ({ field }) => field === GAME_CHANGE_FIELDS.HOME_ENTRY_ID || field === GAME_CHANGE_FIELDS.AWAY_ENTRY_ID,
  );
}

/**
 * How an edit changes the umpire list of a game. `added`: the umpires of `next` the game did not have
 * (the only ones that must be active). `kept`: the umpires of `next` it already had. `changed`: whether
 * the list is another set; the order does not count (umpires have no positions), so the same umpires in
 * another order are no change and keep the stored order.
 */
export interface GameUmpireChanges {
  readonly added: readonly string[];
  readonly kept: readonly string[];
  readonly changed: boolean;
}

/** The `GameUmpireChanges` from the stored list `current` to the asked list `next` (ids in lowercase). */
export function diffGameUmpires(current: readonly string[], next: readonly string[]): GameUmpireChanges {
  const stored = new Set(current);
  const added = next.filter((umpireId) => !stored.has(umpireId));
  const kept = next.filter((umpireId) => stored.has(umpireId));
  return { added, kept, changed: added.length > 0 || kept.length !== current.length };
}
