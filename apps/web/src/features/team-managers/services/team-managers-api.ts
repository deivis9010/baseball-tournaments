import type {
  AssignTeamManagerRequest,
  TeamManagerCandidateResponse,
  TeamManagerResponse,
} from '@baseball-tournaments/contracts/baseball';
import type { PaginatedResponse } from '@baseball-tournaments/contracts/core';

import { ApiError } from '../../../core/http/api-error';
import { WEB_ERROR_CODES } from '../../../core/http/error-codes';
import { fetchAllPages } from '../../../core/http/fetch-all-pages';
import type { HttpClient } from '../../../core/http/http-client';
import { isPaginatedResponse } from '../../../core/http/is-paginated-response';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Narrows an untrusted value to a `TeamManagerResponse`. */
export function isTeamManagerResponse(value: unknown): value is TeamManagerResponse {
  if (!isRecord(value)) {
    return false;
  }
  const { id, userId, email, displayName, accountActive, createdAt } = value;
  return (
    typeof id === 'string' &&
    id !== '' &&
    typeof userId === 'string' &&
    typeof email === 'string' &&
    (displayName === undefined || typeof displayName === 'string') &&
    typeof accountActive === 'boolean' &&
    typeof createdAt === 'string'
  );
}

function unexpectedResponse(): ApiError {
  return new ApiError({ status: 200, code: WEB_ERROR_CODES.UNEXPECTED_RESPONSE });
}

/** `/organizations/:leagueId/teams/:teamId/managers`. Ids are encoded: they come from the address. */
function managersPath(leagueId: string, teamId: string): string {
  return `/organizations/${encodeURIComponent(leagueId)}/teams/${encodeURIComponent(teamId)}/managers`;
}

/**
 * Every manager of a team, oldest assignment first (board). An unknown team, or one of another league,
 * rejects with `404 TEAM_NOT_FOUND`.
 */
export function fetchAllTeamManagers(
  client: HttpClient,
  leagueId: string,
  teamId: string,
  signal?: AbortSignal,
): Promise<TeamManagerResponse[]> {
  return fetchAllPages(async (page, limit): Promise<PaginatedResponse<TeamManagerResponse>> => {
    const response = await client.get(managersPath(leagueId, teamId), { query: { page, limit }, signal });
    if (!isPaginatedResponse(response, isTeamManagerResponse)) {
      throw unexpectedResponse();
    }
    return response;
  });
}

/** Narrows an untrusted value to a `TeamManagerCandidateResponse`. */
export function isTeamManagerCandidateResponse(value: unknown): value is TeamManagerCandidateResponse {
  if (!isRecord(value)) {
    return false;
  }
  const { userId, email, displayName } = value;
  return (
    typeof userId === 'string' &&
    userId !== '' &&
    typeof email === 'string' &&
    (displayName === undefined || typeof displayName === 'string')
  );
}

/**
 * Checks an email before assigning it (board): the active account it names. Rejects with
 * `404 USER_NOT_FOUND` when there is no active account with it, the same as the assignment would.
 */
export async function findTeamManagerCandidate(
  client: HttpClient,
  leagueId: string,
  teamId: string,
  email: string,
): Promise<TeamManagerCandidateResponse> {
  const response = await client.post(`${managersPath(leagueId, teamId)}/candidate`, { body: { email } });
  if (!isTeamManagerCandidateResponse(response)) {
    throw unexpectedResponse();
  }
  return response;
}

/**
 * Makes an existing account a manager of the team (board). Rejects with `404 USER_NOT_FOUND` (no active
 * account with that email), `409 MEMBERSHIP_EXISTS` (it already manages the team) or `409 TEAM_INACTIVE`.
 */
export async function assignTeamManager(
  client: HttpClient,
  leagueId: string,
  teamId: string,
  body: AssignTeamManagerRequest,
): Promise<TeamManagerResponse> {
  const response = await client.post(managersPath(leagueId, teamId), { body });
  if (!isTeamManagerResponse(response)) {
    throw unexpectedResponse();
  }
  return response;
}

/** Removes a manager of the team (board). Rejects with `404 MEMBERSHIP_NOT_FOUND` when it is gone already. */
export async function removeTeamManager(
  client: HttpClient,
  leagueId: string,
  teamId: string,
  membershipId: string,
): Promise<void> {
  await client.delete(`${managersPath(leagueId, teamId)}/${encodeURIComponent(membershipId)}`);
}
