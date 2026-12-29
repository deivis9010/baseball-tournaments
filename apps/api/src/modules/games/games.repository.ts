import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { GAME_STATUSES } from '@baseball-tournaments/contracts/baseball';
import mongoose, { type ClientSession, type Model, type QueryFilter, type Types } from 'mongoose';
import { toDuplicateKeyError } from '../../common/database/duplicate-key-error';
import { type Page, type PageRequest, skipFor } from '../../common/database/page';
import type { GameConflictWindow } from './game-rules';
import type { CreateGameData, GameConflict, GameListFilter, GameRecord } from './games.types';
import { Game, type GameStored } from './schemas/game.schema';

/** Start order; `_id` breaks ties between games at the same time, so pages never overlap or skip. */
const DEFAULT_SORT = { startsAt: 1, _id: 1 } as const;

/**
 * Queries of the `games` collection. Ids arrive as valid ObjectId strings. It returns plain
 * `GameRecord`s, never documents. Writes and the reads a transaction depends on accept an optional
 * `ClientSession`.
 *
 * Scoping (OWASP A01): every query filters by `leagueId` and the tournament, so a game of another
 * league or tournament looks missing (the service answers 404).
 *
 * The connection has `sanitizeFilter` on, so the operators of the conflict queries (`$gt`, `$lt`, `$in`)
 * are wrapped with `mongoose.trusted()`; their values are dates and ids built by the service, never input.
 *
 * Errors: a missing id → `null`. A second `scheduled` game of the league at the same venue and start →
 * `DuplicateKeyError` (the service answers 409 GAME_VENUE_BUSY). A Mongoose `ValidationError` propagates
 * as it is (400 VALIDATION_FAILED from the filter).
 */
@Injectable()
export class GamesRepository {
  constructor(@InjectModel(Game.name) private readonly gameModel: Model<Game>) {}

  /** Stores a `scheduled` game at its first revision, without umpires. */
  async create(data: CreateGameData, session?: ClientSession): Promise<GameRecord> {
    try {
      const created = await new this.gameModel({
        leagueId: data.leagueId,
        tournamentId: data.tournamentId,
        homeEntryId: data.homeEntryId,
        awayEntryId: data.awayEntryId,
        venueId: data.venueId,
        startsAt: data.startsAt,
      }).save({ session });
      return toGameRecord(created.toObject<GameStored>());
    } catch (error) {
      throw toDuplicateKeyError(error);
    }
  }

  /**
   * The first (by start, then id) `scheduled` game of the tournament where one of `entryIds` plays home
   * or away and that starts inside `window` (both ends excluded), or `null`. It uses the
   * `{leagueId, tournamentId, startsAt, _id}` index: a range on the start, the rest filtered on it.
   */
  async findTeamConflict(
    leagueId: string,
    tournamentId: string,
    entryIds: readonly string[],
    window: GameConflictWindow,
    session?: ClientSession,
  ): Promise<GameConflict | null> {
    const ids = [...entryIds];
    return this.findConflict(
      {
        leagueId,
        tournamentId,
        startsAt: startsInside(window),
        status: GAME_STATUSES.SCHEDULED,
        // `sanitizeFilter` walks into `$or` by itself; each `$in` is ours, so it is trusted.
        $or: [{ homeEntryId: mongoose.trusted({ $in: ids }) }, { awayEntryId: mongoose.trusted({ $in: ids }) }],
      },
      session,
    );
  }

  /**
   * The first (by start, then id) `scheduled` game of the league, in any tournament, at `venueId` that
   * starts inside `window` (both ends excluded), or `null`. It uses the partial unique
   * `{leagueId, venueId, startsAt}` index: the query repeats its `status: 'scheduled'` filter.
   */
  async findVenueConflict(
    leagueId: string,
    venueId: string,
    window: GameConflictWindow,
    session?: ClientSession,
  ): Promise<GameConflict | null> {
    return this.findConflict(
      {
        leagueId,
        venueId,
        startsAt: startsInside(window),
        status: GAME_STATUSES.SCHEDULED,
      },
      session,
    );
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
}

/** The trusted open range of a conflict window (both ends excluded). */
function startsInside(window: GameConflictWindow): { readonly $gt: Date; readonly $lt: Date } {
  return mongoose.trusted({ $gt: window.after, $lt: window.before });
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
    umpires: stored.umpires.map((umpireId) => umpireId.toHexString()),
    status: stored.status,
    revision: stored.revision,
    // Nothing writes a change yet (see the schema); the shape comes with the changes of a game.
    changeHistory: [],
    createdAt: stored.createdAt,
    updatedAt: stored.updatedAt,
  };
}
