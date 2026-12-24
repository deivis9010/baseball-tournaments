import {
  CALENDAR_DATE_PATTERN,
  TEAM_ENTRY_STATUSES,
  type TeamEntryStatus,
} from '@baseball-tournaments/contracts/baseball';
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { type HydratedDocument, SchemaTypes, type Types } from 'mongoose';

export const TEAM_ENTRY_COLLECTION = 'teamEntries';

/**
 * A team registered in a tournament (`docs/domain/data-model.md`). `leagueId` is the organization of
 * the route, and every query filters by it; `tournamentId` and `teamId` point to documents of the same
 * league, which the service checks in the transaction that writes the entry.
 *
 * `joinedOn` is the calendar date `YYYY-MM-DD` of the registration in the league's time zone, stored as
 * a string like the tournament dates. `status` starts `active`; its enum is `TEAM_ENTRY_STATUSES`, which
 * grows with `disqualified` when withdrawals exist (with `withdrawnOn`), so no stored value changes.
 *
 * `createdAt`/`updatedAt` are set by `timestamps`; `versionKey` is off, so no `__v` is stored. The `!`
 * on the properties only tells TypeScript that Mongoose fills them.
 */
@Schema({ collection: TEAM_ENTRY_COLLECTION, timestamps: true, versionKey: false })
export class TeamEntry {
  @Prop({ type: SchemaTypes.ObjectId, required: true })
  leagueId!: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, required: true })
  tournamentId!: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, required: true })
  teamId!: Types.ObjectId;

  @Prop({ type: String, required: true, match: CALENDAR_DATE_PATTERN })
  joinedOn!: string;

  @Prop({
    type: String,
    required: true,
    enum: Object.values(TEAM_ENTRY_STATUSES),
    default: TEAM_ENTRY_STATUSES.ACTIVE,
  })
  status!: TeamEntryStatus;
}

export type TeamEntryDocument = HydratedDocument<TeamEntry>;

/** A `teamEntries` document as stored (what `lean()` and `toObject()` return). */
export interface TeamEntryStored extends TeamEntry {
  readonly _id: Types.ObjectId;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export const TeamEntrySchema = SchemaFactory.createForClass(TeamEntry);

/**
 * A team is registered once per tournament. `leagueId` leads the key, like every index of the domain,
 * so the tenant filter of every query uses it; the `{ leagueId, tournamentId }` prefix also serves the
 * list of a tournament's entries.
 */
TeamEntrySchema.index({ leagueId: 1, tournamentId: 1, teamId: 1 }, { unique: true });
