import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import mongoose, { type ClientSession, type Model } from 'mongoose';
import type { CreateRefreshTokenData, RefreshTokenRecord } from './auth.types';
import { RefreshToken, type RefreshTokenStored } from './schemas/refresh-token.schema';

/**
 * Queries of the `refreshTokens` collection. Ids arrive as valid ObjectId strings and token hashes as
 * SHA-256 hex; the plaintext never reaches this layer. It returns plain records, never documents.
 * Every method accepts an optional `ClientSession`, so the service runs a rotation (claim the old
 * token, insert the new one) and a revocation with its audit entry in one transaction.
 *
 * The connection has `sanitizeFilter` on, so the `$gt` operators built here are wrapped with
 * `mongoose.trusted()`; nothing in them comes from input.
 */
@Injectable()
export class RefreshTokensRepository {
  constructor(@InjectModel(RefreshToken.name) private readonly refreshTokenModel: Model<RefreshToken>) {}

  async create(data: CreateRefreshTokenData, session?: ClientSession): Promise<RefreshTokenRecord> {
    const created = await new this.refreshTokenModel({ ...data }).save({ session });
    return toRefreshTokenRecord(created.toObject<RefreshTokenStored>());
  }

  /**
   * Marks the token rotated in one atomic update, only if it is still usable at `now`: not rotated,
   * not revoked, and before both its idle and its absolute limit. Two concurrent calls cannot both
   * claim it. Returns the token as it was before the update, or `null` when it was not usable.
   */
  async claimForRotation(tokenHash: string, now: Date, session?: ClientSession): Promise<RefreshTokenRecord | null> {
    const claimed = await this.refreshTokenModel
      .findOneAndUpdate(
        {
          tokenHash,
          rotatedAt: null,
          revokedAt: null,
          expiresAt: mongoose.trusted({ $gt: now }),
          familyExpiresAt: mongoose.trusted({ $gt: now }),
        },
        { $set: { rotatedAt: now } },
        { returnDocument: 'before', session },
      )
      .lean<RefreshTokenStored>()
      .exec();
    return claimed === null ? null : toRefreshTokenRecord(claimed);
  }

  /** `session` lets a read inside a transaction see the transaction's own writes. */
  async findByHash(tokenHash: string, session?: ClientSession): Promise<RefreshTokenRecord | null> {
    const found = await this.refreshTokenModel
      .findOne({ tokenHash }, undefined, { session })
      .lean<RefreshTokenStored>()
      .exec();
    return found === null ? null : toRefreshTokenRecord(found);
  }

  /** Revokes every token of the family not revoked yet; returns how many. */
  async revokeFamily(familyId: string, now: Date, session?: ClientSession): Promise<number> {
    const { modifiedCount } = await this.refreshTokenModel
      .updateMany({ familyId, revokedAt: null }, { $set: { revokedAt: now } }, { session })
      .exec();
    return modifiedCount;
  }

  /** Revokes every token of every family of the account; returns how many. */
  async revokeAllOfUser(userId: string, now: Date, session?: ClientSession): Promise<number> {
    const { modifiedCount } = await this.refreshTokenModel
      .updateMany({ userId, revokedAt: null }, { $set: { revokedAt: now } }, { session })
      .exec();
    return modifiedCount;
  }
}

/** Copies only the declared fields, ids as strings, absent dates left out. */
function toRefreshTokenRecord(stored: RefreshTokenStored): RefreshTokenRecord {
  return {
    id: stored._id.toHexString(),
    userId: stored.userId.toHexString(),
    familyId: stored.familyId.toHexString(),
    tokenHash: stored.tokenHash,
    expiresAt: stored.expiresAt,
    familyExpiresAt: stored.familyExpiresAt,
    ...(stored.rotatedAt === undefined ? {} : { rotatedAt: stored.rotatedAt }),
    ...(stored.revokedAt === undefined ? {} : { revokedAt: stored.revokedAt }),
  };
}
