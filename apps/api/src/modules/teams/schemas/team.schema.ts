import { HEX_COLOR_PATTERN, SLUG_PATTERN, TEAM_LIMITS } from '@baseball-tournaments/contracts/baseball';
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { type HydratedDocument, SchemaTypes, type Types } from 'mongoose';
import { textLengthValidators } from '../../../common/database/text-length-validators';
import { NAME_COLLATION } from '../../league/name-collation';

export const TEAM_COLLECTION = 'teams';

/**
 * `{ primary, secondary? }` of a team. A subdocument without `_id`; each color is `#rrggbb` stored in
 * lowercase (`lowercase: true` is a second guard: the DTO mapper already lowercases them), so
 * `#AABBCC` and `#aabbcc` are the same stored value.
 */
@Schema({ _id: false, versionKey: false })
export class TeamColorsFields {
  @Prop({ type: String, required: true, lowercase: true, match: HEX_COLOR_PATTERN })
  primary!: string;

  /** Absent when the team has none (never `null` or `''`). */
  @Prop({ type: String, lowercase: true, match: HEX_COLOR_PATTERN })
  secondary?: string;
}

/**
 * A team (the club) of a league. `leagueId` is the organization of the route, and every query filters
 * by it. `name` is unique in the league ignoring case (index `{ leagueId, name }` with
 * `NAME_COLLATION`) and `slug`, given by the board, is unique in the league (binary: `SLUG_PATTERN` is
 * lowercase only). The repository reports a violation as `DuplicateKeyError`. A team is deactivated
 * (`active: false`), never deleted.
 *
 * `revision` is an internal counter, never in a DTO or a response. Registering the team in a tournament
 * increases it (`$inc`) in its transaction, and a deactivation writes the same document, so the two
 * transactions conflict instead of both committing (write skew guard).
 *
 * `createdAt`/`updatedAt` are set by `timestamps`; `versionKey` is off, so no `__v` is stored. The `!`
 * on the properties only tells TypeScript that Mongoose fills them.
 */
@Schema({ collection: TEAM_COLLECTION, timestamps: true, versionKey: false })
export class Team {
  @Prop({ type: SchemaTypes.ObjectId, required: true })
  leagueId!: Types.ObjectId;

  @Prop({
    type: String,
    required: true,
    trim: true,
    validate: textLengthValidators({ min: TEAM_LIMITS.name.minLength, max: TEAM_LIMITS.name.maxLength }),
  })
  name!: string;

  @Prop({ type: String, required: true, match: SLUG_PATTERN })
  slug!: string;

  @Prop({ type: SchemaFactory.createForClass(TeamColorsFields), required: true })
  colors!: TeamColorsFields;

  @Prop({ type: Boolean, required: true, default: true })
  active!: boolean;

  @Prop({ type: Number, required: true, default: 0, min: 0 })
  revision!: number;
}

export type TeamDocument = HydratedDocument<Team>;

/** A `teams` document as stored (what `lean()` and `toObject()` return). */
export interface TeamStored extends Team {
  readonly _id: Types.ObjectId;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export const TeamSchema = SchemaFactory.createForClass(Team);

/**
 * One name per league ignoring case (`NAME_COLLATION`: "Leones" = "LEONES", "León" and "Leon" are two
 * names); two leagues may use the same name. It also serves the list, sorted by name with that collation.
 */
TeamSchema.index({ leagueId: 1, name: 1 }, { unique: true, collation: NAME_COLLATION });
/** One slug per league; two leagues may use the same slug. */
TeamSchema.index({ leagueId: 1, slug: 1 }, { unique: true });
