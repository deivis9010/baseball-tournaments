import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { SchemaTypes, type Types } from 'mongoose';

export const PLAYER_IDENTITY_COLLECTION = 'playerIdentities';

/**
 * The CURP of a player, apart from `players` so no ordinary query loads it (ADR 0014). It is never stored
 * in clear: `curpEncrypted` is bound to its league and player, and `curpHash` (a keyed fingerprint scoped
 * to the league) only serves the unique index. Neither leaves the API.
 *
 * `noticeVersion` and `noticeAcceptedAt` record which privacy notice was accepted for this CURP, and when.
 */
@Schema({ collection: PLAYER_IDENTITY_COLLECTION, timestamps: true, versionKey: false })
export class PlayerIdentity {
  @Prop({ type: SchemaTypes.ObjectId, required: true })
  leagueId!: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, required: true })
  playerId!: Types.ObjectId;

  @Prop({ type: String, required: true })
  curpEncrypted!: string;

  @Prop({ type: String, required: true })
  curpHash!: string;

  @Prop({ type: String, required: true })
  noticeVersion!: string;

  @Prop({ type: Date, required: true })
  noticeAcceptedAt!: Date;
}

export const PlayerIdentitySchema = SchemaFactory.createForClass(PlayerIdentity);

/** One identity per player: two first saves at once cannot both succeed. */
PlayerIdentitySchema.index({ playerId: 1 }, { unique: true });

/** One player per CURP in a league. Partial, so identities without a CURP never clash with each other. */
PlayerIdentitySchema.index(
  { leagueId: 1, curpHash: 1 },
  { unique: true, partialFilterExpression: { curpHash: { $exists: true } } },
);
