import {
  type CreateSeasonRequest,
  SEASON_STATUSES,
  type SeasonResponse,
  type SeasonStatus,
  type UpdateSeasonRequest,
  type UpdateStatusRequest,
} from '@baseball-tournaments/contracts/baseball';
import type { PaginatedResponse } from '@baseball-tournaments/contracts/core';

import { ApiError } from '../../../core/http/api-error';
import { WEB_ERROR_CODES } from '../../../core/http/error-codes';
import { fetchAllPages } from '../../../core/http/fetch-all-pages';
import type { HttpClient } from '../../../core/http/http-client';
import { isPaginatedResponse } from '../../../core/http/is-paginated-response';

export interface SeasonPageQuery {
  /** 1-based page. */
  readonly page: number;
  readonly limit: number;
}

const KNOWN_STATUSES: readonly string[] = Object.values(SEASON_STATUSES);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Narrows an untrusted value to a `SeasonResponse`. An unknown status or a non-integer year fails it. */
export function isSeasonResponse(value: unknown): value is SeasonResponse {
  if (!isRecord(value)) {
    return false;
  }
  const { id, leagueId, name, year, status, createdAt, updatedAt } = value;
  return (
    typeof id === 'string' &&
    id !== '' &&
    typeof leagueId === 'string' &&
    (name === undefined || typeof name === 'string') &&
    Number.isInteger(year) &&
    typeof status === 'string' &&
    KNOWN_STATUSES.includes(status) &&
    typeof createdAt === 'string' &&
    typeof updatedAt === 'string'
  );
}

function unexpectedResponse(): ApiError {
  return new ApiError({ status: 200, code: WEB_ERROR_CODES.UNEXPECTED_RESPONSE });
}

/** `/organizations/:leagueId/seasons`, or one season under it. Ids are encoded: they come from the address. */
function seasonsPath(leagueId: string, seasonId?: string): string {
  const list = `/organizations/${encodeURIComponent(leagueId)}/seasons`;
  return seasonId === undefined ? list : `${list}/${encodeURIComponent(seasonId)}`;
}

function toSeason(response: unknown): SeasonResponse {
  if (!isSeasonResponse(response)) {
    throw unexpectedResponse();
  }
  return response;
}

/**
 * One page of the league's seasons, newest year first (the API's order). Rejects with the `ApiError`
 * of the API, or `UNEXPECTED_RESPONSE` for a malformed body.
 */
export async function fetchSeasonPage(
  client: HttpClient,
  leagueId: string,
  { page, limit }: SeasonPageQuery,
  signal?: AbortSignal,
): Promise<PaginatedResponse<SeasonResponse>> {
  const response = await client.get(seasonsPath(leagueId), { query: { page, limit }, signal });
  if (!isPaginatedResponse(response, isSeasonResponse)) {
    throw unexpectedResponse();
  }
  return response;
}

/** Every season of the league, newest year first, for the season pickers. A league has one per year. */
export function fetchAllSeasons(client: HttpClient, leagueId: string, signal?: AbortSignal): Promise<SeasonResponse[]> {
  return fetchAllPages((page, limit) => fetchSeasonPage(client, leagueId, { page, limit }, signal));
}

/** Creates a season (board). It starts `planned`; a year already used rejects with `409 SEASON_YEAR_TAKEN`. */
export async function createSeason(
  client: HttpClient,
  leagueId: string,
  body: CreateSeasonRequest,
): Promise<SeasonResponse> {
  return toSeason(await client.post(seasonsPath(leagueId), { body }));
}

/** Renames a season (board); an empty `name` removes it. The year never changes. */
export async function updateSeason(
  client: HttpClient,
  leagueId: string,
  seasonId: string,
  body: UpdateSeasonRequest,
): Promise<SeasonResponse> {
  return toSeason(await client.patch(seasonsPath(leagueId, seasonId), { body }));
}

/**
 * Moves a season to `status` (board). A move `SEASON_STATUS_TRANSITIONS` does not allow rejects with
 * `409 SEASON_STATUS_TRANSITION_INVALID`.
 */
export async function changeSeasonStatus(
  client: HttpClient,
  leagueId: string,
  seasonId: string,
  status: SeasonStatus,
): Promise<SeasonResponse> {
  const body: UpdateStatusRequest<SeasonStatus> = { status };
  return toSeason(await client.patch(`${seasonsPath(leagueId, seasonId)}/status`, { body }));
}

/** Deletes a season (board). A season with tournaments rejects with `409 SEASON_HAS_TOURNAMENTS`. */
export async function deleteSeason(client: HttpClient, leagueId: string, seasonId: string): Promise<void> {
  await client.delete(seasonsPath(leagueId, seasonId));
}
