import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import mongoose, { type ClientSession, type Model } from 'mongoose';
import type { CreatePasswordSetupTokenData, PasswordSetupTokenRecord } from './password-setup.types';
import { PasswordSetupToken, type PasswordSetupTokenStored } from './schemas/password-setup-token.schema';

/**
 * Queries of the `passwordSetupTokens` collection. Ids arrive as valid ObjectId strings and token
 * hashes as SHA-256 hex; the plaintext never reaches this layer. It returns plain records, never
 * documents. Every method accepts an optional `ClientSession`, so the service joins it with the
 * password store, the session revocation and the audit entry in one transaction.
 *
 * The connection has `sanitizeFilter` on, so the `$gt` operator built here is wrapped with
 * `mongoose.trusted()`; nothing in it comes from input.
 */
@Injectable()
export class PasswordSetupTokensRepository {
  constructor(@InjectModel(PasswordSetupToken.name) private readonly tokenModel: Model<PasswordSetupToken>) {}

  async create(data: CreatePasswordSetupTokenData, session?: ClientSession): Promise<PasswordSetupTokenRecord> {
    const created = await new this.tokenModel({ ...data }).save({ session });
    return toPasswordSetupTokenRecord(created.toObject<PasswordSetupTokenStored>());
  }

  /** The link with this hash, whatever its state, or `null`. */
  async findByHash(tokenHash: string, session?: ClientSession): Promise<PasswordSetupTokenRecord | null> {
    const found = await this.tokenModel
      .findOne({ tokenHash }, undefined, { session })
      .lean<PasswordSetupTokenStored>()
      .exec();
    return found === null ? null : toPasswordSetupTokenRecord(found);
  }

  /**
   * Marks the link used in one atomic update, only if it is still usable at `now`: not used and not
   * expired. Of two concurrent calls only one can match, so a link is consumed once. Returns the link
   * as it was before the update, or `null` when it was not usable.
   */
  async consume(tokenHash: string, now: Date, session?: ClientSession): Promise<PasswordSetupTokenRecord | null> {
    const consumed = await this.tokenModel
      .findOneAndUpdate(
        { tokenHash, usedAt: null, expiresAt: mongoose.trusted({ $gt: now }) },
        { $set: { usedAt: now } },
        { returnDocument: 'before', session },
      )
      .lean<PasswordSetupTokenStored>()
      .exec();
    return consumed === null ? null : toPasswordSetupTokenRecord(consumed);
  }

  /** Deletes every link of the account that was never used, so none of them works any more; returns how many. */
  async deleteUnusedOfUser(userId: string, session?: ClientSession): Promise<number> {
    const { deletedCount } = await this.tokenModel.deleteMany({ userId, usedAt: null }, { session }).exec();
    return deletedCount;
  }
}

/** Copies only the declared fields, ids as strings, an absent `usedAt` left out. */
function toPasswordSetupTokenRecord(stored: PasswordSetupTokenStored): PasswordSetupTokenRecord {
  return {
    id: stored._id.toHexString(),
    userId: stored.userId.toHexString(),
    purpose: stored.purpose,
    tokenHash: stored.tokenHash,
    expiresAt: stored.expiresAt,
    ...(stored.usedAt === undefined ? {} : { usedAt: stored.usedAt }),
  };
}
