import {
  canTransition,
  TOURNAMENT_STATUS_TRANSITIONS,
  TOURNAMENT_STATUSES,
  type TournamentStatus,
  validateTournamentDates,
} from '@baseball-tournaments/contracts/baseball';
import type { PaginatedResponse } from '@baseball-tournaments/contracts/core';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import type { ClientSession } from 'mongoose';
import { DuplicateKeyError } from '../../common/database/duplicate-key-error';
import type { PageRequest } from '../../common/database/page';
import { AppError } from '../../common/errors/app-error';
import { Clock } from '../../common/time/clock';
import type { DomainAuditAction } from '../../core/audit-log/audit-actions';
import { type AuditContext, auditContextFields } from '../../core/audit-log/audit-actor';
import { AuditLogService } from '../../core/audit-log/audit-log.service';
import { TransactionRunner } from '../../core/database/transaction-runner';
import { CategoriesService } from '../categories/categories.service';
import { BASEBALL_AUDIT_ACTIONS } from '../league/baseball-audit-actions';
import { BASEBALL_ERRORS } from '../league/baseball-errors';
import { LeagueContextService } from '../league/league-context.service';
import { toConflict } from '../league/to-conflict';
import { SeasonsService } from '../seasons/seasons.service';
import { diffSettings, noSettingChanges } from './tournament-settings-diff';
import { TOURNAMENT_TEAM_USAGE, type TournamentTeamUsage } from './tournament-team-usage';
import { TournamentsRepository } from './tournaments.repository';
import type {
  ChangeSettingsInput,
  CreateTournamentInput,
  TournamentListFilter,
  TournamentRecord,
  UpdateTournamentInput,
} from './tournaments.types';

/** `entityType` of the audit log entries this service writes. */
export const TOURNAMENT_ENTITY_TYPE = 'tournament';

/** Fields a new tournament stores, in the order `changedFields` lists them. */
const CREATED_FIELDS = [
  'seasonId',
  'categoryId',
  'name',
  'slug',
  'sport',
  'status',
  'startsOn',
  'endsOn',
  'settings',
] as const;

/** Fields a PATCH may change, in the order `changedFields` lists them. */
const UPDATABLE_FIELDS = ['name', 'slug', 'categoryId', 'startsOn', 'endsOn'] as const;

/** `reason` of the audit entry of a settings change: a code; the free-text reason stays in `changeHistory`. */
export const SETTINGS_CHANGE_AUDIT_REASON = 'settingsChange';

/** Statuses whose settings no longer change. */
const CLOSED_STATUSES: readonly TournamentStatus[] = [TOURNAMENT_STATUSES.FINISHED, TOURNAMENT_STATUSES.CANCELLED];

/** Statuses of a tournament whose games may still change (the complement of `CLOSED_STATUSES`). */
const OPEN_STATUSES: readonly TournamentStatus[] = [TOURNAMENT_STATUSES.DRAFT, TOURNAMENT_STATUSES.ACTIVE];

/**
 * Business rules of the league's tournaments (one category in one season). It takes plain inputs,
 * string ids and the caller's `AuditContext`, returns plain records and throws `AppError` with a code.
 *
 * Every method takes the league of the route (`leagueId`, the organization) first and passes it to
 * every query, so a tournament of another league is the same 404 as a missing one. Every write runs in
 * one transaction that first checks that the league exists (a super admin passes the route policy for
 * any id) and ends with its audit entry, which holds field names only, never values.
 *
 * Write skew guards: creating a tournament locks its season (`lockOpenSeason`) and its category
 * (`lockActiveCategory`), and a PATCH that changes the category locks the new one. A lock increases the
 * referenced document's `revision` in this transaction, so a concurrent delete of that season or
 * category, a season close or a category deactivation conflicts with it and one side is retried.
 *
 * Dates: `validateTournamentDates` against the season's year, the same rule the web uses.
 *
 * Errors: missing organization → 404 ORGANIZATION_NOT_FOUND; missing tournament (or one of another
 * league) → 404 TOURNAMENT_NOT_FOUND; season or category missing or of another league → 404
 * SEASON_NOT_FOUND / CATEGORY_NOT_FOUND; creating in a finished season → 409 SEASON_FINISHED; an
 * inactive category → 409 CATEGORY_INACTIVE; dates → 400 with the code of `validateTournamentDates`;
 * duplicate slug in the league → 409 TOURNAMENT_SLUG_TAKEN; duplicate name in the season → 409
 * TOURNAMENT_NAME_TAKEN; a transition the table does not allow → 409 TOURNAMENT_STATUS_TRANSITION_INVALID;
 * deleting a tournament that is not a draft → 409 TOURNAMENT_NOT_DRAFT; deleting a draft with registered
 * teams → 409 TOURNAMENT_HAS_TEAMS; changing the settings of a
 * `finished` or `cancelled` tournament → 409 TOURNAMENT_CLOSED; a settings change that changes nothing →
 * 400 VALIDATION_FAILED (`atLeastOneField`).
 */
