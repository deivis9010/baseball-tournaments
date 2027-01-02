import { ROSTER_ENTRY_STATUSES, type RosterEntryStatus } from '@baseball-tournaments/contracts/baseball';
import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import mongoose, { type ClientSession, type Model } from 'mongoose';
import { toDuplicateKeyError } from '../../common/database/duplicate-key-error';
import { type Page, type PageRequest, skipFor } from '../../common/database/page';
import type { CreateRosterEntryData, RosterEntryRecord, RosterStatusChangeData } from './rosters.types';
import { RosterEntry, type RosterEntryStored } from './schemas/roster-entry.schema';

/**
 * The filter of the entries that name their player to a manager: the query form of
 * `isRosterPlayerHidden` (linked by CURP and never approved → hidden), so what the API shows and what it
 * lets a manager touch follow one rule. `sanitizeFilter` walks into `$or` by itself.
 */
export const NAMED_TO_MANAGERS: {
  $or: [{ linkedByCurp: false }, { status: RosterEntryStatus }, { status: RosterEntryStatus }];
} = {
  $or: [
    { linkedByCurp: false },
    { status: ROSTER_ENTRY_STATUSES.APPROVED },
    { status: ROSTER_ENTRY_STATUSES.RELEASED },
  ],
};

/** The status an entry must have for each change: a decision takes a `proposed` one, a release an `approved` one. */
const STATUS_BEFORE: Record<RosterStatusChangeData['status'], RosterEntryStatus> = {
  approved: ROSTER_ENTRY_STATUSES.PROPOSED,
  rejected: ROSTER_ENTRY_STATUSES.PROPOSED,
  released: ROSTER_ENTRY_STATUSES.APPROVED,
};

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
        ...NAMED_TO_MANAGERS,
      })
      .session(session ?? null)
      .exec();
    return found !== null;
  }

  /** The entry of a team entry, or `null`. */
  async findInTeamEntry(
    leagueId: string,
    teamEntryId: string,
    id: string,
    session?: ClientSession,
  ): Promise<RosterEntryRecord | null> {
    const found = await this.rosterEntryModel
      .findOne({ _id: id, leagueId, teamEntryId })
      .session(session ?? null)
      .lean<RosterEntryStored>()
      .exec();
    return found === null ? null : toRosterEntryRecord(found);
  }

  /** Whether another approved entry of the team entry has the number. */
  async hasApprovedNumber(
    leagueId: string,
    teamEntryId: string,
    number: number,
    exceptId: string,
    session?: ClientSession,
  ): Promise<boolean> {
    const found = await this.rosterEntryModel
      .exists({
        leagueId,
        teamEntryId,
        number,
        status: ROSTER_ENTRY_STATUSES.APPROVED,
        _id: mongoose.trusted({ $ne: new mongoose.Types.ObjectId(exceptId) }),
      })
      .session(session ?? null)
      .exec();
    return found !== null;
  }

  /**
   * Writes a status change on the entry with this revision, and adds one to it: a decision on a
   * `proposed` entry, a release on an `approved` one (`STATUS_BEFORE`). Only an approved entry stays
   * active. `null` when the entry no longer has that status or has another revision (the caller read it
   * in the same transaction, so it decides which). A second approved number → `DuplicateKeyError`.
   */
  async changeStatus(
    leagueId: string,
    id: string,
    revision: number,
    data: RosterStatusChangeData,
    session?: ClientSession,
  ): Promise<RosterEntryRecord | null> {
    try {
      const updated = await this.rosterEntryModel
        .findOneAndUpdate(
          { _id: id, leagueId, revision, status: STATUS_BEFORE[data.status] },
          {
            $set: { ...data, active: data.status === ROSTER_ENTRY_STATUSES.APPROVED },
            $inc: { revision: 1 },
          },
          { returnDocument: 'after', runValidators: true, session: session ?? null },
        )
        .lean<RosterEntryStored>()
        .exec();
      return updated === null ? null : toRosterEntryRecord(updated);
    } catch (error) {
      throw toDuplicateKeyError(error);
    }
  }

  /**
   * Every entry of these team entries, whatever its status, by team entry then number (then `_id`): the
   * roster of both sides of a game for its capture. One `$in` range per entry on the
   * `{leagueId, teamEntryId, number, _id}` index; the `$in` is wrapped with `mongoose.trusted()`, the ids
   * are stored ones. No ids → no query.
   */
  async findInTeamEntries(
    leagueId: string,
    teamEntryIds: readonly string[],
    session?: ClientSession,
  ): Promise<RosterEntryRecord[]> {
    if (teamEntryIds.length === 0) return [];
    const found = await this.rosterEntryModel
      .find({
        leagueId,
        teamEntryId: mongoose.trusted({ $in: teamEntryIds.map((id) => new mongoose.Types.ObjectId(id)) }),
      })
      .sort({ teamEntryId: 1, ...ROSTER_SORT })
      .session(session ?? null)
      .lean<RosterEntryStored[]>()
      .exec();
    return found.map(toRosterEntryRecord);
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

/** Copies only the known fields, so no internal key (`_id`...) leaves the repository. */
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
    ...(stored.resolvedAt === undefined ? {} : { resolvedAt: stored.resolvedAt }),
    ...(stored.resolvedBy === undefined ? {} : { resolvedBy: stored.resolvedBy.toHexString() }),
    ...(stored.reason === undefined ? {} : { reason: stored.reason }),
    ...(stored.curpExceptionReason === undefined ? {} : { curpExceptionReason: stored.curpExceptionReason }),
    ...(stored.from === undefined ? {} : { from: stored.from }),
    ...(stored.to === undefined ? {} : { to: stored.to }),
    ...(stored.releasedAt === undefined ? {} : { releasedAt: stored.releasedAt }),
    ...(stored.releasedBy === undefined ? {} : { releasedBy: stored.releasedBy.toHexString() }),
    revision: stored.revision,
    createdAt: stored.createdAt,
    updatedAt: stored.updatedAt,
  };
}
