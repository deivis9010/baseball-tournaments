import type { PaginatedResponse } from '@baseball-tournaments/contracts/core';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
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
import { CategoriesRepository } from './categories.repository';
import type { CategoryListFilter, CategoryRecord, CreateCategoryInput, UpdateCategoryInput } from './categories.types';
import { CATEGORY_USAGE, type CategoryUsage } from './category-usage';

/** `entityType` of the audit log entries this service writes. */
export const CATEGORY_ENTITY_TYPE = 'category';

/** Fields a PATCH may change, in the order `changedFields` lists them. */
const UPDATABLE_FIELDS = ['name', 'slug', 'description', 'active'] as const;

const OBJECT_ID_PATTERN = /^[0-9a-f]{24}$/i;

/**
 * Business rules of the league's category catalog. It takes plain inputs, string ids and the caller's
 * `AuditContext`, returns plain records and throws `AppError` with a code.
 *
 * Every method takes the league of the route (`leagueId`, the organization) first and passes it to
 * every query, so a category of another league is the same 404 as a missing one. Every write runs in
 * one transaction that first checks that the league exists (a super admin passes the route policy for
 * any id) and ends with its audit entry, which holds field names only, never values.
 *
 * PATCH audit rule: only the fields whose value really changes are written and listed in
 * `changedFields`; a PATCH that changes nothing writes and records nothing. When `active` changes the
 * entry is `category.activated` / `category.deactivated` (it wins over `category.updated`) and still
 * lists every changed field; otherwise it is `category.updated`. So one request is one entry.
 *
 * Errors: missing organization → 404 ORGANIZATION_NOT_FOUND; missing category (or one of another
 * league) → 404 CATEGORY_NOT_FOUND; duplicate name → 409 CATEGORY_NAME_TAKEN; duplicate slug → 409
 * CATEGORY_SLUG_TAKEN; delete of a referenced category → 409 CATEGORY_IN_USE; an inactive category
 * where an active one is needed → 409 CATEGORY_INACTIVE.
 */
@Injectable()
export class CategoriesService {
  constructor(
    private readonly repository: CategoriesRepository,
    private readonly leagueContext: LeagueContextService,
    private readonly auditLog: AuditLogService,
    private readonly transactions: TransactionRunner,
    @Inject(CATEGORY_USAGE) private readonly usage: CategoryUsage,
  ) {}

  /** Creates an active category and records `category.created`. */
  async create(leagueId: string, input: CreateCategoryInput, context: AuditContext): Promise<CategoryRecord> {
    try {
      return await this.transactions.run(async (session) => {
        await this.leagueContext.assertLeagueExists(leagueId, session);
        const created = await this.repository.create({ ...input, leagueId }, session);
        const changedFields = [
          'name',
          ...(input.slug === undefined ? [] : ['slug']),
          ...(input.description === undefined ? [] : ['description']),
          'active',
        ];
        await this.record(BASEBALL_AUDIT_ACTIONS.CATEGORY_CREATED, leagueId, created.id, context, session, {
          changedFields,
        });
        return created;
      });
    } catch (error) {
      throw toCategoryConflict(error);
    }
  }

  /** One page of the league's categories ordered by name, optionally only the active or inactive ones. */
  async findPage(
    leagueId: string,
    filter: CategoryListFilter,
    request: PageRequest,
  ): Promise<PaginatedResponse<CategoryRecord>> {
    const { items, total } = await this.repository.findPage(leagueId, filter, request);
    return { items, total, page: request.page, limit: request.limit };
  }

  async findById(leagueId: string, id: string): Promise<CategoryRecord> {
    const found = await this.repository.findById(leagueId, id);
    if (found === null) throw categoryNotFound();
    return found;
  }

  /**
   * Changes the given fields and records one entry (see the PATCH audit rule above). `active: false`
   * deactivates and `active: true` reactivates.
   */
  async update(
    leagueId: string,
    id: string,
    input: UpdateCategoryInput,
    context: AuditContext,
  ): Promise<CategoryRecord> {
    try {
      return await this.transactions.run(async (session) => {
        await this.leagueContext.assertLeagueExists(leagueId, session);
        const current = await this.repository.findById(leagueId, id, session);
        if (current === null) throw categoryNotFound();
        const patch = changesOf(current, input);
        const changedFields = UPDATABLE_FIELDS.filter((field) => patch[field] !== undefined);
        if (changedFields.length === 0) return current;
        const updated = await this.repository.update(leagueId, id, patch, session);
        if (updated === null) throw categoryNotFound();
        await this.record(actionOf(patch), leagueId, updated.id, context, session, { changedFields });
        return updated;
      });
    } catch (error) {
      throw toCategoryConflict(error);
    }
  }

