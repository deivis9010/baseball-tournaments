import {
  ERROR_CODES,
  type ErrorCode,
  type PaginatedResponse,
  type ValidationErrorDetails,
} from '@baseball-tournaments/contracts/core';
import { HttpStatus, Injectable } from '@nestjs/common';
import type { ClientSession } from 'mongoose';
import { DuplicateKeyError } from '../../common/database/duplicate-key-error';
import type { PageRequest } from '../../common/database/page';
import { AppError } from '../../common/errors/app-error';
import { CORE_AUDIT_ACTIONS } from '../audit-log/audit-actions';
import { type AuditContext, auditContextFields } from '../audit-log/audit-actor';
import { AuditLogService } from '../audit-log/audit-log.service';
import { TransactionRunner } from '../database/transaction-runner';
import { UsersRepository } from '../users/users.repository';
import { MembershipsRepository } from './memberships.repository';
import { ORGANIZATION_ROLE_CONSTRAINT, OrganizationRoles } from './organization-roles';
import { OrganizationsRepository } from './organizations.repository';
import type {
  ActiveMembershipRecord,
  CreateMembershipInput,
  CreateOrganizationInput,
  MembershipRecord,
  OrganizationRecord,
} from './organizations.types';

/** Field reported when a membership role is not registered; the name used by the request body. */
export const MEMBERSHIP_ROLE_FIELD = 'role';

/** `entityType` of the audit log entries this service writes. */
export const ORGANIZATION_ENTITY_TYPE = 'organization';
export const MEMBERSHIP_ENTITY_TYPE = 'membership';

/**
 * Business rules of organizations and memberships. It knows nothing about HTTP or Mongoose models:
 * it takes plain inputs, string ids and the caller's `AuditContext`, returns plain records and throws
 * `AppError` with a code. Every write runs in one transaction with its audit log entry, so a change
 * is never stored without its entry, nor the entry without the change.
 *
 * Roles are opaque strings checked against `OrganizationRoles`, registered by the composition root.
 * Memberships are always addressed inside one organization (OWASP A01): a membership of another
 * organization answers the same 404 as a missing one.
 *
 * Errors: missing organization → 404 ORGANIZATION_NOT_FOUND; duplicate slug → 409
 * ORGANIZATION_SLUG_TAKEN; unregistered role → 400 VALIDATION_FAILED on `role`; missing account → 404
 * USER_NOT_FOUND; duplicate membership → 409 MEMBERSHIP_EXISTS; missing membership → 404
 * MEMBERSHIP_NOT_FOUND. A Mongoose `ValidationError` propagates (400 from the filter).
 */
@Injectable()
export class OrganizationsService {
  constructor(
    private readonly organizations: OrganizationsRepository,
    private readonly memberships: MembershipsRepository,
    private readonly users: UsersRepository,
    private readonly auditLog: AuditLogService,
    private readonly transactions: TransactionRunner,
    private readonly roles: OrganizationRoles,
  ) {}

  /** Creates an active organization and records `organization.created`. */
  async createOrganization(input: CreateOrganizationInput, context: AuditContext): Promise<OrganizationRecord> {
    try {
      return await this.transactions.run(async (session) => {
        const created = await this.organizations.create(input, session);
        await this.auditLog.record(
          {
            action: CORE_AUDIT_ACTIONS.ORGANIZATION_CREATED,
            ...auditContextFields(context),
            organizationId: created.id,
            entityType: ORGANIZATION_ENTITY_TYPE,
            entityId: created.id,
            changedFields: ['name', 'slug', 'status'],
          },
          session,
        );
        return created;
      });
    } catch (error) {
      throw toConflict(error, ERROR_CODES.ORGANIZATION_SLUG_TAKEN);
    }
  }

  /** One page of every organization, oldest first (platform administration). */
  async listOrganizations(request: PageRequest): Promise<PaginatedResponse<OrganizationRecord>> {
    const { items, total } = await this.organizations.findPage(request);
    return { items, total, page: request.page, limit: request.limit };
  }

  /** Pass `session` to read inside a transaction (a domain service checking the organization before a write). */
  async findById(id: string, session?: ClientSession): Promise<OrganizationRecord> {
    const found = await this.organizations.findById(id, session);
    if (found === null) throw organizationNotFound();
    return found;
  }

