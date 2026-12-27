import { expect } from '@jest/globals';
import { PLATFORM_ROLES } from '@baseball-tournaments/contracts/core';
import { getModelToken } from '@nestjs/mongoose';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Model } from 'mongoose';
import { AuditLog } from '../../src/core/audit-log/schemas/audit-log.schema';
import { AccessTokenService } from '../../src/core/auth/access-token.service';
import { PasswordSetupToken } from '../../src/core/auth/schemas/password-setup-token.schema';
import { RefreshToken } from '../../src/core/auth/schemas/refresh-token.schema';
import { OrganizationRoles } from '../../src/core/organizations/organization-roles';
import { Membership } from '../../src/core/organizations/schemas/membership.schema';
import { Organization } from '../../src/core/organizations/schemas/organization.schema';
import { User } from '../../src/core/users/schemas/user.schema';
import { UsersRepository } from '../../src/core/users/users.repository';
import type { CreateUserData, UserRecord } from '../../src/core/users/users.types';
import { buildUserInput } from '../builders/user.builder';

/** Fields that must never appear in a response body: secrets and internal counters. */
const SECRET_KEYS = [
  'passwordHash',
  'tokenHash',
  'tokenVersion',
  'failedLoginCount',
  'lockedUntil',
  'revision',
] as const;

/** Creates every collection a transaction of the administration endpoints writes to (transactions need them). */
export async function syncAdministrationCollections(app: NestExpressApplication): Promise<void> {
  await Promise.all(
    [User.name, RefreshToken.name, PasswordSetupToken.name, AuditLog.name, Organization.name, Membership.name].map(
      (name) => app.get<Model<unknown>>(getModelToken(name)).syncIndexes(),
    ),
  );
}

/** An account created through the repository (no password); `overrides` changes other fields. */
export function createAccount(
  app: NestExpressApplication,
  overrides: Omit<Partial<CreateUserData>, 'passwordHash'> = {},
): Promise<UserRecord> {
  return app.get(UsersRepository).create({ ...buildUserInput(), ...overrides });
}

/** A super admin account. */
export function createSuperAdmin(app: NestExpressApplication): Promise<UserRecord> {
  return createAccount(app, { platformRoles: [PLATFORM_ROLES.SUPER_ADMIN] });
}

/** A valid access token for `user`, signed directly (faster than a login, which hashes). */
export async function accessTokenFor(app: NestExpressApplication, user: UserRecord): Promise<string> {
  const { token } = await app.get(AccessTokenService).sign({ sub: user.id, tv: user.tokenVersion });
  return token;
}

/** The first admin role and the first non-admin role the app registered. */
export function registeredRoles(app: NestExpressApplication): { readonly admin: string; readonly member: string } {
  const roles = app.get(OrganizationRoles);
  const admin = roles.allAdminRoles()[0];
  const member = roles.allRoles().find((role) => !roles.isAdminRole(role));
  if (admin === undefined || member === undefined) throw new Error('expected an admin and a non-admin role');
  return { admin, member };
}

/** The setup token of a `PasswordSetupLinkResponse` body (or of `setupLink` inside it). */
export function setupTokenOf(body: unknown): string {
  const link: unknown = typeof body === 'object' && body !== null && 'setupLink' in body ? body.setupLink : body;
  if (typeof link !== 'object' || link === null || !('token' in link) || typeof link.token !== 'string') {
    throw new Error('expected a setup link with a token');
  }
  return link.token;
}

/** The `id` of a response body. */
export function idOf(body: unknown): string {
  if (typeof body !== 'object' || body === null || !('id' in body) || typeof body.id !== 'string') {
    throw new Error('expected a body with an id');
  }
  return body.id;
}

/** Asserts that no secret field appears anywhere in a response body. */
export function expectNoSecrets(body: unknown): void {
  const serialized = JSON.stringify(body);
  for (const key of SECRET_KEYS) expect(serialized).not.toContain(`"${key}"`);
}
