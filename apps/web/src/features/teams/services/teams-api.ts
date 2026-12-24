import type {
  CreateTeamRequest,
  TeamColors,
  TeamResponse,
  UpdateTeamRequest,
} from '@baseball-tournaments/contracts/baseball';
import type { PaginatedResponse } from '@baseball-tournaments/contracts/core';

import { ApiError } from '../../../core/http/api-error';
import { WEB_ERROR_CODES } from '../../../core/http/error-codes';
import type { HttpClient } from '../../../core/http/http-client';
import { isPaginatedResponse } from '../../../core/http/is-paginated-response';

/** Which teams a list shows: every one, or only the active or the inactive ones (`?active`). */
export type TeamFilter = 'all' | 'active' | 'inactive';

export interface TeamPageQuery {
  /** 1-based page. */
  readonly page: number;
  readonly limit: number;
  readonly filter: TeamFilter;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Narrows an untrusted value to `TeamColors`: a string `primary` and an optional string `secondary`.
 * The hex format is checked again where a color is drawn (`hexColorOf`).
 */
export function isTeamColors(value: unknown): value is TeamColors {
  return (
    isRecord(value) &&
    typeof value.primary === 'string' &&
    (value.secondary === undefined || typeof value.secondary === 'string')
  );
}

/** Narrows an untrusted value to a `TeamResponse`. */
export function isTeamResponse(value: unknown): value is TeamResponse {
  if (!isRecord(value)) {
    return false;
  }
  const { id, leagueId, name, slug, colors, active, createdAt, updatedAt } = value;
  return (
    typeof id === 'string' &&
    id !== '' &&
    typeof leagueId === 'string' &&
    typeof name === 'string' &&
    typeof slug === 'string' &&
    isTeamColors(colors) &&
    typeof active === 'boolean' &&
    typeof createdAt === 'string' &&
    typeof updatedAt === 'string'
  );
}

function unexpectedResponse(): ApiError {
  return new ApiError({ status: 200, code: WEB_ERROR_CODES.UNEXPECTED_RESPONSE });
}

/** `/organizations/:leagueId/teams`, or one team under it. Ids are encoded: they come from the address. */
function teamsPath(leagueId: string, teamId?: string): string {
  const list = `/organizations/${encodeURIComponent(leagueId)}/teams`;
  return teamId === undefined ? list : `${list}/${encodeURIComponent(teamId)}`;
}

function activeQuery(filter: TeamFilter): boolean | undefined {
  switch (filter) {
    case 'all':
      return undefined;
    case 'active':
      return true;
    case 'inactive':
      return false;
  }
}

function toTeam(response: unknown): TeamResponse {
  if (!isTeamResponse(response)) {
    throw unexpectedResponse();
  }
  return response;
}

/**
 * One page of the league's teams, sorted by name by the API. Rejects with the `ApiError` of the API,
 * or `UNEXPECTED_RESPONSE` for a malformed body.
 */
export async function fetchTeamPage(
  client: HttpClient,
  leagueId: string,
  { page, limit, filter }: TeamPageQuery,
  signal?: AbortSignal,
): Promise<PaginatedResponse<TeamResponse>> {
  const response = await client.get(teamsPath(leagueId), {
    query: { page, limit, active: activeQuery(filter) },
    signal,
  });
  if (!isPaginatedResponse(response, isTeamResponse)) {
    throw unexpectedResponse();
  }
  return response;
}

/** One team of the league. A missing one, or one of another league, rejects with `404 TEAM_NOT_FOUND`. */
export async function fetchTeam(
  client: HttpClient,
  leagueId: string,
  teamId: string,
  signal?: AbortSignal,
): Promise<TeamResponse> {
  return toTeam(await client.get(teamsPath(leagueId, teamId), { signal }));
}

/**
 * Creates a team (board). It starts active; a name or slug already used rejects with
 * `409 TEAM_NAME_TAKEN` / `TEAM_SLUG_TAKEN`.
 */
export async function createTeam(client: HttpClient, leagueId: string, body: CreateTeamRequest): Promise<TeamResponse> {
  return toTeam(await client.post(teamsPath(leagueId), { body }));
}

/**
 * Changes a team (board). Only the fields present change; `colors` replaces the whole object, and
 * `active` deactivates (`false`) or reactivates (`true`) it. There is no delete.
 */
export async function updateTeam(
  client: HttpClient,
  leagueId: string,
  teamId: string,
  body: UpdateTeamRequest,
): Promise<TeamResponse> {
  return toTeam(await client.patch(teamsPath(leagueId, teamId), { body }));
}
