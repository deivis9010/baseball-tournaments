import {
  GAME_CHANGE_FIELDS,
  GAME_LIMITS,
  GAME_REPORT_LIMITS,
  GAME_RESULT_TYPES,
  GAME_STATUSES,
  type GameChangeField,
  type GameResultType,
  type GameStatus,
} from '@baseball-tournaments/contracts/baseball';
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { type HydratedDocument, SchemaTypes, type Types } from 'mongoose';
import { textLengthValidators } from '../../../common/database/text-length-validators';
import { FIRST_GAME_REVISION } from '../games.types';

export const GAME_COLLECTION = 'games';

/**
 * One item of `changeHistory` (`GameChange` of the contracts plus `actorId`): one change of one field
 * with the previous and the new value as text (an ISO instant for `startsAt`, an id for the others),
 * who made it (never returned) and why.
 */
@Schema({ _id: false, versionKey: false })
export class GameChangeFields {
  @Prop({ type: Date, required: true })
  at!: Date;

  @Prop({ type: SchemaTypes.ObjectId, required: true })
  actorId!: Types.ObjectId;

  @Prop({ type: String, required: true, enum: Object.values(GAME_CHANGE_FIELDS) })
  field!: GameChangeField;

  @Prop({ type: String, required: true })
  from!: string;

  @Prop({ type: String, required: true })
  to!: string;

  @Prop({
    type: String,
    required: true,
    trim: true,
    validate: textLengthValidators({ min: GAME_LIMITS.reason.minLength, max: GAME_LIMITS.reason.maxLength }),
  })
  reason!: string;
}

export const GameChangeSchema = SchemaFactory.createForClass(GameChangeFields);

const isInteger = { validator: Number.isInteger, message: '{PATH} must be an integer' } as const;

/** `{ method, winnerEntryId }` of a published tie decided by coin toss. */
@Schema({ _id: false, versionKey: false })
export class GamePublishedTiebreakFields {
  @Prop({ type: String, required: true, enum: ['coinToss'] })
  method!: 'coinToss';

  @Prop({ type: SchemaTypes.ObjectId, required: true })
  winnerEntryId!: Types.ObjectId;
}

/**
 * The published result (`GamePublishedResultRecord`): the score of the approved version with the limits
 * of `GAME_REPORT_LIMITS`, the winner, the tiebreak of a tie, and the version published (`reportId`,
 * `version`) and when (`publishedAt`).
 */
@Schema({ _id: false, versionKey: false })
export class GamePublishedResultFields {
  @Prop({
    type: Number,
    required: true,
    min: GAME_REPORT_LIMITS.runs.min,
    max: GAME_REPORT_LIMITS.runs.max,
    validate: isInteger,
  })
  homeRuns!: number;

  @Prop({
    type: Number,
    required: true,
    min: GAME_REPORT_LIMITS.runs.min,
    max: GAME_REPORT_LIMITS.runs.max,
    validate: isInteger,
  })
  awayRuns!: number;

  @Prop({
    type: Number,
    required: true,
    min: GAME_REPORT_LIMITS.innings.min,
    max: GAME_REPORT_LIMITS.innings.max,
    validate: isInteger,
  })
  inningsPlayed!: number;

  @Prop({ type: String, required: true, enum: Object.values(GAME_RESULT_TYPES) })
  type!: GameResultType;

  @Prop({ type: SchemaTypes.ObjectId, required: true })
  winnerEntryId!: Types.ObjectId;

  /** Only on a tie; `default: undefined` stores nothing otherwise. */
  @Prop({ type: SchemaFactory.createForClass(GamePublishedTiebreakFields), default: undefined })
  tiebreak?: GamePublishedTiebreakFields;

  @Prop({ type: SchemaTypes.ObjectId, required: true })
  reportId!: Types.ObjectId;

  @Prop({ type: Number, required: true, min: 1, validate: isInteger })
  version!: number;

  @Prop({ type: Date, required: true })
  publishedAt!: Date;
}

