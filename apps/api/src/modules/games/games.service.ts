import { leagueDateTimeToInstant } from '@baseball-tournaments/contracts/baseball';
import { ERROR_CODES, type PaginatedResponse } from '@baseball-tournaments/contracts/core';
import { HttpStatus, Injectable } from '@nestjs/common';
import type { PageRequest } from '../../common/database/page';
import { AppError } from '../../common/errors/app-error';
import { type AuditContext, auditContextFields } from '../../core/audit-log/audit-actor';
import { AuditLogService } from '../../core/audit-log/audit-log.service';
import { TransactionRunner } from '../../core/database/transaction-runner';
import { BASEBALL_AUDIT_ACTIONS } from '../league/baseball-audit-actions';
import { BASEBALL_ERRORS } from '../league/baseball-errors';
import { LeagueContextService } from '../league/league-context.service';
import { TeamEntriesService } from '../team-entries/team-entries.service';
import type { TeamEntryView } from '../team-entries/team-entries.types';
import { TournamentsService } from '../tournaments/tournaments.service';
import type { VenueRecord } from '../venues/venues.types';
import { VenuesService } from '../venues/venues.service';
import { findGameRuleViolation, type GameRuleViolation } from './game-rules';
import { GamesRepository } from './games.repository';
import type { CreateGameInput, GameListFilter, GameRecord, GameView } from './games.types';

/** `entityType` of the audit log entries this service writes. */
export const GAME_ENTITY_TYPE = 'game';

/** Fields a new game stores, in the order `changedFields` lists them. */
const CREATED_FIELDS = ['tournamentId', 'homeEntryId', 'awayEntryId', 'venueId', 'startsAt', 'status'] as const;

/**
 * Business rules of the games of a tournament. It takes plain inputs, string ids and the caller's
 * `AuditContext`, returns games with their teams and venue and throws `AppError` with a code.
 *
 * Every method takes the league of the route (`leagueId`, the organization) and the tournament first and
 * passes both to every query, so a tournament, entry, venue or game of another league is the same 404
 * as a missing one. Reads check the tournament first, so an unknown tournament answers
 * TOURNAMENT_NOT_FOUND and not an empty list.
 *
 * Scheduling, in this order (each step stops at its error):
 *
 * 1. The league date and time give an instant (`leagueDateTimeToInstant`); a date that does not exist →
 *    400 VALIDATION_FAILED on `startDate`. Pure input, so before the transaction, like the DTO.
 * 2. In one transaction: the league exists (404 ORGANIZATION_NOT_FOUND), then `lockOpenTournament`
 *    (404 TOURNAMENT_NOT_FOUND, 409 TOURNAMENT_CLOSED). The lock increases the tournament's `revision`,
 *    so every game write of the tournament is serialized with the others and with a status change.
 * 3. The pure rules of `game-rules.ts`, which need only the input and the tournament: 400
 *    GAME_TEAMS_SAME, then 400 GAME_DATE_OUTSIDE_TOURNAMENT.
 * 4. Both entries in this tournament (404 TEAM_ENTRY_NOT_FOUND). The team's `active` flag is not checked:
 *    it applies when the team joins, so a team deactivated later still plays its games.
 * 5. `lockActiveVenue` (404 VENUE_NOT_FOUND, 409 VENUE_INACTIVE), the last read, so the venue stays
 *    locked for the shortest time.
 * 6. Insert, then `game.created` with field names only.
 */
@Injectable()
export class GamesService {
  constructor(
    private readonly repository: GamesRepository,
    private readonly leagueContext: LeagueContextService,
    private readonly tournaments: TournamentsService,
    private readonly entries: TeamEntriesService,
    private readonly venues: VenuesService,
    private readonly auditLog: AuditLogService,
    private readonly transactions: TransactionRunner,
  ) {}

