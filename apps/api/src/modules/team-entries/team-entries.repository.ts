import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { ClientSession, Model } from 'mongoose';
import { toDuplicateKeyError } from '../../common/database/duplicate-key-error';
import { type Page, type PageRequest, skipFor } from '../../common/database/page';
import { TeamEntry, type TeamEntryStored } from './schemas/team-entry.schema';
import type { CreateTeamEntryData, TeamEntryRecord } from './team-entries.types';

/** Registration order: `_id` grows with time, so pages never overlap or skip. */
const DEFAULT_SORT = { _id: 1 } as const;

/**
 * Queries of the `teamEntries` collection. Ids arrive as valid ObjectId strings. It returns plain
 * `TeamEntryRecord`s, never documents. Writes and the reads a transaction depends on accept an optional
 * `ClientSession`.
 *
 * Scoping (OWASP A01): every query filters by `leagueId` and the tournament, so an entry of another
 * league or tournament looks missing (the service answers 404).
 *
 * Errors: a missing id → `null`. The same team twice in a tournament → `DuplicateKeyError` with the
 * index fields (the service answers 409 TEAM_ENTRY_EXISTS). A Mongoose `ValidationError` propagates as
 * it is (400 VALIDATION_FAILED from the filter).
 */
@Injectable()
export class TeamEntriesRepository {
  constructor(@InjectModel(TeamEntry.name) private readonly teamEntryModel: Model<TeamEntry>) {}

  /** Stores an `active` entry. */
  async create(data: CreateTeamEntryData, session?: ClientSession): Promise<TeamEntryRecord> {
    try {
      const created = await new this.teamEntryModel({
        leagueId: data.leagueId,
        tournamentId: data.tournamentId,
        teamId: data.teamId,
        joinedOn: data.joinedOn,
      }).save({ session });
      return toTeamEntryRecord(created.toObject<TeamEntryStored>());
    } catch (error) {
      throw toDuplicateKeyError(error);
    }
  }

  async findById(
    leagueId: string,
    tournamentId: string,
    id: string,
    session?: ClientSession,
  ): Promise<TeamEntryRecord | null> {
    const found = await this.teamEntryModel
      .findOne({ _id: id, leagueId, tournamentId }, undefined, { session })
      .lean<TeamEntryStored>()
      .exec();
    return found === null ? null : toTeamEntryRecord(found);
  }

  /** One page of the tournament's entries in registration order. */
  async findPage(leagueId: string, tournamentId: string, request: PageRequest): Promise<Page<TeamEntryRecord>> {
    const query = { leagueId, tournamentId };
    const [found, total] = await Promise.all([
      this.teamEntryModel
        .find(query)
        .sort(DEFAULT_SORT)
        .skip(skipFor(request))
        .limit(request.limit)
        .lean<TeamEntryStored[]>()
        .exec(),
      this.teamEntryModel.countDocuments(query).exec(),
    ]);
    return { items: found.map(toTeamEntryRecord), total };
  }
}

/** Copies only the public fields, so no internal key (`_id`...) leaves the repository. */
function toTeamEntryRecord(stored: TeamEntryStored): TeamEntryRecord {
  return {
    id: stored._id.toHexString(),
    leagueId: stored.leagueId.toHexString(),
    tournamentId: stored.tournamentId.toHexString(),
    teamId: stored.teamId.toHexString(),
    joinedOn: stored.joinedOn,
    status: stored.status,
    createdAt: stored.createdAt,
    updatedAt: stored.updatedAt,
  };
}
