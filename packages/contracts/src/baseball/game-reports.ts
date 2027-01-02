import type { ErrorDetails } from '../core/index.js';
import { GAME_STATUSES, type GameStatus } from './games.js';
import type { RosterEntryStatus } from './rosters.js';

/**
 * The result report of a game: the final score and the participants that the assigned scorer captures
 * and the board reviews. The scorer saves a draft (`PUT .../games/:gameId/report`); submitting, returning
 * and approving come later and may refine these shapes. Stable lowercase values: they are stored, so a
 * value is never renamed.
 */

/**
 * How a game ended. `regular`: played to the end. `rainShortened`: stopped by rain (or another cause)
 * after enough innings to count. `forfeit`: one team lost by forfeit. `doubleForfeit`: both teams did.
 * `voided`: the game does not count. The scorer's draft only takes `regular` for now
 * (`GAME_CAPTURE_RESULT_TYPES`); the others are board decisions or come later.
 */
export const GAME_RESULT_TYPES = {
  REGULAR: 'regular',
  RAIN_SHORTENED: 'rainShortened',
  FORFEIT: 'forfeit',
  DOUBLE_FORFEIT: 'doubleForfeit',
  VOIDED: 'voided',
} as const;

export type GameResultType = (typeof GAME_RESULT_TYPES)[keyof typeof GAME_RESULT_TYPES];

/** The result types a scorer may capture in a draft: only a game played to the end, for now. */
export const GAME_CAPTURE_RESULT_TYPES = [GAME_RESULT_TYPES.REGULAR] as const satisfies readonly GameResultType[];

/**
 * Status of one version of a report. `draft`: the scorer's work in progress, one per game, without a
 * version number. `superseded`: an approved version that a correction of the board replaced (it stays
 * stored, the board still reads it).
 */
export const GAME_REPORT_STATUSES = {
  DRAFT: 'draft',
  SUBMITTED: 'submitted',
  RETURNED: 'returned',
  APPROVED: 'approved',
  SUPERSEDED: 'superseded',
} as const;

export type GameReportStatus = (typeof GAME_REPORT_STATUSES)[keyof typeof GAME_REPORT_STATUSES];

/**
 * The statuses of a game whose result the assigned scorer may capture: still to play or capture
 * (`scheduled`) and sent back by the board (`returned`). The API answers 409 GAME_NOT_CAPTURABLE otherwise.
 */
export const GAME_CAPTURABLE_STATUSES = [
  GAME_STATUSES.SCHEDULED,
  GAME_STATUSES.RETURNED,
] as const satisfies readonly GameStatus[];

/** Whether the assigned scorer may capture the result of a game in `status`. */
export function isGameCapturable(status: GameStatus): boolean {
  const capturable: readonly GameStatus[] = GAME_CAPTURABLE_STATUSES;
  return capturable.includes(status);
}

/**
 * Limits of a captured result, shared by the API DTOs and the web form. Runs and innings are whole
 * numbers in these inclusive ranges; `sheetNumber` is free text (`23` or `23/7`) of at most this many
 * characters (code points, after trimming); `participants` is the most a request may send;
 * `reviewComment` is the board's comment when it returns a report (trimmed, required).
 */
export const GAME_REPORT_LIMITS = {
  runs: { min: 0, max: 99 },
  innings: { min: 1, max: 20 },
  sheetNumber: { maxLength: 10 },
  participants: { maxItems: 100 },
  reviewComment: { minLength: 1, maxLength: 500 },
} as const;

/** How a tie that the rules do not break on the field was decided, and the team entry that won it. */
export interface GameResultTiebreak {
  readonly method: 'coinToss';
  readonly winnerEntryId: string;
}

/**
 * The final score of a game. `winnerEntryId`: the team entry that won, when the score alone does not
 * say it (for example a forfeit); `tiebreak`: how a tie was decided.
 */
export interface GameResult {
  readonly homeRuns: number;
  readonly awayRuns: number;
  readonly inningsPlayed: number;
  readonly type: GameResultType;
  readonly tiebreak?: GameResultTiebreak;
  readonly winnerEntryId?: string;
}

/** The result a scorer sends: the score, the innings, the type and, only for a tie, its tiebreak. */
export type GameResultInput = Omit<GameResult, 'winnerEntryId'>;

/**
 * One participant the scorer checks: the side (team entry) and its roster entry, with the number as
 * written on the sheet when the scorer records it. The player and the team number come from the roster
 * entry on the server, never from the client.
 */
export interface GameParticipantInput {
  readonly teamEntryId: string;
  readonly rosterEntryId: string;
  readonly sheetNumber?: string;
}

/**
 * Body of `PUT /api/organizations/:organizationId/tournaments/:tournamentId/games/:gameId/report`: the
 * whole draft. `revision` is the draft's as it was read; absent (or `0`) for the first save.
 */
export interface SaveGameReportDraftRequest {
  readonly revision?: number;
  readonly result: GameResultInput;
  readonly participants: readonly GameParticipantInput[];
}

/** A player as the capture shows it: names only. */
export interface GameReportPlayer {
  readonly id: string;
  readonly firstName: string;
  readonly lastName: string;
}

/**
 * A player who took part in the game: the team entry, the roster entry and the team number of that entry,
 * with the number as written on the sheet (`sheetNumber`) when the scorer recorded it. `player` is `null`
 * when the caller may not know who it is (an entry linked by CURP, before approval, for anyone but the
 * board, as on the roster).
 */
