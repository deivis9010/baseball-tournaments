import {
  ERROR_CODES,
  type ErrorCode,
  type PaginatedResponse,
  USER_STATUSES,
  type ValidationErrorDetails,
} from '@baseball-tournaments/contracts/core';
import { HttpStatus, Injectable } from '@nestjs/common';
import type { ClientSession } from 'mongoose';
import { DuplicateKeyError } from '../../common/database/duplicate-key-error';
import type { Page, PageRequest } from '../../common/database/page';
import { AppError } from '../../common/errors/app-error';
import { CORE_AUDIT_ACTIONS } from '../audit-log/audit-actions';
import { type AuditContext, auditContextFields } from '../audit-log/audit-actor';
import { AuditLogService } from '../audit-log/audit-log.service';
import { TransactionRunner } from '../database/transaction-runner';
import { UsersRepository } from '../users/users.repository';
import { MembershipsRepository } from './memberships.repository';
import { ORGANIZATION_ROLE_CONSTRAINT, OrganizationRoles } from './organization-roles';
import { OrganizationsRepository } from './organizations.repository';
import type { UserRecord } from '../users/users.types';
import type {
  ActiveAccountRecord,
  ActiveMembershipRecord,
  CreateMembershipInput,
  CreateOrganizationInput,
  DelegatedMembershipFilter,
  DelegatedMembershipInput,
  DelegatedMembershipRecord,
  MembershipRecord,
  MembershipAccountRecord,
  MembershipWithAccountRecord,
  OrganizationRecord,
  PublicAccountRecord,
  RoleMemberRecord,
  UpdateOrganizationInput,
} from './organizations.types';

/** Field reported when a membership role is not registered; the name used by the request body. */
export const MEMBERSHIP_ROLE_FIELD = 'role';

/** Fields a PATCH may change, in the order `changedFields` lists them. */
const UPDATABLE_ORGANIZATION_FIELDS = ['name', 'slug'] as const satisfies readonly (keyof UpdateOrganizationInput)[];

/**
 * The most memberships of one role `listMembershipsOfRole` reads: a bound on an unpaged list. A league has
 * a handful of scorers; a role with more members needs a paged list instead.
 */
