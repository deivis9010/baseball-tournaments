import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import mongoose, { type ClientSession, type Model, type UpdateQuery } from 'mongoose';
import { type Page, type PageRequest, skipFor } from '../../common/database/page';
import { NAME_COLLATION } from '../league/name-collation';
import { searchWordsOf } from './player-name';
import type { CreatePlayerData, PlayerListFilter, PlayerRecord, UpdatePlayerData } from './players.types';
import { Player, type PlayerStored } from './schemas/player.schema';

/** By name (first, then last); `_id` breaks ties between namesakes, so pages never overlap or skip. */
const DEFAULT_SORT = { normalizedName: 1, _id: 1 } as const;

/**
 * Queries of the `players` collection. Ids arrive as valid ObjectId strings. It returns plain
 * `PlayerRecord`s, never documents. Writes and the reads a transaction depends on accept an optional
 * `ClientSession`.
 *
 * Scoping (OWASP A01): every query filters by `leagueId`, so a player of another league looks missing
 * (the service answers 404).
 *
 * Errors: a missing id → `null`. A Mongoose `ValidationError` propagates as it is (400
 * VALIDATION_FAILED from the filter).
 */
@Injectable()
export class PlayersRepository {
  constructor(@InjectModel(Player.name) private readonly playerModel: Model<Player>) {}

  async create(data: CreatePlayerData, session?: ClientSession): Promise<PlayerRecord> {
    const created = await new this.playerModel({
      leagueId: data.leagueId,
      firstName: data.firstName,
      lastName: data.lastName,
      normalizedName: data.normalizedName,
      ...(data.bats === undefined ? {} : { bats: data.bats }),
      ...(data.throws === undefined ? {} : { throws: data.throws }),
    }).save({ session });
    return toPlayerRecord(created.toObject<PlayerStored>());
  }

  async findById(leagueId: string, id: string, session?: ClientSession): Promise<PlayerRecord | null> {
    const found = await this.playerModel
      .findOne({ _id: id, leagueId }, undefined, { session })
      .lean<PlayerStored>()
      .exec();
    return found === null ? null : toPlayerRecord(found);
  }

  /**
   * The players of the league with these ids, in no particular order; a missing id is left out. The `$in`
   * is wrapped with `mongoose.trusted()` (`sanitizeFilter` is on); the ids are stored ids.
   */
  async findByIds(leagueId: string, ids: readonly string[]): Promise<PlayerRecord[]> {
    if (ids.length === 0) return [];
    const found = await this.playerModel
      .find({ leagueId, _id: mongoose.trusted({ $in: [...ids] }) })
      .lean<PlayerStored[]>()
      .exec();
    return found.map(toPlayerRecord);
  }

  /**
   * Only increases the internal `rosterRevision` (never `revision` or `updatedAt`) and returns the
   * player, so the caller's transaction conflicts with any other one that writes the same player. A
   * missing player (or one of another league) → `null`.
   */
  async bumpRosterRevision(leagueId: string, id: string, session: ClientSession): Promise<PlayerRecord | null> {
    const updated = await this.playerModel
      .findOneAndUpdate(
        { _id: id, leagueId },
        { $inc: { rosterRevision: 1 } },
        { returnDocument: 'after', session, timestamps: false },
      )
      .lean<PlayerStored>()
      .exec();
    return updated === null ? null : toPlayerRecord(updated);
  }

  /** One page of the league's players; with `search`, only those whose name contains every word of it. */
  async findPage(leagueId: string, filter: PlayerListFilter, request: PageRequest): Promise<Page<PlayerRecord>> {
    const words = searchWordsOf(filter.search ?? '');
    const query = {
      leagueId,
      ...(words.length === 0 ? {} : { $and: words.map((word) => ({ normalizedName: containing(word) })) }),
    };
    const [found, total] = await Promise.all([
      this.playerModel
        .find(query)
        .sort(DEFAULT_SORT)
        .collation(NAME_COLLATION)
        .skip(skipFor(request))
        .limit(request.limit)
        .lean<PlayerStored[]>()
        .exec(),
      this.playerModel.countDocuments(query).exec(),
    ]);
    return { items: found.map(toPlayerRecord), total };
  }

  /**
   * Sets the given fields, removes (`$unset`) the ones that are `null`, adds one to `revision` and
   * returns the updated record. Only when the stored revision is still `revision`; otherwise (or when
   * the player is missing) it writes nothing and returns `null`.
   */
  async update(
    leagueId: string,
    id: string,
    revision: number,
    patch: UpdatePlayerData,
    session?: ClientSession,
  ): Promise<PlayerRecord | null> {
    const updated = await this.playerModel
      .findOneAndUpdate({ _id: id, leagueId, revision }, toUpdateQuery(patch), {
        returnDocument: 'after',
        runValidators: true,
        session,
      })
      .lean<PlayerStored>()
      .exec();
    return updated === null ? null : toPlayerRecord(updated);
  }
}

/** Matches a text that contains `word` literally: its regular expression characters are escaped. */
function containing(word: string): RegExp {
  return new RegExp(word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
}

/** `$set` for the fields with a value, `$unset` for the ones that are `null`, and the next revision. */
function toUpdateQuery(patch: UpdatePlayerData): UpdateQuery<Player> {
  const set: Partial<Player> = {};
  const unset: Partial<Record<keyof Player, 1>> = {};
  if (patch.firstName !== undefined) set.firstName = patch.firstName;
  if (patch.lastName !== undefined) set.lastName = patch.lastName;
  if (patch.normalizedName !== undefined) set.normalizedName = patch.normalizedName;
  if (patch.bats === null) unset.bats = 1;
  else if (patch.bats !== undefined) set.bats = patch.bats;
  if (patch.throws === null) unset.throws = 1;
  else if (patch.throws !== undefined) set.throws = patch.throws;
  return {
    ...(Object.keys(set).length > 0 ? { $set: set } : {}),
    ...(Object.keys(unset).length > 0 ? { $unset: unset } : {}),
    $inc: { revision: 1 },
  };
}

/** Copies only the public fields, so no internal key (`_id`, `normalizedName`, `rosterRevision`...) leaves the repository. */
function toPlayerRecord(stored: PlayerStored): PlayerRecord {
  return {
    id: stored._id.toHexString(),
    leagueId: stored.leagueId.toHexString(),
    firstName: stored.firstName,
    lastName: stored.lastName,
    ...(stored.bats === undefined ? {} : { bats: stored.bats }),
    ...(stored.throws === undefined ? {} : { throws: stored.throws }),
    revision: stored.revision,
    createdAt: stored.createdAt,
    updatedAt: stored.updatedAt,
  };
}