@Injectable()
export class TournamentsService {
  constructor(
    private readonly repository: TournamentsRepository,
    private readonly leagueContext: LeagueContextService,
    private readonly seasons: SeasonsService,
    private readonly categories: CategoriesService,
    @Inject(TOURNAMENT_TEAM_USAGE) private readonly teamUsage: TournamentTeamUsage,
    private readonly auditLog: AuditLogService,
    private readonly transactions: TransactionRunner,
    private readonly clock: Clock,
  ) {}

  /** Creates a `draft` with the default settings in an open season and records `tournament.created`. */
  async create(leagueId: string, input: CreateTournamentInput, context: AuditContext): Promise<TournamentRecord> {
    try {
      return await this.transactions.run(async (session) => {
        await this.leagueContext.assertLeagueExists(leagueId, session);
        const season = await this.seasons.lockOpenSeason(leagueId, input.seasonId, session);
        const category = await this.categories.lockActiveCategory(leagueId, input.categoryId, session);
        assertValidDates(season.year, input.startsOn, input.endsOn);
        // The stored ids (lowercase), not the body's spelling.
        const created = await this.repository.create(
          { ...input, seasonId: season.id, categoryId: category.id, leagueId },
          session,
        );
        await this.record(BASEBALL_AUDIT_ACTIONS.TOURNAMENT_CREATED, leagueId, created.id, context, session, {
          changedFields: CREATED_FIELDS,
        });
        return created;
      });
    } catch (error) {
      throw toTournamentConflict(error);
    }
  }

  /**
   * One page of the league's tournaments, newest `startsOn` first then by name, optionally only those
   * of one season, one category or one status.
   */
  async findPage(
    leagueId: string,
    filter: TournamentListFilter,
    request: PageRequest,
  ): Promise<PaginatedResponse<TournamentRecord>> {
    const { items, total } = await this.repository.findPage(leagueId, filter, request);
    return { items, total, page: request.page, limit: request.limit };
  }

  /** The tournaments of the league with these ids (a missing id or one of another league is left out). */
  findByIds(leagueId: string, ids: readonly string[]): Promise<TournamentRecord[]> {
    return this.repository.findByIds(leagueId, ids);
  }

  /** The ids of the league's open tournaments (`draft` or `active`), where games may still change. */
  findOpenIds(leagueId: string): Promise<string[]> {
    return this.repository.findIdsByStatus(leagueId, OPEN_STATUSES);
  }

  async findById(leagueId: string, id: string): Promise<TournamentRecord> {
    const found = await this.repository.findById(leagueId, id);
    if (found === null) throw tournamentNotFound();
    return found;
  }

  /**
   * Changes the given fields and records `tournament.updated` with the names of those that really
   * change; a PATCH that changes nothing writes and records nothing. A new category must be active (and
   * is locked); a changed date is checked together with the stored other one against the season's year.
   *
   * A tournament of a `finished` season can still be edited (fixing a typo or a date after the close):
   * the rule only forbids creating a tournament in, or moving one to, a finished season, and the season
   * of a tournament never changes.
   */
  async update(
    leagueId: string,
    id: string,
    input: UpdateTournamentInput,
    context: AuditContext,
  ): Promise<TournamentRecord> {
    try {
      return await this.transactions.run(async (session) => {
        await this.leagueContext.assertLeagueExists(leagueId, session);
        const current = await this.repository.findById(leagueId, id, session);
        if (current === null) throw tournamentNotFound();
        const patch = changesOf(current, input);
        const changedFields = UPDATABLE_FIELDS.filter((field) => patch[field] !== undefined);
        if (changedFields.length === 0) return current;
        if (patch.categoryId !== undefined) {
          await this.categories.lockActiveCategory(leagueId, patch.categoryId, session);
        }
        if (patch.startsOn !== undefined || patch.endsOn !== undefined) {
          // The season of a tournament and its year never change, so a plain read is enough.
          const season = await this.seasons.findById(leagueId, current.seasonId, session);
          assertValidDates(season.year, patch.startsOn ?? current.startsOn, patch.endsOn ?? current.endsOn);
        }
        const updated = await this.repository.update(leagueId, current.id, patch, session);
        if (updated === null) throw tournamentNotFound();
        await this.record(BASEBALL_AUDIT_ACTIONS.TOURNAMENT_UPDATED, leagueId, updated.id, context, session, {
          changedFields,
        });
        return updated;
      });
    } catch (error) {
      throw toTournamentConflict(error);
    }
  }

