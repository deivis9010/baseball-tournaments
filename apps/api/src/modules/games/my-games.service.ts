import {
  LEAGUE_ROLES,
  MY_GAME_STATUSES,
  type GameStatus,
  type MyGameStatus,
} from '@baseball-tournaments/contracts/baseball';
import type { PaginatedResponse } from '@baseball-tournaments/contracts/core';
import { Injectable } from '@nestjs/common';
import type { PageRequest } from '../../common/database/page';
import { OrganizationsService } from '../../core/organizations/organizations.service';
import { TeamEntriesService } from '../team-entries/team-entries.service';
import type { TeamEntryView } from '../team-entries/team-entries.types';
import { TournamentsService } from '../tournaments/tournaments.service';
import { VenuesService } from '../venues/venues.service';
import { GamesRepository } from './games.repository';
import type { GameRecord, MyGameView, MyGamesFilter } from './games.types';

/**
 * "My games": the games of the league whose `scorerId` is the caller, in every open tournament (`draft`
 * or `active`: a finished or cancelled one takes no capture, so its games are hidden), in start order,
 * so the scorer finds what to capture. The route lets in a `scorer` membership (and a super
 * admin); the service checks again, inside its own read, that the caller still holds an active `scorer`
 * membership of the league (`hasActiveMembership`): otherwise the page is empty, not an error. The
 * session guard reads the memberships on every request, so this only guards against a stale or a
 * super admin caller (defense in depth); a scorer of another league never reaches it (403).
 *
 * A game keeps its scorer after the role is removed (`docs/domain/rules.md`, scorer assignment), so
 * without this check a former scorer that is a super admin would still list it.
 *
 * Each item carries only the tournament's name, the teams and the venue: no umpires, history or
 * scorer (no account of anyone else). For a page: the membership, the ids of the open tournaments, the
 * games (and their count), then together their tournaments, their entries with teams (one read per
 * tournament of the page) and venues.
 */
@Injectable()
export class MyGamesService {
  constructor(
    private readonly repository: GamesRepository,
    private readonly organizations: OrganizationsService,
    private readonly tournaments: TournamentsService,
    private readonly entries: TeamEntriesService,
    private readonly venues: VenuesService,
  ) {}

  async findPage(
    leagueId: string,
    userId: string,
    filter: MyGamesFilter,
    request: PageRequest,
  ): Promise<PaginatedResponse<MyGameView>> {
    const empty = { items: [], total: 0, page: request.page, limit: request.limit };
    if (!(await this.organizations.hasActiveMembership(leagueId, userId, LEAGUE_ROLES.SCORER))) return empty;
    // A finished or cancelled tournament takes no capture (409 TOURNAMENT_CLOSED), so its games are hidden.
    const openTournamentIds = await this.tournaments.findOpenIds(leagueId);
    if (openTournamentIds.length === 0) return empty;
    const { items, total } = await this.repository.findPageOfScorer(
      leagueId,
      userId,
      openTournamentIds,
      filter,
      request,
    );
    return { items: await this.withReferences(leagueId, items), total, page: request.page, limit: request.limit };
  }

  private async withReferences(leagueId: string, games: readonly GameRecord[]): Promise<MyGameView[]> {
    if (games.length === 0) return [];
    const tournamentIds = [...new Set(games.map(({ tournamentId }) => tournamentId))];
    const [tournaments, sides, venues] = await Promise.all([
      this.tournaments.findByIds(leagueId, tournamentIds),
      Promise.all(
        tournamentIds.map((tournamentId) =>
          this.entries.findViews(
            leagueId,
            tournamentId,
            games
              .filter((game) => game.tournamentId === tournamentId)
              .flatMap(({ homeEntryId, awayEntryId }) => [homeEntryId, awayEntryId]),
          ),
        ),
      ),
      this.venues.findByIds(leagueId, [...new Set(games.map(({ venueId }) => venueId))]),
    ]);
    const tournamentById = new Map(tournaments.map((tournament) => [tournament.id, tournament]));
    const sideById = new Map(sides.flat().map((side) => [side.id, side]));
    const venueById = new Map(venues.map((venue) => [venue.id, venue]));
    return games.map((game) => {
      const tournament = tournamentById.get(game.tournamentId);
      const venue = venueById.get(game.venueId);
      // Tournaments, entries and venues are never deleted while a game points to them: a missing one is
      // a broken invariant (500), not a client error.
      if (tournament === undefined) throw new Error('A game points to a missing tournament');
      if (venue === undefined) throw new Error('A game points to a missing venue');
      return {
        id: game.id,
        tournament: { id: tournament.id, name: tournament.name },
        status: myGameStatusOf(game.status),
        revision: game.revision,
        startsAt: game.startsAt,
        venue: { id: venue.id, name: venue.name },
        home: sideOf(sideById.get(game.homeEntryId)),
        away: sideOf(sideById.get(game.awayEntryId)),
      };
    });
  }
}

function sideOf(entry: TeamEntryView | undefined): MyGameView['home'] {
  if (entry === undefined) throw new Error('A game points to a missing team entry');
  return { entryId: entry.id, team: entry.team };
}

/** The status of a listed game; the query only asks for `MY_GAME_STATUSES`, so another one is a bug. */
function myGameStatusOf(status: GameStatus): MyGameStatus {
  const found = MY_GAME_STATUSES.find((value) => value === status);
  if (found === undefined) throw new Error('My games listed a game with another status');
  return found;
}
