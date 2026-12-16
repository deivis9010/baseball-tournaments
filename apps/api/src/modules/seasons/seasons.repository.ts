import type { SeasonStatus } from '@baseball-tournaments/contracts/baseball';
import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { ClientSession, Model, UpdateQuery } from 'mongoose';
import { toDuplicateKeyError } from '../../common/database/duplicate-key-error';
import { type Page, type PageRequest, skipFor } from '../../common/database/page';
import type { CreateSeasonData, SeasonListFilter, SeasonRecord, UpdateSeasonInput } from './seasons.types';
import { Season, type SeasonStored } from './schemas/season.schema';

/** Newest year first. The year is unique in the league, so the order is total and pages never overlap. */
const DEFAULT_SORT = { year: -1 } as const;

/** Every season write increases the write skew counter (see `Season.revision`). */
const BUMP_REVISION = { $inc: { revision: 1 } } as const;

/**
 * Queries of the `seasons` collection. Ids arrive as valid ObjectId strings. It returns plain
 * `SeasonRecord`s, never documents. Writes and the reads a transaction depends on accept an optional
 * `ClientSession`.
 *
 * Scoping (OWASP A01): every query filters by `leagueId`, so a season of another league looks missing
 * (the service answers 404).
 *
 * Every update (`update`, `setStatus`, `bumpRevision`) increases `revision`, so two transactions that
 * write the same season conflict.
 *
 * Errors: a missing id → `null` / `false`. A duplicate `year` in the league → `DuplicateKeyError` with
 * the index fields. A Mongoose `ValidationError` propagates as it is (400 VALIDATION_FAILED from the
 * filter).
 */
@Injectable()
export class SeasonsRepository {
  constructor(@InjectModel(Season.name) private readonly seasonModel: Model<Season>) {}

  async create(data: CreateSeasonData, session?: ClientSession): Promise<SeasonRecord> {
    try {
      const created = await new this.seasonModel({
        leagueId: data.leagueId,
        year: data.year,
        ...(data.name === undefined ? {} : { name: data.name }),
      }).save({ session });
      return toSeasonRecord(created.toObject<SeasonStored>());
    } catch (error) {
      throw toDuplicateKeyError(error);
    }
  }

  async findById(leagueId: string, id: string, session?: ClientSession): Promise<SeasonRecord | null> {
    const found = await this.seasonModel
      .findOne({ _id: id, leagueId }, undefined, { session })
      .lean<SeasonStored>()
      .exec();
    return found === null ? null : toSeasonRecord(found);
  }

  async findPage(leagueId: string, filter: SeasonListFilter, request: PageRequest): Promise<Page<SeasonRecord>> {
    const query = {
      leagueId,
      ...(filter.status === undefined ? {} : { status: filter.status }),
    };
    const [found, total] = await Promise.all([
      this.seasonModel
        .find(query)
        .sort(DEFAULT_SORT)
        .skip(skipFor(request))
        .limit(request.limit)
        .lean<SeasonStored[]>()
        .exec(),
      this.seasonModel.countDocuments(query).exec(),
    ]);
    return { items: found.map(toSeasonRecord), total };
  }

  /**
   * Sets `name`, or removes it (`$unset`) when it is `null`, increases `revision`, runs the schema
   * validators on the changed fields and returns the updated record.
   */
  async update(
    leagueId: string,
    id: string,
    patch: UpdateSeasonInput,
    session?: ClientSession,
  ): Promise<SeasonRecord | null> {
    return this.updateOne(leagueId, id, { ...toUpdateQuery(patch), ...BUMP_REVISION }, session);
  }

  /** Sets `status` and increases `revision`; the service has already checked the transition. */
  async setStatus(
    leagueId: string,
    id: string,
    status: SeasonStatus,
    session?: ClientSession,
  ): Promise<SeasonRecord | null> {
    return this.updateOne(leagueId, id, { $set: { status }, ...BUMP_REVISION }, session);
  }

  /**
   * Only increases `revision` and returns the season, so the caller's transaction conflicts with any
   * other transaction that writes this season (a lock for the rest of the transaction).
   */
  async bumpRevision(leagueId: string, id: string, session?: ClientSession): Promise<SeasonRecord | null> {
    return this.updateOne(leagueId, id, BUMP_REVISION, session);
  }

  /** True when the season existed in the league and was deleted. */
  async delete(leagueId: string, id: string, session?: ClientSession): Promise<boolean> {
    const { deletedCount } = await this.seasonModel.deleteOne({ _id: id, leagueId }, { session }).exec();
    return deletedCount === 1;
  }

  private async updateOne(
    leagueId: string,
    id: string,
    update: UpdateQuery<Season>,
    session?: ClientSession,
  ): Promise<SeasonRecord | null> {
    const updated = await this.seasonModel
      .findOneAndUpdate({ _id: id, leagueId }, update, { returnDocument: 'after', runValidators: true, session })
      .lean<SeasonStored>()
      .exec();
    return updated === null ? null : toSeasonRecord(updated);
  }
}

/** `$set` for a new name, `$unset` for `null`, nothing when absent. */
function toUpdateQuery(patch: UpdateSeasonInput): UpdateQuery<Season> {
  if (patch.name === null) return { $unset: { name: 1 } };
  if (patch.name !== undefined) return { $set: { name: patch.name } };
  return {};
}

/** Copies only the public fields, so no internal key (`_id`, `revision`...) leaves the repository. */
function toSeasonRecord(stored: SeasonStored): SeasonRecord {
  return {
    id: stored._id.toHexString(),
    leagueId: stored.leagueId.toHexString(),
    ...(stored.name === undefined ? {} : { name: stored.name }),
    year: stored.year,
    status: stored.status,
    createdAt: stored.createdAt,
    updatedAt: stored.updatedAt,
  };
}