  /**
   * Deletes a category nothing references and records `category.deleted`; a referenced one answers
   * 409 CATEGORY_IN_USE (deactivate it instead). The usage check and the delete run in one transaction,
   * and the delete writes the category document that tournament writes also write, so a tournament
   * created meanwhile makes one of the two transactions conflict.
   */
  async delete(leagueId: string, id: string, context: AuditContext): Promise<void> {
    await this.transactions.run(async (session) => {
      await this.leagueContext.assertLeagueExists(leagueId, session);
      const found = await this.repository.findById(leagueId, id, session);
      if (found === null) throw categoryNotFound();
      // The stored id (lowercase), not the path's spelling, goes to the port and the audit log.
      if (await this.usage.isInUse(leagueId, found.id, session)) {
        throw new AppError(BASEBALL_ERRORS.CATEGORY_IN_USE, HttpStatus.CONFLICT);
      }
      if (!(await this.repository.delete(leagueId, found.id, session))) throw categoryNotFound();
      await this.record(BASEBALL_AUDIT_ACTIONS.CATEGORY_DELETED, leagueId, found.id, context, session);
    });
  }

  /**
   * For the modules that write a reference to a category (tournaments), inside their transaction:
   * increases the category's `revision` with `session`, so a concurrent delete or deactivation of the
   * category conflicts with the caller instead of both committing, and returns the category. An invalid
   * id, a missing category or one of another league → 404 CATEGORY_NOT_FOUND; an inactive one → 409
   * CATEGORY_INACTIVE (the caller's transaction aborts, so the increase is not kept).
   */
  async lockActiveCategory(leagueId: string, categoryId: string, session: ClientSession): Promise<CategoryRecord> {
    if (!OBJECT_ID_PATTERN.test(categoryId)) throw categoryNotFound();
    const locked = await this.repository.bumpRevision(leagueId, categoryId, session);
    if (locked === null) throw categoryNotFound();
    if (!locked.active) throw new AppError(BASEBALL_ERRORS.CATEGORY_INACTIVE, HttpStatus.CONFLICT);
    return locked;
  }

  private async record(
    action: DomainAuditAction,
    leagueId: string,
    categoryId: string,
    context: AuditContext,
    session: ClientSession,
    extra: { readonly changedFields?: readonly string[] } = {},
  ): Promise<void> {
    await this.auditLog.record(
      {
        action,
        ...auditContextFields(context),
        organizationId: leagueId,
        entityType: CATEGORY_ENTITY_TYPE,
        entityId: categoryId,
        ...extra,
      },
      session,
    );
  }
}

/**
 * The part of `input` that changes `current`: a field equal to the stored value is dropped, and
 * removing (`null`) a field the category does not have is no change either.
 */
function changesOf(current: CategoryRecord, input: UpdateCategoryInput): UpdateCategoryInput {
  const differs = (stored: string | undefined, next: string | null | undefined): boolean =>
    next !== undefined && (next ?? undefined) !== stored;
  return {
    ...(input.name !== undefined && input.name !== current.name ? { name: input.name } : {}),
    ...(differs(current.slug, input.slug) ? { slug: input.slug } : {}),
    ...(differs(current.description, input.description) ? { description: input.description } : {}),
    ...(input.active !== undefined && input.active !== current.active ? { active: input.active } : {}),
  };
}

/** `category.activated` / `category.deactivated` when `active` changes, else `category.updated`. */
function actionOf(patch: UpdateCategoryInput): DomainAuditAction {
  if (patch.active === true) return BASEBALL_AUDIT_ACTIONS.CATEGORY_ACTIVATED;
  if (patch.active === false) return BASEBALL_AUDIT_ACTIONS.CATEGORY_DEACTIVATED;
  return BASEBALL_AUDIT_ACTIONS.CATEGORY_UPDATED;
}

function categoryNotFound(): AppError {
  return new AppError(BASEBALL_ERRORS.CATEGORY_NOT_FOUND, HttpStatus.NOT_FOUND);
}

/** A 409 for a duplicate slug or name (by the fields of the violated index); any other error as it is. */
function toCategoryConflict(error: unknown): unknown {
  if (error instanceof DuplicateKeyError && error.fields.includes('slug')) {
    return toConflict(error, BASEBALL_ERRORS.CATEGORY_SLUG_TAKEN);
  }
  return toConflict(error, BASEBALL_ERRORS.CATEGORY_NAME_TAKEN);
}
