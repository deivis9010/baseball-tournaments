import type { PaginatedResponse } from '@baseball-tournaments/contracts/core';
import { HttpStatus, Injectable } from '@nestjs/common';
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
import { UmpiresRepository } from './umpires.repository';
import type { CreateUmpireInput, UmpireListFilter, UmpireRecord, UpdateUmpireInput } from './umpires.types';

/** `entityType` of the audit log entries this service writes. */
export const UMPIRE_ENTITY_TYPE = 'umpire';

/** Fields a PATCH may change, in the order `changedFields` lists them. */
const UPDATABLE_FIELDS = ['name', 'active'] as const;

const OBJECT_ID_PATTERN = /^[0-9a-f]{24}$/i;

/**
 * Business rules of the league's umpire catalog. It takes plain inputs, string ids and the caller's
 * `AuditContext`, returns plain records and throws `AppError` with a code.
 *
 * Every method takes the league of the route (`leagueId`, the organization) first and passes it to
 * every query, so an umpire of another league is the same 404 as a missing one. Every write runs in one
 * transaction that first checks that the league exists (a super admin passes the route policy for any
 * id) and ends with its audit entry, which holds field names only, never values.
 *
 * PATCH audit rule: only the fields whose value really changes are written and listed in
 * `changedFields`; a PATCH that changes nothing writes and records nothing. When `active` changes the
 * entry is `umpire.activated` / `umpire.deactivated` (it wins over `umpire.updated`) and still lists
 * every changed field; otherwise it is `umpire.updated`. So one request is one entry.
 *
 * An umpire is never deleted: it is deactivated (`active: false`).
 *
 * Errors: missing organization → 404 ORGANIZATION_NOT_FOUND; missing umpire (or one of another league)
 * → 404 UMPIRE_NOT_FOUND; duplicate name → 409 UMPIRE_NAME_TAKEN; locking an inactive umpire → 409
 * UMPIRE_INACTIVE.
 */
@Injectable()
export class UmpiresService {
  constructor(
    private readonly repository: UmpiresRepository,
    private readonly leagueContext: LeagueContextService,
    private readonly auditLog: AuditLogService,
    private readonly transactions: TransactionRunner,
  ) {}

  /** Creates an active umpire and records `umpire.created`. */
  async create(leagueId: string, input: CreateUmpireInput, context: AuditContext): Promise<UmpireRecord> {
    try {
      return await this.transactions.run(async (session) => {
        await this.leagueContext.assertLeagueExists(leagueId, session);
        const created = await this.repository.create({ ...input, leagueId }, session);
        await this.record(BASEBALL_AUDIT_ACTIONS.UMPIRE_CREATED, leagueId, created.id, context, session, [
          'name',
          'active',
        ]);
        return created;
      });
    } catch (error) {
      throw toConflict(error, BASEBALL_ERRORS.UMPIRE_NAME_TAKEN);
    }
  }

  /** One page of the league's umpires ordered by name, optionally only the active or inactive ones. */
  async findPage(
    leagueId: string,
    filter: UmpireListFilter,
    request: PageRequest,
  ): Promise<PaginatedResponse<UmpireRecord>> {
    const { items, total } = await this.repository.findPage(leagueId, filter, request);
    return { items, total, page: request.page, limit: request.limit };
  }

  async findById(leagueId: string, id: string): Promise<UmpireRecord> {
    const found = await this.repository.findById(leagueId, id);
    if (found === null) throw umpireNotFound();
    return found;
  }

