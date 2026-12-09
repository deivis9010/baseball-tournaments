import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import type { HydratedDocument } from 'mongoose';

export const PLATFORM_LOCK_COLLECTION = 'platformLocks';

/** Keys of the lock documents. Stable: a key names one invariant guarded by its document. */
export const PLATFORM_LOCK_KEYS = {
  /** Guards "at least one active super admin" (see `UserAdministrationService.setStatus`). */
  ACTIVE_SUPER_ADMINS: 'activeSuperAdmins',
} as const;

export type PlatformLockKey = (typeof PLATFORM_LOCK_KEYS)[keyof typeof PLATFORM_LOCK_KEYS];

/**
 * One document per invariant that spans several documents. MongoDB transactions use snapshot
 * isolation, which does not prevent write skew: two transactions that read the same set and each
 * write a different document of it both commit. A transaction that may break the invariant first
 * writes (`$inc version`) the invariant's lock document; two such transactions then write the same
 * document, so one fails with a write conflict and is retried on a fresh snapshot, where it sees the
 * other's change. `version` has no meaning beyond forcing that write.
 *
 * `_id` is the key itself (`PLATFORM_LOCK_KEYS`). The `!` only tells TypeScript that Mongoose fills it.
 */
@Schema({ collection: PLATFORM_LOCK_COLLECTION, strict: 'throw', versionKey: false })
export class PlatformLock {
  @Prop({ type: String, required: true })
  _id!: PlatformLockKey;

  @Prop({ type: Number, required: true, min: 0, default: 0 })
  version!: number;
}

export type PlatformLockDocument = HydratedDocument<PlatformLock>;

export const PlatformLockSchema = SchemaFactory.createForClass(PlatformLock);
