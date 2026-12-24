import type { ErrorDetails } from '../core/index.js';

/**
 * Status of a roster entry (a player on a team's roster for one tournament). Stable lowercase values:
 * they are stored, so a value is never renamed. A manager or the board proposes (`proposed`); the board
 * approves or rejects; `released` ends an entry; `provisional` comes with the score sheet (a player who
 * played without being on the roster). Everything but `provisional` is written today; `rejected` and
 * `released` are final.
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
 * Limits of the texts the board writes when it decides: the reason of a rejection (shown to the team) and
 * the reason of a CURP exception (an approval without a CURP, board only). They are trimmed and must not
 * hold personal data: the screen says so.
 */
export const ROSTER_REASON_LIMITS = { minLength: 1, maxLength: 300 } as const;

/** What the board may decide on a `proposed` entry. */
export const ROSTER_DECISIONS = {
  APPROVED: ROSTER_ENTRY_STATUSES.APPROVED,
  REJECTED: ROSTER_ENTRY_STATUSES.REJECTED,
} as const;

export type RosterDecision = (typeof ROSTER_DECISIONS)[keyof typeof ROSTER_DECISIONS];

/** Every status `PATCH .../roster-entries/:id/status` sets: the board's decisions and a release. */
export const ROSTER_STATUS_CHANGES = {
  ...ROSTER_DECISIONS,
  RELEASED: ROSTER_ENTRY_STATUSES.RELEASED,
} as const;

export type RosterStatusChange = (typeof ROSTER_STATUS_CHANGES)[keyof typeof ROSTER_STATUS_CHANGES];

/**
 * Whether an entry hides its player from anyone but the board: linked by CURP and never approved
 * (`proposed` or `rejected`). An approved entry named the player to the team already, so it stays named
 * once released (`released` only follows `approved`). The one rule for both what the API shows and what
 * it lets a manager touch.
 */
export function isRosterPlayerHidden(entry: {
  readonly linkedByCurp: boolean;
  readonly status: RosterEntryStatus;
}): boolean {
  return (
    entry.linkedByCurp &&
    entry.status !== ROSTER_ENTRY_STATUSES.APPROVED &&
    entry.status !== ROSTER_ENTRY_STATUSES.RELEASED
  );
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
  /** When the board approved or rejected it; `null` while `proposed`. */
  readonly resolvedAt: string | null;
  /** Why the board rejected it, for the team; `null` otherwise. */
  readonly rejectionReason: string | null;
  /** Why the entry was released, for the team; `null` otherwise. */
  readonly releaseReason: string | null;
  /** Calendar date `YYYY-MM-DD` (league time zone) the player joined the team: the approval; `null` before. */
  readonly from: string | null;
  /** Calendar date `YYYY-MM-DD` (league time zone) the player left the team: the release; `null` before. */
  readonly to: string | null;
  /**
   * Why the board approved it without a CURP (an exception). Only the board receives it: `null` for
   * everyone else and for an entry approved with a CURP.
   */
  readonly curpExceptionReason: string | null;
  /** Starts at 1 and grows with each decision; a decision sends the revision it is based on. */
  readonly revision: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/**
 * Body of the decision endpoint (board only) on a `proposed` entry. `revision` is the one the board read
 * (an older one → 409 ROSTER_ENTRY_REVISION_CONFLICT). Approving a player without a CURP needs
 * `curpExceptionReason` (409 ROSTER_CURP_REQUIRED otherwise); rejecting needs `reason`.
 */
export type DecideRosterEntryRequest =
  | {
      readonly status: typeof ROSTER_DECISIONS.APPROVED;
      readonly revision: number;
      readonly curpExceptionReason?: string;
      readonly reason?: never;
    }
  | {
      readonly status: typeof ROSTER_DECISIONS.REJECTED;
      readonly revision: number;
      readonly reason: string;
      readonly curpExceptionReason?: never;
    };

/**
 * Body of a release (`approved` → `released`): the board or a manager of the team, with the `revision` it
 * read and the reason the team will see. A released entry is final.
 */
export interface ReleaseRosterEntryRequest {
  readonly status: typeof ROSTER_ENTRY_STATUSES.RELEASED;
  readonly revision: number;
  readonly reason: string;
  readonly curpExceptionReason?: never;
}

/** Body of `PATCH .../roster-entries/:id/status`: a decision of the board or a release. */
export type ChangeRosterEntryStatusRequest = DecideRosterEntryRequest | ReleaseRosterEntryRequest;

/** One entry of a player's roster history in the league: the entry with its tournament and team names. */
export interface PlayerRosterHistoryItem extends RosterEntryResponse {
  readonly tournament: { readonly id: string; readonly name: string };
  readonly team: { readonly id: string; readonly name: string };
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