export const ROLE_MEMBERS_LIMIT = 500;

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
 * Delegation: an organization admin grants and revokes the delegable roles (`OrganizationRoles`) through
 * a domain endpoint, which checks its own resource and passes the scope; the core never knows what a
 * scope means. The account is named by its exact email; a missing or inactive account is the same 404
 * USER_NOT_FOUND, so the answer does not tell them apart. Those methods only see the memberships of the
 * given role and scope: any other one answers 404 MEMBERSHIP_NOT_FOUND, like a missing one. A role that
 * is not delegable is a 403 FORBIDDEN (fail closed: a domain endpoint can never grant an admin role).
 * They accept the caller's `session`, so the domain checks its resource in the same transaction.
 *
 * Errors: missing organization → 404 ORGANIZATION_NOT_FOUND; duplicate slug (create or update) → 409
 * ORGANIZATION_SLUG_TAKEN; unregistered role → 400 VALIDATION_FAILED on `role`; missing account → 404
 * USER_NOT_FOUND; inactive account (super admin route) → 409 USER_INACTIVE; duplicate membership → 409
 * MEMBERSHIP_EXISTS; missing membership → 404
 * MEMBERSHIP_NOT_FOUND; role not delegable → 403 FORBIDDEN. A Mongoose `ValidationError` propagates
 * (400 from the filter).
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

  /**
   * Renames an organization or changes its slug, in one transaction: reads it (404
   * ORGANIZATION_NOT_FOUND), keeps only the fields that really change and, when one does, writes them and
   * records `organization.updated` with their names (never the old or new values). A PATCH that changes
   * nothing (its own slug included) returns the organization as it is: nothing written, nothing audited.
   * A slug of another organization → 409 ORGANIZATION_SLUG_TAKEN.
   */
  async updateOrganization(
    id: string,
    input: UpdateOrganizationInput,
    context: AuditContext,
  ): Promise<OrganizationRecord> {
    try {
      return await this.transactions.run(async (session) => {
        const current = await this.organizations.findById(id, session);
        if (current === null) throw organizationNotFound();
        const patch = organizationChangesOf(current, input);
        const changedFields = UPDATABLE_ORGANIZATION_FIELDS.filter((field) => patch[field] !== undefined);
        if (changedFields.length === 0) return current;
        const updated = await this.organizations.update(current.id, patch, session);
        if (updated === null) throw organizationNotFound();
        await this.auditLog.record(
          {
            action: CORE_AUDIT_ACTIONS.ORGANIZATION_UPDATED,
            ...auditContextFields(context),
            organizationId: updated.id,
            entityType: ORGANIZATION_ENTITY_TYPE,
            entityId: updated.id,
            changedFields,
          },
          session,
        );
        return updated;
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
   * before anything is read; the organization and the account are read inside the transaction. Errors in
   * this order: unregistered role (400) → missing organization (404) → missing account (404) → inactive
   * account (409 USER_INACTIVE) → duplicate (409 MEMBERSHIP_EXISTS). Only a super admin reaches this
   * method and already lists the accounts, so telling an inactive account apart leaks nothing. A refusal
   * aborts the transaction: nothing is written and nothing is audited (a precondition the admin sees in
   * the list, like `UserAdministrationService.createResetLink`).
   *
   * Race safety: a deactivation committing between the read and the insert would leave an inactive
   * account with a new membership, because inserting a membership does not touch the account. So this
   * one writes the account (`claimActive`) before inserting: both transactions write the same document,
   * one gets a write conflict and is retried on a fresh snapshot. If the deactivation committed first, the
   * retry sees the account inactive (409); if this one did, the membership predates the deactivation, and
   * the session guard already ignores the memberships of an inactive account.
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
        const user = await this.users.findById(input.userId, session);
        if (user === null) throw userNotFound();
        if (user.status !== USER_STATUSES.ACTIVE || !(await this.users.claimActive(user.id, session))) {
          throw new AppError(ERROR_CODES.USER_INACTIVE, HttpStatus.CONFLICT);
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

  /**
   * An organization admin gives the account with `input.email` a delegable role with the scope the
   * domain chose, and records `membership.created` (field names only: never the email). Runs in the
   * caller's `session` when given, otherwise in a transaction of its own.
   */
  async addDelegatedMembership(
    organizationId: string,
    input: DelegatedMembershipInput,
    context: AuditContext,
    session?: ClientSession,
  ): Promise<DelegatedMembershipRecord> {
    this.assertDelegableRole(input.role);
    try {
      return await this.inTransaction(session, async (active) => {
        if ((await this.organizations.findById(organizationId, active)) === null) throw organizationNotFound();
        const user = await this.users.findByEmail(input.email, active);
        // The same answer for a missing and an inactive account (OWASP A07: no account enumeration detail).
        if (user?.status !== USER_STATUSES.ACTIVE) throw userNotFound();
        const created = await this.memberships.create(
          {
            userId: user.id,
            organizationId,
            role: input.role,
            ...(input.scope === undefined ? {} : { scope: input.scope }),
          },
          active,
        );
        await this.auditLog.record(
          {
            action: CORE_AUDIT_ACTIONS.MEMBERSHIP_CREATED,
            ...auditContextFields(context),
            organizationId,
            entityType: MEMBERSHIP_ENTITY_TYPE,
            entityId: created.id,
            changedFields: created.scope === undefined ? ['userId', 'role'] : ['userId', 'role', 'scope'],
          },
          active,
        );
        return withAccount(created, user);
      });
    } catch (error) {
      throw toConflict(error, ERROR_CODES.MEMBERSHIP_EXISTS);
    }
  }

  /**
   * The active account with `email`, for an organization admin to check before delegating a role. A missing
   * or inactive account is the same 404 USER_NOT_FOUND as in `addDelegatedMembership`. Reads only.
   */
  async findActiveAccount(organizationId: string, email: string): Promise<ActiveAccountRecord> {
    if ((await this.organizations.findById(organizationId)) === null) throw organizationNotFound();
    const user = await this.users.findByEmail(email);
    if (user?.status !== USER_STATUSES.ACTIVE) throw userNotFound();
    return {
      id: user.id,
      email: user.email,
      ...(user.displayName === undefined ? {} : { displayName: user.displayName }),
    };
  }

  /**
   * An organization admin removes a membership of the delegable role and scope of `filter` and records
   * `membership.deleted`. A membership of another organization, role or scope is not touched: 404
   * MEMBERSHIP_NOT_FOUND, like a missing one (no IDOR through the delegation route).
   */
  async removeDelegatedMembership(
    organizationId: string,
    membershipId: string,
    filter: DelegatedMembershipFilter,
    context: AuditContext,
    session?: ClientSession,
  ): Promise<void> {
    this.assertDelegableRole(filter.role);
    await this.inTransaction(session, async (active) => {
      const deleted = await this.memberships.deleteMatching(organizationId, membershipId, filter, active);
      if (deleted === null) throw new AppError(ERROR_CODES.MEMBERSHIP_NOT_FOUND, HttpStatus.NOT_FOUND);
      await this.auditLog.record(
        {
          action: CORE_AUDIT_ACTIONS.MEMBERSHIP_DELETED,
          ...auditContextFields(context),
          organizationId,
          entityType: MEMBERSHIP_ENTITY_TYPE,
          entityId: deleted.id,
        },
        active,
      );
    });
  }

  /**
   * One page of the memberships of a delegable role and scope in the organization, oldest first, each
   * with its account (email, display name, active). Two queries per page. The domain checks that the
   * organization and its resource exist before calling it.
   */
  async listDelegatedMemberships(
    organizationId: string,
    filter: DelegatedMembershipFilter,
    request: PageRequest,
  ): Promise<PaginatedResponse<DelegatedMembershipRecord>> {
    this.assertDelegableRole(filter.role);
    const page = await this.memberships.findPageMatching(organizationId, filter, request);
    return this.withAccounts(page, request);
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

  /**
   * One page of every membership of an organization, oldest first, each with its account (email,
   * display name, active). Platform administration only: the controller lets only a super admin in,
   * because the board of the organization must not see the emails. Two queries per page; a missing
   * organization is a 404 ORGANIZATION_NOT_FOUND.
   */
  async listMembershipsWithAccounts(
    organizationId: string,
    request: PageRequest,
  ): Promise<PaginatedResponse<MembershipWithAccountRecord>> {
    if ((await this.organizations.findById(organizationId)) === null) throw organizationNotFound();
    const page = await this.memberships.findPageByOrganization(organizationId, request);
    return this.withAccounts(page, request);
  }

  /**
   * Whether `userId` holds a membership of `role` (any scope) in `organizationId` and its account is
   * active, for a domain write that names a member (for example the scorer of a game), inside the
   * caller's transaction. The role is opaque. A missing or deactivated account, or a membership of
   * another organization or role, is `false`; the caller decides the error.
   */
  async hasActiveMembership(
    organizationId: string,
    userId: string,
    role: string,
    session?: ClientSession,
  ): Promise<boolean> {
    if (!(await this.memberships.existsWithRole(organizationId, userId, role, session))) return false;
    const user = await this.users.findById(userId, session);
    return user?.status === USER_STATUSES.ACTIVE;
  }

  /**
   * The active accounts holding a membership of `role` (any scope) in `organizationId`, each once, sorted
   * by display name (accounts without one after the others), then by email, so the order is stable. At
   * most `ROLE_MEMBERS_LIMIT` memberships are read. Two queries; the domain checks that the organization
   * exists first. Only the public fields of each account (`withAccount`'s), never the membership itself.
   */
  async listMembershipsOfRole(organizationId: string, role: string): Promise<RoleMemberRecord[]> {
    const memberships = await this.memberships.findByOrganizationAndRole(organizationId, role, ROLE_MEMBERS_LIMIT);
    const accounts = await this.findAccounts([...new Set(memberships.map(({ userId }) => userId))]);
    return accounts
      .filter(({ active }) => active)
      .map(({ id, email, displayName }) => ({
        userId: id,
        email,
        ...(displayName === undefined ? {} : { displayName }),
      }))
      .sort(byNameThenEmail);
  }

  /**
   * The public fields (email, display name, active) of the accounts among `userIds`, in no particular
   * order; an unknown id is left out. For a domain document that references an account (the scorer of
   * a game), so the domain never reads the users collection itself.
   */
  async findAccounts(userIds: readonly string[], session?: ClientSession): Promise<PublicAccountRecord[]> {
    const users = await this.users.findByIds(userIds, session);
    return users.map((user) => ({ id: user.id, ...publicAccountOf(user) }));
  }

  /**
   * A page of memberships with their accounts, read in one more query by the page's account ids. A
   * membership whose account is missing fails the whole page (see `withAccount`): skipping it would
   * make the items disagree with `total`.
   */
  private async withAccounts(
    { items, total }: Page<MembershipRecord>,
    request: PageRequest,
  ): Promise<PaginatedResponse<MembershipWithAccountRecord>> {
    const accounts = await this.users.findByIds([...new Set(items.map(({ userId }) => userId))]);
    const byId = new Map(accounts.map((account) => [account.id, account]));
    return {
      items: items.map((membership) => withAccount(membership, byId.get(membership.userId))),
      total,
      page: request.page,
      limit: request.limit,
    };
  }

  /** Throws 403 FORBIDDEN when an organization admin may not grant or revoke `role`. */
  private assertDelegableRole(role: string): void {
    if (!this.roles.isDelegableRole(role)) throw new AppError(ERROR_CODES.FORBIDDEN, HttpStatus.FORBIDDEN);
  }

  /** Runs `work` in the caller's transaction when there is one, otherwise in a new one. */
  private inTransaction<T>(
    session: ClientSession | undefined,
    work: (session: ClientSession) => Promise<T>,
  ): Promise<T> {
    return session === undefined ? this.transactions.run(work) : work(session);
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

function userNotFound(): AppError {
  return new AppError(ERROR_CODES.USER_NOT_FOUND, HttpStatus.NOT_FOUND);
}

/**
 * The membership with the public fields of its account. Accounts are never deleted and the membership
 * was written for an existing one, so a missing account is a broken invariant (500), not a client error.
 */
function withAccount(membership: MembershipRecord, user: UserRecord | undefined): MembershipWithAccountRecord {
  if (user === undefined) throw new Error('A membership points to a missing account');
  return { ...membership, account: publicAccountOf(user) };
}

/** The fields of an account a membership list may show: email, display name, active. */
function publicAccountOf(user: UserRecord): MembershipAccountRecord {
  return {
    email: user.email,
    ...(user.displayName === undefined ? {} : { displayName: user.displayName }),
    active: user.status === USER_STATUSES.ACTIVE,
  };
}

/** By display name (accounts without one last), then by email; base letters, case ignored. */
function byNameThenEmail(a: RoleMemberRecord, b: RoleMemberRecord): number {
  if (a.displayName !== b.displayName) {
    if (a.displayName === undefined) return 1;
    if (b.displayName === undefined) return -1;
    const byName = a.displayName.localeCompare(b.displayName, undefined, { sensitivity: 'base' });
    if (byName !== 0) return byName;
  }
  return a.email.localeCompare(b.email);
}

/**
 * The part of `input` that changes `current`, compared in the stored form (name trimmed, slug trimmed
 * and lowercase): a field equal to the stored value is dropped.
 */
function organizationChangesOf(current: OrganizationRecord, input: UpdateOrganizationInput): UpdateOrganizationInput {
  const name = input.name?.trim();
  const slug = input.slug?.trim().toLowerCase();
  return {
    ...(name !== undefined && name !== current.name ? { name } : {}),
    ...(slug !== undefined && slug !== current.slug ? { slug } : {}),
  };
}

function organizationNotFound(): AppError {
  return new AppError(ERROR_CODES.ORGANIZATION_NOT_FOUND, HttpStatus.NOT_FOUND);
}

/** A 409 with `code` for a unique index violation; any other error as it is. */
function toConflict(error: unknown, code: ErrorCode): unknown {
  return error instanceof DuplicateKeyError ? new AppError(code, HttpStatus.CONFLICT) : error;
}
