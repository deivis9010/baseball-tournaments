import {
  SEASON_LIMITS,
  SEASON_STATUSES,
  SEASON_YEAR_LIMITS,
  type SeasonStatus,
} from '@baseball-tournaments/contracts/baseball';
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { type HydratedDocument, SchemaTypes, type Types } from 'mongoose';
import { textLengthValidators } from '../../../common/database/text-length-validators';

export const SEASON_COLLECTION = 'seasons';

/**
 * A season of a league: one calendar year (`docs/domain/rules.md`, seasons). `leagueId` is the
 * organization of the route, and every query filters by it. `year` is unique in the league (index
 * `{ leagueId, year }`); the repository reports a violation as `DuplicateKeyError`. `name` is an
 * optional label, not unique.
 *
 * `revision` is an internal counter, never in a DTO or a response. Every season write and every
 * tournament write in the season increase it (`$inc`) in their transaction, so two transactions that
 * depend on the season (for example a delete and a tournament creation) conflict instead of both
 * committing (write skew guard).
 *
 * `createdAt`/`updatedAt` are set by `timestamps`; `versionKey` is off, so no `__v` is stored. The `!`
 * on the properties only tells TypeScript that Mongoose fills them.
 */
@Schema({ collection: SEASON_COLLECTION, timestamps: true, versionKey: false })
export class Season {
  @Prop({ type: SchemaTypes.ObjectId, required: true })
  leagueId!: Types.ObjectId;

  /** Absent when there is none; `textLengthValidators({ min })` keeps an empty string out of the database. */
  @Prop({
    type: String,
    trim: true,
    validate: textLengthValidators({ min: SEASON_LIMITS.name.minLength, max: SEASON_LIMITS.name.maxLength }),
  })
  name?: string;

  @Prop({
    type: Number,
    required: true,
    min: SEASON_YEAR_LIMITS.min,
    max: SEASON_YEAR_LIMITS.max,
    validate: { validator: Number.isInteger, message: 'year must be an integer' },
  })
  year!: number;

  @Prop({ type: String, required: true, enum: Object.values(SEASON_STATUSES), default: SEASON_STATUSES.PLANNED })
  status!: SeasonStatus;

  @Prop({ type: Number, required: true, default: 0, min: 0 })
  revision!: number;
}

export type SeasonDocument = HydratedDocument<Season>;

/** A `seasons` document as stored (what `lean()` and `toObject()` return). */
export interface SeasonStored extends Season {
  readonly _id: Types.ObjectId;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export const SeasonSchema = SchemaFactory.createForClass(Season);

/** One season per year in a league; two leagues may have the same year. It also serves the list by year. */
SeasonSchema.index({ leagueId: 1, year: 1 }, { unique: true });
