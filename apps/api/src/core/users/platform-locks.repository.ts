import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { ClientSession, Model } from 'mongoose';
import { isDuplicateKeyError } from '../../common/database/is-duplicate-key-error';
import { PlatformLock, type PlatformLockKey } from './schemas/platform-lock.schema';

/**
 * The lock documents of `platformLocks` (see `PlatformLock` for why they exist). Only two operations:
 * make sure a lock document exists (outside any transaction) and write it inside one.
 */
@Injectable()
export class PlatformLocksRepository {
  constructor(@InjectModel(PlatformLock.name) private readonly lockModel: Model<PlatformLock>) {}

  /**
   * Creates the lock document if it is missing. Called before the transaction, so the transaction
   * only updates an existing document (two concurrent first-time inserts would otherwise race). A
   * concurrent creation of the same document is fine: it exists either way.
   */
  async ensure(key: PlatformLockKey): Promise<void> {
    try {
      await this.lockModel.updateOne({ _id: key }, { $setOnInsert: { version: 0 } }, { upsert: true }).exec();
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error;
    }
  }

  /**
   * Writes the lock document in `session`'s transaction. Any other transaction that writes it before
   * this one commits fails with a write conflict (a transient error: it is retried as a whole).
   * Returns false when the document is missing (call `ensure` first).
   */
  async acquire(key: PlatformLockKey, session: ClientSession): Promise<boolean> {
    const { matchedCount } = await this.lockModel.updateOne({ _id: key }, { $inc: { version: 1 } }, { session }).exec();
    return matchedCount === 1;
  }
}
