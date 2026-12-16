import type {
  CreateTournamentRequest,
  TournamentResponse,
  TournamentStatus,
  UpdateStatusRequest,
  UpdateTournamentRequest,
} from '@baseball-tournaments/contracts/baseball';
import type { PaginatedResponse } from '@baseball-tournaments/contracts/core';

import { ApiError } from '../../../core/http/api-error';
import { WEB_ERROR_CODES } from '../../../core/http/error-codes';
import type { HttpClient } from '../../../core/http/http-client';
import { isPaginatedResponse } from '../../../core/http/is-paginated-response';
import { isTournamentResponse } from './is-tournament-response';

export interface TournamentPageQuery {
  /** 1-based page. */
  readonly page: number;
  readonly limit: number;
  /** Only the tournaments of this season. */
  readonly seasonId: string;
}

function unexpectedResponse(): ApiError {
  return new ApiError({ status: 200, code: WEB_ERROR_CODES.UNEXPECTED_RESPONSE });
}

/** `/organizations/:leagueId/tournaments`, or one tournament under it. Ids are encoded: they come from the address. */
function tournamentsPath(leagueId: string, tournamentId?: string): string {
  const list = `/organizations/${encodeURIComponent(leagueId)}/tournaments`;
  return tournamentId === undefined ? list : `${list}/${encodeURIComponent(tournamentId)}`;
}

function toTournament(response: unknown): TournamentResponse {
  if (!isTournamentResponse(response)) {
    throw unexpectedResponse();
  }
  return response;
}

/**
 * One page of the tournaments of one season, newest start first then by name (the API's order).
 * Rejects with the `ApiError` of the API, or `UNEXPECTED_RESPONSE` for a malformed body.
 */
export async function fetchTournamentPage(
  client: HttpClient,
  leagueId: string,
  { page, limit, seasonId }: TournamentPageQuery,
  signal?: AbortSignal,
): Promise<PaginatedResponse<TournamentResponse>> {
  const response = await client.get(tournamentsPath(leagueId), { query: { page, limit, seasonId }, signal });
  if (!isPaginatedResponse(response, isTournamentResponse)) {
    throw unexpectedResponse();
  }
  return response;
}

/**
 * Creates a tournament (board) as a `draft` with the default settings. A finished season rejects with
 * `409 SEASON_FINISHED`, an inactive category with `409 CATEGORY_INACTIVE`, dates outside the season's
 * rules with `400` and the code of `validateTournamentDates`.
 */
export async function createTournament(
  client: HttpClient,
  leagueId: string,
  body: CreateTournamentRequest,
): Promise<TournamentResponse> {
  return toTournament(await client.post(tournamentsPath(leagueId), { body }));
}

/** Changes a tournament (board). Only the fields present change; the season never does. */
export async function updateTournament(
  client: HttpClient,
  leagueId: string,
  tournamentId: string,
  body: UpdateTournamentRequest,
): Promise<TournamentResponse> {
  return toTournament(await client.patch(tournamentsPath(leagueId, tournamentId), { body }));
}

/**
 * Moves a tournament to `status` (board). A move `TOURNAMENT_STATUS_TRANSITIONS` does not allow
 * rejects with `409 TOURNAMENT_STATUS_TRANSITION_INVALID`.
 */
export async function changeTournamentStatus(
  client: HttpClient,
  leagueId: string,
  tournamentId: string,
  status: TournamentStatus,
): Promise<TournamentResponse> {
  const body: UpdateStatusRequest<TournamentStatus> = { status };
  return toTournament(await client.patch(`${tournamentsPath(leagueId, tournamentId)}/status`, { body }));
}

/** Deletes a draft tournament (board). Any other status rejects with `409 TOURNAMENT_NOT_DRAFT`. */
export async function deleteTournament(client: HttpClient, leagueId: string, tournamentId: string): Promise<void> {
  await client.delete(tournamentsPath(leagueId, tournamentId));
}
