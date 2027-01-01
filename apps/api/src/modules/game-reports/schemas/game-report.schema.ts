import {
  GAME_LIMITS,
  GAME_REPORT_LIMITS,
  GAME_REPORT_STATUSES,
  GAME_RESULT_TYPES,
  type GameReportStatus,
  type GameResultType,
  ROSTER_LIMITS,
} from '@baseball-tournaments/contracts/baseball';
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { type HydratedDocument, SchemaTypes, type Types } from 'mongoose';
import { textLengthValidators } from '../../../common/database/text-length-validators';
import {
  FIRST_GAME_REPORT_REVISION,
  GAME_REPORT_LEVELS,
  GAME_REPORT_SOURCES,
  type GameReportLevel,
  type GameReportSource,
} from '../game-reports.types';

export const GAME_REPORT_COLLECTION = 'gameReports';

const isInteger = { validator: Number.isInteger, message: '{PATH} must be an integer' } as const;

/** `{ method, winnerEntryId }` of a tie decided by coin toss. */
@Schema({ _id: false, versionKey: false })
export class GameResultTiebreakFields {
  @Prop({ type: String, required: true, enum: ['coinToss'] })
  method!: 'coinToss';

  @Prop({ type: SchemaTypes.ObjectId, required: true })
  winnerEntryId!: Types.ObjectId;
}

/** The score of a report, with the limits of `GAME_REPORT_LIMITS`. */
@Schema({ _id: false, versionKey: false })
export class GameResultFields {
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

  /** Only on a tie; `default: undefined` stores nothing otherwise. */
  @Prop({ type: SchemaFactory.createForClass(GameResultTiebreakFields), default: undefined })
  tiebreak?: GameResultTiebreakFields;

  /** Set by board decisions (later tasks), never by the scorer's draft. */
  @Prop({ type: SchemaTypes.ObjectId, default: undefined })
  winnerEntryId?: Types.ObjectId;
}

/** One participant: the side, its roster entry and the player and team number copied from that entry. */
@Schema({ _id: false, versionKey: false })
export class GameReportParticipantFields {
  @Prop({ type: SchemaTypes.ObjectId, required: true })
  teamEntryId!: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, required: true })
  rosterEntryId!: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, required: true })
  playerId!: Types.ObjectId;

  @Prop({
    type: Number,
    required: true,
    min: ROSTER_LIMITS.number.min,
    max: ROSTER_LIMITS.number.max,
    validate: isInteger,
  })
  number!: number;

  @Prop({
    type: String,
    trim: true,
    validate: textLengthValidators({ min: 1, max: GAME_REPORT_LIMITS.sheetNumber.maxLength }),
  })
  sheetNumber?: string;
}

/**
 * A report of a game's result (`docs/domain/data-model.md`): the scorer's `draft` or a submitted version.
 * `leagueId` is the organization of the route, and every query filters by it; `tournamentId` and `gameId`
 * point to the game of the same league, which the service checks in the transaction that writes it.
 *
 * **A draft has no `version`** (the field is absent): it is the work in progress of the game, one per
 * game whoever the assigned scorer is (a scorer named later inherits it), and it gets the next version
 * number only when it is submitted. Submitted versions are numbered 1, 2... per game. `source` (`manual`)
 * and `level` (`quick`) only grow. `revision` starts at 1 and grows with every save, for optimistic
 * concurrency. `submittedBy` (never returned) and `submittedAt` are set when the draft is submitted (it
 * becomes version N, immutable). The board's review then sets, on that version, either `status: returned`
 * with `reviewComment` (1–500 characters, trimmed) or `status: approved` with `approvedBy` (never
 * returned) and `approvedAt`; each adds one to `revision`.
 *
 * A correction of the published result by the board is a new version (the highest + 1) stored directly as
 * `approved`, with `correctionReason` (1–300 characters, trimmed) and the board account as both
 * `submittedBy` and `approvedBy` (the same instant as `submittedAt` and `approvedAt`): the board wrote it
 * and approved it. The approved version it replaces becomes `superseded` (its revision + 1) and stays.
 *
 * `createdAt`/`updatedAt` are set by `timestamps`; `versionKey` is off, so no `__v` is stored. The `!`
 * on the properties only tells TypeScript that Mongoose fills them.
 */
@Schema({ collection: GAME_REPORT_COLLECTION, timestamps: true, versionKey: false })
export class GameReport {
  @Prop({ type: SchemaTypes.ObjectId, required: true })
  leagueId!: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, required: true })
  tournamentId!: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, required: true })
  gameId!: Types.ObjectId;

  @Prop({ type: Number, min: 1, validate: isInteger, default: undefined })
  version?: number;

  @Prop({ type: String, required: true, enum: Object.values(GAME_REPORT_SOURCES), default: GAME_REPORT_SOURCES.MANUAL })
  source!: GameReportSource;

  @Prop({ type: String, required: true, enum: Object.values(GAME_REPORT_LEVELS), default: GAME_REPORT_LEVELS.QUICK })
  level!: GameReportLevel;

  @Prop({ type: String, required: true, enum: Object.values(GAME_REPORT_STATUSES) })
  status!: GameReportStatus;

  @Prop({ type: SchemaFactory.createForClass(GameResultFields), required: true })
  result!: GameResultFields;

  @Prop({ type: [SchemaFactory.createForClass(GameReportParticipantFields)], default: [] })
  participants!: GameReportParticipantFields[];

  @Prop({ type: SchemaTypes.ObjectId, default: undefined })
  submittedBy?: Types.ObjectId;

  @Prop({ type: Date, default: undefined })
  submittedAt?: Date;

  @Prop({
    type: String,
    trim: true,
    default: undefined,
    validate: textLengthValidators({
      min: GAME_REPORT_LIMITS.reviewComment.minLength,
      max: GAME_REPORT_LIMITS.reviewComment.maxLength,
    }),
  })
  reviewComment?: string;

  @Prop({
    type: String,
    trim: true,
    default: undefined,
    validate: textLengthValidators({ min: GAME_LIMITS.reason.minLength, max: GAME_LIMITS.reason.maxLength }),
  })
  correctionReason?: string;

  @Prop({ type: SchemaTypes.ObjectId, default: undefined })
  approvedBy?: Types.ObjectId;

  @Prop({ type: Date, default: undefined })
  approvedAt?: Date;

  @Prop({ type: Number, required: true, default: FIRST_GAME_REPORT_REVISION, min: FIRST_GAME_REPORT_REVISION })
  revision!: number;
}

export type GameReportDocument = HydratedDocument<GameReport>;

/** A `gameReports` document as stored (what `lean()` and `toObject()` return). */
export interface GameReportStored extends GameReport {
  readonly _id: Types.ObjectId;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export const GameReportSchema = SchemaFactory.createForClass(GameReport);

/**
 * One version number per game: two submissions never share it. Partial on `version` existing, so the
 * draft (no version) adds no key. It also serves "the latest version of a game" (sorted by version).
 */
GameReportSchema.index(
  { leagueId: 1, gameId: 1, version: 1 },
  { unique: true, partialFilterExpression: { version: { $exists: true } } },
);

/**
 * One draft per game, also between two first saves at once (the second one's duplicate key answers 409
 * GAME_REPORT_REVISION_CONFLICT). It serves the read of the game's draft.
 */
GameReportSchema.index(
  { leagueId: 1, gameId: 1 },
  { unique: true, partialFilterExpression: { status: GAME_REPORT_STATUSES.DRAFT } },
);