  async findBySlug(slug: string): Promise<OrganizationRecord> {
    const found = await this.organizations.findBySlug(slug);
    if (found === null) throw organizationNotFound();
    return found;
  }

  /**
   * Gives an account a role in an organization and records `membership.created`. The role is checked
   * before anything is read; the organization and the account are read inside the transaction.
   */
  async addMembership(
    organizationId: string,
    input: CreateMembershipInput,
    context: AuditContext,
  ): Promise<MembershipRecord> {
    this.assertRegisteredRole(input.role);
    try {
      return await this.transactions.run(async (session) => {
        if ((await this.organizations.findById(organizationId, session)) === null) throw organizationNotFound();
        if ((await this.users.findById(input.userId, session)) === null) {
          throw new AppError(ERROR_CODES.USER_NOT_FOUND, HttpStatus.NOT_FOUND);
        }
        const created = await this.memberships.create({ ...input, organizationId }, session);
        await this.auditLog.record(
          {
            action: CORE_AUDIT_ACTIONS.MEMBERSHIP_CREATED,
            ...auditContextFields(context),
            organizationId,
            entityType: MEMBERSHIP_ENTITY_TYPE,
            entityId: created.id,
            changedFields: created.scope === undefined ? ['userId', 'role'] : ['userId', 'role', 'scope'],
          },
          session,
        );
        return created;
      });
    } catch (error) {
      throw toConflict(error, ERROR_CODES.MEMBERSHIP_EXISTS);
    }
  }

  /** Removes a membership of `organizationId` and records `membership.deleted`. */
  async removeMembership(organizationId: string, membershipId: string, context: AuditContext): Promise<void> {
    await this.transactions.run(async (session) => {
      const deleted = await this.memberships.deleteInOrganization(organizationId, membershipId, session);
      if (deleted === null) throw new AppError(ERROR_CODES.MEMBERSHIP_NOT_FOUND, HttpStatus.NOT_FOUND);
      await this.auditLog.record(
        {
          action: CORE_AUDIT_ACTIONS.MEMBERSHIP_DELETED,
          ...auditContextFields(context),
          organizationId,
          entityType: MEMBERSHIP_ENTITY_TYPE,
          entityId: deleted.id,
        },
        session,
      );
    });
  }

  /** Every membership of an account, in one indexed query, whatever the state of its organizations. */
  findMembershipsOfUser(userId: string): Promise<MembershipRecord[]> {
    return this.memberships.findByUser(userId);
  }

  /**
   * The memberships of an account that grant access: only those of active organizations (an inactive
   * organization's members lose access at once). One indexed query; the session guard calls it on
   * every request. Each one carries the name and slug of its organization.
   */
  findActiveMembershipsOfUser(userId: string): Promise<ActiveMembershipRecord[]> {
    return this.memberships.findByUserInActiveOrganizations(userId);
  }

  /** One page of the memberships of an organization, oldest first. */
  async listMemberships(organizationId: string, request: PageRequest): Promise<PaginatedResponse<MembershipRecord>> {
    if ((await this.organizations.findById(organizationId)) === null) throw organizationNotFound();
    const { items, total } = await this.memberships.findPageByOrganization(organizationId, request);
    return { items, total, page: request.page, limit: request.limit };
  }

  /** Throws 400 VALIDATION_FAILED on `role` when the role was not registered at composition. */
  private assertRegisteredRole(role: string): void {
    if (this.roles.isValidRole(role)) return;
    const details: ValidationErrorDetails = {
      fields: [{ field: MEMBERSHIP_ROLE_FIELD, constraints: [ORGANIZATION_ROLE_CONSTRAINT] }],
    };
    throw new AppError(ERROR_CODES.VALIDATION_FAILED, HttpStatus.BAD_REQUEST, details);
  }
}

function organizationNotFound(): AppError {
  return new AppError(ERROR_CODES.ORGANIZATION_NOT_FOUND, HttpStatus.NOT_FOUND);
}

/** A 409 with `code` for a unique index violation; any other error as it is. */
function toConflict(error: unknown, code: ErrorCode): unknown {
  return error instanceof DuplicateKeyError ? new AppError(code, HttpStatus.CONFLICT) : error;
}
