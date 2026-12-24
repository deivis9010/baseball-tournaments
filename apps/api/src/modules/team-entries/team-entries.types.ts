import type { TeamColors, TeamEntryStatus } from '@baseball-tournaments/contracts/baseball';

/*
 * Plain types shared by the layers of the `team-entries` module. They live apart from the repository so
 * the DTO mappers and the service depend on these shapes, not on the class that queries Mongo.
 */

/** A team registered in a tournament, as stored: a plain object, ids as strings, no Mongoose types. */
export interface TeamEntryRecord {
  readonly id: string;
  /** The league (organization) of the tournament and the team; set on creation, never changed. */
  readonly leagueId: string;
  readonly tournamentId: string;
  readonly teamId: string;
  /** Calendar date `YYYY-MM-DD` of the registration in the league's time zone. */
  readonly joinedOn: string;
  readonly status: TeamEntryStatus;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

/** What the repository stores for a new entry; ids are the stored (lowercase) ones. */
export interface CreateTeamEntryData {
  readonly leagueId: string;
  readonly tournamentId: string;
  readonly teamId: string;
  readonly joinedOn: string;
}

/** Fields of a registration request. */
export interface CreateTeamEntryInput {
  readonly teamId: string;
}

/** The registered team as an entry shows it. */
export interface TeamEntryTeamView {
  readonly id: string;
  readonly name: string;
  readonly slug: string;
  readonly colors: TeamColors;
}

/** An entry with its team, what the service returns to the controller. */
export interface TeamEntryView extends TeamEntryRecord {
  readonly team: TeamEntryTeamView;
}
