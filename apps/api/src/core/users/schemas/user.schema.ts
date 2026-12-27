import {
  PLATFORM_ROLES,
  type PlatformRole,
  USER_STATUSES,
  type UserStatus,
} from '@baseball-tournaments/contracts/core';
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import type { HydratedDocument, Types } from 'mongoose';
import { textLengthValidators } from '../../../common/database/text-length-validators';

export const USER_COLLECTION = 'users';
/** Longest address RFC 5321 allows in practice. */
export const USER_EMAIL_MAX_LENGTH = 254;
export const USER_DISPLAY_NAME_MAX_LENGTH = 80;

/**
 * An account of the platform. `email` is stored trimmed and lowercase and is unique: the index is the
 * rule, the repository reports a violation as `DuplicateKeyError`.
 *
 * Secrets: `passwordHash` has `select: false`, so a query returns it only when it asks for it
 * (`+passwordHash`). It is optional because an invited account has none until it sets one.
 * `tokenVersion` travels in the access token; increasing it revokes every token issued before.
 * `failedLoginCount` and `lockedUntil` implement the temporary login lockout.
 *
 * `revision` is an internal counter, never in a record, a DTO or a response. A new setup link increases
 * it (`$inc`) in its transaction, and a deactivation writes the same document, so the two transactions
 * conflict instead of both committing (write skew guard, see `UsersRepository.claimActive`). Accounts
 * stored before it existed have no such field: `$inc` creates it.
 *
 * The `!` on the properties only tells TypeScript that Mongoose fills them; the class is never
 * instantiated by our code (it only describes the schema).
 */
@Schema({ collection: USER_COLLECTION, timestamps: true, versionKey: false })
export class User {
  @Prop({
    type: String,
    required: true,
    unique: true,
    trim: true,
    lowercase: true,
    validate: textLengthValidators({ min: 1, max: USER_EMAIL_MAX_LENGTH }),
  })
  email!: string;

  @Prop({ type: String, select: false })
  passwordHash?: string;

  /** Absent when there is none; `textLengthValidators({ min: 1 })` keeps an empty string out of the database. */
  @Prop({ type: String, trim: true, validate: textLengthValidators({ min: 1, max: USER_DISPLAY_NAME_MAX_LENGTH }) })
  displayName?: string;

  @Prop({ type: String, required: true, enum: Object.values(USER_STATUSES), default: USER_STATUSES.ACTIVE })
  status!: UserStatus;

  @Prop({ type: [{ type: String, enum: Object.values(PLATFORM_ROLES) }], default: [] })
  platformRoles!: PlatformRole[];

  @Prop({ type: Number, required: true, min: 0, default: 0 })
  tokenVersion!: number;

  @Prop({ type: Boolean, required: true, default: false })
  mustChangePassword!: boolean;

  @Prop({ type: Number, required: true, min: 0, default: 0 })
  failedLoginCount!: number;

  @Prop({ type: Date })
  lockedUntil?: Date;

  @Prop({ type: Number, required: true, min: 0, default: 0 })
  revision!: number;
}

export type UserDocument = HydratedDocument<User>;

/** A `users` document as stored (what `lean()` and `toObject()` return). */
export interface UserStored extends User {
  readonly _id: Types.ObjectId;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export const UserSchema = SchemaFactory.createForClass(User);
