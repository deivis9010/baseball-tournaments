import { ERROR_CODES, PLATFORM_ROLES, USER_STATUSES } from '@baseball-tournaments/contracts/core';
import { Injectable } from '@nestjs/common';
import { DuplicateKeyError } from '../../common/database/duplicate-key-error';
import { AppError } from '../../common/errors/app-error';
import { CORE_AUDIT_ACTIONS } from '../audit-log/audit-actions';
import { type AuditContext, auditContextFields } from '../audit-log/audit-actor';
import { AuditLogService } from '../audit-log/audit-log.service';
import { TransactionRunner } from '../database/transaction-runner';
import { OrganizationsService } from '../organizations/organizations.service';
import type { OrganizationRecord } from '../organizations/organizations.types';
import { PasswordHasher } from '../users/password-hasher';
import { USER_ENTITY_TYPE } from '../users/user-administration.service';
import { UsersRepository } from '../users/users.repository';
import type { UserRecord } from '../users/users.types';

/** The example organization the seed creates when it is missing. */
export const SEED_ORGANIZATION = { name: 'Organización de ejemplo', slug: 'ejemplo' } as const;

/** `reason` of the audit entries the seed writes. */
export const SEED_AUDIT_REASON = 'seed';

/** Seed entries are written by the system itself, not by a signed-in account. */
const SYSTEM_CONTEXT: AuditContext = { actor: { type: 'system' } };

/** What the seed receives, already validated (`validateSeedEnv`). The password is never logged. */
export interface SeedInput {
  readonly adminEmail: string;
  readonly adminPassword: string;
}

/**
 * What the seed did with each thing. `existing` means it was there and was left untouched; for the
 * admin, `existingNotActiveSuperAdmin` means the account exists but is not an active super admin.
 */
export interface SeedResult {
  readonly admin: { readonly outcome: 'created' | 'existing' | 'existingNotActiveSuperAdmin'; readonly id: string };
  readonly organization: { readonly outcome: 'created' | 'existing'; readonly id: string };
}

/**
 * First data of an empty platform (OWASP A02, A07): one super admin and an example organization.
 * Idempotent: it looks up the admin by normalized email and the organization by slug, and only
 * creates what is missing, so running it again duplicates nothing.
 *
 * - The admin is created with the given password, `platformRoles: [superAdmin]` and
 *   `mustChangePassword: true`, so the seed password only opens the door once. An existing account
 *   is never changed: not its password, not its roles (granting roles through a variable would be a
 *   silent privilege escalation). The caller reports when it is not an active super admin.
 * - The admin gets no membership in the example organization: a super admin passes every
 *   organization access check already.
 * - Each creation runs in one transaction with its audit entry (actor `system`, reason `seed` for
 *   the account; the organization goes through `OrganizationsService`). Nothing found → no entry.
 */
@Injectable()
export class SeedService {
  constructor(
    private readonly users: UsersRepository,
    private readonly hasher: PasswordHasher,
    private readonly organizations: OrganizationsService,
    private readonly auditLog: AuditLogService,
    private readonly transactions: TransactionRunner,
  ) {}

  async seed(input: SeedInput): Promise<SeedResult> {
    const admin = await this.ensureSuperAdmin(input);
    const organization = await this.ensureExampleOrganization();
    return { admin, organization };
  }

  private async ensureSuperAdmin(input: SeedInput): Promise<SeedResult['admin']> {
    const existing = await this.users.findByEmail(input.adminEmail);
    if (existing !== null) return existingAdmin(existing);
    // Hashed before the transaction: it is slow, and the transaction may run more than once.
    const passwordHash = await this.hasher.hash(input.adminPassword);
    try {
      const created = await this.transactions.run(async (session) => {
        const user = await this.users.create(
          {
            email: input.adminEmail,
            platformRoles: [PLATFORM_ROLES.SUPER_ADMIN],
            passwordHash,
            mustChangePassword: true,
          },
          session,
        );
        await this.auditLog.record(
          {
            action: CORE_AUDIT_ACTIONS.USER_CREATED,
            ...auditContextFields(SYSTEM_CONTEXT),
            entityType: USER_ENTITY_TYPE,
            entityId: user.id,
            changedFields: ['email', 'platformRoles', 'passwordHash', 'mustChangePassword'],
            reason: SEED_AUDIT_REASON,
          },
          session,
        );
        return user;
      });
      return { outcome: 'created', id: created.id };
    } catch (error) {
      // Another seed created it in between: it exists now, and it is left as it is.
      if (!(error instanceof DuplicateKeyError)) throw error;
      const raced = await this.users.findByEmail(input.adminEmail);
      if (raced === null) throw error;
      return existingAdmin(raced);
    }
  }

  private async ensureExampleOrganization(): Promise<SeedResult['organization']> {
    const existing = await this.findExampleOrganization();
    if (existing !== null) return { outcome: 'existing', id: existing.id };
    try {
      const created = await this.organizations.createOrganization(SEED_ORGANIZATION, SYSTEM_CONTEXT);
      return { outcome: 'created', id: created.id };
    } catch (error) {
      if (!isAppError(error, ERROR_CODES.ORGANIZATION_SLUG_TAKEN)) throw error;
      const raced = await this.findExampleOrganization();
      if (raced === null) throw error;
      return { outcome: 'existing', id: raced.id };
    }
  }

  private async findExampleOrganization(): Promise<OrganizationRecord | null> {
    try {
      return await this.organizations.findBySlug(SEED_ORGANIZATION.slug);
    } catch (error) {
      if (isAppError(error, ERROR_CODES.ORGANIZATION_NOT_FOUND)) return null;
      throw error;
    }
  }
}

function existingAdmin(user: UserRecord): SeedResult['admin'] {
  const isActiveSuperAdmin =
    user.status === USER_STATUSES.ACTIVE && user.platformRoles.includes(PLATFORM_ROLES.SUPER_ADMIN);
  return { outcome: isActiveSuperAdmin ? 'existing' : 'existingNotActiveSuperAdmin', id: user.id };
}

function isAppError(error: unknown, code: string): boolean {
  return error instanceof AppError && error.code === code;
}
