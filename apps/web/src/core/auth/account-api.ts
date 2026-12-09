import {
  ACCOUNT_PATHS,
  type MeResponse,
  type Membership,
  PLATFORM_ROLES,
  type PlatformRole,
} from '@baseball-tournaments/contracts/core';

import { ApiError } from '../http/api-error';
import { WEB_ERROR_CODES } from '../http/error-codes';
import type { HttpClient } from '../http/http-client';

const KNOWN_PLATFORM_ROLES: readonly string[] = Object.values(PLATFORM_ROLES);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPlatformRole(value: unknown): value is PlatformRole {
  return typeof value === 'string' && KNOWN_PLATFORM_ROLES.includes(value);
}

function isMembership(value: unknown): value is Membership<string> {
  if (!isRecord(value)) {
    return false;
  }
  const { organizationId, role, scope } = value;
  if (typeof organizationId !== 'string' || typeof role !== 'string') {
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
