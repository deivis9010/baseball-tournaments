import type { TeamColors } from '@baseball-tournaments/contracts/baseball';
import type { PaginatedResponse } from '@baseball-tournaments/contracts/core';
import { HttpStatus, Injectable } from '@nestjs/common';
import type { ClientSession } from 'mongoose';
import { DuplicateKeyError } from '../../common/database/duplicate-key-error';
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
import { TeamsRepository } from './teams.repository';
import type { CreateTeamInput, TeamListFilter, TeamRecord, UpdateTeamInput } from './teams.types';

/** `entityType` of the audit log entries this service writes. */
export const TEAM_ENTITY_TYPE = 'team';

/** Fields a PATCH may change, in the order `changedFields` lists them. */
const UPDATABLE_FIELDS = ['name', 'slug', 'colors', 'active'] as const;

/**
 * Business rules of the league's teams. It takes plain inputs, string ids and the caller's
 * `AuditContext`, returns plain records and throws `AppError` with a code.
 *
 * Every method takes the league of the route (`leagueId`, the organization) first and passes it to
 * every query, so a team of another league is the same 404 as a missing one. Every write runs in one
 * transaction that first checks that the league exists (a super admin passes the route policy for any
 * id) and ends with its audit entry, which holds field names only, never values.
 *
 * PATCH audit rule: only the fields whose value really changes are written and listed in
 * `changedFields`; a PATCH that changes nothing writes and records nothing. Colors arrive in lowercase,
 * like the stored ones, so `#AABBCC` over `#aabbcc` is no change. When `active` changes the entry is
 * `team.activated` / `team.deactivated` (it wins over `team.updated`) and still lists every changed
 * field; otherwise it is `team.updated`. So one request is one entry.
 *
 * A team is never deleted: it is deactivated (`active: false`).
 *
 * Errors: missing organization → 404 ORGANIZATION_NOT_FOUND; missing team (or one of another league)
 * → 404 TEAM_NOT_FOUND; duplicate name → 409 TEAM_NAME_TAKEN; duplicate slug → 409 TEAM_SLUG_TAKEN.
 */
@Injectable()
export class TeamsService {
  constructor(
    private readonly repository: TeamsRepository,
    private readonly leagueContext: LeagueContextService,
    private readonly auditLog: AuditLogService,
    private readonly transactions: TransactionRunner,
  ) {}

  /** Creates an active team and records `team.created`. */
  async create(leagueId: string, input: CreateTeamInput, context: AuditContext): Promise<TeamRecord> {
    try {
      return await this.transactions.run(async (session) => {
        await this.leagueContext.assertLeagueExists(leagueId, session);
        const created = await this.repository.create({ ...input, leagueId }, session);
        const changedFields = ['name', 'slug', 'colors', 'active'];
        await this.record(BASEBALL_AUDIT_ACTIONS.TEAM_CREATED, leagueId, created.id, context, session, changedFields);
        return created;
      });
    } catch (error) {
      throw toTeamConflict(error);
    }
  }

  /** One page of the league's teams ordered by name, optionally only the active or inactive ones. */
  async findPage(
    leagueId: string,
    filter: TeamListFilter,
    request: PageRequest,
  ): Promise<PaginatedResponse<TeamRecord>> {
    const { items, total } = await this.repository.findPage(leagueId, filter, request);
    return { items, total, page: request.page, limit: request.limit };
  }

  async findById(leagueId: string, id: string): Promise<TeamRecord> {
    const found = await this.repository.findById(leagueId, id);
    if (found === null) throw teamNotFound();
    return found;
  }

