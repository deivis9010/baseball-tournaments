import {
  CALENDAR_DATE_PATTERN,
  PLAYER_POSITIONS,
  type PlayerPosition,
  ROSTER_ENTRY_STATUSES,
  ROSTER_LIMITS,
  ROSTER_REASON_LIMITS,
  type RosterEntryStatus,
} from '@baseball-tournaments/contracts/baseball';
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { type HydratedDocument, SchemaTypes, type Types } from 'mongoose';
import { FIRST_ROSTER_ENTRY_REVISION } from '../rosters.types';

export const ROSTER_ENTRY_COLLECTION = 'rosterEntries';

const isInteger = { validator: Number.isInteger, message: '{PATH} must be an integer' } as const;

/**
 * A player on a team's roster for one tournament (`docs/domain/data-model.md`). `leagueId` is the
 * organization of the route, and every query filters by it. `seasonId`, `tournamentId` and `teamId` are
 * copied from the tournament and the team entry when the entry is written and never change, so the
 * roster rules (one category per season, transfers) and the manager's scope are read from this
 * collection alone.
 *
 * `active` is `true` for `proposed` and `approved`, `false` otherwise; it drives the unique "one team per
 * tournament" index. `proposedAt`/`proposedBy` record the proposal (the date that counts for the
 * deadline); `resolvedAt` and `resolvedBy` come with the board's decision, `reason` with a rejection or a
 * release (the text the board or the manager writes for the team; an entry has at most one, since both
 * statuses are final) and `curpExceptionReason` with an approval of a player without a CURP (board only).
 * `from` is the league date (`YYYY-MM-DD`, `America/Merida`) of the approval and `to` the one of the
 * release, stored as strings like the tournament dates; `releasedAt`/`releasedBy` record the release.
 * Entries approved before `from` existed have none (no backfill). `revision` grows with every status
 * change; a change sends the one it read.
 *
 * `createdAt`/`updatedAt` are set by `timestamps`; `versionKey` is off, so no `__v` is stored. The `!`
 * on the properties only tells TypeScript that Mongoose fills them.
 */
@Schema({ collection: ROSTER_ENTRY_COLLECTION, timestamps: true, versionKey: false })
export class RosterEntry {
  @Prop({ type: SchemaTypes.ObjectId, required: true })
  leagueId!: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, required: true })
  seasonId!: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, required: true })
  tournamentId!: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, required: true })
  teamEntryId!: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, required: true })
  teamId!: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, required: true })
  playerId!: Types.ObjectId;

  @Prop({
    type: Number,
    required: true,
    min: ROSTER_LIMITS.number.min,
    max: ROSTER_LIMITS.number.max,
    validate: isInteger,
  })
  number!: number;

  @Prop({
    type: [{ type: String, enum: Object.values(PLAYER_POSITIONS) }],
    validate: {
      validator: (items: readonly string[]): boolean =>
        items.length <= ROSTER_LIMITS.positions.maxItems && new Set(items).size === items.length,
      message: 'positions must be distinct',
    },
  })
  positions!: PlayerPosition[];

  @Prop({ type: String, required: true, enum: Object.values(ROSTER_ENTRY_STATUSES) })
  status!: RosterEntryStatus;

  @Prop({ type: Boolean, required: true })
  active!: boolean;

  /**
   * `true` when the player was a new one of the proposal whose CURP was already registered in the league,
   * so the entry points to that player. Until the board approves the entry, only the board sees who it is
   * (the CURP is not a way to learn a player's name).
   */
  @Prop({ type: Boolean, required: true, default: false })
  linkedByCurp!: boolean;

  @Prop({ type: Date, required: true })
  proposedAt!: Date;

  @Prop({ type: SchemaTypes.ObjectId, required: true })
  proposedBy!: Types.ObjectId;

  @Prop({ type: Date })
  resolvedAt?: Date;

  @Prop({ type: SchemaTypes.ObjectId })
  resolvedBy?: Types.ObjectId;

  @Prop({ type: String, maxlength: ROSTER_REASON_LIMITS.maxLength })
  reason?: string;

  @Prop({ type: String, maxlength: ROSTER_REASON_LIMITS.maxLength })
  curpExceptionReason?: string;

  @Prop({ type: String, match: CALENDAR_DATE_PATTERN })
  from?: string;

  @Prop({ type: String, match: CALENDAR_DATE_PATTERN })
  to?: string;

  @Prop({ type: Date })
  releasedAt?: Date;

  @Prop({ type: SchemaTypes.ObjectId })
  releasedBy?: Types.ObjectId;

  @Prop({ type: Number, required: true, default: FIRST_ROSTER_ENTRY_REVISION })
  revision!: number;
}

export type RosterEntryDocument = HydratedDocument<RosterEntry>;

/** A `rosterEntries` document as stored (what `lean()` and `toObject()` return). */
export interface RosterEntryStored extends RosterEntry {
  readonly _id: Types.ObjectId;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export const RosterEntrySchema = SchemaFactory.createForClass(RosterEntry);

/**
 * One active team per player and tournament: two active entries of the same player in a tournament
 * cannot both be stored, also between concurrent requests. Inactive entries (rejected, released) keep
 * the history and never clash. `leagueId` leads the key like every index of the domain.
 */
RosterEntrySchema.index(
  { leagueId: 1, tournamentId: 1, playerId: 1 },
  { unique: true, partialFilterExpression: { active: true } },
);

/**
 * One approved player per number in a team entry, also between concurrent approvals. A proposal already
 * checks the number among the team's active entries (`ROSTER_NUMBER_TAKEN`) in its transaction; this
 * index is the barrier of the approved ones.
 */
RosterEntrySchema.index(
  { leagueId: 1, teamEntryId: 1, number: 1 },
  { unique: true, partialFilterExpression: { status: ROSTER_ENTRY_STATUSES.APPROVED } },
);

/**
 * The roster of a team entry in its order (number, then `_id`), and the "number in use" check of the
 * active entries. Not unique: a released player's number may come back.
 */
RosterEntrySchema.index({ leagueId: 1, teamEntryId: 1, number: 1, _id: 1 });

/**
 * Every entry of a player in the league (a handful), whatever the status: the transfer count of a
 * tournament, the one category per season rule and the manager's scope over a player.
 */
RosterEntrySchema.index({ leagueId: 1, playerId: 1, tournamentId: 1 });
