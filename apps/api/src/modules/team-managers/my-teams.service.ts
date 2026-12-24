import { TOURNAMENT_STATUSES, type TournamentStatus } from '@baseball-tournaments/contracts/baseball';
import type { PaginatedResponse } from '@baseball-tournaments/contracts/core';
import { Injectable } from '@nestjs/common';
import { type PageRequest, skipFor } from '../../common/database/page';
import type { AuthenticatedUser } from '../../core/auth/authenticated-user';
import { TeamAccessService } from '../league/team-access.service';
import { TeamEntriesService } from '../team-entries/team-entries.service';
import type { TeamRecord } from '../teams/teams.types';
import { TeamsService } from '../teams/teams.service';
import type { TournamentRecord } from '../tournaments/tournaments.types';
import { TournamentsService } from '../tournaments/tournaments.service';
import type { MyTeamTournamentView, MyTeamView } from './team-managers.types';

/** Tournament statuses a managed team shows: the ones that still accept work on a roster. */
const OPEN_STATUSES: readonly TournamentStatus[] = [TOURNAMENT_STATUSES.DRAFT, TOURNAMENT_STATUSES.ACTIVE];

/** Case ignored, accents kept: the same order as `NAME_COLLATION` (Spanish, strength 2). */
const BY_NAME = new Intl.Collator('es', { sensitivity: 'accent' });

/**
 * "My teams": the teams the signed-in account manages in a league, from its own `manager` memberships
 * (`TeamAccessService.managedTeamIds`, loaded by the session guard on this request, so an assignment
 * shows on the next request). A board member or super admin without a manager membership gets an empty
 * list: they see every team in the teams list; this answers "which teams are mine".
 *
 * Teams are read filtered by the league (a scope id of another league or a missing team is left out),
 * sorted by name and paged in memory: an account manages a handful of teams. For the teams of the page
 * it reads their entries and those tournaments in two more queries, and keeps only open tournaments
 * (draft or active), sorted by name.
 */
@Injectable()
export class MyTeamsService {
  constructor(
    private readonly access: TeamAccessService,
    private readonly teams: TeamsService,
    private readonly entries: TeamEntriesService,
    private readonly tournaments: TournamentsService,
  ) {}

  async findPage(
    user: AuthenticatedUser,
    leagueId: string,
    request: PageRequest,
  ): Promise<PaginatedResponse<MyTeamView>> {
    const ids = this.access.managedTeamIds(user, leagueId);
    const teams = (await this.teams.findByIds(leagueId, ids)).sort((a, b) => BY_NAME.compare(a.name, b.name));
    const start = skipFor(request);
    const pageTeams = teams.slice(start, start + request.limit);
    const entries = await this.entries.findByTeams(
      leagueId,
      pageTeams.map(({ id }) => id),
    );
    const tournaments = await this.tournaments.findByIds(leagueId, [
      ...new Set(entries.map(({ tournamentId }) => tournamentId)),
    ]);
    const openById = new Map(
      tournaments
        .filter(({ status }) => OPEN_STATUSES.includes(status))
        .map((tournament) => [tournament.id, tournament]),
    );
    const items = pageTeams.map((team) =>
      viewOf(
        team,
        entries
          .filter(({ teamId }) => teamId === team.id)
          .flatMap((entry): MyTeamTournamentView[] => {
            const tournament: TournamentRecord | undefined = openById.get(entry.tournamentId);
            return tournament === undefined
              ? []
              : [
                  {
                    teamEntryId: entry.id,
                    tournamentId: tournament.id,
                    name: tournament.name,
                    status: tournament.status,
                    joinedOn: entry.joinedOn,
                  },
                ];
          })
          .sort((a, b) => BY_NAME.compare(a.name, b.name)),
      ),
    );
    return { items, total: teams.length, page: request.page, limit: request.limit };
  }
}

function viewOf(team: TeamRecord, tournaments: readonly MyTeamTournamentView[]): MyTeamView {
  return { id: team.id, name: team.name, slug: team.slug, colors: team.colors, active: team.active, tournaments };
}
