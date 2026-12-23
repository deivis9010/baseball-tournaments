import type { TeamColors } from '@baseball-tournaments/contracts/baseball';
import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import mongoose, { type ClientSession, type Model, type UpdateQuery } from 'mongoose';
import { toDuplicateKeyError } from '../../common/database/duplicate-key-error';
import { type Page, type PageRequest, skipFor } from '../../common/database/page';
import { NAME_COLLATION } from '../league/name-collation';
import { Team, type TeamStored } from './schemas/team.schema';
import type { CreateTeamData, TeamListFilter, TeamRecord, UpdateTeamInput } from './teams.types';

/** By name with `NAME_COLLATION` (case ignored, Spanish order); `_id` breaks ties, so pages never overlap or skip. */
const DEFAULT_SORT = { name: 1, _id: 1 } as const;

/**
 * Queries of the `teams` collection. Ids arrive as valid ObjectId strings. It returns plain
 * `TeamRecord`s, never documents. Writes and the reads a transaction depends on accept an optional
 * `ClientSession`.
 *
 * Scoping (OWASP A01): every query filters by `leagueId`, so a team of another league looks missing
 * (the service answers 404).
 *
 * Name comparisons use `NAME_COLLATION`, the collation of the unique name index; writes need none (the
 * index enforces it), and the slug index stays binary.
 *
 * Errors: a missing id → `null`. A duplicate `name` or `slug` in the league → `DuplicateKeyError` with
 * the index fields (the service picks the 409 code from them). A Mongoose `ValidationError` propagates
 * as it is (400 VALIDATION_FAILED from the filter).
 */
@Injectable()
export class TeamsRepository {
  constructor(@InjectModel(Team.name) private readonly teamModel: Model<Team>) {}

  async create(data: CreateTeamData, session?: ClientSession): Promise<TeamRecord> {
    try {
      const created = await new this.teamModel({
        leagueId: data.leagueId,
        name: data.name,
        slug: data.slug,
        colors: copyColors(data.colors),
      }).save({ session });
      return toTeamRecord(created.toObject<TeamStored>());
    } catch (error) {
      throw toDuplicateKeyError(error);
    }
  }

  async findById(leagueId: string, id: string, session?: ClientSession): Promise<TeamRecord | null> {
    const found = await this.teamModel.findOne({ _id: id, leagueId }, undefined, { session }).lean<TeamStored>().exec();
    return found === null ? null : toTeamRecord(found);
  }

  async findPage(leagueId: string, filter: TeamListFilter, request: PageRequest): Promise<Page<TeamRecord>> {
    const query = {
      leagueId,
      ...(filter.active === undefined ? {} : { active: filter.active }),
    };
    const [found, total] = await Promise.all([
      this.teamModel
        .find(query)
        .sort(DEFAULT_SORT)
        .collation(NAME_COLLATION)
        .skip(skipFor(request))
        .limit(request.limit)
        .lean<TeamStored[]>()
        .exec(),
      this.teamModel.countDocuments(query).exec(),
    ]);
    return { items: found.map(toTeamRecord), total };
  }

  /**
   * The teams of the league with these ids, in no particular order; ids of another league are left out.
   * The connection has `sanitizeFilter` on, so the `$in` built here is wrapped with `mongoose.trusted()`;
   * the ids are stored ids (lowercase hex), never raw input.
   */
  async findByIds(leagueId: string, ids: readonly string[], session?: ClientSession): Promise<TeamRecord[]> {
    if (ids.length === 0) return [];
    const found = await this.teamModel
      .find({ _id: mongoose.trusted({ $in: [...ids] }), leagueId }, undefined, { session })
      .lean<TeamStored[]>()
      .exec();
    return found.map(toTeamRecord);
  }

  /**
   * Only increases `revision` and returns the team, so the caller's transaction conflicts with any other
   * transaction that writes this team (a lock for the rest of the transaction). `updatedAt` stays as it
   * is: nothing visible changed.
   */
  async bumpRevision(leagueId: string, id: string, session?: ClientSession): Promise<TeamRecord | null> {
    const updated = await this.teamModel
      .findOneAndUpdate(
        { _id: id, leagueId },
        { $inc: { revision: 1 } },
        { returnDocument: 'after', timestamps: false, session },
      )
      .lean<TeamStored>()
      .exec();
    return updated === null ? null : toTeamRecord(updated);
  }

  /**
   * Sets the given fields (`colors` as a whole object, so an absent `secondary` is removed), runs the
   * schema validators on the changed fields and returns the updated record.
   */
  async update(
    leagueId: string,
    id: string,
    patch: UpdateTeamInput,
    session?: ClientSession,
  ): Promise<TeamRecord | null> {
    try {
      const updated = await this.teamModel
        .findOneAndUpdate({ _id: id, leagueId }, toUpdateQuery(patch), {
          returnDocument: 'after',
          runValidators: true,
          session,
        })
        .lean<TeamStored>()
        .exec();
      return updated === null ? null : toTeamRecord(updated);
    } catch (error) {
      throw toDuplicateKeyError(error);
    }
  }
}

/** `$set` of the fields with a value; nothing for the absent ones. */
function toUpdateQuery(patch: UpdateTeamInput): UpdateQuery<Team> {
  // The colors are set as a plain object; Mongoose casts it to the subdocument and replaces it whole.
  const set: Partial<Omit<Team, 'colors'> & { colors: TeamColors }> = {};
  if (patch.name !== undefined) set.name = patch.name;
  if (patch.slug !== undefined) set.slug = patch.slug;
  if (patch.colors !== undefined) set.colors = copyColors(patch.colors);
  if (patch.active !== undefined) set.active = patch.active;
  return { $set: set };
}

/** Only the two colors, so no other key of the input or of a stored subdocument travels on. */
function copyColors(colors: TeamColors): TeamColors {
  return {
    primary: colors.primary,
    ...(colors.secondary === undefined ? {} : { secondary: colors.secondary }),
  };
}

/** Copies only the public fields, so no internal key (`_id`, `revision`...) leaves the repository. */
function toTeamRecord(stored: TeamStored): TeamRecord {
  return {
    id: stored._id.toHexString(),
    leagueId: stored.leagueId.toHexString(),
    name: stored.name,
    slug: stored.slug,
    colors: copyColors(stored.colors),
    active: stored.active,
    createdAt: stored.createdAt,
    updatedAt: stored.updatedAt,
  };
}
