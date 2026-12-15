import {
  type AccessTokenResponse,
  ACCOUNT_PATHS,
  type ChangePasswordRequest,
  type MeMembership,
  type MeResponse,
  PLATFORM_ROLES,
  type PlatformRole,
} from '@baseball-tournaments/contracts/core';

import { ApiError } from '../http/api-error';
import { WEB_ERROR_CODES } from '../http/error-codes';
import type { HttpClient } from '../http/http-client';
import { withTimeout } from '../http/with-timeout';
import { isAccessTokenResponse } from './auth-api';

const KNOWN_PLATFORM_ROLES: readonly string[] = Object.values(PLATFORM_ROLES);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPlatformRole(value: unknown): value is PlatformRole {
  return typeof value === 'string' && KNOWN_PLATFORM_ROLES.includes(value);
}

function isMembership(value: unknown): value is MeMembership {
  if (!isRecord(value)) {
    return false;
  }
  const { organizationId, organizationName, organizationSlug, role, scope } = value;
  if (
    typeof organizationId !== 'string' ||
    typeof organizationName !== 'string' ||
    typeof organizationSlug !== 'string' ||
    typeof role !== 'string'
  ) {
    return false;
  }
  return scope === undefined || (isRecord(scope) && typeof scope.type === 'string' && typeof scope.id === 'string');
}

/**
 * Narrows an untrusted body to a `MeResponse`. An unknown platform role fails it (fail closed): the
 * web must not guess what a role it does not know allows.
 */
export function isMeResponse(value: unknown): value is MeResponse {
  if (!isRecord(value)) {
    return false;
  }
  const { id, email, displayName, platformRoles, memberships, mustChangePassword } = value;
  return (
    typeof id === 'string' &&
    id !== '' &&
    typeof email === 'string' &&
    (displayName === undefined || typeof displayName === 'string') &&
    Array.isArray(platformRoles) &&
    platformRoles.every(isPlatformRole) &&
    Array.isArray(memberships) &&
    memberships.every(isMembership) &&
    typeof mustChangePassword === 'boolean'
  );
}

/** Loads the signed-in account (`GET /api/me`) through the client with the session. */
export async function fetchMe(client: HttpClient): Promise<MeResponse> {
  const response = await client.get(ACCOUNT_PATHS.ME);
  if (!isMeResponse(response)) {
    throw new ApiError({ status: 200, code: WEB_ERROR_CODES.UNEXPECTED_RESPONSE });
  }
  return response;
}

/**
 * Longest wait for the password change. It runs holding the cross-tab refresh lock, so a hung request
 * would block the session refresh of every tab; the server hashes the password, so it is longer than
 * the other session timeouts. After it, the change fails as `NETWORK_ERROR` and the lock is released.
 */
export const PASSWORD_CHANGE_TIMEOUT_MS = 20_000;

/**
 * Changes the password of the signed-in account (`PUT /api/me/password`) through the client with the
 * session. The API revokes every session of the account and answers like a login: a new access token
 * in the body and a new refresh cookie. Rejects with the `ApiError` of the API (for example
 * `CURRENT_PASSWORD_INCORRECT`, or `VALIDATION_FAILED` with the broken rules of `newPassword`).
 *
 * It runs inside the session refresh lock (see `SessionController.changePassword`), so a `401` is
 * thrown as is (`skipSessionRefresh`): a refresh here would wait for that lock forever. No answer
 * within `PASSWORD_CHANGE_TIMEOUT_MS` rejects with `NETWORK_ERROR`, which releases the lock.
 *
 * Accepted risk: if the server applied the change but the answer was cut off (timeout or dropped
 * connection), the new refresh cookie never arrives and the old one is revoked, so the next refresh
 * ends the session. The user then signs in again with the new password; nothing is left inconsistent.
 */
export async function changePassword(client: HttpClient, body: ChangePasswordRequest): Promise<AccessTokenResponse> {
  const response = await withTimeout(PASSWORD_CHANGE_TIMEOUT_MS, (signal) =>
    client.put(ACCOUNT_PATHS.PASSWORD, { body, signal, skipSessionRefresh: true }),
  );
  if (!isAccessTokenResponse(response)) {
    throw new ApiError({ status: 200, code: WEB_ERROR_CODES.UNEXPECTED_RESPONSE });
  }
  return response;
}
