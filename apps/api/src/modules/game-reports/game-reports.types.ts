import type {
  GameParticipantInput,
  GameReportPlayer,
  GameReportStatus,
  GameResult,
  GameResultInput,
} from '@baseball-tournaments/contracts/baseball';
import type { GameRecord } from '../games/games.types';

/*
 * Plain types shared by the layers of the `game-reports` module. They live apart from the repository so
 * the DTO mappers and the service depend on these shapes, not on the class that queries Mongo.
 */

/** `revision` of a new draft. A first save sends none (or `0`, `NO_DRAFT_REVISION`). */
export const FIRST_GAME_REPORT_REVISION = 1;

/** The revision a save sends when it read no draft. */
export const NO_DRAFT_REVISION = 0;

/** Who wrote a report: the scorer by hand. Only grows (`ai` is planned). Stored, never returned. */
export const GAME_REPORT_SOURCES = { MANUAL: 'manual' } as const;

export type GameReportSource = (typeof GAME_REPORT_SOURCES)[keyof typeof GAME_REPORT_SOURCES];

/** How much a report holds: the score and the participants. Only grows (`full` is planned). Stored, never returned. */
export const GAME_REPORT_LEVELS = { QUICK: 'quick' } as const;

export type GameReportLevel = (typeof GAME_REPORT_LEVELS)[keyof typeof GAME_REPORT_LEVELS];

/** A participant as stored: the player and the team number are copied from the roster entry. */
export interface GameReportParticipantRecord {
  readonly teamEntryId: string;
  readonly rosterEntryId: string;
  readonly playerId: string;
  readonly number: number;
  readonly sheetNumber?: string;
}

/** A report (draft or version) as the rest of the app sees it: a plain object, ids as strings. */
export interface GameReportRecord {
  readonly id: string;
  readonly leagueId: string;
  readonly tournamentId: string;
  readonly gameId: string;
  /** Absent on a draft; 1, 2... on the submitted versions. */
  readonly version?: number;
  readonly source: GameReportSource;
  readonly level: GameReportLevel;
  readonly status: GameReportStatus;
  readonly result: GameResult;
  readonly participants: readonly GameReportParticipantRecord[];
  readonly submittedBy?: string;
  readonly submittedAt?: Date;
  /** The board's comment when it returned this version (on a draft view: the comment of the version it corrects). */
  readonly reviewComment?: string;
  /** The board's reason, on a version written by a correction of the published result. */
  readonly correctionReason?: string;
  /** Who approved this version (never returned) and when; set by the approval (or the correction). */
  readonly approvedBy?: string;
  readonly approvedAt?: Date;
  readonly revision: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

/** A save of the draft as the service receives it: ids in lowercase, sheet numbers trimmed. */
export interface SaveGameReportDraftInput {
  /** The draft's revision as it was read; `NO_DRAFT_REVISION` when there was none. */
  readonly revision: number;
  readonly result: GameResultInput;
  readonly participants: readonly GameParticipantInput[];
}

/** What the repository writes on a draft: the whole score and participants. */
export interface GameReportDraftData {
  readonly result: GameResult;
  readonly participants: readonly GameReportParticipantRecord[];
}

/** A submission as the service receives it: the revisions the screen showed. */
export interface SubmitGameReportInput {
  readonly gameRevision: number;
  readonly reportRevision: number;
}

/** What the repository writes when a draft becomes a version. */
export interface GameReportSubmission {
  readonly version: number;
  readonly submittedBy: string;
  readonly submittedAt: Date;
  /** The team that won: more runs, or the coin toss on a tie. */
  readonly winnerEntryId: string;
}

/** A return as the service receives it: the revisions the screen showed and the trimmed comment (absent when empty). */
export interface ReturnGameReportInput {
  readonly gameRevision: number;
  readonly reportRevision: number;
  readonly comment?: string;
}

/** An approval as the service receives it: the revisions the screen showed. */
export type ApproveGameReportInput = SubmitGameReportInput;

/**
 * A correction as the service receives it: the game's revision the screen showed, the whole corrected
 * report (ids in lowercase, sheet numbers trimmed) and the trimmed reason (absent when empty).
 */
export interface CorrectGameReportInput {
  readonly gameRevision: number;
  readonly result: GameResultInput;
  readonly participants: readonly GameParticipantInput[];
  readonly reason?: string;
}

/** What the repository writes for a correction: a new approved version of the game. */
export interface GameReportCorrection {
  readonly version: number;
  readonly result: GameResult;
  readonly participants: readonly GameReportParticipantRecord[];
  readonly correctionReason: string;
  /** The board account: it both wrote (`submittedBy`) and approved (`approvedBy`) the version. */
  readonly correctedBy: string;
  readonly correctedAt: Date;
}

/** What the repository writes when the board approves a version. */
export interface GameReportApproval {
  readonly approvedBy: string;
  readonly approvedAt: Date;
}

/** What the submission, the review and the correction return: the version and the game as it was left. */
export interface GameReportSubmissionView {
  readonly report: GameReportView;
  readonly game: { readonly status: GameRecord['status']; readonly revision: number };
}

/** The game of a new draft. */
export interface GameReportDraftOwner {
  readonly leagueId: string;
  readonly tournamentId: string;
  readonly gameId: string;
}

/**
 * Who reads the participants of a published game: whether it is the board (or a super admin), whether it
 * reads every team (the board, a super admin or a scorer of the league), and the teams it manages.
 */
export interface GameParticipantsCaller {
  readonly isBoard: boolean;
  readonly readsEveryTeam: boolean;
  readonly managedTeamIds: readonly string[];
}

/** The participants of a published game, named (or hidden) for the caller. */
export interface GameParticipantsView {
  readonly gameId: string;
  readonly participants: readonly GameReportParticipantView[];
}

/** Who reads or saves a report: the account and whether it is the league's board (or a super admin). */
export interface GameReportCaller {
  readonly userId: string;
  readonly isBoard: boolean;
}

/** A participant as the service returns it: `player` is `null` when the caller may not know who it is. */
export interface GameReportParticipantView {
  readonly teamEntryId: string;
  readonly rosterEntryId: string;
  readonly number: number;
  readonly sheetNumber?: string;
  readonly player: GameReportPlayer | null;
}

/** A report with its participants named (or hidden), what the service returns to the controller. */
export interface GameReportView extends Omit<GameReportRecord, 'participants'> {
  readonly participants: readonly GameReportParticipantView[];
}
