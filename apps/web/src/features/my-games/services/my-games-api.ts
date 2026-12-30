import { MY_GAME_STATUSES, type MyGameResponse, type MyGameTournament } from '@baseball-tournaments/contracts/baseball';
import type { PaginatedResponse } from '@baseball-tournaments/contracts/core';

import { ApiError } from '../../../core/http/api-error';
import { WEB_ERROR_CODES } from '../../../core/http/error-codes';
import { fetchAllPages } from '../../../core/http/fetch-all-pages';
import type { HttpClient } from '../../../core/http/http-client';
import { isPaginatedResponse } from '../../../core/http/is-paginated-response';
import { isGameSide, isGameVenue } from '../../games/services/games-api';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value !== '';
}

const STATUSES: readonly unknown[] = MY_GAME_STATUSES;

function isMyGameTournament(value: unknown): value is MyGameTournament {
  return isRecord(value) && isNonEmptyString(value.id) && typeof value.name === 'string';
}

/**
 * Narrows an untrusted value to a `MyGameResponse`. A status outside `MY_GAME_STATUSES` (postponed,
 * cancelled) is refused: the API never lists one. The date and time are drawn as text.
 */
export function isMyGameResponse(value: unknown): value is MyGameResponse {
  if (!isRecord(value)) {
    return false;
  }
  const { id, tournament, status, revision, startsAt, startDate, startTime, venue, home, away } = value;
  return (
    isNonEmptyString(id) &&
    isMyGameTournament(tournament) &&
    STATUSES.includes(status) &&
    typeof revision === 'number' &&
    Number.isInteger(revision) &&
    typeof startsAt === 'string' &&
    typeof startDate === 'string' &&
    typeof startTime === 'string' &&
    isGameVenue(venue) &&
    isGameSide(home) &&
    isGameSide(away)
  );
}

/**
 * Every game of the league assigned to the signed-in scorer (`/organizations/:leagueId/my-games`), in
 * every tournament, in start order: the ones to capture, returned and submitted (the API's default, no
 * published ones). An account without the scorer role there rejects with `403 FORBIDDEN`.
 */
export function fetchAllMyGames(client: HttpClient, leagueId: string, signal?: AbortSignal): Promise<MyGameResponse[]> {
  return fetchAllPages(async (page, limit): Promise<PaginatedResponse<MyGameResponse>> => {
    const response = await client.get(`/organizations/${encodeURIComponent(leagueId)}/my-games`, {
      query: { page, limit },
      signal,
    });
    if (!isPaginatedResponse(response, isMyGameResponse)) {
      throw new ApiError({ status: 200, code: WEB_ERROR_CODES.UNEXPECTED_RESPONSE });
    }
    return response;
  });
}
