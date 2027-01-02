import { ROSTER_LIMITS } from '@baseball-tournaments/contracts/baseball';
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { type HydratedDocument, SchemaTypes, type Types } from 'mongoose';
import { APPEARANCE_TYPES, type AppearanceType } from '../appearances.types';

export const APPEARANCE_COLLECTION = 'appearances';

const isInteger = { validator: Number.isInteger, message: '{PATH} must be an integer' } as const;

/**
 * One player's appearance in one game (`docs/domain/data-model.md`): written when the board publishes the
 * game, one per participant of the approved version (`type: scoresheet`). It is the source the
 * eligibility counter reads later (`docs/domain/rules.md`, eligibility for playoffs). `leagueId` is the
 * organization of the route and every query filters by it; the other ids point to documents of the same
 * league, which the publication checked in its transaction. `number` is the team number of the roster
 * entry, `gameDate` the league date of the game (`YYYY-MM-DD`).
 *
 * Only `createdAt` is kept (an appearance is never edited: a correction will replace the game's
 * appearances); `versionKey` is off, so no `__v` is stored.
 */
@Schema({ collection: APPEARANCE_COLLECTION, timestamps: { createdAt: true, updatedAt: false }, versionKey: false })
export class Appearance {
  @Prop({ type: SchemaTypes.ObjectId, required: true })
  leagueId!: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, required: true })
  tournamentId!: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, required: true })
  gameId!: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, required: true })
  reportId!: Types.ObjectId;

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

  @Prop({ type: String, required: true, enum: Object.values(APPEARANCE_TYPES) })
  type!: AppearanceType;

  @Prop({ type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ })
  gameDate!: string;
}

export type AppearanceDocument = HydratedDocument<Appearance>;

/** An `appearances` document as stored (what `lean()` returns). */
export interface AppearanceStored extends Appearance {
  readonly _id: Types.ObjectId;
  readonly createdAt: Date;
}

export const AppearanceSchema = SchemaFactory.createForClass(Appearance);

/**
 * One appearance per player and game (`docs/domain/data-model.md`, indexes that protect rules): two
 * publications of the same game never count a player twice, even if the tournament lock were skipped.
 */
AppearanceSchema.index({ leagueId: 1, gameId: 1, playerId: 1 }, { unique: true });
