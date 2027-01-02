import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { GAME_STATUSES } from '@baseball-tournaments/contracts/baseball';
import mongoose, { type ClientSession, type Model, type QueryFilter, Types } from 'mongoose';
import { toDuplicateKeyError } from '../../common/database/duplicate-key-error';
import { type Page, type PageRequest, skipFor } from '../../common/database/page';
import type { GameConflictWindow } from './game-rules';
import type {
  CreateGameData,
  GameChangeRecord,
  GamePublishedResultRecord,
  GameConflict,
  GameListFilter,
  GameUmpireConflict,
  GameRecord,
  GameUpdateData,
  MyGamesFilter,
} from './games.types';
import { Game, type GameChangeFields, type GamePublishedResultFields, type GameStored } from './schemas/game.schema';

/** Start order; `_id` breaks ties between games at the same time, so pages never overlap or skip. */
const DEFAULT_SORT = { startsAt: 1, _id: 1 } as const;

/**
 * Queries of the `games` collection. Ids arrive as valid ObjectId strings. It returns plain
 * `GameRecord`s, never documents. Writes and the reads a transaction depends on accept an optional
 * `ClientSession`.
 *
 * Scoping (OWASP A01): every query filters by `leagueId` and the tournament, so a game of another
 * league or tournament looks missing (the service answers 404). The scorer's list filters by `leagueId`
 * and the scorer instead, across the league's tournaments.
 *
 * The connection has `sanitizeFilter` on, so the operators of the conflict queries (`$gt`, `$lt`, `$in`,
 * `$ne`) are wrapped with `mongoose.trusted()`; their values are dates and ids built by the service,
 * never input.
 *
 * Errors: a missing id, or an update based on an older revision → `null`. A second `scheduled` game of
 * the league at the same venue and start (created or edited) → `DuplicateKeyError` (the service answers
 * 409 GAME_VENUE_BUSY). A Mongoose `ValidationError` propagates
 * as it is (400 VALIDATION_FAILED from the filter).
 */
@Injectable()
export class GamesRepository {
  constructor(@InjectModel(Game.name) private readonly gameModel: Model<Game>) {}

  /** Stores a `scheduled` game at its first revision, with its umpires (possibly none). */
  async create(data: CreateGameData, session?: ClientSession): Promise<GameRecord> {
    try {
      const created = await new this.gameModel({
        leagueId: data.leagueId,
        tournamentId: data.tournamentId,
        homeEntryId: data.homeEntryId,
        awayEntryId: data.awayEntryId,
        venueId: data.venueId,
        startsAt: data.startsAt,
        umpires: [...data.umpireIds],
        ...(data.scorerId === undefined ? {} : { scorerId: data.scorerId }),
      }).save({ session });
      return toGameRecord(created.toObject<GameStored>());
    } catch (error) {
      throw toDuplicateKeyError(error);
    }
  }

  /**
   * The first (by start, then id) `scheduled` game of the tournament where one of `entryIds` plays home
   * or away and that starts inside `window` (both ends excluded), or `null`. `exceptGameId` leaves out
   * the game being edited, so it never clashes with itself. It uses the
   * `{leagueId, tournamentId, startsAt, _id}` index: a range on the start, the rest filtered on it.
   */
  async findTeamConflict(
    leagueId: string,
    tournamentId: string,
    entryIds: readonly string[],
    window: GameConflictWindow,
    session?: ClientSession,
    exceptGameId?: string,
  ): Promise<GameConflict | null> {
    const ids = [...entryIds];
    return this.findConflict(
      {
        leagueId,
        tournamentId,
        startsAt: startsInside(window),
        status: GAME_STATUSES.SCHEDULED,
        ...exceptGame(exceptGameId),
        // `sanitizeFilter` walks into `$or` by itself; each `$in` is ours, so it is trusted.
        $or: [{ homeEntryId: mongoose.trusted({ $in: ids }) }, { awayEntryId: mongoose.trusted({ $in: ids }) }],
      },
      session,
    );
  }

  /**
   * The first (by start, then id) `scheduled` game of the league, in any tournament, at `venueId` that
   * starts inside `window` (both ends excluded), or `null`; `exceptGameId` leaves out the game being
   * edited. It uses the partial unique `{leagueId, venueId, startsAt}` index: the query repeats its
   * `status: 'scheduled'` filter.
   */
  async findVenueConflict(
    leagueId: string,
    venueId: string,
    window: GameConflictWindow,
    session?: ClientSession,
    exceptGameId?: string,
  ): Promise<GameConflict | null> {
    return this.findConflict(
      {
        leagueId,
        venueId,
        startsAt: startsInside(window),
        status: GAME_STATUSES.SCHEDULED,
        ...exceptGame(exceptGameId),
      },
      session,
    );
  }