  /**
   * Moves the tournament to `status` when `TOURNAMENT_STATUS_TRANSITIONS` allows it and records
   * `tournament.statusChanged`; otherwise (the same status included) 409
   * TOURNAMENT_STATUS_TRANSITION_INVALID.
   */
  async changeStatus(
    leagueId: string,
    id: string,
    status: TournamentStatus,
    context: AuditContext,
  ): Promise<TournamentRecord> {
    return this.transactions.run(async (session) => {
      await this.leagueContext.assertLeagueExists(leagueId, session);
      const current = await this.repository.findById(leagueId, id, session);
      if (current === null) throw tournamentNotFound();
      if (!canTransition(TOURNAMENT_STATUS_TRANSITIONS, current.status, status)) {
        throw new AppError(BASEBALL_ERRORS.TOURNAMENT_STATUS_TRANSITION_INVALID, HttpStatus.CONFLICT);
      }
      const updated = await this.repository.setStatus(leagueId, current.id, status, session);
      if (updated === null) throw tournamentNotFound();
      await this.record(BASEBALL_AUDIT_ACTIONS.TOURNAMENT_STATUS_CHANGED, leagueId, updated.id, context, session, {
        changedFields: ['status'],
      });
      return updated;
    });
  }

  /**
   * Changes the settings of a `draft` or `active` tournament (409 TOURNAMENT_CLOSED otherwise, whatever
   * the season's status) and keeps one `changeHistory` item per setting that really changes, all with
   * the same instant, the caller as `actorId` and the given reason. Records `tournament.settingsChanged`
   * with the names of those settings and the `settingsChange` reason code, never values or the free
   * text. A request that changes nothing → 400 VALIDATION_FAILED (`atLeastOneField`).
   *
   * The read and the update of the tournament run in one transaction, so two concurrent changes write
   * the same document, one conflicts and is retried, and `from` is always the value it replaced.
   */
  async changeSettings(
    leagueId: string,
    id: string,
    input: ChangeSettingsInput,
    context: AuditContext,
  ): Promise<TournamentRecord> {
    const { actor } = context;
    // The history names a person; only the HTTP route (a signed-in user) changes settings.
    if (actor.type !== 'user') throw new Error('A settings change needs a user actor');
    return this.transactions.run(async (session) => {
      await this.leagueContext.assertLeagueExists(leagueId, session);
      const current = await this.repository.findById(leagueId, id, session);
      if (current === null) throw tournamentNotFound();
      if (CLOSED_STATUSES.includes(current.status)) {
        throw new AppError(BASEBALL_ERRORS.TOURNAMENT_CLOSED, HttpStatus.CONFLICT);
      }
      const drafts = diffSettings(current.settings, input.changes);
      if (drafts.length === 0) throw noSettingChanges();
      const at = this.clock.now();
      const changes = drafts.map((draft) => ({ ...draft, at, actorId: actor.id, reason: input.reason }));
      const updated = await this.repository.applySettingsChanges(leagueId, current.id, changes, session);
      if (updated === null) throw tournamentNotFound();
      await this.record(BASEBALL_AUDIT_ACTIONS.TOURNAMENT_SETTINGS_CHANGED, leagueId, updated.id, context, session, {
        changedFields: drafts.map((draft) => draft.field),
        reason: SETTINGS_CHANGE_AUDIT_REASON,
      });
      return updated;
    });
  }

  /**
   * For the modules that write under a tournament (team entries), inside their transaction: increases
   * the tournament's `revision` with `session`, so a concurrent status change, settings change or delete
   * conflicts with the caller instead of both committing, and returns the tournament. A missing
   * tournament or one of another league → 404 TOURNAMENT_NOT_FOUND; a `finished` or `cancelled` one →
   * 409 TOURNAMENT_CLOSED (the caller's transaction aborts, so the increase is not kept).
   */
  async lockOpenTournament(leagueId: string, id: string, session: ClientSession): Promise<TournamentRecord> {
    const locked = await this.repository.bumpRevision(leagueId, id, session);
    if (locked === null) throw tournamentNotFound();
    if (CLOSED_STATUSES.includes(locked.status)) {
      throw new AppError(BASEBALL_ERRORS.TOURNAMENT_CLOSED, HttpStatus.CONFLICT);
    }
    return locked;
  }

