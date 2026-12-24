import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import mongoose, { type ClientSession, type Model } from 'mongoose';
import { toDuplicateKeyError } from '../../../common/database/duplicate-key-error';
import type { IdentityData, IdentityOwner, IdentityRecord } from './player-identity.types';
import { PlayerIdentity } from './schemas/player-identity.schema';

/**
 * Queries of the `playerIdentities` collection. It only sees the encrypted CURP and its fingerprint.
 * Every query filters by league and player (OWASP A01).
 *
 * Errors: a second identity for the player, or a CURP another player of the league has →
 * `DuplicateKeyError`, whose `fields` tell which one.
 */
@Injectable()
export class PlayerIdentityRepository {
  constructor(@InjectModel(PlayerIdentity.name) private readonly identityModel: Model<PlayerIdentity>) {}

  async findByPlayer(owner: IdentityOwner, session?: ClientSession): Promise<IdentityRecord | null> {
    const found = await this.identityModel
      .findOne(filterOf(owner), undefined, { session })
      .lean<PlayerIdentity>()
      .exec();
    return found === null ? null : toIdentityRecord(found);
  }

  /**
   * The player of the league whose CURP has this fingerprint, or `null`. An exact match on the unique
   * index `{ leagueId, curpHash }`: nothing is decrypted and no pattern is evaluated.
   */
  async findPlayerIdByHash(leagueId: string, curpHash: string, session?: ClientSession): Promise<string | null> {
    const found = await this.identityModel
      .findOne({ leagueId, curpHash }, { playerId: 1 }, { session })
      .lean<Pick<PlayerIdentity, 'playerId'>>()
      .exec();
    return found === null ? null : found.playerId.toHexString();
  }

  /**
   * The ids of these players of the league that have a CURP (no CURP data is read). The `$in` is wrapped
   * with `mongoose.trusted()` (`sanitizeFilter` is on); the ids are stored ids.
   */
  async findPlayerIdsWithIdentity(
    leagueId: string,
    playerIds: readonly string[],
    session?: ClientSession,
  ): Promise<string[]> {
    if (playerIds.length === 0) return [];
    const found = await this.identityModel
      .find({ leagueId, playerId: mongoose.trusted({ $in: [...playerIds] }) }, { playerId: 1 })
      .session(session ?? null)
      .lean<Pick<PlayerIdentity, 'playerId'>[]>()
      .exec();
    return found.map(({ playerId }) => playerId.toHexString());
  }

  /** Stores the first CURP of a player. */
  async create(owner: IdentityOwner, data: IdentityData, session: ClientSession): Promise<void> {
    try {
      await new this.identityModel({ ...filterOf(owner), ...data }).save({ session });
    } catch (error: unknown) {
      throw toDuplicateKeyError(error);
    }
  }

  /** Overwrites the CURP of a player who has one, and the acceptance recorded with it. */
  async replace(owner: IdentityOwner, data: IdentityData, session: ClientSession): Promise<void> {
    try {
      await this.identityModel
        .updateOne(filterOf(owner), { $set: data }, { runValidators: true, session })
        .orFail()
        .exec();
    } catch (error: unknown) {
      throw toDuplicateKeyError(error);
    }
  }
}

/** Copies the two ids only, so nothing else of the caller's object reaches the query. */
function filterOf({ leagueId, playerId }: IdentityOwner): IdentityOwner {
  return { leagueId, playerId };
}

function toIdentityRecord(stored: PlayerIdentity): IdentityRecord {
  return {
    curpEncrypted: stored.curpEncrypted,
    noticeVersion: stored.noticeVersion,
    noticeAcceptedAt: stored.noticeAcceptedAt,
  };
}