  /**
   * The first (by start, then id) `scheduled` game of the league, in any tournament, that has one of
   * `umpireIds` and starts inside `window` (both ends excluded), with the first of `umpireIds` (in the
   * given order) it has, or `null`; `exceptGameId` leaves out the game being edited. No ids → `null`
   * without a query. It uses the partial multikey `{leagueId, umpires, startsAt}` index: the query
   * repeats its `status: 'scheduled'` filter.
   */
  async findUmpireConflict(
    leagueId: string,
    umpireIds: readonly string[],
    window: GameConflictWindow,
    session?: ClientSession,
    exceptGameId?: string,
  ): Promise<GameUmpireConflict | null> {
    if (umpireIds.length === 0) return null;
    const found = await this.gameModel
      .findOne(
        {
          leagueId,
          umpires: mongoose.trusted({ $in: umpireIds.map((umpireId) => new Types.ObjectId(umpireId)) }),
          startsAt: startsInside(window),
          status: GAME_STATUSES.SCHEDULED,
          ...exceptGame(exceptGameId),
        },
        { _id: 1, tournamentId: 1, umpires: 1 },
        { session },
      )
      .sort(DEFAULT_SORT)
      .lean<{ _id: Types.ObjectId; tournamentId: Types.ObjectId; umpires: Types.ObjectId[] }>()
      .exec();
    if (found === null) return null;
    const assigned = new Set(found.umpires.map((umpireId) => umpireId.toHexString()));
    const umpireId = umpireIds.find((id) => assigned.has(id));
    if (umpireId === undefined) throw new Error('An umpire conflict without the umpire');
    return { id: found._id.toHexString(), tournamentId: found.tournamentId.toHexString(), umpireId };
  }

  private async findConflict(filter: QueryFilter<Game>, session?: ClientSession): Promise<GameConflict | null> {
    const found = await this.gameModel
      .findOne(filter, { _id: 1, tournamentId: 1 }, { session })
      .sort(DEFAULT_SORT)
      .lean<{ _id: Types.ObjectId; tournamentId: Types.ObjectId }>()
      .exec();
    return found === null ? null : { id: found._id.toHexString(), tournamentId: found.tournamentId.toHexString() };
  }

  async findById(
    leagueId: string,
    tournamentId: string,
    id: string,
    session?: ClientSession,
  ): Promise<GameRecord | null> {
    const found = await this.gameModel
      .findOne({ _id: id, leagueId, tournamentId }, undefined, { session })
      .lean<GameStored>()
      .exec();
    return found === null ? null : toGameRecord(found);
  }

  /**
   * Sets the new schedule (and the new status of a status change, and the new umpire list of an edit
   * that changes it, and the new scorer: `null` unsets it, and the published result), appends `changes` to
   * `changeHistory` and adds one to `revision`, in one update, and returns the updated game. Only when the game of the league and tournament is still at
   * `revision`; otherwise (or when it is missing) it writes nothing and returns `null`. The schema
   * validators run on the history items (the reason's length).
   */
  async update(
    leagueId: string,
    tournamentId: string,
    id: string,
    revision: number,
    schedule: GameUpdateData,
    changes: readonly GameChangeRecord[],
    session?: ClientSession,
  ): Promise<GameRecord | null> {
    const history = changes.map((change) => ({ ...change, actorId: new Types.ObjectId(change.actorId) }));
    try {
      const updated = await this.gameModel
        .findOneAndUpdate(
          { _id: id, leagueId, tournamentId, revision },
          {
            $set: {
              startsAt: schedule.startsAt,
              venueId: schedule.venueId,
              homeEntryId: schedule.homeEntryId,
              awayEntryId: schedule.awayEntryId,
              ...(schedule.status === undefined ? {} : { status: schedule.status }),
              ...(schedule.umpireIds === undefined ? {} : { umpires: [...schedule.umpireIds] }),
              ...(typeof schedule.scorerId === 'string' ? { scorerId: schedule.scorerId } : {}),
              ...(schedule.result === undefined ? {} : { result: toResultFields(schedule.result) }),
            },
            ...(schedule.scorerId === null ? { $unset: { scorerId: 1 } } : {}),
            $push: { changeHistory: { $each: history } },
            $inc: { revision: 1 },
          },
          { returnDocument: 'after', runValidators: true, session },
        )
        .lean<GameStored>()
        .exec();
      return updated === null ? null : toGameRecord(updated);
    } catch (error) {
      throw toDuplicateKeyError(error);
    }
  }

  /** One page of the tournament's games in start order, optionally only those with one status. */
  async findPage(
    leagueId: string,
    tournamentId: string,
    filter: GameListFilter,
    request: PageRequest,
  ): Promise<Page<GameRecord>> {
    const query = {
      leagueId,
      tournamentId,
      ...(filter.status === undefined ? {} : { status: filter.status }),
    };
    const [found, total] = await Promise.all([
      this.gameModel
        .find(query)
        .sort(DEFAULT_SORT)
        .skip(skipFor(request))
        .limit(request.limit)
        .lean<GameStored[]>()
        .exec(),
      this.gameModel.countDocuments(query).exec(),
    ]);
    return { items: found.map(toGameRecord), total };
  }

