import type {
  JsonValue,
  Sport,
  TournamentSettings,
  TournamentSettingsChanges,
  TournamentStatus,
} from '@baseball-tournaments/contracts/baseball';

/*
 * Plain types shared by the layers of the `tournaments` module. They live apart from the repository so
 * the DTO mappers and the service depend on these shapes, not on the class that queries Mongo.
 */

/** One settings change as the app sees it (`SettingsChange` of the contracts with `at` as a `Date`). */
export interface SettingsChangeRecord {
  readonly at: Date;
  readonly actorId: string;
  readonly field: keyof TournamentSettings;
  readonly from: JsonValue;
  readonly to: JsonValue;
  readonly reason: string;
}

/** A tournament as the rest of the app sees it: a plain object, ids as strings, no Mongoose types. */
export interface TournamentRecord {
  readonly id: string;
  /** The league (organization) the tournament belongs to; set on creation, never changed. */
  readonly leagueId: string;
  /** Set on creation, never changed. */
  readonly seasonId: string;
  readonly categoryId: string;
  readonly name: string;
  readonly slug: string;
  readonly sport: Sport;
  readonly status: TournamentStatus;
  /** Calendar date `YYYY-MM-DD`. */
  readonly startsOn: string;
  /** Calendar date `YYYY-MM-DD`, never before `startsOn`. */
  readonly endsOn: string;
  readonly settings: TournamentSettings;
  /** Oldest first. */
  readonly changeHistory: readonly SettingsChangeRecord[];
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

/** Fields of a new tournament; it always starts a `draft` of baseball with the default settings. */
export interface CreateTournamentInput {
  readonly seasonId: string;
  readonly categoryId: string;
  readonly name: string;
  readonly slug: string;
  readonly startsOn: string;
  readonly endsOn: string;
}

/** What the repository stores for a new tournament: the input plus the league from the route. */
export interface CreateTournamentData extends CreateTournamentInput {
  readonly leagueId: string;
}

/** Changes of an update: an absent key keeps the value. The season never changes. */
export interface UpdateTournamentInput {
  readonly name?: string;
  readonly slug?: string;
  readonly categoryId?: string;
  readonly startsOn?: string;
  readonly endsOn?: string;
}

/** Filter of the list: each absent key lists every value. */
export interface TournamentListFilter {
  readonly seasonId?: string;
  readonly categoryId?: string;
  readonly status?: TournamentStatus;
}

/** A settings change request: the settings to change, each one whole, and why (free text). */
export interface ChangeSettingsInput {
  readonly changes: TournamentSettingsChanges;
  readonly reason: string;
}
