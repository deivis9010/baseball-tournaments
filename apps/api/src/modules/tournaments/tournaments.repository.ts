import type { JsonValue, TournamentSettings, TournamentStatus } from '@baseball-tournaments/contracts/baseball';
import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { ClientSession, Model, UpdateQuery } from 'mongoose';
import { toDuplicateKeyError } from '../../common/database/duplicate-key-error';
import { type Page, type PageRequest, skipFor } from '../../common/database/page';
import { NAME_COLLATION } from '../league/name-collation';
import type { SettingsChangeFields } from './schemas/tournament-settings.schema';
import { Tournament, type TournamentStored } from './schemas/tournament.schema';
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

/** Every key of `TournamentSettings`, to narrow the `field` of a stored settings change. */
const SETTINGS_KEYS = [
  'minAppearances',
  'oneCategoryPerSeason',
  'rosterDeadline',
  'transfersPerPlayer',
  'forfeitRuns',
  'forfeitCredit',
  'rainMinInnings',
  'innings',
  'gameTiebreak',
  'standingsTiebreakers',
] as const satisfies readonly (keyof TournamentSettings)[];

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

/** Copies only the public fields, so no internal key (`_id`...) leaves the repository. */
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
