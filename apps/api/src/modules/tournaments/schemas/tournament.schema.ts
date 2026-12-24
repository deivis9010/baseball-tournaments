import {
  CALENDAR_DATE_PATTERN,
  DEFAULT_TOURNAMENT_SETTINGS,
  SLUG_PATTERN,
  type Sport,
  SPORTS,
  TOURNAMENT_LIMITS,
  TOURNAMENT_STATUSES,
  type TournamentSettings,
  type TournamentStatus,
} from '@baseball-tournaments/contracts/baseball';
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { type HydratedDocument, SchemaTypes, type Types } from 'mongoose';
import { textLengthValidators } from '../../../common/database/text-length-validators';
import { NAME_COLLATION } from '../../league/name-collation';
import {
  type SettingsChangeFields,
  SettingsChangeSchema,
  TournamentSettingsSchema,
} from './tournament-settings.schema';

export const TOURNAMENT_COLLECTION = 'tournaments';

/** A deep copy of the default settings, so no document shares (or mutates) the contracts' constant. */
function defaultSettings(): TournamentSettings {
  const { rosterDeadline, gameTiebreak, standingsTiebreakers, ...scalars } = DEFAULT_TOURNAMENT_SETTINGS;
  return {
    ...scalars,
    rosterDeadline: { ...rosterDeadline },
    gameTiebreak: { ...gameTiebreak },
    standingsTiebreakers: [...standingsTiebreakers],
  };
}

/**
 * A tournament: one category of a league in one season (`docs/domain/data-model.md`). `leagueId` is
 * the organization of the route, and every query filters by it. `seasonId` and `categoryId` point to
 * documents of the same league; the service checks them in the transaction that writes the tournament.
 *
 * `startsOn` and `endsOn` are calendar dates `YYYY-MM-DD` stored as strings: they are dates of the
 * league's calendar, not instants, and zero-padded strings sort as dates.
 *
 * `settings` starts as `DEFAULT_TOURNAMENT_SETTINGS` and `changeHistory` empty; neither is written by
 * the CRUD endpoints (they belong to the settings endpoint).
 *
 * `revision` is an internal counter, never in a DTO or a response. Registering a team increases it
 * (`$inc`) in its transaction, and a status change, a settings change or a delete writes the same
 * document, so the two transactions conflict instead of both committing (write skew guard).
 *
 * `createdAt`/`updatedAt` are set by `timestamps`; `versionKey` is off, so no `__v` is stored. The `!`
 * on the properties only tells TypeScript that Mongoose fills them.
 */
@Schema({ collection: TOURNAMENT_COLLECTION, timestamps: true, versionKey: false })
export class Tournament {
  @Prop({ type: SchemaTypes.ObjectId, required: true })
  leagueId!: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, required: true })
  seasonId!: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, required: true })
  categoryId!: Types.ObjectId;

  @Prop({
    type: String,
    required: true,
    trim: true,
    validate: textLengthValidators({ min: TOURNAMENT_LIMITS.name.minLength, max: TOURNAMENT_LIMITS.name.maxLength }),
  })
  name!: string;

  @Prop({ type: String, required: true, match: SLUG_PATTERN })
  slug!: string;

  @Prop({ type: String, required: true, enum: Object.values(SPORTS), default: SPORTS.BASEBALL })
  sport!: Sport;

  @Prop({
    type: String,
    required: true,
    enum: Object.values(TOURNAMENT_STATUSES),
    default: TOURNAMENT_STATUSES.DRAFT,
  })
  status!: TournamentStatus;

  @Prop({ type: String, required: true, match: CALENDAR_DATE_PATTERN })
  startsOn!: string;

  @Prop({ type: String, required: true, match: CALENDAR_DATE_PATTERN })
  endsOn!: string;

  @Prop({ type: TournamentSettingsSchema, required: true, default: defaultSettings })
  settings!: TournamentSettings;

  @Prop({ type: [SettingsChangeSchema], default: [] })
  changeHistory!: SettingsChangeFields[];

  @Prop({ type: Number, required: true, default: 0, min: 0 })
  revision!: number;
}

export type TournamentDocument = HydratedDocument<Tournament>;

/** A `tournaments` document as stored (what `lean()` and `toObject()` return). */
export interface TournamentStored extends Tournament {
  readonly _id: Types.ObjectId;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export const TournamentSchema = SchemaFactory.createForClass(Tournament);

/** One slug per league (binary: `SLUG_PATTERN` is lowercase only). */
TournamentSchema.index({ leagueId: 1, slug: 1 }, { unique: true });
/**
 * One name per season ignoring case (`NAME_COLLATION`: "Torneo Aluminio" = "TORNEO ALUMINIO",
 * accents still count); another season may reuse it. Its `{ leagueId, seasonId }` prefix also serves
 * the season usage check and the list filtered by season (the collation only affects strings, not the
 * ObjectId prefix), so there is no separate `{ leagueId, seasonId }` index.
 */
TournamentSchema.index({ leagueId: 1, seasonId: 1, name: 1 }, { unique: true, collation: NAME_COLLATION });
/** The category usage check (delete of a category) and the list filtered by category. */
TournamentSchema.index({ leagueId: 1, categoryId: 1 });
