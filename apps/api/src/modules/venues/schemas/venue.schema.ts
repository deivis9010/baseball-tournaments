import { VENUE_LIMITS } from '@baseball-tournaments/contracts/baseball';
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { type HydratedDocument, SchemaTypes, type Types } from 'mongoose';
import { textLengthValidators } from '../../../common/database/text-length-validators';
import { NAME_COLLATION } from '../../league/name-collation';

export const VENUE_COLLECTION = 'venues';

/**
 * `{ latitude, longitude }` of a venue, in decimal degrees. A subdocument without `_id`: both
 * coordinates are required, so a stored location is always whole, and the ranges of `VENUE_LIMITS`
 * keep an impossible point out of the database.
 */
@Schema({ _id: false, versionKey: false })
export class GeoLocationFields {
  @Prop({ type: Number, required: true, min: VENUE_LIMITS.latitude.min, max: VENUE_LIMITS.latitude.max })
  latitude!: number;

  @Prop({ type: Number, required: true, min: VENUE_LIMITS.longitude.min, max: VENUE_LIMITS.longitude.max })
  longitude!: number;
}

/**
 * A venue (field where games are played) of a league. `leagueId` is the organization of the route,
 * and every query filters by it. `name` is unique in the league ignoring case (index
 * `{ leagueId, name }` with `NAME_COLLATION`); the repository reports a violation as
 * `DuplicateKeyError`. A venue is deactivated (`active: false`), never deleted.
 *
 * `revision` is an internal counter, never in a DTO or a response. A write that schedules a game at the
 * venue increases it (`$inc`) in its transaction, and a deactivation writes the same document, so the
 * two transactions conflict instead of both committing (write skew guard).
 *
 * `createdAt`/`updatedAt` are set by `timestamps`; `versionKey` is off, so no `__v` is stored. The `!`
 * on the properties only tells TypeScript that Mongoose fills them.
 */
@Schema({ collection: VENUE_COLLECTION, timestamps: true, versionKey: false })
export class Venue {
  @Prop({ type: SchemaTypes.ObjectId, required: true })
  leagueId!: Types.ObjectId;

  @Prop({
    type: String,
    required: true,
    trim: true,
    validate: textLengthValidators({ min: VENUE_LIMITS.name.minLength, max: VENUE_LIMITS.name.maxLength }),
  })
  name!: string;

  /** Absent when there is none; `textLengthValidators({ min: 1 })` keeps an empty string out of the database. */
  @Prop({ type: String, validate: textLengthValidators({ min: 1, max: VENUE_LIMITS.address.maxLength }) })
  address?: string;

  /** Absent when there is none (removed with `$unset`, never stored as `null`). */
  @Prop({ type: SchemaFactory.createForClass(GeoLocationFields) })
  location?: GeoLocationFields;

  @Prop({ type: Boolean, required: true, default: true })
  active!: boolean;

  @Prop({ type: Number, required: true, default: 0, min: 0 })
  revision!: number;
}

export type VenueDocument = HydratedDocument<Venue>;

/** A `venues` document as stored (what `lean()` and `toObject()` return). */
export interface VenueStored extends Venue {
  readonly _id: Types.ObjectId;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export const VenueSchema = SchemaFactory.createForClass(Venue);

/**
 * One name per league ignoring case (`NAME_COLLATION`: "Parque Las Américas" = "PARQUE LAS AMÉRICAS",
 * "Parque Las Americas" is another name); two leagues may use the same name. It also serves the list,
 * sorted by name with that collation.
 */
VenueSchema.index({ leagueId: 1, name: 1 }, { unique: true, collation: NAME_COLLATION });
