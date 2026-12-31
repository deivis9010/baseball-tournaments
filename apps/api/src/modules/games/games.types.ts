import type {
  GameChangeField,
  GameResultTiebreak,
  GameResultType,
  GameStatus,
  LeagueDateTime,
  MyGameStatus,
} from '@baseball-tournaments/contracts/baseball';
import type { TeamEntryTeamView } from '../team-entries/team-entries.types';

/*
 * Plain types shared by the layers of the `games` module. They live apart from the repository so the
 * DTO mappers and the service depend on these shapes, not on the class that queries Mongo.
 */

/**
 * One change of one field as the app sees it (`GameChange` of the contracts with `at` as a `Date`, plus
 * the `actorId` that is stored but never returned). `from`/`to`: an ISO instant for `startsAt`, a status
 * for `status`, an id for the others.
 */
export interface GameChangeRecord {
  readonly at: Date;
  readonly actorId: string;
  readonly field: GameChangeField;
  readonly from: string;
  readonly to: string;
  readonly reason: string;
}

/**
 * The published result of a game, as stored: the score of the approved version of its report, the team
 * entry that won, the tiebreak of a tie, and which version was published and when (those three stay
 * internal; members see the score, the innings, the type, the winner and the tiebreak).
 */
export interface GamePublishedResultRecord {
  readonly homeRuns: number;
  readonly awayRuns: number;
  readonly inningsPlayed: number;
  readonly type: GameResultType;
  readonly winnerEntryId: string;
  readonly tiebreak?: GameResultTiebreak;
  readonly reportId: string;
  readonly version: number;
  readonly publishedAt: Date;
}

/** A game as stored: a plain object, ids as strings, no Mongoose types. */
export interface GameRecord {
  readonly id: string;
  /** The league (organization) of the tournament; set on creation, never changed. */
  readonly leagueId: string;
  readonly tournamentId: string;
  readonly homeEntryId: string;
  readonly awayEntryId: string;
  readonly venueId: string;
  readonly startsAt: Date;
  /** Distinct umpire ids (stored as `umpires`), without positions, in the order assigned; empty until umpires are assigned. */
  readonly umpireIds: readonly string[];
  /** The user id of the scorer; absent when none is assigned. */
  readonly scorerId?: string;
  readonly status: GameStatus;
  /** Starts at `FIRST_GAME_REVISION` and grows by one with every change of the game. */
  readonly revision: number;
  /** Changes of the start, the venue or the teams, oldest first. */
  readonly changeHistory: readonly GameChangeRecord[];
  /** Set when the board publishes the result; absent before. */
  readonly result?: GamePublishedResultRecord;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

/** Revision of a new game. */
export const FIRST_GAME_REVISION = 1;

/** Fields of a schedule request: ids in lowercase, the league's wall-clock date and time. */
export interface CreateGameInput {
  readonly homeEntryId: string;
  readonly awayEntryId: string;
  /** Calendar date `YYYY-MM-DD` on the league's wall clock. */
  readonly startDate: string;
  /** Time of day `HH:mm` on the league's wall clock. */
  readonly startTime: string;
  readonly venueId: string;
  /** Up to `GAME_LIMITS.umpires.maxItems` distinct umpire ids; absent is none. */
  readonly umpireIds?: readonly string[];
  /** The user id of the scorer (lowercase); absent or `null` is none. */
  readonly scorerId?: string | null;
}

/** What the repository stores for a new game; ids are the stored (lowercase) ones. */
export interface CreateGameData {
  readonly leagueId: string;
  readonly tournamentId: string;
  readonly homeEntryId: string;
  readonly awayEntryId: string;
  readonly venueId: string;
  readonly startsAt: Date;
  readonly umpireIds: readonly string[];
  /** Absent: no scorer. */
  readonly scorerId?: string;
}

/**
 * Fields of an edit request: the revision it is based on and at least one field (ids in lowercase).
 * `start` is the league's wall-clock date and time, both or neither. `reason` is trimmed; an empty one
 * is absent.
 */
export interface UpdateGameInput {
  readonly revision: number;
  readonly start?: LeagueDateTime;
  readonly venueId?: string;
  readonly homeEntryId?: string;
  readonly awayEntryId?: string;
  /** The whole new umpire list (ids in lowercase); absent keeps the umpires. */
  readonly umpireIds?: readonly string[];
  /** The new scorer (lowercase user id), `null` to remove it; absent keeps it. */
  readonly scorerId?: string | null;
  readonly reason?: string;
}

/** The fields of a game an edit may change, as the repository stores them (ids in lowercase). */
export interface GameSchedule {
  readonly startsAt: Date;
  readonly venueId: string;
  readonly homeEntryId: string;
  readonly awayEntryId: string;
}

/**
 * What an update writes: the schedule and, for a status change, the new status; for an edit of the
 * umpires, the new list (absent keeps it).
 */
export interface GameUpdateData extends GameSchedule {
  readonly status?: GameStatus;
  readonly umpireIds?: readonly string[];
  /** The new scorer, `null` to remove it; absent keeps it. */
  readonly scorerId?: string | null;
  /** The published result (only the publication sets it); absent keeps it. */
  readonly result?: GamePublishedResultRecord;
}

/**
 * Fields of a status change request: the revision it is based on, the target status and the trimmed
 * reason (absent when empty). Only a reschedule carries `start` (the league date and time) and an
 * optional `venueId` (lowercase); the DTO rejects them on any other target.
 */
export interface ChangeGameStatusInput {
  readonly revision: number;
  readonly status: GameStatus;
  readonly reason?: string;
  readonly start?: LeagueDateTime;
  readonly venueId?: string;
}

/** Filter of the list: absent `status` lists every game. */
export interface GameListFilter {
  readonly status?: GameStatus;
}

/** One side of a game as the service returns it. */
export interface GameSideView {
  readonly entryId: string;
  readonly team: TeamEntryTeamView;
}

/** The venue as a game shows it. */
export interface GameVenueView {
  readonly id: string;
  readonly name: string;
}

/** An umpire as a game shows it. */
export interface GameUmpireView {
  readonly id: string;
  readonly name: string;
}

/** The account of a game's scorer: its user id and public fields. */
export interface GameScorerView {
  readonly userId: string;
  readonly email: string;
  readonly displayName?: string;
}

/**
 * A game with its teams, its venue, its umpires (in the stored order) and its scorer's account, what the
 * service returns to the controller. The controller decides whether the caller sees the scorer.
 */
export interface GameView extends GameRecord {
  readonly home: GameSideView;
  readonly away: GameSideView;
  readonly venue: GameVenueView;
  readonly umpires: readonly GameUmpireView[];
  readonly scorer?: GameScorerView;
}

/** A `scheduled` game that clashes with a new one: its id and its tournament, for the error details. */
export interface GameConflict {
  readonly id: string;
  readonly tournamentId: string;
}

/** A `scheduled` game where one of the umpires is busy, and that umpire. */
export interface GameUmpireConflict extends GameConflict {
  readonly umpireId: string;
}

/** The statuses a scorer's "my games" query asks for: at least one, from `MY_GAME_STATUSES`. */
export interface MyGamesFilter {
  readonly statuses: readonly MyGameStatus[];
}

/** One game of a scorer's "my games": the stored game with its tournament, teams and venue. */
export interface MyGameView {
  readonly id: string;
  readonly tournament: { readonly id: string; readonly name: string };
  readonly status: MyGameStatus;
  readonly revision: number;
  readonly startsAt: Date;
  readonly venue: GameVenueView;
  readonly home: GameSideView;
  readonly away: GameSideView;
}
