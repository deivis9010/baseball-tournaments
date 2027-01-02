import {
  canTransition,
  GAME_CHANGE_FIELDS,
  GAME_RESULT_CHANGE_REASONS,
  GAME_RESULT_TRANSITIONS,
  GAME_STATUS_TRANSITIONS,
  GAME_STATUSES,
  type GameConflictDetails,
  type GameResultChangeReason,
  type GameStatus,
  LEAGUE_ROLES,
  type GameUmpireConflictDetails,
  gameScoreLabel,
  isGameResultLocked,
  isValidGameUmpireList,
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
import type { DomainAuditAction } from '../../core/audit-log/audit-actions';
import { type AuditContext, auditContextFields } from '../../core/audit-log/audit-actor';
import { AuditLogService } from '../../core/audit-log/audit-log.service';
import { TransactionRunner } from '../../core/database/transaction-runner';
import { OrganizationsService } from '../../core/organizations/organizations.service';
import type { PublicAccountRecord } from '../../core/organizations/organizations.types';
import { BASEBALL_AUDIT_ACTIONS } from '../league/baseball-audit-actions';
import { BASEBALL_ERRORS } from '../league/baseball-errors';
import { LeagueContextService } from '../league/league-context.service';
import { TeamEntriesService } from '../team-entries/team-entries.service';
import type { TeamEntryView } from '../team-entries/team-entries.types';
import { TournamentsService } from '../tournaments/tournaments.service';
import type { TournamentRecord } from '../tournaments/tournaments.types';
import { UmpiresService } from '../umpires/umpires.service';
import type { UmpireRecord } from '../umpires/umpires.types';
import type { VenueRecord } from '../venues/venues.types';
import { VenuesService } from '../venues/venues.service';
import {
  changesStart,
  changesTeams,
  changesVenue,
  diffGameSchedule,
  diffGameUmpires,
  type GameChangeDraft,
  type GameUmpireChanges,
  resultingSchedule,
  statusDraft,
  toGameChangeRecords,
} from './game-changes';
import { findGameRuleViolation, gameConflictWindow, type GameRuleViolation } from './game-rules';
import { GamesRepository } from './games.repository';
import type {
  ChangeGameStatusInput,
  CreateGameData,
  CreateGameInput,
  GameConflict,
  GameListFilter,
  GamePublishedResultRecord,
  GameRecord,
  GameSchedule,
  GameScorerView,
  GameUmpireConflict,
  GameUpdateData,
  GameView,
  UpdateGameInput,
} from './games.types';

/** `entityType` of the audit log entries this service writes. */
export const GAME_ENTITY_TYPE = 'game';

/**
 * The `changedFields` names of the edits kept out of the history (the stored fields), listed after the
 * schedule fields in this order.
 */
const UMPIRES_FIELD = 'umpires';
const SCORER_FIELD = 'scorerId';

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
 *    400 VALIDATION_FAILED on `startDate`. Then the umpire list (`isValidGameUmpireList`): more than
 *    `GAME_LIMITS.umpires.maxItems` or an umpire twice → 400 GAME_UMPIRES_INVALID. Pure input, so before
 *    the transaction, like the DTO.
 * 2. In one transaction: the league exists (404 ORGANIZATION_NOT_FOUND), then `lockOpenTournament`
 *    (404 TOURNAMENT_NOT_FOUND, 409 TOURNAMENT_CLOSED). The lock increases the tournament's `revision`,
 *    so every game write of the tournament is serialized with the others and with a status change.
 * 3. The pure rules of `game-rules.ts`, which need only the input and the tournament: 400
 *    GAME_TEAMS_SAME, then 400 GAME_DATE_OUTSIDE_TOURNAMENT.
 * 4. Both entries in this tournament (404 TEAM_ENTRY_NOT_FOUND). The team's `active` flag is not checked:
 *    it applies when the team joins, so a team deactivated later still plays its games.
 * 5. `lockActiveVenue` (404 VENUE_NOT_FOUND, 409 VENUE_INACTIVE). It increases the venue's `revision`,
 *    so game writes at the venue are serialized across the tournaments of the league. Then
 *    `lockActiveUmpire` on each umpire, in id order (every writer takes the locks in the same order):
 *    404 UMPIRE_NOT_FOUND (also another league's), 409 UMPIRE_INACTIVE. The umpire's `revision` grows,
 *    so two writes that put the same umpire in overlapping games of any tournament conflict instead of
 *    both committing (the write skew the window query alone cannot stop). Then the scorer, when one is
 *    sent: an active account with a `scorer` membership of the league (`hasActiveMembership`), otherwise
 *    409 GAME_SCORER_INVALID. Not locked (see `assertScorer`).
 * 6. Double booking (`docs/domain/rules.md`, scheduling conflicts), only against `scheduled` games and
 *    within `GAME_MIN_GAP_MINUTES` of the start (`gameConflictWindow`): first the teams, then the venue,
 *    because a team clash is inside the tournament the board is editing (the more direct fix), and a venue
 *    clash may be in another tournament. 409 GAME_TEAM_BUSY: either entry plays, on either side, another
 *    game of the tournament (serialized by the tournament lock). 409 GAME_VENUE_BUSY: the venue has a game
 *    of the league, in any tournament (serialized by the venue lock). Both send `details` with the
 *    clashing `gameId` and its `tournamentId`. Then 409 GAME_UMPIRE_BUSY: one of the umpires has a
 *    `scheduled` game of the league, in any tournament (serialized by the umpire locks), with the
 *    clashing game, its tournament and the `umpireId`.
 * 7. Insert, then `game.created` with field names only (`umpires` and then `scorerId` after the stored
 *    fields when the game has them). The partial unique `{leagueId, venueId, startsAt}`
 *    index is the last barrier of the venue rule: its duplicate key → 409 GAME_VENUE_BUSY without
 *    `details` (the failed write aborts the transaction, so the clashing game cannot be read in it).
 *
 * Editing (`update`), in this order. Allowed on `scheduled` and `postponed` games, and on a `returned`
 * one only to replace its scorer (step 5); editing the date of a postponed game keeps it `postponed`
 * (rescheduling it is a status change).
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
 * 5. A `cancelled` game → 409 GAME_CANCELLED; a game whose result is in the review flow (`submitted`,
 *    `returned` or `published`) → 409 GAME_RESULT_LOCKED, also for a change of its umpires or scorer
 *    alone or a request that changes nothing. One exception (`isScorerReassignment`): a `returned` game
 *    takes a request with only a scorer id (no other field, not even an unchanged one, no reason, not
 *    `null`), so the board can replace a scorer who can no longer resubmit. It follows the rest of the
 *    steps as any scorer change; a returned game never takes a slot, so step 10 does not apply.
 * 6. The diff of the resulting game (`game-changes.ts`): the schedule fields, and the umpire list as a
 *    set (`diffGameUmpires`). No real change → the game as it is: nothing is written to the game or the
 *    audit log, the revision stays and a reason sent is ignored (only the tournament lock's internal
 *    counter, never returned, moves).
 * 7. Any real change of the start, the venue or a team needs a reason → 400 GAME_REASON_REQUIRED. A
 *    change of the umpires alone needs none and adds no history item (it is audited only).
 * 8. The rules of scheduling on the resulting game: 400 GAME_TEAMS_SAME; 400
 *    GAME_DATE_OUTSIDE_TOURNAMENT only when the start changes (the rule applies to what moves, like the
 *    venue lock: a game left outside a shortened tournament may still change its venue or teams); both
 *    entries in the tournament (404 TEAM_ENTRY_NOT_FOUND).
 * 9. When the start or the venue changes, `lockActiveVenue` on the resulting venue (404 VENUE_NOT_FOUND,
 *    409 VENUE_INACTIVE): a game keeps a venue deactivated after it was scheduled while only its teams
 *    change, but a new slot is only taken at an active venue.
 *    Then the umpire locks, in id order: `lockActiveUmpire` on each newly added umpire (404
 *    UMPIRE_NOT_FOUND, 409 UMPIRE_INACTIVE), and, on a `scheduled` game whose start moves, `lockUmpire`
 *    on each kept one (no `active` check: an umpire deactivated after it was assigned may stay).
 *    Then a new or changed scorer (409 GAME_SCORER_INVALID); `null` removes it, an unchanged one is not
 *    checked again. Like the umpires it needs no reason and adds no history item; `scorerId` joins
 *    `changedFields` after `umpires`.
 * 10. Double booking of the resulting game, without the game itself, only when it is `scheduled` (a
 *    postponed game holds no slot): the teams when a team or the start changes (409 GAME_TEAM_BUSY), then
 *    the venue when the venue or the start changes (409 GAME_VENUE_BUSY), then the umpires (409
 *    GAME_UMPIRE_BUSY): every umpire of the result when the start moves (their window moves), otherwise
 *    only the newly added ones.
 * 11. The update, only if the game is still at the revision read (otherwise 409 GAME_REVISION_CONFLICT):
 *    the new values, one `changeHistory` item per changed field (same instant, the caller as `actorId`,
 *    the reason) and the next revision. A duplicate key of the venue index → 409 GAME_VENUE_BUSY. Then
 *    `game.updated` with the changed field names only (`umpires` after the schedule fields when the
 *    umpires change), never values or the reason text.
 *
 * Status changes (`changeStatus`), along `GAME_STATUS_TRANSITIONS`, in this order:
 *
 * 1. The DTO (400 VALIDATION_FAILED): a reschedule (`scheduled`) needs `startDate` and `startTime`; any
 *    other target rejects them and `venueId`. Then the start date exists, before the transaction.
 * 2. to 4. As when editing: the league, `lockOpenTournament`, the game (404 GAME_NOT_FOUND), the revision
 *    (409 GAME_REVISION_CONFLICT) before the transition, for the same reason.
 * 5. A game whose result is in the review flow → 409 GAME_RESULT_LOCKED, as when editing. Then the
 *    transition (409 GAME_STATUS_TRANSITION_INVALID): the same status, anything from `cancelled`,
 *    `scheduled` → `scheduled`, or a result status as the target (the result flow has its own moves).
 * 6. The reason, required for every change → 400 GAME_REASON_REQUIRED.
 * 7. Postpone (`scheduled` → `postponed`) and cancel: nothing else; the start stays, and a postponed or
 *    cancelled game holds no slot (the partial unique index ignores it).
 *    Reschedule (`postponed` → `scheduled`): every rule of scheduling on the new start and venue (absent
 *    venue → the game's): 400 GAME_DATE_OUTSIDE_TOURNAMENT, the entries, `lockActiveVenue` (409
 *    VENUE_INACTIVE), `lockUmpire` on each of its umpires (they keep the game, active or not), and every
 *    double booking rule without the game itself (409 GAME_TEAM_BUSY, GAME_VENUE_BUSY,
 *    GAME_UMPIRE_BUSY for any of its umpires).
 * 8. The update as when editing, with the new status: a `status` history item first, then `startsAt` and
 *    `venueId` items when a reschedule changes them, all with the same instant and reason. Then
 *    `game.statusChanged` with the field names and the target status as its `reason` code.
 */
@Injectable()
export class GamesService {
  constructor(
    private readonly repository: GamesRepository,
    private readonly leagueContext: LeagueContextService,
    private readonly tournaments: TournamentsService,
    private readonly entries: TeamEntriesService,
    private readonly venues: VenuesService,
    private readonly umpires: UmpiresService,
    private readonly organizations: OrganizationsService,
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
    const umpireIds = umpireListOf(input.umpireIds ?? []);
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
      const umpires = await this.lockUmpires(leagueId, { added: umpireIds, kept: [] }, session);
      const scorerId = input.scorerId ?? undefined;
      if (scorerId !== undefined) await this.assertScorer(leagueId, scorerId, session);
      // The stored ids (lowercase), not the body's spelling.
      const data: CreateGameData = {
        leagueId,
        tournamentId: tournament.id,
        homeEntryId: home.id,
        awayEntryId: away.id,
        venueId: venue.id,
        startsAt,
        umpireIds,
        ...(scorerId === undefined ? {} : { scorerId }),
      };
      await this.assertNoConflict(data, session, allConflicts(umpireIds));
      const created = await this.repository.create(data, session).catch(toVenueBusy);
      await this.auditLog.record(
        {
          action: BASEBALL_AUDIT_ACTIONS.GAME_CREATED,
          ...auditContextFields(context),
          organizationId: leagueId,
          entityType: GAME_ENTITY_TYPE,
          entityId: created.id,
          changedFields: [
            ...CREATED_FIELDS,
            ...(umpireIds.length > 0 ? [UMPIRES_FIELD] : []),
            ...(scorerId === undefined ? [] : [SCORER_FIELD]),
          ],
        },
        session,
      );
      return viewOf(created, home, away, venue, umpires, await this.accountsOf([scorerId], session));
    });
  }

  /**
   * Changes the start, the venue, the teams, the umpires or the scorer of a `scheduled` or `postponed` game
   * (only the scorer of a `returned` one), keeps the history of every changed schedule field and records
   * `game.updated` (see the class comment for the order of the checks). Returns the game as it is when
   * nothing really changes.
   */
  async update(
    leagueId: string,
    tournamentId: string,
    gameId: string,
    input: UpdateGameInput,
    context: AuditContext,
  ): Promise<GameView> {
    const actorId = userActorId(context);
    const startsAt = input.start === undefined ? undefined : instantOf(input.start.date, input.start.time);
    const umpireIds = input.umpireIds === undefined ? undefined : umpireListOf(input.umpireIds);
    return this.transactions.run(async (session) => {
      const { tournament, current } = await this.openChange(leagueId, tournamentId, gameId, input.revision, session);
      if (current.status === GAME_STATUSES.CANCELLED) {
        throw new AppError(BASEBALL_ERRORS.GAME_CANCELLED, HttpStatus.CONFLICT);
      }
      // A returned game waits for its scorer to resubmit: only the scorer may change, so it can be replaced.
      if (current.status !== GAME_STATUSES.RETURNED || !isScorerReassignment(input)) assertNotResultLocked(current);
      const next = resultingSchedule(current, {
        startsAt,
        venueId: input.venueId,
        homeEntryId: input.homeEntryId,
        awayEntryId: input.awayEntryId,
      });
      const drafts = diffGameSchedule(current, next);
      const umpires = diffGameUmpires(current.umpireIds, umpireIds ?? current.umpireIds);
      const nextScorerId = input.scorerId === undefined ? current.scorerId : (input.scorerId ?? undefined);
      const scorerChanged = nextScorerId !== current.scorerId;
      if (drafts.length === 0 && !umpires.changed && !scorerChanged) {
        return this.viewOne(leagueId, tournament.id, current);
      }
      // Only the schedule needs a reason; a change of the umpires or the scorer alone is audited, not kept
      // in the history.
      const reason = drafts.length === 0 ? undefined : requiredReason(input.reason);
      // The date rule applies to what moves: a game left outside a shortened tournament keeps its date
      // while only its venue or teams change.
      assertScheduleRules(next, tournament, { date: changesStart(drafts) });
      const { home, away } = await this.sidesOf(leagueId, tournament.id, next, session);
      const takesSlot = changesStart(drafts) || changesVenue(drafts);
      const lockedVenue = takesSlot ? await this.venues.lockActiveVenue(leagueId, next.venueId, session) : undefined;
      const scheduled = current.status === GAME_STATUSES.SCHEDULED;
      // Moving the start moves the window of every umpire of the game; otherwise only the new ones take one.
      const checksAllUmpires = scheduled && changesStart(drafts);
      await this.lockUmpires(leagueId, { added: umpires.added, kept: checksAllUmpires ? umpires.kept : [] }, session);
      const nextUmpireIds = storedOrder(current.umpireIds, umpires);
      // A rule applies to what changes: only a new scorer is checked; an unchanged one stays even if its
      // membership was removed since.
      if (scorerChanged && nextScorerId !== undefined) await this.assertScorer(leagueId, nextScorerId, session);
      if (scheduled) {
        await this.assertNoConflict(
          { leagueId, tournamentId: tournament.id, ...next, umpireIds: nextUmpireIds },
          session,
          {
            teams: changesStart(drafts) || changesTeams(drafts),
            venue: takesSlot,
            umpireIds: checksAllUmpires ? nextUmpireIds : umpires.added,
          },
          current.id,
        );
      }
      return this.commitChange({
        current,
        write: {
          ...next,
          ...(umpires.changed ? { umpireIds: nextUmpireIds } : {}),
          ...(scorerChanged ? { scorerId: nextScorerId ?? null } : {}),
        },
        drafts,
        otherFields: [...(umpires.changed ? [UMPIRES_FIELD] : []), ...(scorerChanged ? [SCORER_FIELD] : [])],
        reason,
        actorId,
        context,
        session,
        sides: { home, away, lockedVenue },
        audit: { action: BASEBALL_AUDIT_ACTIONS.GAME_UPDATED },
      });
    });
  }

  /**
   * Moves a game along `GAME_STATUS_TRANSITIONS`: postpones a `scheduled` game (its date stays), puts a
   * `postponed` one back on the schedule at a new start (and optionally a new venue), or cancels either
   * (final). Keeps a `status` history item, plus `startsAt` and `venueId` items when a reschedule changes
   * them, and records `game.statusChanged` (see the class comment for the order of the checks).
   */
  async changeStatus(
    leagueId: string,
    tournamentId: string,
    gameId: string,
    input: ChangeGameStatusInput,
    context: AuditContext,
  ): Promise<GameView> {
    const actorId = userActorId(context);
    const startsAt = input.start === undefined ? undefined : instantOf(input.start.date, input.start.time);
    return this.transactions.run(async (session) => {
      const { tournament, current } = await this.openChange(leagueId, tournamentId, gameId, input.revision, session);
      assertNotResultLocked(current);
      if (!canTransition(GAME_STATUS_TRANSITIONS, current.status, input.status)) {
        throw new AppError(BASEBALL_ERRORS.GAME_STATUS_TRANSITION_INVALID, HttpStatus.CONFLICT);
      }
      const reason = requiredReason(input.reason);
      const status = statusDraft(current.status, input.status);
      if (input.status !== GAME_STATUSES.SCHEDULED) {
        // Postponing keeps the start (the date is to be defined again); cancelling is final. Neither
        // takes a slot, so nothing else is checked.
        const { home, away } = await this.sidesOf(leagueId, tournament.id, current, session);
        return this.commitChange({
          current,
          write: { ...current, status: input.status },
          drafts: [status],
          otherFields: [],
          reason,
          actorId,
          context,
          session,
          sides: { home, away },
          audit: { action: BASEBALL_AUDIT_ACTIONS.GAME_STATUS_CHANGED, reason: input.status },
        });
      }
      // A reschedule takes a slot again: every rule of scheduling runs on the new start and venue.
      const next = resultingSchedule(current, { startsAt, venueId: input.venueId });
      assertScheduleRules(next, tournament, { date: true });
      const { home, away } = await this.sidesOf(leagueId, tournament.id, next, session);
      const lockedVenue = await this.venues.lockActiveVenue(leagueId, next.venueId, session);
      // Its umpires stay (active or not), but they take the new slot: locked, then checked.
      await this.lockUmpires(leagueId, { added: [], kept: current.umpireIds }, session);
      await this.assertNoConflict(
        { leagueId, tournamentId: tournament.id, ...next, umpireIds: current.umpireIds },
        session,
        allConflicts(current.umpireIds),
        current.id,
      );
      return this.commitChange({
        current,
        write: { ...next, status: input.status },
        drafts: [status, ...diffGameSchedule(current, next)],
        otherFields: [],
        reason,
        actorId,
        context,
        session,
        sides: { home, away, lockedVenue },
        audit: { action: BASEBALL_AUDIT_ACTIONS.GAME_STATUS_CHANGED, reason: input.status },
      });
    });
  }

  /**
   * Steps 2 to 4 of a change: the league, the tournament lock, the game and its revision. Returns the
   * locked tournament and the game as stored.
   */
  private async openChange(
    leagueId: string,
    tournamentId: string,
    gameId: string,
    revision: number,
    session: ClientSession,
  ): Promise<{ readonly tournament: TournamentRecord; readonly current: GameRecord }> {
    await this.leagueContext.assertLeagueExists(leagueId, session);
    const tournament = await this.tournaments.lockOpenTournament(leagueId, tournamentId, session);
    const current = await this.repository.findById(leagueId, tournament.id, gameId, session);
    if (current === null) throw gameNotFound();
    if (current.revision !== revision) throw revisionConflict();
    return { tournament, current };
  }

  /** Both entries of `game` in the tournament, with their teams; a missing one → 404 TEAM_ENTRY_NOT_FOUND. */
  private async sidesOf(
    leagueId: string,
    tournamentId: string,
    game: Pick<GameSchedule, 'homeEntryId' | 'awayEntryId'>,
    session: ClientSession,
  ): Promise<{ readonly home: TeamEntryView; readonly away: TeamEntryView }> {
    const sides = await this.entries.findViews(leagueId, tournamentId, [game.homeEntryId, game.awayEntryId], session);
    const home = sides.find(({ id }) => id === game.homeEntryId);
    const away = sides.find(({ id }) => id === game.awayEntryId);
    if (home === undefined || away === undefined) throw teamEntryNotFound();
    return { home, away };
  }

  /**
   * Locks the umpires a write puts in a slot, all in id order so concurrent writers take them in the
   * same order: `lockActiveUmpire` on each of `added` (404 UMPIRE_NOT_FOUND, 409 UMPIRE_INACTIVE) and
   * `lockUmpire` on each of `kept` (404 only), which the game already has. Returns the locked umpires.
   */
  private async lockUmpires(
    leagueId: string,
    umpireIds: Pick<GameUmpireChanges, 'added' | 'kept'>,
    session: ClientSession,
  ): Promise<UmpireRecord[]> {
    const added = new Set(umpireIds.added);
    const locked: UmpireRecord[] = [];
    // Sequential on purpose: one session runs one operation at a time, and the order is the lock order.
    for (const umpireId of [...umpireIds.added, ...umpireIds.kept].sort()) {
      locked.push(
        added.has(umpireId)
          ? await this.umpires.lockActiveUmpire(leagueId, umpireId, session)
          : await this.umpires.lockUmpire(leagueId, umpireId, session),
      );
    }
    return locked;
  }

  /**
   * The last step of a change: the conditional update with its history items (one instant, the caller,
   * the reason), 409 GAME_REVISION_CONFLICT when someone changed the game in between, 409 GAME_VENUE_BUSY
   * for a duplicate key of the venue index, then the audit entry with the field names only.
   */
  private async commitChange(change: PendingChange): Promise<GameView> {
    const { current, session } = change;
    const history =
      change.reason === undefined
        ? []
        : toGameChangeRecords(change.drafts, this.clock.now(), change.actorId, change.reason);
    const updated = await this.repository
      .update(current.leagueId, current.tournamentId, current.id, current.revision, change.write, history, session)
      .catch(toVenueBusy);
    // It was there a moment ago and games are never deleted: someone else changed it in between.
    if (updated === null) throw revisionConflict();
    await this.auditLog.record(
      {
        action: change.audit.action,
        ...auditContextFields(change.context),
        organizationId: current.leagueId,
        entityType: GAME_ENTITY_TYPE,
        entityId: updated.id,
        changedFields: [...change.drafts.map(({ field }) => field), ...change.otherFields],
        ...(change.audit.reason === undefined ? {} : { reason: change.audit.reason }),
      },
      session,
    );
    const { home, away, lockedVenue } = change.sides;
    const venue = lockedVenue ?? (await this.venues.findByIds(current.leagueId, [updated.venueId]))[0];
    const [umpires, accounts] = await Promise.all([
      this.umpiresOf(current.leagueId, updated.umpireIds, session),
      this.accountsOf([updated.scorerId], session),
    ]);
    return viewOf(updated, home, away, venue, umpires, accounts);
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

  /**
   * For the modules that work on a game of a tournament (the result capture): the game as stored, read
   * with `session` when given. A missing one, or one of another league or tournament → 404
   * GAME_NOT_FOUND. The caller checks the tournament first.
   */
  async findRecord(leagueId: string, tournamentId: string, id: string, session?: ClientSession): Promise<GameRecord> {
    const found = await this.repository.findById(leagueId, tournamentId, id, session);
    if (found === null) throw gameNotFound();
    return found;
  }

  /**
   * For the result capture, inside its transaction (it has locked the tournament and checked the game, its
   * scorer and its revision): moves `game` to `submitted` along `GAME_RESULT_TRANSITIONS` (another status →
   * 409 GAME_NOT_CAPTURABLE), with one `status` history item whose reason is the code
   * `GAME_RESULT_CHANGE_REASONS.SUBMITTED` (the web translates it; `actorId` is the scorer, never returned),
   * and the next revision, so a screen that still has the old one (an edit, a status change) gets 409
   * GAME_REVISION_CONFLICT instead of overwriting it. Only when the game is still at `game.revision`,
   * otherwise 409 GAME_REVISION_CONFLICT. Not audited here: the capture records `gameReport.submitted`.
   */
  async markResultSubmitted(game: GameRecord, actorId: string, session: ClientSession): Promise<GameRecord> {
    if (!canTransition(GAME_RESULT_TRANSITIONS, game.status, GAME_STATUSES.SUBMITTED)) {
      throw new AppError(BASEBALL_ERRORS.GAME_NOT_CAPTURABLE, HttpStatus.CONFLICT);
    }
    return this.moveResult(game, GAME_STATUSES.SUBMITTED, GAME_RESULT_CHANGE_REASONS.SUBMITTED, actorId, session);
  }

  /**
   * For the board's review, inside its transaction (it has locked the tournament and checked the game's
   * revision): moves `game` from `submitted` to `returned` (another status → 409
   * GAME_STATUS_TRANSITION_INVALID), with a `status` history item whose reason is the code
   * `GAME_RESULT_CHANGE_REASONS.RETURNED` (the board's comment stays on the report, never in the history
   * every member reads) and the next revision. Not audited here: the review records `gameReport.returned`.
   */
  async markResultReturned(game: GameRecord, actorId: string, session: ClientSession): Promise<GameRecord> {
    assertResultTransition(game, GAME_STATUSES.RETURNED);
    return this.moveResult(game, GAME_STATUSES.RETURNED, GAME_RESULT_CHANGE_REASONS.RETURNED, actorId, session);
  }

  /**
   * For the board's approval, inside its transaction: moves `game` from `submitted` to `published`
   * (another status → 409 GAME_STATUS_TRANSITION_INVALID) and stores `result`, with a `status` history item
   * whose reason is the code `GAME_RESULT_CHANGE_REASONS.PUBLISHED` and the next revision. Not audited
   * here: the approval records `game.published`.
   */
  async markResultPublished(
    game: GameRecord,
    result: GamePublishedResultRecord,
    actorId: string,
    session: ClientSession,
  ): Promise<GameRecord> {
    assertResultTransition(game, GAME_STATUSES.PUBLISHED);
    return this.moveResult(
      game,
      GAME_STATUSES.PUBLISHED,
      GAME_RESULT_CHANGE_REASONS.PUBLISHED,
      actorId,
      session,
      result,
    );
  }

  /**
   * For the board's correction of a published result, inside its transaction (it has locked the tournament
   * and checked the game's revision): replaces the `result` of a `published` game (another status → 409
   * GAME_STATUS_TRANSITION_INVALID), which stays `published`, with a `result` history item from the old
   * score to the new one (`gameScoreLabel`, `5-3` → `6-3`) whose reason is the code
   * `GAME_RESULT_CHANGE_REASONS.CORRECTED` (the board's free-text reason stays on the report version, never
   * in the history every member reads) and the next revision. Not audited here: the correction records
   * `game.resultCorrected`.
   */
  async markResultCorrected(
    game: GameRecord,
    result: GamePublishedResultRecord,
    actorId: string,
    session: ClientSession,
  ): Promise<GameRecord> {
    if (game.status !== GAME_STATUSES.PUBLISHED || game.result === undefined) {
      throw new AppError(BASEBALL_ERRORS.GAME_STATUS_TRANSITION_INVALID, HttpStatus.CONFLICT);
    }
    const draft: GameChangeDraft = {
      field: GAME_CHANGE_FIELDS.RESULT,
      from: gameScoreLabel(game.result),
      to: gameScoreLabel(result),
    };
    return this.writeResult(game, game.status, draft, GAME_RESULT_CHANGE_REASONS.CORRECTED, actorId, session, result);
  }

  /**
   * One move of the result flow: the new status (and the published result), one `status` history item
   * with the reason code and `actorId` (never returned), and the next revision, so a screen that still has
   * the old one gets 409 GAME_REVISION_CONFLICT instead of overwriting it. Only when the game is still at
   * `game.revision`, otherwise 409 GAME_REVISION_CONFLICT.
   */
  private async moveResult(
    game: GameRecord,
    status: GameStatus,
    reason: GameResultChangeReason,
    actorId: string,
    session: ClientSession,
    result?: GamePublishedResultRecord,
  ): Promise<GameRecord> {
    return this.writeResult(game, status, statusDraft(game.status, status), reason, actorId, session, result);
  }

  /** The write of `moveResult` and `markResultCorrected`: one history item `draft`, conditional on the revision. */
  private async writeResult(
    game: GameRecord,
    status: GameStatus,
    draft: GameChangeDraft,
    reason: GameResultChangeReason,
    actorId: string,
    session: ClientSession,
    result?: GamePublishedResultRecord,
  ): Promise<GameRecord> {
    const history = toGameChangeRecords([draft], this.clock.now(), actorId, reason);
    const write: GameUpdateData = {
      startsAt: game.startsAt,
      venueId: game.venueId,
      homeEntryId: game.homeEntryId,
      awayEntryId: game.awayEntryId,
      status,
      ...(result === undefined ? {} : { result }),
    };
    const updated = await this.repository.update(
      game.leagueId,
      game.tournamentId,
      game.id,
      game.revision,
      write,
      history,
      session,
    );
    if (updated === null) throw revisionConflict();
    return updated;
  }

  private async viewOne(leagueId: string, tournamentId: string, game: GameRecord): Promise<GameView> {
    const [view] = await this.withReferences(leagueId, tournamentId, [game]);
    if (view === undefined) throw new Error('A game lost its view');
    return view;
  }

  /**
   * Step 6 of scheduling and step 10 of editing: 409 GAME_TEAM_BUSY, then 409 GAME_VENUE_BUSY, then 409
   * GAME_UMPIRE_BUSY, each with the clashing game. An edit checks only what moves (`checks`) and leaves
   * out the game itself.
   */
  private async assertNoConflict(
    data: CreateGameData,
    session: ClientSession,
    checks: ConflictChecks,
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
    if (checks.umpireIds.length > 0) {
      const umpireClash = await this.repository.findUmpireConflict(
        data.leagueId,
        checks.umpireIds,
        window,
        session,
        exceptGameId,
      );
      if (umpireClash !== null) throw umpireBusy(umpireClash);
    }
  }

  /**
   * The scorer must be an active account with a `scorer` membership of the league (any other member, an
   * account of another league, a removed membership, a deactivated or unknown account) → 409
   * GAME_SCORER_INVALID. Not locked: a membership removed right after the check leaves a stale scorer,
   * which the rules already tolerate (it stays until the board changes it; the capture checks again).
   */
  private async assertScorer(leagueId: string, scorerId: string, session: ClientSession): Promise<void> {
    if (!(await this.organizations.hasActiveMembership(leagueId, scorerId, LEAGUE_ROLES.SCORER, session))) {
      throw new AppError(BASEBALL_ERRORS.GAME_SCORER_INVALID, HttpStatus.CONFLICT);
    }
  }

  /** The accounts of the scorers among `ids` (absent ones skipped), active or not; no query for none. */
  private async accountsOf(
    ids: readonly (string | undefined)[],
    session?: ClientSession,
  ): Promise<PublicAccountRecord[]> {
    const present = [...new Set(ids.filter((id): id is string => id !== undefined))];
    return present.length === 0 ? [] : this.organizations.findAccounts(present, session);
  }

  /** The umpires of the league among `ids`, active or not; no query for none. */
  private async umpiresOf(leagueId: string, ids: readonly string[], session?: ClientSession): Promise<UmpireRecord[]> {
    return ids.length === 0 ? [] : this.umpires.findByIds(leagueId, ids, session);
  }

  private async withReferences(
    leagueId: string,
    tournamentId: string,
    games: readonly GameRecord[],
  ): Promise<GameView[]> {
    if (games.length === 0) return [];
    const [sides, venues, umpires, accounts] = await Promise.all([
      this.entries.findViews(
        leagueId,
        tournamentId,
        games.flatMap(({ homeEntryId, awayEntryId }) => [homeEntryId, awayEntryId]),
      ),
      this.venues.findByIds(leagueId, [...new Set(games.map(({ venueId }) => venueId))]),
      this.umpiresOf(leagueId, [...new Set(games.flatMap(({ umpireIds }) => umpireIds))]),
      this.accountsOf(games.map(({ scorerId }) => scorerId)),
    ]);
    const sideById = new Map(sides.map((side) => [side.id, side]));
    const venueById = new Map(venues.map((venue) => [venue.id, venue]));
    return games.map((game) =>
      viewOf(
        game,
        sideById.get(game.homeEntryId),
        sideById.get(game.awayEntryId),
        venueById.get(game.venueId),
        umpires,
        accounts,
      ),
    );
  }
}

/**
 * The game with its teams, venue, umpires (in the stored order, looked up in `umpires`, which may hold
 * more) and the account of its scorer (looked up in `accounts`). Entries, venues, umpires and accounts
 * are never deleted and the game was written with ones of the
 * same league and tournament, so a missing one is a broken invariant (500), not a client error.
 */
function viewOf(
  game: GameRecord,
  home: TeamEntryView | undefined,
  away: TeamEntryView | undefined,
  venue: VenueRecord | undefined,
  umpires: readonly UmpireRecord[],
  accounts: readonly PublicAccountRecord[],
): GameView {
  if (home === undefined || away === undefined) throw new Error('A game points to a missing team entry');
  if (venue === undefined) throw new Error('A game points to a missing venue');
  const umpireById = new Map(umpires.map((umpire) => [umpire.id, umpire]));
  return {
    ...game,
    home: { entryId: home.id, team: home.team },
    away: { entryId: away.id, team: away.team },
    venue: { id: venue.id, name: venue.name },
    umpires: game.umpireIds.map((umpireId) => {
      const umpire = umpireById.get(umpireId);
      if (umpire === undefined) throw new Error('A game points to a missing umpire');
      return { id: umpire.id, name: umpire.name };
    }),
    ...(game.scorerId === undefined ? {} : { scorer: scorerOf(game.scorerId, accounts) }),
  };
}

/** The scorer's account among `accounts`; a missing one is a broken invariant (accounts are never deleted). */
function scorerOf(scorerId: string, accounts: readonly PublicAccountRecord[]): GameScorerView {
  const account = accounts.find(({ id }) => id === scorerId);
  if (account === undefined) throw new Error('A game points to a missing scorer account');
  return {
    userId: account.id,
    email: account.email,
    ...(account.displayName === undefined ? {} : { displayName: account.displayName }),
  };
}

/** What `commitChange` writes and records for one change of a game. */
interface PendingChange {
  readonly current: GameRecord;
  readonly write: GameUpdateData;
  readonly drafts: readonly GameChangeDraft[];
  /** The fields that change without a history item (`umpires`, `scorerId`), for `changedFields`. */
  readonly otherFields: readonly string[];
  /** The reason of the history items; absent only when no schedule field changes (`drafts` is empty). */
  readonly reason: string | undefined;
  readonly actorId: string;
  readonly context: AuditContext;
  readonly session: ClientSession;
  /** The entries of the result and, when the change locked it, its venue (otherwise it is read). */
  readonly sides: { readonly home: TeamEntryView; readonly away: TeamEntryView; readonly lockedVenue?: VenueRecord };
  /** The audit action and its `reason` code (the target status of a status change), never free text. */
  readonly audit: { readonly action: DomainAuditAction; readonly reason?: string };
}

/** The id of the signed-in caller: the history names a person, so only the HTTP routes change games. */
function userActorId(context: AuditContext): string {
  const { actor } = context;
  if (actor.type !== 'user') throw new Error('A game change needs a user actor');
  return actor.id;
}

/** The trimmed reason of a change; absent (or only spaces, which the DTO trims away) → 400 GAME_REASON_REQUIRED. */
function requiredReason(reason: string | undefined): string {
  if (reason === undefined) throw new AppError(BASEBALL_ERRORS.GAME_REASON_REQUIRED, HttpStatus.BAD_REQUEST);
  return reason;
}

/**
 * The pure rules of scheduling on the resulting game: 400 GAME_TEAMS_SAME always, 400
 * GAME_DATE_OUTSIDE_TOURNAMENT only when `checks.date` (the start moves).
 */
function assertScheduleRules(
  next: GameSchedule,
  tournament: Pick<TournamentRecord, 'startsOn' | 'endsOn'>,
  checks: { readonly date: boolean },
): void {
  const violation = findGameRuleViolation(
    { homeEntryId: next.homeEntryId, awayEntryId: next.awayEntryId, startDate: leagueDateTimeOf(next.startsAt).date },
    tournament,
  );
  if (violation !== null && (violation !== 'dateOutsideTournament' || checks.date)) throw ruleError(violation);
}

/** Which double booking rules a write checks, and for which umpires (none skips the umpire rule). */
interface ConflictChecks {
  readonly teams: boolean;
  readonly venue: boolean;
  readonly umpireIds: readonly string[];
}

/** Every rule, for a write that takes a new slot with `umpireIds`. */
function allConflicts(umpireIds: readonly string[]): ConflictChecks {
  return { teams: true, venue: true, umpireIds };
}

/** A valid umpire list as it is; too long or with an umpire twice → 400 GAME_UMPIRES_INVALID. */
function umpireListOf(umpireIds: readonly string[]): readonly string[] {
  if (!isValidGameUmpireList(umpireIds)) {
    throw new AppError(BASEBALL_ERRORS.GAME_UMPIRES_INVALID, HttpStatus.BAD_REQUEST);
  }
  return umpireIds;
}

/** The new umpire list: the kept umpires in their stored order, then the added ones in the order asked. */
function storedOrder(current: readonly string[], changes: GameUmpireChanges): string[] {
  const kept = new Set(changes.kept);
  return [...current.filter((umpireId) => kept.has(umpireId)), ...changes.added];
}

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

/** A move of the result flow that `GAME_RESULT_TRANSITIONS` does not allow → 409 GAME_STATUS_TRANSITION_INVALID. */
function assertResultTransition(game: GameRecord, status: GameStatus): void {
  if (!canTransition(GAME_RESULT_TRANSITIONS, game.status, status)) {
    throw new AppError(BASEBALL_ERRORS.GAME_STATUS_TRANSITION_INVALID, HttpStatus.CONFLICT);
  }
}

/** A game whose result is in the review flow keeps its schedule → 409 GAME_RESULT_LOCKED. */
function assertNotResultLocked(game: GameRecord): void {
  if (isGameResultLocked(game.status)) throw new AppError(BASEBALL_ERRORS.GAME_RESULT_LOCKED, HttpStatus.CONFLICT);
}

/**
 * Whether an edit only sets a new scorer: a scorer id and nothing else but the revision (no schedule field,
 * no umpires, no reason, and not `null`, since a returned game needs someone to resubmit it). The one
 * edit a `returned` game takes.
 */
function isScorerReassignment(input: UpdateGameInput): boolean {
  const { revision: _revision, scorerId, ...others } = input;
  return typeof scorerId === 'string' && Object.keys(others).length === 0;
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

/** 409 GAME_UMPIRE_BUSY with the clashing game, its tournament and the busy umpire. */
function umpireBusy(clash: GameUmpireConflict): AppError {
  const details: GameUmpireConflictDetails = {
    gameId: clash.id,
    tournamentId: clash.tournamentId,
    umpireId: clash.umpireId,
  };
  return new AppError(BASEBALL_ERRORS.GAME_UMPIRE_BUSY, HttpStatus.CONFLICT, details);
}

function teamEntryNotFound(): AppError {
  return new AppError(BASEBALL_ERRORS.TEAM_ENTRY_NOT_FOUND, HttpStatus.NOT_FOUND);
}
