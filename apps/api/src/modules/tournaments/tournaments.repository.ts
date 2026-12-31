import type { JsonValue, TournamentSettings, TournamentStatus } from '@baseball-tournaments/contracts/baseball';
import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import mongoose, { type ClientSession, type Model, Types, type UpdateQuery } from 'mongoose';
import { toDuplicateKeyError } from '../../common/database/duplicate-key-error';
import { type Page, type PageRequest, skipFor } from '../../common/database/page';
import { NAME_COLLATION } from '../league/name-collation';
import type { SettingsChangeFields } from './schemas/tournament-settings.schema';
import { Tournament, type TournamentStored } from './schemas/tournament.schema';
import { SETTINGS_KEYS } from './tournament-settings-diff';
import type {
  CreateTournamentData,
  SettingsChangeRecord,
  TournamentListFilter,
  TournamentRecord,
  UpdateTournamentInput,
} from './tournaments.types';

/**
 * Newest `startsOn` first, then by name with `NAME_COLLATION` (case ignored, Spanish order); `_id`
 * breaks ties, so pages never overlap or skip.
 */
const DEFAULT_SORT = { startsOn: -1, name: 1, _id: 1 } as const;

/**
 * Queries of the `tournaments` collection. Ids arrive as valid ObjectId strings. It returns plain
 * `TournamentRecord`s, never documents. Writes and the reads a transaction depends on accept an
 * optional `ClientSession`.
 *
 * Scoping (OWASP A01): every query filters by `leagueId`, so a tournament of another league looks
 * missing (the service answers 404).
 *
 * Errors: a missing id → `null` / `false`. A duplicate `slug` in the league or `name` in the season →
 * `DuplicateKeyError` with the index fields (the service picks the 409 code from them). A Mongoose
 * `ValidationError` propagates as it is (400 VALIDATION_FAILED from the filter).
 */
@Injectable()
export class TournamentsRepository {
  constructor(@InjectModel(Tournament.name) private readonly tournamentModel: Model<Tournament>) {}

  /** Stores a `draft` baseball tournament with the default settings and an empty history. */
  async create(data: CreateTournamentData, session?: ClientSession): Promise<TournamentRecord> {
    try {
      const created = await new this.tournamentModel({
        leagueId: data.leagueId,
        seasonId: data.seasonId,
        categoryId: data.categoryId,
        name: data.name,
        slug: data.slug,
        startsOn: data.startsOn,
        endsOn: data.endsOn,
      }).save({ session });
      return toTournamentRecord(created.toObject<TournamentStored>());
    } catch (error) {
      throw toDuplicateKeyError(error);
    }
  }

  async findById(leagueId: string, id: string, session?: ClientSession): Promise<TournamentRecord | null> {
    const found = await this.tournamentModel
      .findOne({ _id: id, leagueId }, undefined, { session })
      .lean<TournamentStored>()
      .exec();
    return found === null ? null : toTournamentRecord(found);
  }

  /**
   * The tournaments of the league with these ids, in no particular order; ids of another league are left
   * out. The `$in` is wrapped with `mongoose.trusted()` (`sanitizeFilter` is on); the ids are stored ids.
   */
  async findByIds(leagueId: string, ids: readonly string[]): Promise<TournamentRecord[]> {
    if (ids.length === 0) return [];
    const found = await this.tournamentModel
      .find({ _id: mongoose.trusted({ $in: [...ids] }), leagueId })
      .lean<TournamentStored[]>()
      .exec();
    return found.map(toTournamentRecord);
  }

  /**
   * The ids of the league's tournaments with one of `statuses`, in no particular order. A league has a
   * few dozen tournaments, so it reads only the ids on the `{leagueId, ...}` prefix of the slug index.
   * The `$in` is wrapped with `mongoose.trusted()`; the statuses are constants of the caller.
   */
  async findIdsByStatus(leagueId: string, statuses: readonly TournamentStatus[]): Promise<string[]> {
    const found = await this.tournamentModel
      .find({ leagueId, status: mongoose.trusted({ $in: [...statuses] }) }, { _id: 1 })
      .lean<{ _id: Types.ObjectId }[]>()
      .exec();
    return found.map(({ _id }) => _id.toHexString());
  }

  async findPage(
    leagueId: string,
    filter: TournamentListFilter,
    request: PageRequest,
  ): Promise<Page<TournamentRecord>> {
    const query = {
      leagueId,
      ...(filter.seasonId === undefined ? {} : { seasonId: filter.seasonId }),
      ...(filter.categoryId === undefined ? {} : { categoryId: filter.categoryId }),
      ...(filter.status === undefined ? {} : { status: filter.status }),
    };
    const [found, total] = await Promise.all([
      this.tournamentModel
        .find(query)
        .sort(DEFAULT_SORT)
        .collation(NAME_COLLATION)
        .skip(skipFor(request))
        .limit(request.limit)
        .lean<TournamentStored[]>()
        .exec(),
      this.tournamentModel.countDocuments(query).exec(),
    ]);
    return { items: found.map(toTournamentRecord), total };
  }

  /** Sets the given fields, runs the schema validators on them and returns the updated record. */
  async update(
    leagueId: string,
    id: string,
    patch: UpdateTournamentInput,
    session?: ClientSession,
  ): Promise<TournamentRecord | null> {
    try {
      return await this.updateOne(leagueId, id, { $set: { ...patch } }, session);
    } catch (error) {
      throw toDuplicateKeyError(error);
    }
  }

