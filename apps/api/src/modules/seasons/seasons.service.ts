import {
  canTransition,
  SEASON_STATUS_TRANSITIONS,
  SEASON_STATUSES,
  type SeasonStatus,
} from '@baseball-tournaments/contracts/baseball';
import type { PaginatedResponse } from '@baseball-tournaments/contracts/core';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import type { ClientSession } from 'mongoose';
import type { PageRequest } from '../../common/database/page';
import { AppError } from '../../common/errors/app-error';
import type { DomainAuditAction } from '../../core/audit-log/audit-actions';
import { type AuditContext, auditContextFields } from '../../core/audit-log/audit-actor';
import { AuditLogService } from '../../core/audit-log/audit-log.service';
import { TransactionRunner } from '../../core/database/transaction-runner';
import { BASEBALL_AUDIT_ACTIONS } from '../league/baseball-audit-actions';
import { BASEBALL_ERRORS } from '../league/baseball-errors';
import { LeagueContextService } from '../league/league-context.service';
import { toConflict } from '../league/to-conflict';
import { SEASON_USAGE, type SeasonUsage } from './season-usage';
import { SeasonsRepository } from './seasons.repository';
import type { CreateSeasonInput, SeasonListFilter, SeasonRecord, UpdateSeasonInput } from './seasons.types';

/** `entityType` of the audit log entries this service writes. */
export const SEASON_ENTITY_TYPE = 'season';

const OBJECT_ID_PATTERN = /^[0-9a-f]{24}$/i;

/**
 * Business rules of the league's seasons (one per calendar year). It takes plain inputs, string ids
 * and the caller's `AuditContext`, returns plain records and throws `AppError` with a code.
 *
 * Every method takes the league of the route (`leagueId`, the organization) first and passes it to
 * every query, so a season of another league is the same 404 as a missing one. Every write runs in one
 * transaction that first checks that the league exists (a super admin passes the route policy for any
 * id), increases the season's `revision` (write skew guard, see the schema) and ends with its audit
 * entry, which holds field names only, never values. A PATCH that changes nothing writes and records
 * nothing.
 *
 * Status: `planned` → `active` → `finished` (`SEASON_STATUS_TRANSITIONS`), by hand only; nothing
 * closes a season on its own.
 *
 * Errors: missing organization → 404 ORGANIZATION_NOT_FOUND; missing season (or one of another league)
 * → 404 SEASON_NOT_FOUND; duplicate year → 409 SEASON_YEAR_TAKEN; a transition the table does not
 * allow (the same status included) → 409 SEASON_STATUS_TRANSITION_INVALID; delete of a season with
 * tournaments → 409 SEASON_HAS_TOURNAMENTS; `lockOpenSeason` on a finished season → 409 SEASON_FINISHED.
 */
@Injectable()
export class SeasonsService {
  constructor(
    private readonly repository: SeasonsRepository,
    private readonly leagueContext: LeagueContextService,
    private readonly auditLog: AuditLogService,
    private readonly transactions: TransactionRunner,
    @Inject(SEASON_USAGE) private readonly usage: SeasonUsage,
  ) {}

  /** Creates a `planned` season and records `season.created`. */
  async create(leagueId: string, input: CreateSeasonInput, context: AuditContext): Promise<SeasonRecord> {
    try {
      return await this.transactions.run(async (session) => {
        await this.leagueContext.assertLeagueExists(leagueId, session);
        const created = await this.repository.create({ ...input, leagueId }, session);
        const changedFields = [...(input.name === undefined ? [] : ['name']), 'year', 'status'];
        await this.record(BASEBALL_AUDIT_ACTIONS.SEASON_CREATED, leagueId, created.id, context, session, {
          changedFields,
        });
        return created;
      });
    } catch (error) {
      throw toConflict(error, BASEBALL_ERRORS.SEASON_YEAR_TAKEN);
    }
  }

  /** One page of the league's seasons, newest year first, optionally only those with one status. */
  async findPage(
    leagueId: string,
    filter: SeasonListFilter,
    request: PageRequest,
  ): Promise<PaginatedResponse<SeasonRecord>> {
    const { items, total } = await this.repository.findPage(leagueId, filter, request);
    return { items, total, page: request.page, limit: request.limit };
  }

  /** The season, read with `session` when given (a caller's transaction). */
  async findById(leagueId: string, id: string, session?: ClientSession): Promise<SeasonRecord> {
    const found = await this.repository.findById(leagueId, id, session);
    if (found === null) throw seasonNotFound();
    return found;
  }