  /** Schedules a game in an open tournament of the league and records `game.created`. */
  async create(
    leagueId: string,
    tournamentId: string,
    input: CreateGameInput,
    context: AuditContext,
  ): Promise<GameView> {
    const startsAt = leagueDateTimeToInstant(input.startDate, input.startTime);
    if (startsAt === null) {
      throw new AppError(ERROR_CODES.VALIDATION_FAILED, HttpStatus.BAD_REQUEST, {
        fields: [{ field: 'startDate', constraints: ['isCalendarDate'] }],
      });
    }
    return this.transactions.run(async (session) => {
      await this.leagueContext.assertLeagueExists(leagueId, session);
      const tournament = await this.tournaments.lockOpenTournament(leagueId, tournamentId, session);
      const violation = findGameRuleViolation(input, tournament);
      if (violation !== null) throw ruleError(violation);
      const sides = await this.entries.findViews(
        leagueId,
        tournament.id,
        [input.homeEntryId, input.awayEntryId],
        session,
      );
      const home = sides.find(({ id }) => id === input.homeEntryId);
      const away = sides.find(({ id }) => id === input.awayEntryId);
      if (home === undefined || away === undefined) throw teamEntryNotFound();
      const venue = await this.venues.lockActiveVenue(leagueId, input.venueId, session);
      // The stored ids (lowercase), not the body's spelling.
      const created = await this.repository.create(
        {
          leagueId,
          tournamentId: tournament.id,
          homeEntryId: home.id,
          awayEntryId: away.id,
          venueId: venue.id,
          startsAt,
        },
        session,
      );
      await this.auditLog.record(
        {
          action: BASEBALL_AUDIT_ACTIONS.GAME_CREATED,
          ...auditContextFields(context),
          organizationId: leagueId,
          entityType: GAME_ENTITY_TYPE,
          entityId: created.id,
          changedFields: CREATED_FIELDS,
        },
        session,
      );
      return viewOf(created, home, away, venue);
    });
  }

  /**
   * One page of the tournament's games in start order, optionally only one status, each with its teams
   * and venue (two more queries per page: the entries with their teams, and the venues).
   */
  async findPage(
    leagueId: string,
    tournamentId: string,
    filter: GameListFilter,
    request: PageRequest,
  ): Promise<PaginatedResponse<GameView>> {
    await this.tournaments.findById(leagueId, tournamentId);
    const { items, total } = await this.repository.findPage(leagueId, tournamentId, filter, request);
    return {
      items: await this.withReferences(leagueId, tournamentId, items),
      total,
      page: request.page,
      limit: request.limit,
    };
  }

  /** One game of the tournament; a missing one, or one of another league or tournament → 404 GAME_NOT_FOUND. */
  async findById(leagueId: string, tournamentId: string, id: string): Promise<GameView> {
    await this.tournaments.findById(leagueId, tournamentId);
    const found = await this.repository.findById(leagueId, tournamentId, id);
    if (found === null) throw new AppError(BASEBALL_ERRORS.GAME_NOT_FOUND, HttpStatus.NOT_FOUND);
    const [view] = await this.withReferences(leagueId, tournamentId, [found]);
    if (view === undefined) throw new Error('A game lost its view');
    return view;
  }

  private async withReferences(
    leagueId: string,
    tournamentId: string,
    games: readonly GameRecord[],
  ): Promise<GameView[]> {
    if (games.length === 0) return [];
    const [sides, venues] = await Promise.all([
      this.entries.findViews(
        leagueId,
        tournamentId,
        games.flatMap(({ homeEntryId, awayEntryId }) => [homeEntryId, awayEntryId]),
      ),
      this.venues.findByIds(leagueId, [...new Set(games.map(({ venueId }) => venueId))]),
    ]);
    const sideById = new Map(sides.map((side) => [side.id, side]));
    const venueById = new Map(venues.map((venue) => [venue.id, venue]));
    return games.map((game) =>
      viewOf(game, sideById.get(game.homeEntryId), sideById.get(game.awayEntryId), venueById.get(game.venueId)),
    );
  }
}

/**
 * The game with its teams and venue. Entries and venues are never deleted and the game was written
 * with ones of the same league and tournament, so a missing one is a broken invariant (500), not a
 * client error.
 */
function viewOf(
  game: GameRecord,
  home: TeamEntryView | undefined,
  away: TeamEntryView | undefined,
  venue: VenueRecord | undefined,
): GameView {
  if (home === undefined || away === undefined) throw new Error('A game points to a missing team entry');
  if (venue === undefined) throw new Error('A game points to a missing venue');
  return {
    ...game,
    home: { entryId: home.id, team: home.team },
    away: { entryId: away.id, team: away.team },
    venue: { id: venue.id, name: venue.name },
  };
}

function ruleError(violation: GameRuleViolation): AppError {
  switch (violation) {
    case 'teamsSame':
      return new AppError(BASEBALL_ERRORS.GAME_TEAMS_SAME, HttpStatus.BAD_REQUEST);
    case 'dateOutsideTournament':
      return new AppError(BASEBALL_ERRORS.GAME_DATE_OUTSIDE_TOURNAMENT, HttpStatus.BAD_REQUEST);
  }
}

function teamEntryNotFound(): AppError {
  return new AppError(BASEBALL_ERRORS.TEAM_ENTRY_NOT_FOUND, HttpStatus.NOT_FOUND);
}