  /**
   * One page of the league's games assigned to `scorerId`, in the tournaments `tournamentIds` (the
   * league's open ones), in start order, with one of `filter.statuses`. It is meant for the partial
   * `{leagueId, scorerId, startsAt, _id}` index (the equality on `scorerId` implies its `$exists` filter,
   * and the sort follows the key). It is not hinted: a hint on an index that does not exist yet (production
   * before `sync-indexes`) fails the query, while without it the planner falls back to another index of
   * the league, such as the tournament one. Both `$in` are ours (statuses validated by the DTO, stored
   * tournament ids), so they are trusted.
   */
  async findPageOfScorer(
    leagueId: string,
    scorerId: string,
    tournamentIds: readonly string[],
    filter: MyGamesFilter,
    request: PageRequest,
  ): Promise<Page<GameRecord>> {
    const query = {
      leagueId,
      scorerId,
      tournamentId: mongoose.trusted({ $in: tournamentIds.map((id) => new Types.ObjectId(id)) }),
      status: mongoose.trusted({ $in: [...filter.statuses] }),
    };
    const [found, total] = await Promise.all([
      this.gameModel
        .find(query)
        .sort(DEFAULT_SORT)
        .skip(skipFor(request))
        .limit(request.limit)
        .lean<GameStored[]>()
        .exec(),
      this.gameModel.countDocuments(query).exec(),
    ]);
    return { items: found.map(toGameRecord), total };
  }
}

/** The trusted open range of a conflict window (both ends excluded). */
function startsInside(window: GameConflictWindow): { readonly $gt: Date; readonly $lt: Date } {
  return mongoose.trusted({ $gt: window.after, $lt: window.before });
}

/** The trusted `_id: {$ne}` that leaves one game out of a conflict query; nothing without an id. */
function exceptGame(gameId: string | undefined): { readonly _id?: { readonly $ne: Types.ObjectId } } {
  return gameId === undefined ? {} : { _id: mongoose.trusted({ $ne: new Types.ObjectId(gameId) }) };
}

/** A stored history item as a record: the actor id as a string (the service never returns it). */
function toGameChangeRecord(stored: GameChangeFields): GameChangeRecord {
  return {
    at: stored.at,
    actorId: stored.actorId.toHexString(),
    field: stored.field,
    from: stored.from,
    to: stored.to,
    reason: stored.reason,
  };
}

/** The plain shape written for `result` (the schema class describes it; this is the value). */
interface StoredResult {
  readonly homeRuns: number;
  readonly awayRuns: number;
  readonly inningsPlayed: number;
  readonly type: GamePublishedResultFields['type'];
  readonly winnerEntryId: Types.ObjectId;
  readonly tiebreak?: { readonly method: 'coinToss'; readonly winnerEntryId: Types.ObjectId };
  readonly reportId: Types.ObjectId;
  readonly version: number;
  readonly publishedAt: Date;
}

/** The stored form of a published result: ids as ObjectIds, an absent tiebreak left out. */
function toResultFields(result: GamePublishedResultRecord): StoredResult {
  return {
    homeRuns: result.homeRuns,
    awayRuns: result.awayRuns,
    inningsPlayed: result.inningsPlayed,
    type: result.type,
    winnerEntryId: new Types.ObjectId(result.winnerEntryId),
    ...(result.tiebreak === undefined
      ? {}
      : {
          tiebreak: {
            method: result.tiebreak.method,
            winnerEntryId: new Types.ObjectId(result.tiebreak.winnerEntryId),
          },
        }),
    reportId: new Types.ObjectId(result.reportId),
    version: result.version,
    publishedAt: result.publishedAt,
  };
}

function toResultRecord(stored: GamePublishedResultFields): GamePublishedResultRecord {
  return {
    homeRuns: stored.homeRuns,
    awayRuns: stored.awayRuns,
    inningsPlayed: stored.inningsPlayed,
    type: stored.type,
    winnerEntryId: stored.winnerEntryId.toHexString(),
    ...(stored.tiebreak === undefined
      ? {}
      : { tiebreak: { method: stored.tiebreak.method, winnerEntryId: stored.tiebreak.winnerEntryId.toHexString() } }),
    reportId: stored.reportId.toHexString(),
    version: stored.version,
    publishedAt: stored.publishedAt,
  };
}

/** Copies only the public fields, so no internal key (`_id`...) leaves the repository. */
function toGameRecord(stored: GameStored): GameRecord {
  return {
    id: stored._id.toHexString(),
    leagueId: stored.leagueId.toHexString(),
    tournamentId: stored.tournamentId.toHexString(),
    homeEntryId: stored.homeEntryId.toHexString(),
    awayEntryId: stored.awayEntryId.toHexString(),
    venueId: stored.venueId.toHexString(),
    startsAt: stored.startsAt,
    umpireIds: stored.umpires.map((umpireId) => umpireId.toHexString()),
    ...(stored.scorerId === undefined ? {} : { scorerId: stored.scorerId.toHexString() }),
    status: stored.status,
    revision: stored.revision,
    changeHistory: stored.changeHistory.map(toGameChangeRecord),
    ...(stored.result === undefined ? {} : { result: toResultRecord(stored.result) }),
    createdAt: stored.createdAt,
    updatedAt: stored.updatedAt,
  };
}
