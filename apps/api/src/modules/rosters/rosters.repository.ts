import { ROSTER_ENTRY_STATUSES } from '@baseball-tournaments/contracts/baseball';
import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import mongoose, { type ClientSession, type Model } from 'mongoose';
import { toDuplicateKeyError } from '../../common/database/duplicate-key-error';
import { type Page, type PageRequest, skipFor } from '../../common/database/page';
import type { CreateRosterEntryData, RosterEntryRecord } from './rosters.types';
import { RosterEntry, type RosterEntryStored } from './schemas/roster-entry.schema';

/** Roster order: by number, `_id` (proposal order) between equal numbers, so pages never overlap or skip. */
const ROSTER_SORT = { number: 1, _id: 1 } as const;

/**
 * Queries of the `rosterEntries` collection. Ids arrive as valid ObjectId strings. It returns plain
 * `RosterEntryRecord`s, never documents. Writes and the reads a transaction depends on accept an
 * optional `ClientSession`.
 *
 * Scoping (OWASP A01): every query filters by `leagueId`, and the roster of a team entry by that entry,
 * so an entry of another league or team looks missing.
 *
 * Errors: a second active entry of a player in a tournament, or a second approved entry with a number in
 * a team entry → `DuplicateKeyError` with the index fields. A Mongoose `ValidationError` propagates as it
 * is (400 VALIDATION_FAILED from the filter).
 */
@Injectable()
export class RostersRepository {
  constructor(@InjectModel(RosterEntry.name) private readonly rosterEntryModel: Model<RosterEntry>) {}

  /** Stores a `proposed`, active entry. */
  async createProposed(data: CreateRosterEntryData, session?: ClientSession): Promise<RosterEntryRecord> {
    try {
      const created = await new this.rosterEntryModel({
        ...data,
        positions: [...data.positions],
        status: ROSTER_ENTRY_STATUSES.PROPOSED,
        active: true,
      }).save({ session });
      return toRosterEntryRecord(created.toObject<RosterEntryStored>());
    } catch (error) {
      throw toDuplicateKeyError(error);
    }
  }

  /** Every entry of a player in the league, whatever its status (a player has a handful). */
  async findByPlayer(leagueId: string, playerId: string, session?: ClientSession): Promise<RosterEntryRecord[]> {
    const found = await this.rosterEntryModel
      .find({ leagueId, playerId }, undefined, { session })
      .sort({ _id: 1 })
      .lean<RosterEntryStored[]>()
      .exec();
    return found.map(toRosterEntryRecord);
  }

  /** Whether an active entry of the team entry has this number. */
  async hasActiveNumber(
    leagueId: string,
    teamEntryId: string,
    number: number,
    session?: ClientSession,
  ): Promise<boolean> {
    const found = await this.rosterEntryModel
      .exists({ leagueId, teamEntryId, number, active: true })
      .session(session ?? null)
      .exec();
    return found !== null;
  }

  /**
   * Whether the player has an active entry with one of these teams that names it to a manager: an entry
   * linked by CURP counts only once approved, so a hidden player is like any foreign one (403) and its
   * id cannot be told apart. The `$in` is wrapped with `mongoose.trusted()` (`sanitizeFilter` is on;
   * it walks into `$or` by itself); the ids are the caller's canonical team ids.
   */
  async isActiveOnTeams(
    leagueId: string,
    playerId: string,
    teamIds: readonly string[],
    session?: ClientSession,
  ): Promise<boolean> {
    if (teamIds.length === 0) return false;
    const found = await this.rosterEntryModel
      .exists({
        leagueId,
        playerId,
        active: true,
        teamId: mongoose.trusted({ $in: [...teamIds] }),
        $or: [{ linkedByCurp: false }, { status: ROSTER_ENTRY_STATUSES.APPROVED }],
      })
      .session(session ?? null)
      .exec();
    return found !== null;
  }

  /** One page of a team entry's roster, by number. */
  async findPage(leagueId: string, teamEntryId: string, request: PageRequest): Promise<Page<RosterEntryRecord>> {
    const query = { leagueId, teamEntryId };
    const [found, total] = await Promise.all([
      this.rosterEntryModel
        .find(query)
        .sort(ROSTER_SORT)
        .skip(skipFor(request))
        .limit(request.limit)
        .lean<RosterEntryStored[]>()
        .exec(),
      this.rosterEntryModel.countDocuments(query).exec(),
    ]);
    return { items: found.map(toRosterEntryRecord), total };
  }
}

/** Copies only the public fields, so no internal key (`_id`, `revision`...) leaves the repository. */
export function toRosterEntryRecord(stored: RosterEntryStored): RosterEntryRecord {
  return {
    id: stored._id.toHexString(),
    leagueId: stored.leagueId.toHexString(),
    seasonId: stored.seasonId.toHexString(),
    tournamentId: stored.tournamentId.toHexString(),
    teamEntryId: stored.teamEntryId.toHexString(),
    teamId: stored.teamId.toHexString(),
    playerId: stored.playerId.toHexString(),
    number: stored.number,
    positions: [...stored.positions],
    status: stored.status,
    active: stored.active,
    linkedByCurp: stored.linkedByCurp,
    proposedAt: stored.proposedAt,
    proposedBy: stored.proposedBy.toHexString(),
    createdAt: stored.createdAt,
    updatedAt: stored.updatedAt,
  };
}