  /** Sets or removes (`null`) the name and records `season.updated`; an unchanged name writes nothing. */
  async update(leagueId: string, id: string, input: UpdateSeasonInput, context: AuditContext): Promise<SeasonRecord> {
    return this.transactions.run(async (session) => {
      await this.leagueContext.assertLeagueExists(leagueId, session);
      const current = await this.repository.findById(leagueId, id, session);
      if (current === null) throw seasonNotFound();
      if (input.name === undefined || (input.name ?? undefined) === current.name) return current;
      const updated = await this.repository.update(leagueId, current.id, { name: input.name }, session);
      if (updated === null) throw seasonNotFound();
      await this.record(BASEBALL_AUDIT_ACTIONS.SEASON_UPDATED, leagueId, updated.id, context, session, {
        changedFields: ['name'],
      });
      return updated;
    });
  }

  /**
   * Moves the season to `status` when `SEASON_STATUS_TRANSITIONS` allows it and records
   * `season.statusChanged`; otherwise 409 SEASON_STATUS_TRANSITION_INVALID.
   */
  async changeStatus(leagueId: string, id: string, status: SeasonStatus, context: AuditContext): Promise<SeasonRecord> {
    return this.transactions.run(async (session) => {
      await this.leagueContext.assertLeagueExists(leagueId, session);
      const current = await this.repository.findById(leagueId, id, session);
      if (current === null) throw seasonNotFound();
      if (!canTransition(SEASON_STATUS_TRANSITIONS, current.status, status)) {
        throw new AppError(BASEBALL_ERRORS.SEASON_STATUS_TRANSITION_INVALID, HttpStatus.CONFLICT);
      }
      const updated = await this.repository.setStatus(leagueId, current.id, status, session);
      if (updated === null) throw seasonNotFound();
      await this.record(BASEBALL_AUDIT_ACTIONS.SEASON_STATUS_CHANGED, leagueId, updated.id, context, session, {
        changedFields: ['status'],
      });
      return updated;
    });
  }

  /**
   * Deletes a season without tournaments and records `season.deleted`; one with tournaments answers
   * 409 SEASON_HAS_TOURNAMENTS. It increases the season's `revision` before asking `SEASON_USAGE`, all
   * in one transaction, so a tournament created in the season meanwhile (which increases it too) makes
   * one of the two transactions conflict instead of leaving a tournament without its season.
   */
  async delete(leagueId: string, id: string, context: AuditContext): Promise<void> {
    await this.transactions.run(async (session) => {
      await this.leagueContext.assertLeagueExists(leagueId, session);
      const locked = await this.repository.bumpRevision(leagueId, id, session);
      if (locked === null) throw seasonNotFound();
      // The stored id (lowercase), not the path's spelling, goes to the port and the audit log.
      if (await this.usage.hasTournaments(leagueId, locked.id, session)) {
        throw new AppError(BASEBALL_ERRORS.SEASON_HAS_TOURNAMENTS, HttpStatus.CONFLICT);
      }
      if (!(await this.repository.delete(leagueId, locked.id, session))) throw seasonNotFound();
      await this.record(BASEBALL_AUDIT_ACTIONS.SEASON_DELETED, leagueId, locked.id, context, session);
    });
  }

  /**
   * For the modules that write in a season (tournaments), inside their transaction: increases the
   * season's `revision` with `session` (so a concurrent season delete or close conflicts with the
   * caller) and returns the season, whose `year` the caller needs. An invalid id, a missing season or
   * one of another league → 404 SEASON_NOT_FOUND; a `finished` season → 409 SEASON_FINISHED (the
   * caller's transaction aborts, so the increase is not kept).
   */
  async lockOpenSeason(leagueId: string, seasonId: string, session: ClientSession): Promise<SeasonRecord> {
    if (!OBJECT_ID_PATTERN.test(seasonId)) throw seasonNotFound();
    const locked = await this.repository.bumpRevision(leagueId, seasonId, session);
    if (locked === null) throw seasonNotFound();
    if (locked.status === SEASON_STATUSES.FINISHED) {
      throw new AppError(BASEBALL_ERRORS.SEASON_FINISHED, HttpStatus.CONFLICT);
    }
    return locked;
  }

  private async record(
    action: DomainAuditAction,
    leagueId: string,
    seasonId: string,
    context: AuditContext,
    session: ClientSession,
    extra: { readonly changedFields?: readonly string[] } = {},
  ): Promise<void> {
    await this.auditLog.record(
      {
        action,
        ...auditContextFields(context),
        organizationId: leagueId,
        entityType: SEASON_ENTITY_TYPE,
        entityId: seasonId,
        ...extra,
      },
      session,
    );
  }
}

function seasonNotFound(): AppError {
  return new AppError(BASEBALL_ERRORS.SEASON_NOT_FOUND, HttpStatus.NOT_FOUND);
}
