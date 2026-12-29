import {
  type CreateGameRequest,
  GAME_STATUSES,
  type GameResponse,
  type GameSide,
  type GameVenue,
} from '@baseball-tournaments/contracts/baseball';
import type { PaginatedResponse } from '@baseball-tournaments/contracts/core';

import { ApiError } from '../../../core/http/api-error';
import { WEB_ERROR_CODES } from '../../../core/http/error-codes';
import { fetchAllPages } from '../../../core/http/fetch-all-pages';
import type { HttpClient } from '../../../core/http/http-client';
import { isPaginatedResponse } from '../../../core/http/is-paginated-response';
import { isTeamEntryTeam } from '../../team-entries/services/team-entries-api';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const STATUSES: readonly unknown[] = Object.values(GAME_STATUSES);

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value !== '';
}

function isGameSide(value: unknown): value is GameSide {
  return isRecord(value) && isNonEmptyString(value.entryId) && isTeamEntryTeam(value.team);
}

function isGameVenue(value: unknown): value is GameVenue {
  return isRecord(value) && isNonEmptyString(value.id) && typeof value.name === 'string';
}

/** Narrows an untrusted value to a `GameResponse`. The date and time are drawn as text, so their format is not checked here. */
export function isGameResponse(value: unknown): value is GameResponse {
  if (!isRecord(value)) {
    return false;
  }
  const { id, leagueId, tournamentId, status, revision, startsAt, startDate, startTime, venue, home, away } = value;
  const { umpires, changeHistory, createdAt, updatedAt } = value;
  return (
    isNonEmptyString(id) &&
    typeof leagueId === 'string' &&
    typeof tournamentId === 'string' &&
    STATUSES.includes(status) &&
    typeof revision === 'number' &&
    Number.isInteger(revision) &&
    typeof startsAt === 'string' &&
    typeof startDate === 'string' &&
    typeof startTime === 'string' &&
    isGameVenue(venue) &&
    isGameSide(home) &&
    isGameSide(away) &&
    Array.isArray(umpires) &&
    umpires.every((umpireId) => typeof umpireId === 'string') &&
    Array.isArray(changeHistory) &&
    changeHistory.length === 0 &&
    typeof createdAt === 'string' &&
    typeof updatedAt === 'string'
  );
}

function unexpectedResponse(): ApiError {
  return new ApiError({ status: 200, code: WEB_ERROR_CODES.UNEXPECTED_RESPONSE });
}

/** `/organizations/:leagueId/tournaments/:tournamentId/games`. Ids are encoded: they come from the address. */
function gamesPath(leagueId: string, tournamentId: string): string {
  return `/organizations/${encodeURIComponent(leagueId)}/tournaments/${encodeURIComponent(tournamentId)}/games`;
}

/**
 * Every game of a tournament, each with its teams and venue, in start order (read whole with
 * `fetchAllPages`). An unknown tournament rejects with `404 TOURNAMENT_NOT_FOUND`.
 */
export function fetchAllGames(
  client: HttpClient,
  leagueId: string,
  tournamentId: string,
  signal?: AbortSignal,
): Promise<GameResponse[]> {
  return fetchAllPages(async (page, limit): Promise<PaginatedResponse<GameResponse>> => {
    const response = await client.get(gamesPath(leagueId, tournamentId), { query: { page, limit }, signal });
    if (!isPaginatedResponse(response, isGameResponse)) {
      throw unexpectedResponse();
    }
    return response;
  });
}

/**
 * Schedules a game (board). Rejects with `400 GAME_TEAMS_SAME`, `GAME_DATE_OUTSIDE_TOURNAMENT` or
 * `VALIDATION_FAILED`, `404 TEAM_ENTRY_NOT_FOUND` or `VENUE_NOT_FOUND`, `409 VENUE_INACTIVE` or
 * `TOURNAMENT_CLOSED`.
 */
export async function createGame(
  client: HttpClient,
  leagueId: string,
  tournamentId: string,
  body: CreateGameRequest,
): Promise<GameResponse> {
  const response = await client.post(gamesPath(leagueId, tournamentId), { body });
  if (!isGameResponse(response)) {
    throw unexpectedResponse();
  }
  return response;
}
