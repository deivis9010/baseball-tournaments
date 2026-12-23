import {
  type MyTeamResponse,
  type MyTeamTournament,
  TOURNAMENT_STATUSES,
} from '@baseball-tournaments/contracts/baseball';
import type { PaginatedResponse } from '@baseball-tournaments/contracts/core';

import { ApiError } from '../../../core/http/api-error';
import { WEB_ERROR_CODES } from '../../../core/http/error-codes';
import { fetchAllPages } from '../../../core/http/fetch-all-pages';
import type { HttpClient } from '../../../core/http/http-client';
import { isPaginatedResponse } from '../../../core/http/is-paginated-response';
import { isTeamColors } from '../../teams/services/teams-api';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const TOURNAMENT_STATUS_VALUES: readonly unknown[] = Object.values(TOURNAMENT_STATUSES);

function isMyTeamTournament(value: unknown): value is MyTeamTournament {
  if (!isRecord(value)) {
    return false;
  }
  const { teamEntryId, tournamentId, name, status, joinedOn } = value;
  return (
    typeof teamEntryId === 'string' &&
    typeof tournamentId === 'string' &&
    tournamentId !== '' &&
    typeof name === 'string' &&
    TOURNAMENT_STATUS_VALUES.includes(status) &&
    typeof joinedOn === 'string'
  );
}

/** Narrows an untrusted value to a `MyTeamResponse`. The hex format is checked again where a color is drawn. */
export function isMyTeamResponse(value: unknown): value is MyTeamResponse {
  if (!isRecord(value)) {
    return false;
  }
  const { id, name, slug, colors, active, tournaments } = value;
  return (
    typeof id === 'string' &&
    id !== '' &&
    typeof name === 'string' &&
    typeof slug === 'string' &&
    isTeamColors(colors) &&
    typeof active === 'boolean' &&
    Array.isArray(tournaments) &&
    tournaments.every(isMyTeamTournament)
  );
}

/**
 * Every team the signed-in account manages in the league (`/organizations/:leagueId/my-teams`), sorted
 * by name by the API, each with its draft or active tournaments. Only the account's own manager roles
 * count: for anyone else the list is empty.
 */
export function fetchAllMyTeams(client: HttpClient, leagueId: string, signal?: AbortSignal): Promise<MyTeamResponse[]> {
  return fetchAllPages(async (page, limit): Promise<PaginatedResponse<MyTeamResponse>> => {
    const response = await client.get(`/organizations/${encodeURIComponent(leagueId)}/my-teams`, {
      query: { page, limit },
      signal,
    });
    if (!isPaginatedResponse(response, isMyTeamResponse)) {
      throw new ApiError({ status: 200, code: WEB_ERROR_CODES.UNEXPECTED_RESPONSE });
    }
    return response;
  });
}