  /**
   * Changes the given fields and records one entry (see the PATCH audit rule above). `active: false`
   * deactivates and `active: true` reactivates.
   */
  async update(leagueId: string, id: string, input: UpdateUmpireInput, context: AuditContext): Promise<UmpireRecord> {
    try {
      return await this.transactions.run(async (session) => {
        await this.leagueContext.assertLeagueExists(leagueId, session);
        const current = await this.repository.findById(leagueId, id, session);
        if (current === null) throw umpireNotFound();
        const patch = changesOf(current, input);
        const changedFields = UPDATABLE_FIELDS.filter((field) => patch[field] !== undefined);
        if (changedFields.length === 0) return current;
        const updated = await this.repository.update(leagueId, current.id, patch, session);
        if (updated === null) throw umpireNotFound();
        await this.record(actionOf(patch), leagueId, updated.id, context, session, changedFields);
        return updated;
      });
    } catch (error) {
      throw toConflict(error, BASEBALL_ERRORS.UMPIRE_NAME_TAKEN);
    }
  }

  /**
   * For the modules that write a reference to an umpire (game assignments), inside their transaction:
   * increases the umpire's `revision` with `session`, so a concurrent deactivation of the umpire
   * conflicts with the caller instead of both committing, and returns the umpire. An invalid id, a
   * missing umpire or one of another league → 404 UMPIRE_NOT_FOUND; an inactive one → 409
   * UMPIRE_INACTIVE (the caller's transaction aborts, so the increase is not kept).
   */
  async lockActiveUmpire(leagueId: string, umpireId: string, session: ClientSession): Promise<UmpireRecord> {
    const locked = await this.lockUmpire(leagueId, umpireId, session);
    if (!locked.active) throw new AppError(BASEBALL_ERRORS.UMPIRE_INACTIVE, HttpStatus.CONFLICT);
    return locked;
  }

  /**
   * The same lock without the `active` check, for an umpire the caller already references (an umpire
   * kept on a game whose start moves): two transactions that put the same umpire in overlapping games
   * conflict on it, whether it is still active or not. An invalid id, a missing umpire or one of another
   * league → 404 UMPIRE_NOT_FOUND.
   */
  async lockUmpire(leagueId: string, umpireId: string, session: ClientSession): Promise<UmpireRecord> {
    if (!OBJECT_ID_PATTERN.test(umpireId)) throw umpireNotFound();
    const locked = await this.repository.bumpRevision(leagueId, umpireId, session);
    if (locked === null) throw umpireNotFound();
    return locked;
  }

  /**
   * For the modules that show umpires (the games): the umpires of the league among `ids`, active or not,
   * in no particular order. An unknown id or one of another league is left out.
   */
  findByIds(leagueId: string, ids: readonly string[], session?: ClientSession): Promise<UmpireRecord[]> {
    return this.repository.findByIds(leagueId, ids, session);
  }

  private async record(
    action: DomainAuditAction,
    leagueId: string,
    umpireId: string,
    context: AuditContext,
    session: ClientSession,
    changedFields: readonly string[],
  ): Promise<void> {
    await this.auditLog.record(
      {
        action,
        ...auditContextFields(context),
        organizationId: leagueId,
        entityType: UMPIRE_ENTITY_TYPE,
        entityId: umpireId,
        changedFields,
      },
      session,
    );
  }
}

/** The part of `input` that changes `current`: a field equal to the stored value is dropped. */
function changesOf(current: UmpireRecord, input: UpdateUmpireInput): UpdateUmpireInput {
  return {
    ...(input.name !== undefined && input.name !== current.name ? { name: input.name } : {}),
    ...(input.active !== undefined && input.active !== current.active ? { active: input.active } : {}),
  };
}

/** `umpire.activated` / `umpire.deactivated` when `active` changes, else `umpire.updated`. */
function actionOf(patch: UpdateUmpireInput): DomainAuditAction {
  if (patch.active === true) return BASEBALL_AUDIT_ACTIONS.UMPIRE_ACTIVATED;
  if (patch.active === false) return BASEBALL_AUDIT_ACTIONS.UMPIRE_DEACTIVATED;
  return BASEBALL_AUDIT_ACTIONS.UMPIRE_UPDATED;
}

function umpireNotFound(): AppError {
  return new AppError(BASEBALL_ERRORS.UMPIRE_NOT_FOUND, HttpStatus.NOT_FOUND);
}
