import {
  type CreateTeamEntryRequest,
  TEAM_ENTRY_STATUSES,
  type TeamEntryResponse,
  type TeamEntryTeam,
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

const ENTRY_STATUSES: readonly unknown[] = Object.values(TEAM_ENTRY_STATUSES);

/** Narrows an untrusted value to the team of an entry. The hex format is checked again where a color is drawn. */
export function isTeamEntryTeam(value: unknown): value is TeamEntryTeam {
  if (!isRecord(value) || !isRecord(value.colors)) {
    return false;
  }
  const { id, name, slug, colors } = value;
  return (
    typeof id === 'string' &&
    id !== '' &&
    typeof name === 'string' &&
    typeof slug === 'string' &&
    typeof colors.primary === 'string' &&
    (colors.secondary === undefined || typeof colors.secondary === 'string')
  );
}

/** Narrows an untrusted value to a `TeamEntryResponse`. */
export function isTeamEntryResponse(value: unknown): value is TeamEntryResponse {
  if (!isRecord(value)) {
    return false;
  }
  const { id, leagueId, tournamentId, teamId, joinedOn, status, team, createdAt, updatedAt } = value;
  return (
    typeof id === 'string' &&
    id !== '' &&
    typeof leagueId === 'string' &&
    typeof tournamentId === 'string' &&
    typeof teamId === 'string' &&
    typeof joinedOn === 'string' &&
    ENTRY_STATUSES.includes(status) &&
    isTeamEntryTeam(team) &&
    typeof createdAt === 'string' &&
    typeof updatedAt === 'string'
  );
}

function unexpectedResponse(): ApiError {
  return new ApiError({ status: 200, code: WEB_ERROR_CODES.UNEXPECTED_RESPONSE });
}

/** `/organizations/:leagueId/tournaments/:tournamentId/team-entries`. Ids are encoded: they come from the address. */
function entriesPath(leagueId: string, tournamentId: string): string {
  return `/organizations/${encodeURIComponent(leagueId)}/tournaments/${encodeURIComponent(tournamentId)}/team-entries`;
}

/**
 * Every team registered in a tournament, each with its name, slug and colors, in registration order
 * (read whole with `fetchAllPages`). An unknown tournament rejects with `404 TOURNAMENT_NOT_FOUND`.
 */
export function fetchAllTeamEntries(
  client: HttpClient,
  leagueId: string,
  tournamentId: string,
  signal?: AbortSignal,
): Promise<TeamEntryResponse[]> {
  return fetchAllPages(async (page, limit): Promise<PaginatedResponse<TeamEntryResponse>> => {
    const response = await client.get(entriesPath(leagueId, tournamentId), { query: { page, limit }, signal });
    if (!isPaginatedResponse(response, isTeamEntryResponse)) {
      throw unexpectedResponse();
    }
    return response;
  });
}

/** One team entry of a tournament, with its team; `404 TEAM_ENTRY_NOT_FOUND` when it is not there. */
export async function fetchTeamEntry(
  client: HttpClient,
  leagueId: string,
  tournamentId: string,
  teamEntryId: string,
  signal?: AbortSignal,
): Promise<TeamEntryResponse> {
  const response = await client.get(`${entriesPath(leagueId, tournamentId)}/${encodeURIComponent(teamEntryId)}`, {
    signal,
  });
  if (!isTeamEntryResponse(response)) {
    throw unexpectedResponse();
  }
  return response;
}

/**
 * Registers a team in a tournament (board). Rejects with `409 TEAM_ENTRY_EXISTS` (already registered),
 * `TEAM_INACTIVE` (a deactivated team) or `TOURNAMENT_CLOSED` (a finished or cancelled tournament).
 */
export async function createTeamEntry(
  client: HttpClient,
  leagueId: string,
  tournamentId: string,
  body: CreateTeamEntryRequest,
): Promise<TeamEntryResponse> {
  const response = await client.post(entriesPath(leagueId, tournamentId), { body });
  if (!isTeamEntryResponse(response)) {
    throw unexpectedResponse();
  }
  return response;
}