export interface GameReportParticipant {
  readonly teamEntryId: string;
  readonly rosterEntryId: string;
  readonly number: number;
  readonly sheetNumber?: string;
  readonly player: GameReportPlayer | null;
}

/**
 * The report of a game as the API returns it: the draft, or else its latest version. `version` is absent
 * on a draft and grows with every submission; `reviewComment` is the board's comment when it returned the
 * report (on the draft of a returned game, the comment of the version it corrects, so the scorer keeps
 * seeing it after saving); `correctionReason` is the board's reason on a version that corrects a published
 * result; `revision` grows with every save, for optimistic concurrency like a game's. `submittedAt` is
 * set on a submitted version (when the scorer sent it to review). `updatedAt` and `submittedAt` are ISO
 * 8601 instants in UTC.
 */
export interface GameReportResponse {
  readonly id: string;
  readonly gameId: string;
  readonly version?: number;
  readonly status: GameReportStatus;
  readonly result: GameResult;
  readonly participants: readonly GameReportParticipant[];
  readonly reviewComment?: string;
  /** The board's reason, on a version written by a correction of the published result. */
  readonly correctionReason?: string;
  readonly revision: number;
  readonly submittedAt?: string;
  readonly updatedAt: string;
}

/**
 * Body of `POST …/games/:gameId/report/submission`: the scorer sends the draft to the board's review. Both
 * revisions are the ones the screen showed: the game's (`GAME_REVISION_CONFLICT` when it changed) and the
 * draft's (`GAME_REPORT_REVISION_CONFLICT`), so nothing is sent that the scorer did not see.
 */
export interface SubmitGameReportRequest {
  readonly gameRevision: number;
  readonly reportRevision: number;
}

/**
 * Answer of the submission: the submitted version (status `submitted`, its `version` and `submittedAt`)
 * and the game's new status and revision, so the screen updates without reading the game again.
 */
export interface SubmitGameReportResponse {
  readonly report: GameReportResponse;
  readonly game: { readonly status: GameStatus; readonly revision: number };
}

/** A roster entry the capture offers: its team number, its status and the player (as in a participant). */
export interface GameReportRosterPlayer {
  readonly rosterEntryId: string;
  readonly number: number;
  readonly status: RosterEntryStatus;
  readonly player: GameReportPlayer | null;
}

/** The roster entries of one side that may play the game, by number. */
export interface GameReportRosterSide {
  readonly entryId: string;
  readonly players: readonly GameReportRosterPlayer[];
}

/**
 * `GET .../games/:gameId/report/roster`: what the capture form offers on each side, only the entries
 * that may play on the game's date (proposed, approved, or released on or after that date).
 */
export interface GameReportRosterResponse {
  readonly home: GameReportRosterSide;
  readonly away: GameReportRosterSide;
}

/** `details` of `409 GAME_PARTICIPANT_INVALID`: the first roster entry that may not play for that side. */
export interface GameParticipantInvalidDetails extends ErrorDetails {
  readonly rosterEntryId: string;
}

/**
 * `details` of `400 GAME_PARTICIPANTS_INVALID` when one player is marked twice (a player transferred
 * between the two teams of the game is on both rosters that day): the roster entries of that player, in
 * the order sent. Absent for the other causes of the code.
 */
export interface GameParticipantsInvalidDetails extends ErrorDetails {
  readonly rosterEntryIds: readonly string[];
}

/**
 * Body of `POST …/games/:gameId/report/return` (board): sends the submitted version back to the scorer
 * with a comment (trimmed, `GAME_REPORT_LIMITS.reviewComment`; empty → `400 GAME_REASON_REQUIRED`). Both
 * revisions are the ones the screen showed, as in a submission.
 */
export interface ReturnGameReportRequest {
  readonly gameRevision: number;
  readonly reportRevision: number;
  readonly comment: string;
}

/**
 * Body of `POST …/games/:gameId/report/approval` (board): approves the submitted version and publishes the
 * game's result. Both revisions are the ones the screen showed.
 */
export interface ApproveGameReportRequest {
  readonly gameRevision: number;
  readonly reportRevision: number;
}

/**
 * Body of `POST …/games/:gameId/report/correction` (board): corrects the result of a `published` game with
 * the whole corrected report, as a draft carries it (the same limits and rules), from the game's revision
 * the screen showed, and the reason (trimmed, `GAME_LIMITS.reason`; empty → `400 GAME_REASON_REQUIRED`).
 * It becomes a new approved version that replaces the published one (now `superseded`), its appearances
 * and the game's result; the answer is a `GameReportReviewResponse`. A report equal to the published one
 * → `400 GAME_CORRECTION_UNCHANGED`.
 */
export interface CorrectGameReportRequest {
  readonly gameRevision: number;
  readonly result: GameResultInput;
  readonly participants: readonly GameParticipantInput[];
  readonly reason: string;
}

/**
 * Answer of a return, an approval or a correction: the version as it was left (`returned` with its `reviewComment`, or
 * `approved`) and the game's new status (`returned` or `published`) and revision.
 */
export interface GameReportReviewResponse {
  readonly report: GameReportResponse;
  readonly game: { readonly status: GameStatus; readonly revision: number };
}

/**
 * `GET …/games/:gameId/participants`: who played a published game, from its approved version, for the
 * board, the scorers of the league and the managers of the two teams. A player linked by CURP and not
 * approved yet is `null` for anyone but the board, as on the roster.
 */
export interface GameParticipantsResponse {
  readonly gameId: string;
  readonly participants: readonly GameReportParticipant[];
}
