import { CATEGORY_LIMITS, SLUG_PATTERN } from '@baseball-tournaments/contracts/baseball';
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { type HydratedDocument, SchemaTypes, type Types } from 'mongoose';
import { textLengthValidators } from '../../../common/database/text-length-validators';
import { NAME_COLLATION } from '../../league/name-collation';

export const CATEGORY_COLLECTION = 'categories';

/**
 * A category of a league's catalog (Aluminum, Wood, Infantil...). `leagueId` is the organization of
 * the route, and every query filters by it. `name` is unique in the league ignoring case (index
 * `{ leagueId, name }` with `NAME_COLLATION`)
 * and so is `slug` when it is present (partial index): two categories without a slug are allowed. The
 * repository reports a violation as `DuplicateKeyError`.
 *
 * `revision` is an internal counter, never in a DTO or a response. Tournament writes that use a
 * category increase it (`$inc`) in their transaction, and a category delete or deactivation writes the
 * same document, so the two transactions conflict instead of both committing (write skew guard).
 *
 * `createdAt`/`updatedAt` are set by `timestamps`; `versionKey` is off, so no `__v` is stored. The `!`
 * on the properties only tells TypeScript that Mongoose fills them.
 */
@Schema({ collection: CATEGORY_COLLECTION, timestamps: true, versionKey: false })
export class Category {
  @Prop({ type: SchemaTypes.ObjectId, required: true })
  leagueId!: Types.ObjectId;

  @Prop({
    type: String,
    required: true,
    trim: true,
    validate: textLengthValidators({ min: CATEGORY_LIMITS.name.minLength, max: CATEGORY_LIMITS.name.maxLength }),
  })
  name!: string;

  /** Absent when there is none; `SLUG_PATTERN` keeps an empty or malformed slug out of the database. */
  @Prop({ type: String, match: SLUG_PATTERN })
  slug?: string;

  /** Absent when there is none; `textLengthValidators({ min: 1 })` keeps an empty string out of the database. */
  @Prop({ type: String, validate: textLengthValidators({ min: 1, max: CATEGORY_LIMITS.description.maxLength }) })
  description?: string;

  @Prop({ type: Boolean, required: true, default: true })
  active!: boolean;

  @Prop({ type: Number, required: true, default: 0, min: 0 })
  revision!: number;
}

export type CategoryDocument = HydratedDocument<Category>;

/** A `categories` document as stored (what `lean()` and `toObject()` return). */
export interface CategoryStored extends Category {
  readonly _id: Types.ObjectId;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export const CategorySchema = SchemaFactory.createForClass(Category);

/**
 * One name per league ignoring case (`NAME_COLLATION`: "Aluminio" = "ALUMINIO", "Alumínio" is another
 * name); two leagues may use the same name. It also serves the list, sorted by name with that collation.
 */
CategorySchema.index({ leagueId: 1, name: 1 }, { unique: true, collation: NAME_COLLATION });
/** One slug per league, only for the categories that have one. */
CategorySchema.index({ leagueId: 1, slug: 1 }, { unique: true, partialFilterExpression: { slug: { $exists: true } } });
