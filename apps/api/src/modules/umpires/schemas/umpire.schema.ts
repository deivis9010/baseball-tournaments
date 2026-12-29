import { UMPIRE_LIMITS } from '@baseball-tournaments/contracts/baseball';
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { type HydratedDocument, SchemaTypes, type Types } from 'mongoose';
import { textLengthValidators } from '../../../common/database/text-length-validators';
import { NAME_COLLATION } from '../../league/name-collation';

export const UMPIRE_COLLECTION = 'umpires';

/**
 * An umpire of a league's catalog: only a name, no account, contact data or position. `leagueId` is
 * the organization of the route, and every query filters by it. `name` is unique in the league ignoring
 * case (index `{ leagueId, name }` with `NAME_COLLATION`); the repository reports a violation as
 * `DuplicateKeyError`. An umpire is deactivated (`active: false`), never deleted.
 *
 * `revision` is an internal counter, never in a DTO or a response. A write that assigns the umpire (a
 * game) increases it (`$inc`) in its transaction, and a deactivation writes the same document, so the
 * two transactions conflict instead of both committing (write skew guard).
 *
 * `createdAt`/`updatedAt` are set by `timestamps`; `versionKey` is off, so no `__v` is stored. The `!`
 * on the properties only tells TypeScript that Mongoose fills them.
 */
@Schema({ collection: UMPIRE_COLLECTION, timestamps: true, versionKey: false })
export class Umpire {
  @Prop({ type: SchemaTypes.ObjectId, required: true })
  leagueId!: Types.ObjectId;

  @Prop({
    type: String,
    required: true,
    trim: true,
    validate: textLengthValidators({ min: UMPIRE_LIMITS.name.minLength, max: UMPIRE_LIMITS.name.maxLength }),
  })
  name!: string;

  @Prop({ type: Boolean, required: true, default: true })
  active!: boolean;

  @Prop({ type: Number, required: true, default: 0, min: 0 })
  revision!: number;
}

export type UmpireDocument = HydratedDocument<Umpire>;

/** An `umpires` document as stored (what `lean()` and `toObject()` return). */
export interface UmpireStored extends Umpire {
  readonly _id: Types.ObjectId;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export const UmpireSchema = SchemaFactory.createForClass(Umpire);

/**
 * One name per league ignoring case (`NAME_COLLATION`: "Fake Umpire Uno" = "FAKE UMPIRE UNO",
 * "Fake Úmpire Uno" is another name); two leagues may use the same name. It also serves the list,
 * sorted by name with that collation.
 */
UmpireSchema.index({ leagueId: 1, name: 1 }, { unique: true, collation: NAME_COLLATION });
