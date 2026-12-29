import type { GeoLocation } from '@baseball-tournaments/contracts/baseball';
import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import mongoose, { type ClientSession, type Model, type UpdateQuery } from 'mongoose';
import { toDuplicateKeyError } from '../../common/database/duplicate-key-error';
import { type Page, type PageRequest, skipFor } from '../../common/database/page';
import { NAME_COLLATION } from '../league/name-collation';
import { Venue, type VenueStored } from './schemas/venue.schema';
import type { CreateVenueData, UpdateVenueInput, VenueListFilter, VenueRecord } from './venues.types';

/** By name with `NAME_COLLATION` (case ignored, Spanish order); `_id` breaks ties, so pages never overlap or skip. */
const DEFAULT_SORT = { name: 1, _id: 1 } as const;

/**
 * Queries of the `venues` collection. Ids arrive as valid ObjectId strings. It returns plain
 * `VenueRecord`s, never documents. Writes and the reads a transaction depends on accept an optional
 * `ClientSession`.
 *
 * Scoping (OWASP A01): every query filters by `leagueId`, so a venue of another league looks missing
 * (the service answers 404).
 *
 * Name comparisons use `NAME_COLLATION`, the collation of the unique name index; writes need none (the
 * index enforces it).
 *
 * Errors: a missing id → `null`. A duplicate `name` in the league → `DuplicateKeyError` with the index
 * fields. A Mongoose `ValidationError` propagates as it is (400 VALIDATION_FAILED from the filter).
 */
@Injectable()
export class VenuesRepository {
  constructor(@InjectModel(Venue.name) private readonly venueModel: Model<Venue>) {}

  async create(data: CreateVenueData, session?: ClientSession): Promise<VenueRecord> {
    try {
      const created = await new this.venueModel({
        leagueId: data.leagueId,
        name: data.name,
        ...(data.address === undefined ? {} : { address: data.address }),
        ...(data.location === undefined ? {} : { location: copyLocation(data.location) }),
      }).save({ session });
      return toVenueRecord(created.toObject<VenueStored>());
    } catch (error) {
      throw toDuplicateKeyError(error);
    }
  }

  async findById(leagueId: string, id: string, session?: ClientSession): Promise<VenueRecord | null> {
    const found = await this.venueModel
      .findOne({ _id: id, leagueId }, undefined, { session })
      .lean<VenueStored>()
      .exec();
    return found === null ? null : toVenueRecord(found);
  }

  /**
   * The venues of the league with these ids, in no particular order; a missing id is left out. The `$in`
   * is wrapped with `mongoose.trusted()` (`sanitizeFilter` is on); the ids are stored ids.
   */
  async findByIds(leagueId: string, ids: readonly string[], session?: ClientSession): Promise<VenueRecord[]> {
    if (ids.length === 0) return [];
    const found = await this.venueModel
      .find({ _id: mongoose.trusted({ $in: [...ids] }), leagueId }, undefined, { session })
      .lean<VenueStored[]>()
      .exec();
    return found.map(toVenueRecord);
  }

  async findPage(leagueId: string, filter: VenueListFilter, request: PageRequest): Promise<Page<VenueRecord>> {
    const query = {
      leagueId,
      ...(filter.active === undefined ? {} : { active: filter.active }),
    };
    const [found, total] = await Promise.all([
      this.venueModel
        .find(query)
        .sort(DEFAULT_SORT)
        .collation(NAME_COLLATION)
        .skip(skipFor(request))
        .limit(request.limit)
        .lean<VenueStored[]>()
        .exec(),
      this.venueModel.countDocuments(query).exec(),
    ]);
    return { items: found.map(toVenueRecord), total };
  }

  /**
   * Sets the given fields, removes (`$unset`) the ones that are `null`, runs the schema validators on
   * the changed fields and returns the updated record.
   */
  async update(
    leagueId: string,
    id: string,
    patch: UpdateVenueInput,
    session?: ClientSession,
  ): Promise<VenueRecord | null> {
    try {
      const updated = await this.venueModel
        .findOneAndUpdate({ _id: id, leagueId }, toUpdateQuery(patch), {
          returnDocument: 'after',
          runValidators: true,
          session,
        })
        .lean<VenueStored>()
        .exec();
      return updated === null ? null : toVenueRecord(updated);
    } catch (error) {
      throw toDuplicateKeyError(error);
    }
  }

  /**
   * Only increases `revision` and returns the venue, so the caller's transaction conflicts with any
   * other transaction that writes this venue (a lock for the rest of the transaction). `timestamps:
   * false`: a lock is no change of the venue, so `updatedAt` stays.
   */
  async bumpRevision(leagueId: string, id: string, session?: ClientSession): Promise<VenueRecord | null> {
    const updated = await this.venueModel
      .findOneAndUpdate(
        { _id: id, leagueId },
        { $inc: { revision: 1 } },
        { returnDocument: 'after', timestamps: false, session },
      )
      .lean<VenueStored>()
      .exec();
    return updated === null ? null : toVenueRecord(updated);
  }
}

/**
 * `$set` for the fields with a value, `$unset` for the ones that are `null`, nothing for the absent
 * ones. An empty operator is left out, since MongoDB rejects some empty ones.
 */
function toUpdateQuery(patch: UpdateVenueInput): UpdateQuery<Venue> {
  // The location is set as a plain object; Mongoose casts it to the subdocument.
  const set: Partial<Omit<Venue, 'location'> & { location: GeoLocation }> = {};
  const unset: Partial<Record<keyof Venue, 1>> = {};
  if (patch.name !== undefined) set.name = patch.name;
  if (patch.active !== undefined) set.active = patch.active;
  if (patch.address === null) unset.address = 1;
  else if (patch.address !== undefined) set.address = patch.address;
  if (patch.location === null) unset.location = 1;
  else if (patch.location !== undefined) set.location = copyLocation(patch.location);
  return {
    ...(Object.keys(set).length > 0 ? { $set: set } : {}),
    ...(Object.keys(unset).length > 0 ? { $unset: unset } : {}),
  };
}

/** Only the two coordinates, so no other key of the input or of a stored subdocument travels on. */
function copyLocation(location: GeoLocation): GeoLocation {
  return { latitude: location.latitude, longitude: location.longitude };
}

/** Copies only the public fields, so no internal key (`_id`, `revision`...) leaves the repository. */
function toVenueRecord(stored: VenueStored): VenueRecord {
  return {
    id: stored._id.toHexString(),
    leagueId: stored.leagueId.toHexString(),
    name: stored.name,
    ...(stored.address === undefined ? {} : { address: stored.address }),
    ...(stored.location === undefined ? {} : { location: copyLocation(stored.location) }),
    active: stored.active,
    createdAt: stored.createdAt,
    updatedAt: stored.updatedAt,
  };
}
