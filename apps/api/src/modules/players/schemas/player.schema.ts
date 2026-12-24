import { HANDEDNESS, type Handedness, PLAYER_LIMITS } from '@baseball-tournaments/contracts/baseball';
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { type HydratedDocument, SchemaTypes, type Types } from 'mongoose';
import { textLengthValidators } from '../../../common/database/text-length-validators';
import { NAME_COLLATION } from '../../league/name-collation';
import { FIRST_PLAYER_REVISION } from '../players.types';

export const PLAYER_COLLECTION = 'players';

/**
 * A player (the person) of a league. `leagueId` is the organization of the route, and every query
 * filters by it. `normalizedName` derives from both names (`playerNormalizedName`); it only serves the
 * search and the order of the list and never leaves the repository. `revision` grows by one with every
 * change, so an update based on an older read is rejected. `rosterRevision` is internal and never
 * returned: a roster proposal increases it in its transaction (`PlayersService.lockForRoster`), so two
 * proposals of the same player conflict instead of both committing on a stale read of its entries.
 *
 * It never holds a CURP: identities live in their own collection, so no ordinary query loads one.
 *
 * `createdAt`/`updatedAt` are set by `timestamps`; `versionKey` is off, so no `__v` is stored. The `!`
 * on the properties only tells TypeScript that Mongoose fills them.
 */
@Schema({ collection: PLAYER_COLLECTION, timestamps: true, versionKey: false })
export class Player {
  @Prop({ type: SchemaTypes.ObjectId, required: true })
  leagueId!: Types.ObjectId;

  @Prop({
    type: String,
    required: true,
    trim: true,
    validate: textLengthValidators({ min: PLAYER_LIMITS.firstName.minLength, max: PLAYER_LIMITS.firstName.maxLength }),
  })
  firstName!: string;

  @Prop({
    type: String,
    required: true,
    trim: true,
    validate: textLengthValidators({ min: PLAYER_LIMITS.lastName.minLength, max: PLAYER_LIMITS.lastName.maxLength }),
  })
  lastName!: string;

  /** Not `required`: names made only of accent marks are odd but valid, and normalize to an empty text. */
  @Prop({ type: String, default: '' })
  normalizedName!: string;

  /** Absent when unknown (removed with `$unset`, never stored as `null` or `''`). */
  @Prop({ type: String, enum: Object.values(HANDEDNESS) })
  bats?: Handedness;

  /** Absent when unknown (removed with `$unset`, never stored as `null` or `''`). */
  @Prop({ type: String, enum: Object.values(HANDEDNESS) })
  throws?: Handedness;

  @Prop({ type: Number, required: true, default: FIRST_PLAYER_REVISION })
  revision!: number;

  /** Internal write-skew lock of the roster rules; grows with every roster proposal of the player. */
  @Prop({ type: Number, required: true, default: 0 })
  rosterRevision!: number;
}

export type PlayerDocument = HydratedDocument<Player>;

/** A `players` document as stored (what `lean()` and `toObject()` return). */
export interface PlayerStored extends Player {
  readonly _id: Types.ObjectId;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export const PlayerSchema = SchemaFactory.createForClass(Player);

/**
 * Serves the list of a league in its order, the `_id` tiebreaker between namesakes included, so MongoDB
 * never sorts in memory. Not unique: two people may share a name.
 */
PlayerSchema.index({ leagueId: 1, normalizedName: 1, _id: 1 }, { collation: NAME_COLLATION });