  /**
   * Changes the given fields and records one entry (see the PATCH audit rule above). `active: false`
   * deactivates and `active: true` reactivates.
   */
  async update(leagueId: string, id: string, input: UpdateTeamInput, context: AuditContext): Promise<TeamRecord> {
    try {
      return await this.transactions.run(async (session) => {
        await this.leagueContext.assertLeagueExists(leagueId, session);
        const current = await this.repository.findById(leagueId, id, session);
        if (current === null) throw teamNotFound();
        const patch = changesOf(current, input);
        const changedFields = UPDATABLE_FIELDS.filter((field) => patch[field] !== undefined);
        if (changedFields.length === 0) return current;
        const updated = await this.repository.update(leagueId, current.id, patch, session);
        if (updated === null) throw teamNotFound();
        await this.record(actionOf(patch), leagueId, updated.id, context, session, changedFields);
        return updated;
      });
    } catch (error) {
      throw toTeamConflict(error);
    }
  }

  /** The teams of the league with these ids (a missing id or one of another league is left out). */
  async findByIds(leagueId: string, ids: readonly string[]): Promise<TeamRecord[]> {
    return this.repository.findByIds(leagueId, ids);
  }

  /**
   * For the modules that write a reference to a team (team entries), inside their transaction:
   * increases the team's `revision` with `session`, so a concurrent deactivation conflicts with the
   * caller instead of both committing, and returns the team. A missing team or one of another league →
   * 404 TEAM_NOT_FOUND; an inactive one → 409 TEAM_INACTIVE (the caller's transaction aborts, so the
   * increase is not kept).
   */
  async lockActiveTeam(leagueId: string, id: string, session: ClientSession): Promise<TeamRecord> {
    const locked = await this.repository.bumpRevision(leagueId, id, session);
    if (locked === null) throw teamNotFound();
    if (!locked.active) throw new AppError(BASEBALL_ERRORS.TEAM_INACTIVE, HttpStatus.CONFLICT);
    return locked;
  }

  private async record(
    action: DomainAuditAction,
    leagueId: string,
    teamId: string,
    context: AuditContext,
    session: ClientSession,
    changedFields: readonly string[],
  ): Promise<void> {
    await this.auditLog.record(
      {
        action,
        ...auditContextFields(context),
        organizationId: leagueId,
        entityType: TEAM_ENTITY_TYPE,
        entityId: teamId,
        changedFields,
      },
      session,
    );
  }
}

/** True when both have the same colors; an absent `secondary` on both sides counts as equal. */
function sameColors(stored: TeamColors, next: TeamColors): boolean {
  return stored.primary === next.primary && stored.secondary === next.secondary;
}

/** The part of `input` that changes `current`: a field equal to the stored value is dropped. */
function changesOf(current: TeamRecord, input: UpdateTeamInput): UpdateTeamInput {
  return {
    ...(input.name !== undefined && input.name !== current.name ? { name: input.name } : {}),
    ...(input.slug !== undefined && input.slug !== current.slug ? { slug: input.slug } : {}),
    ...(input.colors !== undefined && !sameColors(current.colors, input.colors) ? { colors: input.colors } : {}),
    ...(input.active !== undefined && input.active !== current.active ? { active: input.active } : {}),
  };
}

/** `team.activated` / `team.deactivated` when `active` changes, else `team.updated`. */
function actionOf(patch: UpdateTeamInput): DomainAuditAction {
  if (patch.active === true) return BASEBALL_AUDIT_ACTIONS.TEAM_ACTIVATED;
  if (patch.active === false) return BASEBALL_AUDIT_ACTIONS.TEAM_DEACTIVATED;
  return BASEBALL_AUDIT_ACTIONS.TEAM_UPDATED;
}

function teamNotFound(): AppError {
  return new AppError(BASEBALL_ERRORS.TEAM_NOT_FOUND, HttpStatus.NOT_FOUND);
}

/** A 409 for a duplicate slug or name (by the fields of the violated index); any other error as it is. */
function toTeamConflict(error: unknown): unknown {
  if (error instanceof DuplicateKeyError && error.fields.includes('slug')) {
    return toConflict(error, BASEBALL_ERRORS.TEAM_SLUG_TAKEN);
  }
  return toConflict(error, BASEBALL_ERRORS.TEAM_NAME_TAKEN);
}
