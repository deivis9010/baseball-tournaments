/**
 * The result report of a game: the final score and the participants that the assigned scorer captures
 * and the board reviews. Only the shapes for now; the capture, submit, return and approve endpoints come
 * later and may refine them. Stable lowercase values: they are stored, so a value is never renamed.
 */

/**
 * How a game ended. `regular`: played to the end. `rainShortened`: stopped by rain (or another cause)
 * after enough innings to count. `forfeit`: one team lost by forfeit. `doubleForfeit`: both teams did.
 * `voided`: the game does not count.
 */
export const GAME_RESULT_TYPES = {
  REGULAR: 'regular',
  RAIN_SHORTENED: 'rainShortened',
  FORFEIT: 'forfeit',
  DOUBLE_FORFEIT: 'doubleForfeit',
  VOIDED: 'voided',
} as const;

export type GameResultType = (typeof GAME_RESULT_TYPES)[keyof typeof GAME_RESULT_TYPES];

/** Status of one version of a report. `superseded`: a later version replaced it. */
export const GAME_REPORT_STATUSES = {
  DRAFT: 'draft',
  SUBMITTED: 'submitted',
  RETURNED: 'returned',
  APPROVED: 'approved',
  SUPERSEDED: 'superseded',
} as const;

export type GameReportStatus = (typeof GAME_REPORT_STATUSES)[keyof typeof GAME_REPORT_STATUSES];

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

/**
 * A player who took part in the game: the team entry, the roster entry and the player, with the number
 * they wore. `sheetNumber`: the line of the paper score sheet, when the scorer records it.
 */
export interface GameParticipant {
  readonly teamEntryId: string;
  readonly rosterEntryId: string;
  readonly playerId: string;
  readonly number: number;
  readonly sheetNumber?: number;
}

/**
 * One version of the report of a game as the API returns it. `version` grows with every submission;
 * `reviewComment` is the board's comment when it returned the report; `revision` grows with every change
 * of the version, for optimistic concurrency like a game's.
 */
export interface GameReportResponse {
  readonly id: string;
  readonly gameId: string;
  readonly version: number;
  readonly status: GameReportStatus;
  readonly result: GameResult;
  readonly participants: readonly GameParticipant[];
  readonly reviewComment?: string;
  readonly revision: number;
}