  /** Sets `status`; the service has already checked the transition. */
  async setStatus(
    leagueId: string,
    id: string,
    status: TournamentStatus,
    session?: ClientSession,
  ): Promise<TournamentRecord | null> {
    return this.updateOne(leagueId, id, { $set: { status } }, session);
  }

  /**
   * Applies settings changes in one update: `$set` of each new value, `$unset` of each removed one
   * (`to: null`) and `$push` of the changes to `changeHistory`. The schema validators run on the new
   * values, so a value out of `SETTINGS_LIMITS` is a Mongoose `ValidationError`.
   */
  async applySettingsChanges(
    leagueId: string,
    id: string,
    changes: readonly SettingsChangeRecord[],
    session?: ClientSession,
  ): Promise<TournamentRecord | null> {
    const set: Record<string, JsonValue> = {};
    const unset: Record<string, ''> = {};
    for (const change of changes) {
      if (change.to === null) unset[`settings.${change.field}`] = '';
      else set[`settings.${change.field}`] = change.to;
    }
    const history = changes.map((change) => ({ ...change, actorId: new Types.ObjectId(change.actorId) }));
    return this.updateOne(
      leagueId,
      id,
      {
        ...(Object.keys(set).length === 0 ? {} : { $set: set }),
        ...(Object.keys(unset).length === 0 ? {} : { $unset: unset }),
        $push: { changeHistory: { $each: history } },
      },
      session,
    );
  }

  /**
   * Only increases `revision` and returns the tournament, so the caller's transaction conflicts with any
   * other transaction that writes this tournament (a lock for the rest of the transaction). `updatedAt`
   * stays as it is: nothing visible changed.
   */
  async bumpRevision(leagueId: string, id: string, session?: ClientSession): Promise<TournamentRecord | null> {
    const updated = await this.tournamentModel
      .findOneAndUpdate(
        { _id: id, leagueId },
        { $inc: { revision: 1 } },
        { returnDocument: 'after', timestamps: false, session },
      )
      .lean<TournamentStored>()
      .exec();
    return updated === null ? null : toTournamentRecord(updated);
  }

  /** True when the tournament existed in the league and was deleted. */
  async delete(leagueId: string, id: string, session?: ClientSession): Promise<boolean> {
    const { deletedCount } = await this.tournamentModel.deleteOne({ _id: id, leagueId }, { session }).exec();
    return deletedCount === 1;
  }

  private async updateOne(
    leagueId: string,
    id: string,
    update: UpdateQuery<Tournament>,
    session?: ClientSession,
  ): Promise<TournamentRecord | null> {
    const updated = await this.tournamentModel
      .findOneAndUpdate({ _id: id, leagueId }, update, { returnDocument: 'after', runValidators: true, session })
      .lean<TournamentStored>()
      .exec();
    return updated === null ? null : toTournamentRecord(updated);
  }
}

/** Copies only the public fields, so no internal key (`_id`, `revision`...) leaves the repository. */
function toTournamentRecord(stored: TournamentStored): TournamentRecord {
  return {
    id: stored._id.toHexString(),
    leagueId: stored.leagueId.toHexString(),
    seasonId: stored.seasonId.toHexString(),
    categoryId: stored.categoryId.toHexString(),
    name: stored.name,
    slug: stored.slug,
    sport: stored.sport,
    status: stored.status,
    startsOn: stored.startsOn,
    endsOn: stored.endsOn,
    settings: toSettings(stored.settings),
    changeHistory: stored.changeHistory.flatMap(toSettingsChange),
    createdAt: stored.createdAt,
    updatedAt: stored.updatedAt,
  };
}

/** The settings field by field; an optional setting that is not stored stays absent. */
function toSettings(stored: TournamentSettings): TournamentSettings {
  const { rosterDeadline, gameTiebreak } = stored;
  return {
    minAppearances: stored.minAppearances,
    oneCategoryPerSeason: stored.oneCategoryPerSeason,
    rosterDeadline: { days: rosterDeadline.days, time: rosterDeadline.time },
    transfersPerPlayer: stored.transfersPerPlayer,
    forfeitRuns: stored.forfeitRuns,
    forfeitCredit: stored.forfeitCredit,
    ...(stored.rainMinInnings === undefined ? {} : { rainMinInnings: stored.rainMinInnings }),
    ...(stored.innings === undefined ? {} : { innings: stored.innings }),
    gameTiebreak: {
      method: gameTiebreak.method,
      ...(gameTiebreak.maxExtraInnings === undefined ? {} : { maxExtraInnings: gameTiebreak.maxExtraInnings }),
    },
    standingsTiebreakers: [...stored.standingsTiebreakers],
  };
}

/** A stored change as a record; one whose field is no longer a setting is left out (`[]`). */
function toSettingsChange(stored: SettingsChangeFields): SettingsChangeRecord[] {
  const field = SETTINGS_KEYS.find((key) => key === stored.field);
  if (field === undefined) return [];
  return [
    {
      at: stored.at,
      actorId: stored.actorId.toHexString(),
      field,
      from: toJsonValue(stored.from),
      to: toJsonValue(stored.to),
      reason: stored.reason,
    },
  ];
}

/** A stored Mixed value as JSON; anything that is not JSON (it never should be) becomes `null`. */
function toJsonValue(value: unknown): JsonValue {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (Array.isArray(value)) return value.map((item: unknown) => toJsonValue(item));
  if (typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]: [string, unknown]) => [key, toJsonValue(item)]));
  }
  return null;
}
