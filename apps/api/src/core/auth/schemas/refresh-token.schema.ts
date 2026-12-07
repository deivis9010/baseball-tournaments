import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { type HydratedDocument, SchemaTypes, type Types } from 'mongoose';

export const REFRESH_TOKEN_COLLECTION = 'refreshTokens';
/** A SHA-256 digest in lowercase hex. */
export const REFRESH_TOKEN_HASH_PATTERN = /^[0-9a-f]{64}$/;

/**
 * One refresh token. Only the SHA-256 hash of the value is stored (unique index), so a copy of the
 * database cannot be used to sign in. Every token belongs to a family (one login): rotation adds a
 * token to the family and marks the previous one `rotatedAt`; revoking sets `revokedAt` on all of them.
 *
 * - `expiresAt`: idle limit (from issue or rotation). The TTL index removes the document after it.
 * - `familyExpiresAt`: absolute limit of the family (from login), copied to every token of it.
 *
 * `strict: 'throw'` rejects any key not declared here and `versionKey: false` drops `__v`.
 *
 * The `!` on the properties only tells TypeScript that Mongoose fills them; the class is never
 * instantiated by our code (it only describes the schema).
 */
@Schema({ collection: REFRESH_TOKEN_COLLECTION, strict: 'throw', versionKey: false })
export class RefreshToken {
  @Prop({ type: SchemaTypes.ObjectId, required: true })
  userId!: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, required: true })
  familyId!: Types.ObjectId;

  @Prop({ type: String, required: true, unique: true, match: REFRESH_TOKEN_HASH_PATTERN })
  tokenHash!: string;

  @Prop({ type: Date, required: true })
  expiresAt!: Date;

  @Prop({ type: Date, required: true })
  familyExpiresAt!: Date;

  @Prop({ type: Date })
  rotatedAt?: Date;

  @Prop({ type: Date })
  revokedAt?: Date;
}

export type RefreshTokenDocument = HydratedDocument<RefreshToken>;

/** A `refreshTokens` document as stored (what `lean()` and `toObject()` return). */
export interface RefreshTokenStored extends RefreshToken {
  readonly _id: Types.ObjectId;
}

export const RefreshTokenSchema = SchemaFactory.createForClass(RefreshToken);

/** MongoDB removes a token once its idle limit has passed (it is useless after it). */
RefreshTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
/** Revoking every family of an account (password change or reset). */
RefreshTokenSchema.index({ userId: 1 });
/** Revoking one family (logout, reuse detected). */
RefreshTokenSchema.index({ familyId: 1 });
