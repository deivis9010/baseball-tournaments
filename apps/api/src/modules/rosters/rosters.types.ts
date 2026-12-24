import type { PlayerPosition, RosterEntryStatus, RosterPlayerSource } from '@baseball-tournaments/contracts/baseball';

/*
 * Plain types shared by the layers of the `rosters` module. They live apart from the repository so the
 * DTO mappers and the service depend on these shapes, not on the class that queries Mongo.
 */

/** `revision` of a new roster entry. */
export const FIRST_ROSTER_ENTRY_REVISION = 1;

/** A roster entry as the rest of the app sees it: a plain object, ids as strings, no Mongoose types. */
export interface RosterEntryRecord {
  readonly id: string;
  readonly leagueId: string;
  readonly seasonId: string;
  readonly tournamentId: string;
  readonly teamEntryId: string;
  readonly teamId: string;
  readonly playerId: string;
  readonly number: number;
  readonly positions: readonly PlayerPosition[];
  readonly status: RosterEntryStatus;
  readonly active: boolean;
  /** The player is the league's player who already had the CURP typed for a new one. */
  readonly linkedByCurp: boolean;
  readonly proposedAt: Date;
  readonly proposedBy: string;
  /** The board's decision: when and who; absent while `proposed`. */
  readonly resolvedAt?: Date;
  readonly resolvedBy?: string;
  /** Why it was rejected or released (for the team); the status tells which. */
  readonly reason?: string;
  /** Why it was approved without a CURP (board only). */
  readonly curpExceptionReason?: string;
  /** League date (`YYYY-MM-DD`) of the approval; absent before it, and on entries approved before it existed. */
  readonly from?: string;
  /** League date (`YYYY-MM-DD`) of the release. */
  readonly to?: string;
  /** The release: when and who; absent unless `released`. */
  readonly releasedAt?: Date;
  readonly releasedBy?: string;
  readonly revision: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

/** What a decision writes on a `proposed` entry; the repository sets `status`, `active` and the revision. */
export type RosterDecisionData =
  | {
      readonly status: 'approved';
      readonly resolvedAt: Date;
      readonly resolvedBy: string;
      readonly from: string;
      readonly curpExceptionReason?: string;
    }
  | { readonly status: 'rejected'; readonly resolvedAt: Date; readonly resolvedBy: string; readonly reason: string };

/** What a release writes on an `approved` entry; the repository sets `active` and the revision. */
export interface RosterReleaseData {
  readonly status: 'released';
  readonly releasedAt: Date;
  readonly releasedBy: string;
  readonly to: string;
  readonly reason: string;
}

/** Any status change the repository writes. */
export type RosterStatusChangeData = RosterDecisionData | RosterReleaseData;

/** A decision as the service receives it (texts already trimmed by the DTO). */
export type DecideRosterEntryInput =
  | { readonly status: 'approved'; readonly revision: number; readonly curpExceptionReason?: string }
  | { readonly status: 'rejected'; readonly revision: number; readonly reason: string };

/** A release as the service receives it (the reason already trimmed by the DTO). */
export interface ReleaseRosterEntryInput {
  readonly status: 'released';
  readonly revision: number;
  readonly reason: string;
}

/** Any status change of `PATCH .../roster-entries/:id/status`. */
export type ChangeRosterEntryStatusInput = DecideRosterEntryInput | ReleaseRosterEntryInput;

/** What the repository stores for a proposal; ids are the stored (lowercase) ones. */
export interface CreateRosterEntryData {
  readonly leagueId: string;
  readonly seasonId: string;
  readonly tournamentId: string;
  readonly teamEntryId: string;
  readonly teamId: string;
  readonly playerId: string;
  readonly number: number;
  readonly positions: readonly PlayerPosition[];
  readonly linkedByCurp: boolean;
  readonly proposedAt: Date;
  readonly proposedBy: string;
}

/** A new player of a proposal, as validated by the DTO (the CURP still as typed). */
export interface NewRosterPlayerInput {
  readonly firstName: string;
  readonly lastName: string;
  /** Absent: the player is created without a CURP. */
  readonly curp?: {
    readonly value: string;
    readonly noticeVersion: string;
    readonly noticeAccepted: boolean;
  };
}

/** Who the proposal is for: a player of the league, or a new one. */
export type RosterPlayerInput =
  | { readonly kind: 'existing'; readonly playerId: string }
  | { readonly kind: 'new'; readonly player: NewRosterPlayerInput };

/** A proposal as the service receives it. `number` is checked by the service (`ROSTER_NUMBER_INVALID`). */
export interface ProposeRosterEntryInput {
  readonly player: RosterPlayerInput;
  readonly number: number;
  readonly positions: readonly PlayerPosition[];
}

/** The player as an entry shows it: names and whether a CURP is registered, never the CURP. */
export interface RosterEntryPlayerView {
  readonly id: string;
  readonly firstName: string;
  readonly lastName: string;
  readonly hasCurp: boolean;
}

/**
 * An entry with its player, what the service returns to the controller. `playerId` and `player` are
 * `null` when the caller may not know who the player is (an entry linked by CURP, before approval, for
 * anyone but the board).
 */
export interface RosterEntryView extends Omit<RosterEntryRecord, 'playerId' | 'curpExceptionReason'> {
  readonly playerId: string | null;
  readonly player: RosterEntryPlayerView | null;
  /** Only for the board; absent for everyone else. */
  readonly curpExceptionReason?: string;
}

/** An entry of a player's history with the names of its tournament and team. */
export interface PlayerRosterHistoryView extends RosterEntryView {
  readonly tournament: { readonly id: string; readonly name: string };
  readonly team: { readonly id: string; readonly name: string };
}

/** A new entry with where its player came from. */
export interface ProposedRosterEntryView extends RosterEntryView {
  readonly playerSource: RosterPlayerSource;
}
