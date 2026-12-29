import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { ClientSession, Model } from 'mongoose';
import { type Page, type PageRequest, skipFor } from '../../common/database/page';
import type { CreateGameData, GameListFilter, GameRecord } from './games.types';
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
 * Errors: a missing id → `null`. A Mongoose `ValidationError` propagates as it is (400
 * VALIDATION_FAILED from the filter).
 */
@Injectable()
export class GamesRepository {
  constructor(@InjectModel(Game.name) private readonly gameModel: Model<Game>) {}

  /** Stores a `scheduled` game at its first revision, without umpires. */
  async create(data: CreateGameData, session?: ClientSession): Promise<GameRecord> {
    const created = await new this.gameModel({
      leagueId: data.leagueId,
      tournamentId: data.tournamentId,
      homeEntryId: data.homeEntryId,
      awayEntryId: data.awayEntryId,
      venueId: data.venueId,
      startsAt: data.startsAt,
    }).save({ session });
    return toGameRecord(created.toObject<GameStored>());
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
