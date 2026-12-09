import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { type HydratedDocument, SchemaTypes, type Types } from 'mongoose';
import { PASSWORD_SETUP_PURPOSES, type PasswordSetupPurpose } from '../password-setup.types';

export const PASSWORD_SETUP_TOKEN_COLLECTION = 'passwordSetupTokens';
/** A SHA-256 digest in lowercase hex. */
export const PASSWORD_SETUP_TOKEN_HASH_PATTERN = /^[0-9a-f]{64}$/;

/**
 * One password setup link: an invitation (`invite`, the account has no password yet) or a reset
 * (`reset`, made by a super admin). Only the SHA-256 hash of the token is stored (unique index), so a
 * copy of the database cannot be used to set a password.
 *
 * - `expiresAt`: the token is rejected from then on; the TTL index removes the document after it.
 * - `usedAt`: set once, by the single conditional update that consumes the token.
 *
 * Links that were never used are deleted (not marked) when a newer link replaces them or the
 * account sets its password, so an older link stops working at once.
 *
 * `strict: 'throw'` rejects any key not declared here and `versionKey: false` drops `__v`. The `!` on
 * the properties only tells TypeScript that Mongoose fills them; the class is never instantiated by
 * our code.
 */
@Schema({ collection: PASSWORD_SETUP_TOKEN_COLLECTION, strict: 'throw', versionKey: false })
export class PasswordSetupToken {
  @Prop({ type: SchemaTypes.ObjectId, required: true })
  userId!: Types.ObjectId;

  @Prop({ type: String, required: true, enum: Object.values(PASSWORD_SETUP_PURPOSES) })
  purpose!: PasswordSetupPurpose;

  @Prop({ type: String, required: true, unique: true, match: PASSWORD_SETUP_TOKEN_HASH_PATTERN })
  tokenHash!: string;

  @Prop({ type: Date, required: true })
  expiresAt!: Date;

  @Prop({ type: Date })
  usedAt?: Date;
}

export type PasswordSetupTokenDocument = HydratedDocument<PasswordSetupToken>;

/** A `passwordSetupTokens` document as stored (what `lean()` and `toObject()` return). */
export interface PasswordSetupTokenStored extends PasswordSetupToken {
  readonly _id: Types.ObjectId;
}

export const PasswordSetupTokenSchema = SchemaFactory.createForClass(PasswordSetupToken);

/** MongoDB removes a link once it has expired (it is useless after it, used or not). */
PasswordSetupTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
/** Deleting the unused links of an account (a new link, a password set). */
PasswordSetupTokenSchema.index({ userId: 1 });