/**
 * A game of a tournament (`docs/domain/data-model.md`). `leagueId` is the organization of the route,
 * and every query filters by it; `tournamentId`, both team entries and the venue point to documents of
 * the same league, which the service checks in the transaction that writes the game.
 *
 * `startsAt` is the instant in UTC; the API derives the league's wall-clock date and time from it.
 * `status` starts `scheduled`; its enum is `GAME_STATUSES`, the scheduling and the result statuses (the
 * enum only grows, so no stored value changes). `umpires` is a plain list of distinct umpire ids (no
 * position: umpires rotate), empty until they are assigned. `scorerId` is the account of the scorer (a core membership of
 * the league with the `scorer` role when it was assigned), absent until one is. `revision` starts at 1 and grows with every change of the
 * game, for optimistic concurrency like `players.revision`. `changeHistory` keeps one
 * `GameChangeFields` item per changed field of every edit, oldest first. `result` is set when the board
 * publishes the game (`GamePublishedResultFields`).
 *
 * `createdAt`/`updatedAt` are set by `timestamps`; `versionKey` is off, so no `__v` is stored. The `!`
 * on the properties only tells TypeScript that Mongoose fills them.
 */
@Schema({ collection: GAME_COLLECTION, timestamps: true, versionKey: false })
export class Game {
  @Prop({ type: SchemaTypes.ObjectId, required: true })
  leagueId!: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, required: true })
  tournamentId!: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, required: true })
  homeEntryId!: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, required: true })
  awayEntryId!: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, required: true })
  venueId!: Types.ObjectId;

  @Prop({ type: Date, required: true })
  startsAt!: Date;

  @Prop({ type: [SchemaTypes.ObjectId], default: [] })
  umpires!: Types.ObjectId[];

  /** The user id of the scorer's account; absent when none is assigned (`default: undefined` stores nothing). */
  @Prop({ type: SchemaTypes.ObjectId, default: undefined })
  scorerId?: Types.ObjectId;

  @Prop({
    type: String,
    required: true,
    enum: Object.values(GAME_STATUSES),
    default: GAME_STATUSES.SCHEDULED,
  })
  status!: GameStatus;

  @Prop({ type: Number, required: true, default: FIRST_GAME_REVISION, min: FIRST_GAME_REVISION })
  revision!: number;

  @Prop({ type: [GameChangeSchema], default: [] })
  changeHistory!: GameChangeFields[];

  /** Set by the publication; absent before (`default: undefined` stores nothing). */
  @Prop({ type: SchemaFactory.createForClass(GamePublishedResultFields), default: undefined })
  result?: GamePublishedResultFields;
}

export type GameDocument = HydratedDocument<Game>;

/** A `games` document as stored (what `lean()` and `toObject()` return). */
export interface GameStored extends Game {
  readonly _id: Types.ObjectId;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export const GameSchema = SchemaFactory.createForClass(Game);

/**
 * The list of a tournament's games in start order: `leagueId` leads the key, like every index of the
 * domain; `_id` breaks ties between games at the same time, so pages never overlap or skip.
 */
GameSchema.index({ leagueId: 1, tournamentId: 1, startsAt: 1, _id: 1 });

/**
 * The last barrier of the venue rule (`docs/domain/rules.md`, scheduling conflicts): two `scheduled`
 * games of the league never start at the same instant at the same venue. Partial, so a postponed or
 * cancelled game leaves its slot free. It also serves the service's window query of the venue (the
 * query repeats `status: 'scheduled'`, so the planner may use a partial index). The gap of
 * `GAME_MIN_GAP_MINUTES` is checked by the service under the venue lock; this index only catches the
 * exact same start, for example a writer that forgets the lock.
 */
GameSchema.index(
  { leagueId: 1, venueId: 1, startsAt: 1 },
  { unique: true, partialFilterExpression: { status: GAME_STATUSES.SCHEDULED } },
);

/**
 * The window query of the umpire rule (`docs/domain/rules.md`, umpire assignment): a multikey index (one
 * key per umpire of a game) with the start after it, so "a `scheduled` game of the league where one of
 * these umpires starts inside the window" is an index range per umpire. Partial on `scheduled` like the
 * venue index (the query repeats the filter) and not unique: the gap is checked by the service under
 * the umpire locks, and a game without umpires adds no key.
 */
GameSchema.index(
  { leagueId: 1, umpires: 1, startsAt: 1 },
  { partialFilterExpression: { status: GAME_STATUSES.SCHEDULED } },
);

/**
 * "My games" of a scorer (`docs/domain/rules.md`, my games): the games of the league assigned to one
 * scorer, in start order, across every tournament. Partial on `scorerId` existing, so a game without a
 * scorer adds no key, and not unique (a scorer has many games). The status filter runs on the documents
 * of the range: a scorer has few games, and the statuses asked change with the filter.
 */
GameSchema.index(
  { leagueId: 1, scorerId: 1, startsAt: 1, _id: 1 },
  { partialFilterExpression: { scorerId: { $exists: true } } },
);
