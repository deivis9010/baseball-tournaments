import {
  ERROR_CODES,
  type PaginatedResponse,
  PLATFORM_ROLES,
  USER_STATUSES,
  type UserStatus,
} from '@baseball-tournaments/contracts/core';
import { HttpStatus, Injectable } from '@nestjs/common';
import type { ClientSession } from 'mongoose';
import type { PageRequest } from '../../common/database/page';
import { AppError } from '../../common/errors/app-error';
import { CORE_AUDIT_ACTIONS } from '../audit-log/audit-actions';
import { type AuditContext, auditContextFields } from '../audit-log/audit-actor';
import { AuditLogService } from '../audit-log/audit-log.service';
import { PasswordSetupService } from '../auth/password-setup.service';
import {
  type IssuedPasswordSetupLink,
  PASSWORD_SETUP_PURPOSES,
  type PasswordSetupPurpose,
} from '../auth/password-setup.types';
import { RefreshTokenService } from '../auth/refresh-token.service';
import { TransactionRunner } from '../database/transaction-runner';
import { PlatformLocksRepository } from './platform-locks.repository';
import { PLATFORM_LOCK_KEYS } from './schemas/platform-lock.schema';
import { UsersRepository } from './users.repository';
import { UsersService } from './users.service';
import type { CreateUserInput, UserListFilter, UserRecord } from './users.types';

/** `entityType` of the audit entries this service writes: the account. */
export const USER_ENTITY_TYPE = 'user';

/** `reason` codes of a refused status change (`user.statusChange.failed`). */
export const STATUS_CHANGE_FAILURE_REASONS = {
  LAST_SUPER_ADMIN: 'lastSuperAdmin',
} as const;

/** A new account and the invitation link that lets it set its first password. */
export interface CreatedUser {
  readonly user: UserRecord;
  readonly setupLink: IssuedPasswordSetupLink;
}

/**
 * What the status change transaction decided. A refusal is a value, not an exception thrown inside:
 * nothing was written, and the error is thrown after the transaction.
 */
type StatusChangeOutcome =
  | { readonly kind: 'updated'; readonly user: UserRecord }
  | { readonly kind: 'unchanged'; readonly user: UserRecord }
  | { readonly kind: 'notFound' }
  | { readonly kind: 'lastSuperAdmin' };

/**
 * Platform administration of accounts (super admin only; OWASP A01, A07, A09). It knows nothing about
 * HTTP: the controller passes plain inputs, string ids and the caller's `AuditContext`. Every write
 * runs in one transaction with its audit entries.
 *
 * - Create: an active account without a password (`mustChangePassword: false`, it chooses its own
 *   password through the link) plus an `invite` link; records `user.created` and
 *   `user.passwordSetupLinkCreated`.
 * - Status: `inactive` raises `tokenVersion` and revokes every refresh token family, so the account's
 *   sessions die at once, and deletes its unused setup links; `active` only sets the status. Records
 *   `user.deactivated` / `user.activated`. The same status again is a no-op (nothing written, no
 *   audit, the current account returned). The last active super admin cannot be deactivated: the
 *   refusal is recorded after the transaction as `user.statusChange.failed` (reason `lastSuperAdmin`,
 *   kept like the other `user.*` entries, no TTL).
 * - List: one page of every account, whatever its status, sorted by email; optionally only those whose
 *   email starts with a prefix (matched literally, in any case). A read: nothing is audited.
 * - Reset link: a `reset` link that replaces (deletes) the account's unused links, only for an active
 *   account (an inactive one → 409 USER_INACTIVE, nothing written; the reset checks it again).
 *
 * Errors: missing account → 404 USER_NOT_FOUND; duplicate email → 409 USER_EMAIL_TAKEN; deactivating
 * the last active super admin → 409 LAST_SUPER_ADMIN; a link for an inactive account → 409
 * USER_INACTIVE.
 */
@Injectable()
export class UserAdministrationService {
  constructor(
    private readonly usersService: UsersService,
    private readonly usersRepository: UsersRepository,
    private readonly passwordSetup: PasswordSetupService,
    private readonly refreshTokens: RefreshTokenService,
    private readonly auditLog: AuditLogService,
    private readonly transactions: TransactionRunner,
    private readonly locks: PlatformLocksRepository,
  ) {}

  async listUsers(request: PageRequest, filter: UserListFilter = {}): Promise<PaginatedResponse<UserRecord>> {
    const { items, total } = await this.usersRepository.findPage(request, filter.emailPrefix);
    return { items, total, page: request.page, limit: request.limit };
  }

  async createUser(input: CreateUserInput, context: AuditContext): Promise<CreatedUser> {
    return this.transactions.run(async (session): Promise<CreatedUser> => {
      const user = await this.usersService.create(input, session);
      const setupLink = await this.passwordSetup.issue(user.id, PASSWORD_SETUP_PURPOSES.INVITE, session);
      await this.auditLog.record(
        {
          action: CORE_AUDIT_ACTIONS.USER_CREATED,
          ...auditContextFields(context),
          entityType: USER_ENTITY_TYPE,
          entityId: user.id,
          changedFields: user.displayName === undefined ? ['email'] : ['email', 'displayName'],
        },
        session,
      );
      await this.recordLinkCreated(user.id, PASSWORD_SETUP_PURPOSES.INVITE, context, session);
      return { user, setupLink };
    });
  }

