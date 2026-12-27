import type { MembershipWithAccountResponse, PaginatedResponse } from '@baseball-tournaments/contracts/core';

import { ApiError } from '../../../core/http/api-error';
import { WEB_ERROR_CODES } from '../../../core/http/error-codes';
import { fetchAllPages } from '../../../core/http/fetch-all-pages';
import type { HttpClient } from '../../../core/http/http-client';
import { isPaginatedResponse } from '../../../core/http/is-paginated-response';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isScope(value: unknown): boolean {
  return value === undefined || (isRecord(value) && typeof value.type === 'string' && typeof value.id === 'string');
}

function isAccount(value: unknown): boolean {
  if (!isRecord(value)) {
    return false;
  }
  const { email, displayName, active } = value;
  return (
    typeof email === 'string' &&
    (displayName === undefined || typeof displayName === 'string') &&
    typeof active === 'boolean'
  );
}

/**
 * Narrows an untrusted value to a `MembershipWithAccountResponse`. The role stays an opaque string
 * here: the page decides which roles it shows.
 */
export function isMembershipWithAccountResponse(value: unknown): value is MembershipWithAccountResponse {
  if (!isRecord(value)) {
    return false;
  }
  const { id, userId, organizationId, role, scope, createdAt, account } = value;
  return (
    typeof id === 'string' &&
    id !== '' &&
    typeof userId === 'string' &&
    typeof organizationId === 'string' &&
    typeof role === 'string' &&
    isScope(scope) &&
    typeof createdAt === 'string' &&
    isAccount(account)
  );
}

function unexpectedResponse(): ApiError {
  return new ApiError({ status: 200, code: WEB_ERROR_CODES.UNEXPECTED_RESPONSE });
}

/** `/organizations/:leagueId/members`. The id is encoded: it comes from the address. */
function membersPath(leagueId: string): string {
  return `/organizations/${encodeURIComponent(leagueId)}/members`;
}

/**
 * Every membership of the league with its account (email, display name, active), oldest first. Super
 * admin only: anyone else gets `403 FORBIDDEN`; an unknown league rejects with `404 ORGANIZATION_NOT_FOUND`.
 */
export function fetchAllLeagueMembers(
  client: HttpClient,
  leagueId: string,
  signal?: AbortSignal,
): Promise<MembershipWithAccountResponse[]> {
  return fetchAllPages(async (page, limit): Promise<PaginatedResponse<MembershipWithAccountResponse>> => {
    const response = await client.get(membersPath(leagueId), { query: { page, limit }, signal });
    if (!isPaginatedResponse(response, isMembershipWithAccountResponse)) {
      throw unexpectedResponse();
    }
    return response;
  });
}
