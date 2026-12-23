import type { TeamColors, TournamentStatus } from '@baseball-tournaments/contracts/baseball';

/*
 * Plain types shared by the layers of the `team-managers` module. A manager is a core membership of
 * the delegable role `manager` scoped to one team (`DelegatedMembershipRecord` of the core).
 */

/** Fields of an assignment request: the exact email of an existing, active account. */
export interface AssignTeamManagerInput {
  readonly email: string;
}

/** A tournament a managed team is registered in, while it is open (draft or active). */
export interface MyTeamTournamentView {
  readonly teamEntryId: string;
  readonly tournamentId: string;
  readonly name: string;
  readonly status: TournamentStatus;
  readonly joinedOn: string;
}

/** A team the account manages, with its open tournaments, what `MyTeamsService` returns. */
export interface MyTeamView {
  readonly id: string;
  readonly name: string;
  readonly slug: string;
  readonly colors: TeamColors;
  readonly active: boolean;
  readonly tournaments: readonly MyTeamTournamentView[];
}