  /**
   * As `lockOpenTournament`, for the one write a `finished` tournament still takes: the board's correction
   * of a published result. Only a `cancelled` tournament → 409 TOURNAMENT_CLOSED (its games no longer
   * count); a missing one or one of another league → 404 TOURNAMENT_NOT_FOUND.
   */
  async lockUncancelledTournament(leagueId: string, id: string, session: ClientSession): Promise<TournamentRecord> {
    const locked = await this.repository.bumpRevision(leagueId, id, session);
    if (locked === null) throw tournamentNotFound();
    if (locked.status === TOURNAMENT_STATUSES.CANCELLED) {
      throw new AppError(BASEBALL_ERRORS.TOURNAMENT_CLOSED, HttpStatus.CONFLICT);
    }
    return locked;
  }

  /**
   * Deletes a `draft` tournament and records `tournament.deleted`; any other status → 409
   * TOURNAMENT_NOT_DRAFT, and a draft with registered teams → 409 TOURNAMENT_HAS_TEAMS (cancel it
   * instead). The checks and the delete run in one transaction. A concurrent status change, or a team
   * registration (which locks the tournament with `lockOpenTournament`), writes the same document, so
   * one of the two conflicts and is retried: no entry is left without its tournament.
   */
  async delete(leagueId: string, id: string, context: AuditContext): Promise<void> {
    await this.transactions.run(async (session) => {
      await this.leagueContext.assertLeagueExists(leagueId, session);
      const found = await this.repository.findById(leagueId, id, session);
      if (found === null) throw tournamentNotFound();
      if (found.status !== TOURNAMENT_STATUSES.DRAFT) {
        throw new AppError(BASEBALL_ERRORS.TOURNAMENT_NOT_DRAFT, HttpStatus.CONFLICT);
      }
      if (await this.teamUsage.hasTeams(leagueId, found.id, session)) {
        throw new AppError(BASEBALL_ERRORS.TOURNAMENT_HAS_TEAMS, HttpStatus.CONFLICT);
      }
      if (!(await this.repository.delete(leagueId, found.id, session))) throw tournamentNotFound();
      await this.record(BASEBALL_AUDIT_ACTIONS.TOURNAMENT_DELETED, leagueId, found.id, context, session);
    });
  }

  private async record(
    action: DomainAuditAction,
    leagueId: string,
    tournamentId: string,
    context: AuditContext,
    session: ClientSession,
    extra: { readonly changedFields?: readonly string[]; readonly reason?: string } = {},
  ): Promise<void> {
    await this.auditLog.record(
      {
        action,
        ...auditContextFields(context),
        organizationId: leagueId,
        entityType: TOURNAMENT_ENTITY_TYPE,
        entityId: tournamentId,
        ...extra,
      },
      session,
    );
  }
}

/** 400 with the code of `validateTournamentDates` when the dates break a rule. */
function assertValidDates(seasonYear: number, startsOn: string, endsOn: string): void {
  const code = validateTournamentDates(seasonYear, startsOn, endsOn);
  if (code !== null) throw new AppError(BASEBALL_ERRORS[code], HttpStatus.BAD_REQUEST);
}

/** The part of `input` that changes `current`; ids compare without case (the stored ones are lowercase). */
function changesOf(current: TournamentRecord, input: UpdateTournamentInput): UpdateTournamentInput {
  const categoryId = input.categoryId?.toLowerCase();
  return {
    ...(input.name !== undefined && input.name !== current.name ? { name: input.name } : {}),
    ...(input.slug !== undefined && input.slug !== current.slug ? { slug: input.slug } : {}),
    ...(categoryId !== undefined && categoryId !== current.categoryId ? { categoryId } : {}),
    ...(input.startsOn !== undefined && input.startsOn !== current.startsOn ? { startsOn: input.startsOn } : {}),
    ...(input.endsOn !== undefined && input.endsOn !== current.endsOn ? { endsOn: input.endsOn } : {}),
  };
}

function tournamentNotFound(): AppError {
  return new AppError(BASEBALL_ERRORS.TOURNAMENT_NOT_FOUND, HttpStatus.NOT_FOUND);
}

/** A 409 for a duplicate slug or name (by the fields of the violated index); any other error as it is. */
function toTournamentConflict(error: unknown): unknown {
  if (error instanceof DuplicateKeyError && error.fields.includes('slug')) {
    return toConflict(error, BASEBALL_ERRORS.TOURNAMENT_SLUG_TAKEN);
  }
  return toConflict(error, BASEBALL_ERRORS.TOURNAMENT_NAME_TAKEN);
}
