import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import mongoose, { type ClientSession, type Model, type UpdateQuery } from 'mongoose';
import { toDuplicateKeyError } from '../../common/database/duplicate-key-error';
import { type Page, type PageRequest, skipFor } from '../../common/database/page';
import { NAME_COLLATION } from '../league/name-collation';
import { Umpire, type UmpireStored } from './schemas/umpire.schema';
import type { CreateUmpireData, UmpireListFilter, UmpireRecord, UpdateUmpireInput } from './umpires.types';

/** By name with `NAME_COLLATION` (case ignored, Spanish order); `_id` breaks ties, so pages never overlap or skip. */
const DEFAULT_SORT = { name: 1, _id: 1 } as const;

/**
 * Queries of the `umpires` collection. Ids arrive as valid ObjectId strings. It returns plain
 * `UmpireRecord`s, never documents. Writes and the reads a transaction depends on accept an optional
 * `ClientSession`.
 *
 * Scoping (OWASP A01): every query filters by `leagueId`, so an umpire of another league looks missing
 * (the service answers 404).
 *
 * Name comparisons use `NAME_COLLATION`, the collation of the unique name index; writes need none (the
 * index enforces it).
 *
 * Errors: a missing id → `null`. A duplicate `name` in the league → `DuplicateKeyError` with the index
 * fields. A Mongoose `ValidationError` propagates as it is (400 VALIDATION_FAILED from the filter).
 */
@Injectable()
export class UmpiresRepository {
  constructor(@InjectModel(Umpire.name) private readonly umpireModel: Model<Umpire>) {}

  async create(data: CreateUmpireData, session?: ClientSession): Promise<UmpireRecord> {
    try {
      const created = await new this.umpireModel({ leagueId: data.leagueId, name: data.name }).save({ session });
      return toUmpireRecord(created.toObject<UmpireStored>());
    } catch (error) {
      throw toDuplicateKeyError(error);
    }
  }

  async findById(leagueId: string, id: string, session?: ClientSession): Promise<UmpireRecord | null> {
    const found = await this.umpireModel
      .findOne({ _id: id, leagueId }, undefined, { session })
      .lean<UmpireStored>()
      .exec();
    return found === null ? null : toUmpireRecord(found);
  }

  /**
   * The umpires of the league among `ids` (in no particular order; an id of another league or unknown is
   * left out). The `$in` is ours (ids the service read from a game), so it is trusted under
   * `sanitizeFilter`.
   */
  async findByIds(leagueId: string, ids: readonly string[], session?: ClientSession): Promise<UmpireRecord[]> {
    if (ids.length === 0) return [];
    const found = await this.umpireModel
      .find({ _id: mongoose.trusted({ $in: [...ids] }), leagueId }, undefined, { session })
      .lean<UmpireStored[]>()
      .exec();
    return found.map(toUmpireRecord);
  }

  async findPage(leagueId: string, filter: UmpireListFilter, request: PageRequest): Promise<Page<UmpireRecord>> {
    const query = {
      leagueId,
      ...(filter.active === undefined ? {} : { active: filter.active }),
    };
    const [found, total] = await Promise.all([
      this.umpireModel
        .find(query)
        .sort(DEFAULT_SORT)
        .collation(NAME_COLLATION)
        .skip(skipFor(request))
        .limit(request.limit)
        .lean<UmpireStored[]>()
        .exec(),
      this.umpireModel.countDocuments(query).exec(),
    ]);
    return { items: found.map(toUmpireRecord), total };
  }

  /** Sets the given fields, runs the schema validators on them and returns the updated record. */
  async update(
    leagueId: string,
    id: string,
    patch: UpdateUmpireInput,
    session?: ClientSession,
  ): Promise<UmpireRecord | null> {
    try {
      const updated = await this.umpireModel
        .findOneAndUpdate({ _id: id, leagueId }, toUpdateQuery(patch), {
          returnDocument: 'after',
          runValidators: true,
          session,
        })
        .lean<UmpireStored>()
        .exec();
      return updated === null ? null : toUmpireRecord(updated);
    } catch (error) {
      throw toDuplicateKeyError(error);
    }
  }

  /**
   * Only increases `revision` and returns the umpire, so the caller's transaction conflicts with any
   * other transaction that writes this umpire (a lock for the rest of the transaction). `timestamps:
   * false`: a lock is no change of the umpire, so `updatedAt` stays.
   */
  async bumpRevision(leagueId: string, id: string, session?: ClientSession): Promise<UmpireRecord | null> {
    const updated = await this.umpireModel
      .findOneAndUpdate(
        { _id: id, leagueId },
        { $inc: { revision: 1 } },
        { returnDocument: 'after', timestamps: false, session },
      )
      .lean<UmpireStored>()
      .exec();
    return updated === null ? null : toUmpireRecord(updated);
  }
}

/** `$set` for the fields with a value, nothing for the absent ones (an empty `$set` is left out). */
function toUpdateQuery(patch: UpdateUmpireInput): UpdateQuery<Umpire> {
  const set: Partial<Umpire> = {};
  if (patch.name !== undefined) set.name = patch.name;
  if (patch.active !== undefined) set.active = patch.active;
  return Object.keys(set).length > 0 ? { $set: set } : {};
}

/** Copies only the public fields, so no internal key (`_id`, `revision`...) leaves the repository. */
function toUmpireRecord(stored: UmpireStored): UmpireRecord {
  return {
    id: stored._id.toHexString(),
    leagueId: stored.leagueId.toHexString(),
    name: stored.name,
    active: stored.active,
    createdAt: stored.createdAt,
    updatedAt: stored.updatedAt,
  };
}