  /**
   * Sets the status of an account. Deactivating the last active super admin is refused (409
   * LAST_SUPER_ADMIN), whoever asks, the account itself included.
   *
   * Race safety: two super admins deactivating each other at once must not both succeed. Under
   * snapshot isolation each transaction would see the other still active and write a different
   * account (write skew), so the check alone is not enough. Every deactivation of an active super
   * admin therefore first writes the shared lock document `activeSuperAdmins` in its transaction:
   * two of them write the same document, one gets a write conflict, and `TransactionRunner` retries
   * it on a fresh snapshot, where the count already includes the other's deactivation.
   */
  async setStatus(id: string, status: UserStatus, context: AuditContext): Promise<UserRecord> {
    const deactivating = status === USER_STATUSES.INACTIVE;
    if (deactivating) await this.locks.ensure(PLATFORM_LOCK_KEYS.ACTIVE_SUPER_ADMINS);
    const outcome = await this.transactions.run(async (session): Promise<StatusChangeOutcome> => {
      const target = await this.usersRepository.findById(id, session);
      if (target === null) return { kind: 'notFound' };
      // Idempotent: the same status writes nothing (no `tokenVersion` bump, no revocation, no audit).
      if (target.status === status) return { kind: 'unchanged', user: target };
      if (deactivating && isSuperAdmin(target) && !(await this.anotherSuperAdminRemains(id, session))) {
        return { kind: 'lastSuperAdmin' };
      }
      const updated = await this.usersRepository.setStatus(id, status, session);
      if (updated === null) return { kind: 'notFound' };
      if (deactivating) {
        await this.refreshTokens.revokeAllOfUser(id, session);
        await this.passwordSetup.deleteUnusedOfUser(id, session);
      }
      await this.auditLog.record(
        {
          action: deactivating ? CORE_AUDIT_ACTIONS.USER_DEACTIVATED : CORE_AUDIT_ACTIONS.USER_ACTIVATED,
          ...auditContextFields(context),
          entityType: USER_ENTITY_TYPE,
          entityId: id,
          changedFields: ['status'],
        },
        session,
      );
      return { kind: 'updated', user: updated };
    });
    switch (outcome.kind) {
      case 'notFound':
        throw userNotFound();
      case 'lastSuperAdmin':
        await this.auditLog.record({
          action: CORE_AUDIT_ACTIONS.USER_STATUS_CHANGE_FAILED,
          ...auditContextFields(context),
          entityType: USER_ENTITY_TYPE,
          entityId: id,
          reason: STATUS_CHANGE_FAILURE_REASONS.LAST_SUPER_ADMIN,
        });
        throw new AppError(ERROR_CODES.LAST_SUPER_ADMIN, HttpStatus.CONFLICT);
      case 'unchanged':
      case 'updated':
        return outcome.user;
    }
  }

  /**
   * True when an active super admin other than `id` exists. It first takes the `activeSuperAdmins`
   * lock in `session` (see `setStatus`), so the count it reads cannot be invalidated by a concurrent
   * deactivation that commits.
   */
  private async anotherSuperAdminRemains(id: string, session: ClientSession): Promise<boolean> {
    if (!(await this.locks.acquire(PLATFORM_LOCK_KEYS.ACTIVE_SUPER_ADMINS, session))) {
      throw new Error('Missing platform lock: activeSuperAdmins');
    }
    const others = await this.usersRepository.countActiveWithPlatformRoleExcept(
      PLATFORM_ROLES.SUPER_ADMIN,
      id,
      session,
    );
    return others > 0;
  }

  /**
   * A `reset` link for an active account, replacing its unused links. Unknown id → 404 USER_NOT_FOUND
   * first; an inactive account → 409 USER_INACTIVE. Either refusal aborts the transaction, so nothing
   * is written: no token, the earlier links untouched, and no audit entry (like a 404, it is a
   * precondition the admin sees in the list; only refusals that protect the platform, such as
   * LAST_SUPER_ADMIN, are recorded).
   *
   * Race safety: a deactivation deletes the unused links in its transaction, but it cannot see a link
   * inserted by a concurrent transaction that read the account still active. So this one writes the
   * account (`claimActive`) before inserting: the two transactions write the same document, one gets
   * a write conflict and is retried on a fresh snapshot. If the deactivation committed first, the retry
   * sees the account inactive (409); if this one did, the retried deactivation deletes the new link.
   */
  async createResetLink(id: string, context: AuditContext): Promise<IssuedPasswordSetupLink> {
    return this.transactions.run(async (session): Promise<IssuedPasswordSetupLink> => {
      const target = await this.usersRepository.findById(id, session);
      if (target === null) throw userNotFound();
      if (target.status !== USER_STATUSES.ACTIVE || !(await this.usersRepository.claimActive(id, session))) {
        throw new AppError(ERROR_CODES.USER_INACTIVE, HttpStatus.CONFLICT);
      }
      await this.passwordSetup.deleteUnusedOfUser(id, session);
      const link = await this.passwordSetup.issue(id, PASSWORD_SETUP_PURPOSES.RESET, session);
      await this.recordLinkCreated(id, PASSWORD_SETUP_PURPOSES.RESET, context, session);
      return link;
    });
  }

  /** `user.passwordSetupLinkCreated` with the purpose as `reason`; never the token. */
  private async recordLinkCreated(
    userId: string,
    purpose: PasswordSetupPurpose,
    context: AuditContext,
    session: ClientSession,
  ): Promise<void> {
    await this.auditLog.record(
      {
        action: CORE_AUDIT_ACTIONS.USER_PASSWORD_SETUP_LINK_CREATED,
        ...auditContextFields(context),
        entityType: USER_ENTITY_TYPE,
        entityId: userId,
        reason: purpose,
      },
      session,
    );
  }
}

function isSuperAdmin(user: UserRecord): boolean {
  return user.platformRoles.includes(PLATFORM_ROLES.SUPER_ADMIN);
}

function userNotFound(): AppError {
  return new AppError(ERROR_CODES.USER_NOT_FOUND, HttpStatus.NOT_FOUND);
}
