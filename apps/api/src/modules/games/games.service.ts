import {
  GAME_STATUSES,
  type GameConflictDetails,
  leagueDateTimeOf,
  leagueDateTimeToInstant,
} from '@baseball-tournaments/contracts/baseball';
import { ERROR_CODES, type PaginatedResponse } from '@baseball-tournaments/contracts/core';
import { HttpStatus, Injectable } from '@nestjs/common';
import type { ClientSession } from 'mongoose';
import { DuplicateKeyError } from '../../common/database/duplicate-key-error';
import type { PageRequest } from '../../common/database/page';
import { AppError } from '../../common/errors/app-error';
import type { DomainErrorCode } from '../../common/errors/domain-error-codes';
import { Clock } from '../../common/time/clock';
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
import {
  changesStart,
  changesTeams,
  changesVenue,
  diffGameSchedule,
  resultingSchedule,
  toGameChangeRecords,
} from './game-changes';
import { findGameRuleViolation, gameConflictWindow, type GameRuleViolation } from './game-rules';
import { GamesRepository } from './games.repository';
import type {
  CreateGameData,
  CreateGameInput,
  GameConflict,
  GameListFilter,
  GameRecord,
  GameView,
  UpdateGameInput,
} from './games.types';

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
 * 5. `lockActiveVenue` (404 VENUE_NOT_FOUND, 409 VENUE_INACTIVE), the last lock, so the venue stays
 *    locked for the shortest time. It increases the venue's `revision`, so game writes at the venue are
 *    serialized across the tournaments of the league.
 * 6. Double booking (`docs/domain/rules.md`, scheduling conflicts), only against `scheduled` games and
 *    within `GAME_MIN_GAP_MINUTES` of the start (`gameConflictWindow`): first the teams, then the venue,
 *    because a team clash is inside the tournament the board is editing (the more direct fix), and a venue
 *    clash may be in another tournament. 409 GAME_TEAM_BUSY: either entry plays, on either side, another
 *    game of the tournament (serialized by the tournament lock). 409 GAME_VENUE_BUSY: the venue has a game
 *    of the league, in any tournament (serialized by the venue lock). Both send `details` with the
 *    clashing `gameId` and its `tournamentId`.
 * 7. Insert, then `game.created` with field names only. The partial unique `{leagueId, venueId, startsAt}`
 *    index is the last barrier of the venue rule: its duplicate key → 409 GAME_VENUE_BUSY without
 *    `details` (the failed write aborts the transaction, so the clashing game cannot be read in it).
 *
 * Editing (`update`), in this order. Allowed on `scheduled` and `postponed` games; editing the date of
 * a postponed game keeps it `postponed` (rescheduling it is a status change).
 *
 * 1. The DTO (400 VALIDATION_FAILED: shapes, `startDate` and `startTime` both or neither, at least one
 *    field), then the start date exists (400 VALIDATION_FAILED on `startDate`), before the transaction.
 * 2. In one transaction: the league (404 ORGANIZATION_NOT_FOUND), then `lockOpenTournament` (404
 *    TOURNAMENT_NOT_FOUND, 409 TOURNAMENT_CLOSED), as when scheduling: the tournament of the route comes
 *    before its game, and the lock serializes the edit with every other game write of the tournament.
 * 3. The game (404 GAME_NOT_FOUND, also for a game of another league or tournament).
 * 4. The revision (409 GAME_REVISION_CONFLICT) before the status: a stale screen (for example one that
 *    has not seen the game cancelled) gets "someone changed this game, reload", which shows it as it is;
 *    with the current revision the caller saw the status, so it gets the status error.
 * 5. A `cancelled` game → 409 GAME_CANCELLED.
 * 6. The diff of the resulting game (`game-changes.ts`). No real change → the game as it is: nothing is
 *    written to the game or the audit log, the revision stays and a reason sent is ignored (only the
 *    tournament lock's internal counter, never returned, moves).
 * 7. Any real change needs a reason → 400 GAME_REASON_REQUIRED.
 * 8. The rules of scheduling on the resulting game: 400 GAME_TEAMS_SAME; 400
 *    GAME_DATE_OUTSIDE_TOURNAMENT only when the start changes (the rule applies to what moves, like the
 *    venue lock: a game left outside a shortened tournament may still change its venue or teams); both
 *    entries in the tournament (404 TEAM_ENTRY_NOT_FOUND).
 * 9. When the start or the venue changes, `lockActiveVenue` on the resulting venue (404 VENUE_NOT_FOUND,
 *    409 VENUE_INACTIVE): a game keeps a venue deactivated after it was scheduled while only its teams
 *    change, but a new slot is only taken at an active venue.
 * 10. Double booking of the resulting game, without the game itself, only when it is `scheduled` (a
 *    postponed game holds no slot): the teams when a team or the start changes (409 GAME_TEAM_BUSY), then
 *    the venue when the venue or the start changes (409 GAME_VENUE_BUSY).
 * 11. The update, only if the game is still at the revision read (otherwise 409 GAME_REVISION_CONFLICT):
 *    the new values, one `changeHistory` item per changed field (same instant, the caller as `actorId`,
 *    the reason) and the next revision. A duplicate key of the venue index → 409 GAME_VENUE_BUSY. Then
 *    `game.updated` with the changed field names only, never values or the reason text.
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
    private readonly clock: Clock,
  ) {}

  /** Schedules a game in an open tournament of the league and records `game.created`. */
  async create(
    leagueId: string,
    tournamentId: string,
    input: CreateGameInput,
    context: AuditContext,
  ): Promise<GameView> {
    const startsAt = instantOf(input.startDate, input.startTime);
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
      const data: CreateGameData = {
        leagueId,
        tournamentId: tournament.id,
        homeEntryId: home.id,
        awayEntryId: away.id,
        venueId: venue.id,
        startsAt,
      };
      await this.assertNoConflict(data, session);
      const created = await this.repository.create(data, session).catch(toVenueBusy);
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
   * Changes the start, the venue or the teams of a `scheduled` or `postponed` game, keeps the history of
   * every changed field and records `game.updated` (see the class comment for the order of the checks).
   * Returns the game as it is when nothing really changes.
   */
  async update(
    leagueId: string,
    tournamentId: string,
    gameId: string,
    input: UpdateGameInput,
    context: AuditContext,
  ): Promise<GameView> {
    const { actor } = context;
    // The history names a person; only the HTTP route (a signed-in user) edits games.
    if (actor.type !== 'user') throw new Error('A game change needs a user actor');
    const startsAt = input.start === undefined ? undefined : instantOf(input.start.date, input.start.time);
    return this.transactions.run(async (session) => {
      await this.leagueContext.assertLeagueExists(leagueId, session);
      const tournament = await this.tournaments.lockOpenTournament(leagueId, tournamentId, session);
      const current = await this.repository.findById(leagueId, tournament.id, gameId, session);
      if (current === null) throw gameNotFound();
      if (current.revision !== input.revision) throw revisionConflict();
      if (current.status === GAME_STATUSES.CANCELLED) {
        throw new AppError(BASEBALL_ERRORS.GAME_CANCELLED, HttpStatus.CONFLICT);
      }
      const next = resultingSchedule(current, {
        startsAt,
        venueId: input.venueId,
        homeEntryId: input.homeEntryId,
        awayEntryId: input.awayEntryId,
      });
      const drafts = diffGameSchedule(current, next);
      if (drafts.length === 0) return this.viewOne(leagueId, tournament.id, current);
      const { reason } = input;
      if (reason === undefined) throw new AppError(BASEBALL_ERRORS.GAME_REASON_REQUIRED, HttpStatus.BAD_REQUEST);
      const violation = findGameRuleViolation(
        {
          homeEntryId: next.homeEntryId,
          awayEntryId: next.awayEntryId,
          startDate: leagueDateTimeOf(next.startsAt).date,
        },
        tournament,
      );
      // The date rule applies to what moves: a game left outside a shortened tournament keeps its date
      // while only its venue or teams change.
      if (violation !== null && (violation !== 'dateOutsideTournament' || changesStart(drafts))) {
        throw ruleError(violation);
      }
      const sides = await this.entries.findViews(
        leagueId,
        tournament.id,
        [next.homeEntryId, next.awayEntryId],
        session,
      );
      const home = sides.find(({ id }) => id === next.homeEntryId);
      const away = sides.find(({ id }) => id === next.awayEntryId);
      if (home === undefined || away === undefined) throw teamEntryNotFound();
      const takesSlot = changesStart(drafts) || changesVenue(drafts);
      const lockedVenue = takesSlot ? await this.venues.lockActiveVenue(leagueId, next.venueId, session) : undefined;
      if (current.status === GAME_STATUSES.SCHEDULED) {
        await this.assertNoConflict(
          { leagueId, tournamentId: tournament.id, ...next },
          session,
          { teams: changesStart(drafts) || changesTeams(drafts), venue: takesSlot },
          current.id,
        );
      }
      const changes = toGameChangeRecords(drafts, this.clock.now(), actor.id, reason);
      const updated = await this.repository
        .update(leagueId, tournament.id, current.id, current.revision, next, changes, session)
        .catch(toVenueBusy);
      // It was there a moment ago and games are never deleted: someone else changed it in between.
      if (updated === null) throw revisionConflict();
      await this.auditLog.record(
        {
          action: BASEBALL_AUDIT_ACTIONS.GAME_UPDATED,
          ...auditContextFields(context),
          organizationId: leagueId,
          entityType: GAME_ENTITY_TYPE,
          entityId: updated.id,
          changedFields: drafts.map(({ field }) => field),
        },
        session,
      );
      const venue = lockedVenue ?? (await this.venues.findByIds(leagueId, [updated.venueId]))[0];
      return viewOf(updated, home, away, venue);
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
    if (found === null) throw gameNotFound();
    return this.viewOne(leagueId, tournamentId, found);
  }

  private async viewOne(leagueId: string, tournamentId: string, game: GameRecord): Promise<GameView> {
    const [view] = await this.withReferences(leagueId, tournamentId, [game]);
    if (view === undefined) throw new Error('A game lost its view');
    return view;
  }

  /**
   * Step 6 of scheduling and step 10 of editing: 409 GAME_TEAM_BUSY, then 409 GAME_VENUE_BUSY, each with
   * the clashing game. An edit checks only what moves (`checks`) and leaves out the game itself.
   */
  private async assertNoConflict(
    data: CreateGameData,
    session: ClientSession,
    checks: ConflictChecks = ALL_CONFLICTS,
    exceptGameId?: string,
  ): Promise<void> {
    const window = gameConflictWindow(data.startsAt);
    if (checks.teams) {
      const teamClash = await this.repository.findTeamConflict(
        data.leagueId,
        data.tournamentId,
        [data.homeEntryId, data.awayEntryId],
        window,
        session,
        exceptGameId,
      );
      if (teamClash !== null) throw busy(BASEBALL_ERRORS.GAME_TEAM_BUSY, teamClash);
    }
    if (checks.venue) {
      const venueClash = await this.repository.findVenueConflict(
        data.leagueId,
        data.venueId,
        window,
        session,
        exceptGameId,
      );
      if (venueClash !== null) throw busy(BASEBALL_ERRORS.GAME_VENUE_BUSY, venueClash);
    }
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

/** Which double booking rules a write checks. */
interface ConflictChecks {
  readonly teams: boolean;
  readonly venue: boolean;
}

const ALL_CONFLICTS: ConflictChecks = { teams: true, venue: true };

/**
 * The instant of a league date and time; a date that does not exist → 400 VALIDATION_FAILED on
 * `startDate` (the DTO has checked both shapes).
 */
function instantOf(date: string, time: string): Date {
  const instant = leagueDateTimeToInstant(date, time);
  if (instant === null) {
    throw new AppError(ERROR_CODES.VALIDATION_FAILED, HttpStatus.BAD_REQUEST, {
      fields: [{ field: 'startDate', constraints: ['isCalendarDate'] }],
    });
  }
  return instant;
}

/** A duplicate key of the venue and start index as 409 GAME_VENUE_BUSY; any other error as it is. */
function toVenueBusy(error: unknown): never {
  throw isVenueStartTaken(error) ? new AppError(BASEBALL_ERRORS.GAME_VENUE_BUSY, HttpStatus.CONFLICT) : error;
}

function gameNotFound(): AppError {
  return new AppError(BASEBALL_ERRORS.GAME_NOT_FOUND, HttpStatus.NOT_FOUND);
}

function revisionConflict(): AppError {
  return new AppError(BASEBALL_ERRORS.GAME_REVISION_CONFLICT, HttpStatus.CONFLICT);
}

function ruleError(violation: GameRuleViolation): AppError {
  switch (violation) {
    case 'teamsSame':
      return new AppError(BASEBALL_ERRORS.GAME_TEAMS_SAME, HttpStatus.BAD_REQUEST);
    case 'dateOutsideTournament':
      return new AppError(BASEBALL_ERRORS.GAME_DATE_OUTSIDE_TOURNAMENT, HttpStatus.BAD_REQUEST);
  }
}

/**
 * True for a duplicate key of the partial unique `{leagueId, venueId, startsAt}` index. Any other
 * duplicate key is not a double booking: it is rethrown as it is (the global filter answers 500).
 */
function isVenueStartTaken(error: unknown): boolean {
  return error instanceof DuplicateKeyError && error.fields.includes('venueId') && error.fields.includes('startsAt');
}

/** 409 GAME_TEAM_BUSY or GAME_VENUE_BUSY with the clashing game and its tournament. */
function busy(code: DomainErrorCode, clash: GameConflict): AppError {
  const details: GameConflictDetails = { gameId: clash.id, tournamentId: clash.tournamentId };
  return new AppError(code, HttpStatus.CONFLICT, details);
}

function teamEntryNotFound(): AppError {
  return new AppError(BASEBALL_ERRORS.TEAM_ENTRY_NOT_FOUND, HttpStatus.NOT_FOUND);
}
