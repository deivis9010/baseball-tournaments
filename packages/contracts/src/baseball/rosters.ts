import type { ErrorDetails } from '../core/index.js';

/**
 * Status of a roster entry (a player on a team's roster for one tournament). Stable lowercase values:
 * they are stored, so a value is never renamed. A manager or the board proposes (`proposed`); the board
 * approves or rejects; `released` ends an entry; `provisional` comes with the score sheet (a player who
 * played without being on the roster). Only `proposed` is written today.
 */
export const ROSTER_ENTRY_STATUSES = {
  PROVISIONAL: 'provisional',
  PROPOSED: 'proposed',
  APPROVED: 'approved',
  REJECTED: 'rejected',
  RELEASED: 'released',
} as const;

export type RosterEntryStatus = (typeof ROSTER_ENTRY_STATUSES)[keyof typeof ROSTER_ENTRY_STATUSES];

/** Statuses of an active entry (`active: true`): the player is on the team's roster or waiting for approval. */
export const ACTIVE_ROSTER_ENTRY_STATUSES: readonly RosterEntryStatus[] = [
  ROSTER_ENTRY_STATUSES.PROPOSED,
  ROSTER_ENTRY_STATUSES.APPROVED,
];

/**
 * Field positions a player plays, in the order of the scoring numbers (1 pitcher … 9 right field) plus
 * the designated hitter (`docs/domain/scoring.md`). Stable values: they are stored.
 */
export const PLAYER_POSITIONS = {
  PITCHER: 'pitcher',
  CATCHER: 'catcher',
  FIRST_BASE: 'firstBase',
  SECOND_BASE: 'secondBase',
  THIRD_BASE: 'thirdBase',
  SHORTSTOP: 'shortstop',
  LEFT_FIELD: 'leftField',
  CENTER_FIELD: 'centerField',
  RIGHT_FIELD: 'rightField',
  DESIGNATED_HITTER: 'designatedHitter',
} as const;

export type PlayerPosition = (typeof PLAYER_POSITIONS)[keyof typeof PLAYER_POSITIONS];

/** Limits shared by the API and the web: the team number is a whole number from 0 to 99. */
export const ROSTER_LIMITS = {
  number: { min: 0, max: 99 },
  positions: { maxItems: Object.keys(PLAYER_POSITIONS).length },
} as const;

/** Whether `value` is a valid team number (a whole number in `ROSTER_LIMITS.number`). */
export function isValidRosterNumber(value: number): boolean {
  return Number.isInteger(value) && value >= ROSTER_LIMITS.number.min && value <= ROSTER_LIMITS.number.max;
}

/**
 * Where the player of a proposal came from: an `existing` player of the league chosen by id, a player
 * `created` with the proposal, or `matchedByCurp`: the new player's CURP was already registered in the
 * league, so the entry points to that player and nothing new was created.
 */
export const ROSTER_PLAYER_SOURCES = {
  EXISTING: 'existing',
  CREATED: 'created',
  MATCHED_BY_CURP: 'matchedByCurp',
} as const;

export type RosterPlayerSource = (typeof ROSTER_PLAYER_SOURCES)[keyof typeof ROSTER_PLAYER_SOURCES];

/** The player as a roster entry shows it. Never the CURP: only whether one is registered. */
export interface RosterEntryPlayer {
  readonly id: string;
  readonly firstName: string;
  readonly lastName: string;
  readonly hasCurp: boolean;
}

/** A roster entry as the API returns it, dates as ISO 8601 strings in UTC. */
export interface RosterEntryResponse {
  readonly id: string;
  readonly leagueId: string;
  readonly tournamentId: string;
  readonly teamEntryId: string;
  readonly teamId: string;
  /**
   * `null` (with `player`) when the caller may not know who the player is: an entry linked by CURP
   * (`linkedByCurp`), before the board approves it, for anyone but the board.
   */
  readonly playerId: string | null;
  readonly player: RosterEntryPlayer | null;
  /** The player was a new one whose CURP was already registered in the league: the entry points to that player. */
  readonly linkedByCurp: boolean;
  /** The team number, 0–99. */
  readonly number: number;
  readonly positions: readonly PlayerPosition[];
  readonly status: RosterEntryStatus;
  /** `true` for `proposed` and `approved`. */
  readonly active: boolean;
  /** When it was proposed: the date that counts, not the approval. */
  readonly proposedAt: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** Answer of the propose endpoint: the entry and where its player came from. */
export interface ProposedRosterEntryResponse extends RosterEntryResponse {
  readonly playerSource: RosterPlayerSource;
}

/**
 * A player who is not in the league yet, proposed with the entry. The CURP is optional; with one, the
 * privacy notice must be accepted (`noticeAccepted: true` and `noticeVersion` = `CURP_NOTICE_VERSION`).
 * When the CURP is already registered in the league, the entry points to that player instead.
 */
export interface NewRosterPlayer {
  readonly firstName: string;
  readonly lastName: string;
  /** As typed: the API normalizes it (`normalizeCurp`). */
  readonly curp?: string;
  readonly noticeVersion?: string;
  readonly noticeAccepted?: boolean;
}

/** Number and positions of a proposal. */
export interface RosterEntryFields {
  readonly number: number;
  /** Each position at most once; may be empty. */
  readonly positions: readonly PlayerPosition[];
}

/** Proposes a player of the league, chosen by id. */
export interface ProposeExistingPlayerRequest extends RosterEntryFields {
  readonly playerId: string;
  readonly newPlayer?: never;
}

/** Proposes a new player, created with the entry (or matched by CURP). */
export interface ProposeNewPlayerRequest extends RosterEntryFields {
  readonly newPlayer: NewRosterPlayer;
  readonly playerId?: never;
}

/** Body of the propose endpoint (board or a manager of the team): exactly one of `playerId` and `newPlayer`. */
export type ProposeRosterEntryRequest = ProposeExistingPlayerRequest | ProposeNewPlayerRequest;

/**
 * `details` of `409 ROSTER_PLAYER_ALREADY_REGISTERED`, only for the board: the entry the player already
 * has in the tournament. A manager gets the code alone.
 */
export interface RosterPlayerRegisteredDetails extends ErrorDetails {
  readonly teamEntryId: string;
}
