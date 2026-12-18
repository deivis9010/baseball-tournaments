import {
  GAME_TIEBREAK_METHODS,
  type GameTiebreakMethod,
  SETTINGS_CHANGE_REASON_MAX_LENGTH,
  SETTINGS_LIMITS,
} from '@baseball-tournaments/contracts/baseball';
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { SchemaTypes, type Types } from 'mongoose';
import { textLengthValidators } from '../../../common/database/text-length-validators';

/*
 * Subdocuments of a tournament: its settings and the history of their changes. They have no `_id` of
 * their own and keep the limits of the contracts (`SETTINGS_LIMITS`), so a value the DTOs would reject
 * never reaches the database either. The `!` on the properties only tells TypeScript that Mongoose
 * fills them.
 */

const isInteger = { validator: Number.isInteger, message: '{PATH} must be an integer' } as const;

/** `{ days, time }` of `TournamentSettings.rosterDeadline`. */
@Schema({ _id: false, versionKey: false })
export class RosterDeadlineFields {
  @Prop({
    type: Number,
    required: true,
    min: SETTINGS_LIMITS.rosterDeadlineDays.min,
    max: SETTINGS_LIMITS.rosterDeadlineDays.max,
    validate: isInteger,
  })
  days!: number;

  @Prop({ type: String, required: true, match: SETTINGS_LIMITS.rosterDeadlineTime })
  time!: string;
}

/** `{ method, maxExtraInnings? }` of `TournamentSettings.gameTiebreak`. */
@Schema({ _id: false, versionKey: false })
export class GameTiebreakFields {
  @Prop({ type: String, required: true, enum: Object.values(GAME_TIEBREAK_METHODS) })
  method!: GameTiebreakMethod;

  @Prop({
    type: Number,
    min: SETTINGS_LIMITS.maxExtraInnings.min,
    max: SETTINGS_LIMITS.maxExtraInnings.max,
    validate: isInteger,
  })
  maxExtraInnings?: number;
}

/** `TournamentSettings` as stored. Optional settings are absent until the league decides them. */
@Schema({ _id: false, versionKey: false })
export class TournamentSettingsFields {
  @Prop({
    type: Number,
    required: true,
    min: SETTINGS_LIMITS.minAppearances.min,
    max: SETTINGS_LIMITS.minAppearances.max,
    validate: isInteger,
  })
  minAppearances!: number;

  @Prop({ type: Boolean, required: true })
  oneCategoryPerSeason!: boolean;

  @Prop({ type: SchemaFactory.createForClass(RosterDeadlineFields), required: true })
  rosterDeadline!: RosterDeadlineFields;

  @Prop({
    type: Number,
    required: true,
    min: SETTINGS_LIMITS.transfersPerPlayer.min,
    max: SETTINGS_LIMITS.transfersPerPlayer.max,
    validate: isInteger,
  })
  transfersPerPlayer!: number;

  @Prop({
    type: Number,
    required: true,
    min: SETTINGS_LIMITS.forfeitRuns.min,
    max: SETTINGS_LIMITS.forfeitRuns.max,
    validate: isInteger,
  })
  forfeitRuns!: number;

  @Prop({ type: Boolean, required: true })
  forfeitCredit!: boolean;

  @Prop({
    type: Number,
    min: SETTINGS_LIMITS.rainMinInnings.min,
    max: SETTINGS_LIMITS.rainMinInnings.max,
    validate: isInteger,
  })
  rainMinInnings?: number;

  @Prop({ type: Number, min: SETTINGS_LIMITS.innings.min, max: SETTINGS_LIMITS.innings.max, validate: isInteger })
  innings?: number;

  @Prop({ type: SchemaFactory.createForClass(GameTiebreakFields), required: true })
  gameTiebreak!: GameTiebreakFields;

  @Prop({
    type: [
      { type: String, validate: textLengthValidators({ min: 1, max: SETTINGS_LIMITS.standingsTiebreakers.maxLength }) },
    ],
    validate: {
      validator: (items: readonly string[]): boolean => items.length <= SETTINGS_LIMITS.standingsTiebreakers.maxItems,
      message: 'too many standings tie-breakers',
    },
  })
  standingsTiebreakers!: string[];
}

export const TournamentSettingsSchema = SchemaFactory.createForClass(TournamentSettingsFields);

/**
 * One item of `changeHistory` (`SettingsChange` of the contracts): one change of one setting, with the
 * previous and the new value as they were (any JSON value, `null` when absent) and the reason.
 */
@Schema({ _id: false, versionKey: false })
export class SettingsChangeFields {
  @Prop({ type: Date, required: true })
  at!: Date;

  @Prop({ type: SchemaTypes.ObjectId, required: true })
  actorId!: Types.ObjectId;

  @Prop({ type: String, required: true })
  field!: string;

  /** Mixed: the value of any setting (Task 9 validates it against the setting). */
  @Prop({ type: SchemaTypes.Mixed, default: null })
  from!: unknown;

  @Prop({ type: SchemaTypes.Mixed, default: null })
  to!: unknown;

  @Prop({
    type: String,
    required: true,
    trim: true,
    validate: textLengthValidators({ min: 1, max: SETTINGS_CHANGE_REASON_MAX_LENGTH }),
  })
  reason!: string;
}

export const SettingsChangeSchema = SchemaFactory.createForClass(SettingsChangeFields);
