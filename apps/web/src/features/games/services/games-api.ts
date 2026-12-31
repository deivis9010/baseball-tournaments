import {
  type ChangeGameStatusRequest,
  type CreateGameRequest,
  GAME_CHANGE_FIELDS,
  GAME_RESULT_TYPES,
  GAME_STATUSES,
  type GameChange,
  type GameResponse,
  type GameSide,
  type GameUmpire,
  type GameVenue,
  type PublishedGameResult,
  type UpdateGameRequest,
} from '@baseball-tournaments/contracts/baseball';
import type { PaginatedResponse } from '@baseball-tournaments/contracts/core';

import { ApiError } from '../../../core/http/api-error';
import { WEB_ERROR_CODES } from '../../../core/http/error-codes';
import { fetchAllPages } from '../../../core/http/fetch-all-pages';
import type { HttpClient } from '../../../core/http/http-client';
import { isPaginatedResponse } from '../../../core/http/is-paginated-response';
import { isScorerResponse } from '../../scorers/services/scorers-api';
import { isTeamEntryTeam } from '../../team-entries/services/team-entries-api';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const STATUSES: readonly unknown[] = Object.values(GAME_STATUSES);
const CHANGE_FIELDS: readonly unknown[] = Object.values(GAME_CHANGE_FIELDS);

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value !== '';
}

/** Narrows an untrusted value to one side of a game (its entry and team); shared with "my games". */
export function isGameSide(value: unknown): value is GameSide {
  return isRecord(value) && isNonEmptyString(value.entryId) && isTeamEntryTeam(value.team);
}

/** Narrows an untrusted value to the venue of a game; shared with "my games". */
export function isGameVenue(value: unknown): value is GameVenue {
  return isRecord(value) && isNonEmptyString(value.id) && typeof value.name === 'string';
}

function isGameUmpire(value: unknown): value is GameUmpire {
  return isRecord(value) && isNonEmptyString(value.id) && typeof value.name === 'string';
}

/** Narrows an untrusted value to one item of a game's history. The values are drawn as text, so their format is not checked here. */
export function isGameChange(value: unknown): value is GameChange {
  if (!isRecord(value)) {
    return false;
  }
  const { at, field, from, to, reason } = value;
  return (
    typeof at === 'string' &&
    CHANGE_FIELDS.includes(field) &&
    typeof from === 'string' &&
    typeof to === 'string' &&
    typeof reason === 'string'
  );
}

const RESULT_TYPES: readonly unknown[] = Object.values(GAME_RESULT_TYPES);

function isWholeNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value);
}

/** Narrows an untrusted value to the published result of a game. */
export function isPublishedGameResult(value: unknown): value is PublishedGameResult {
  if (!isRecord(value)) {
    return false;
  }
  const { homeRuns, awayRuns, inningsPlayed, type, winnerEntryId, tiebreak } = value;
  return (
    isWholeNumber(homeRuns) &&
    isWholeNumber(awayRuns) &&
    isWholeNumber(inningsPlayed) &&
    RESULT_TYPES.includes(type) &&
    isNonEmptyString(winnerEntryId) &&
    (tiebreak === undefined ||
      (isRecord(tiebreak) && tiebreak.method === 'coinToss' && isNonEmptyString(tiebreak.winnerEntryId)))
  );
}

/** Narrows an untrusted value to a `GameResponse`. The date and time are drawn as text, so their format is not checked here. */
export function isGameResponse(value: unknown): value is GameResponse {
  if (!isRecord(value)) {
    return false;
  }
  const { id, leagueId, tournamentId, status, revision, startsAt, startDate, startTime, venue, home, away } = value;
  const { umpires, scorer, changeHistory, result, createdAt, updatedAt } = value;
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
    umpires.every(isGameUmpire) &&
    // Only the board and the super admin receive the scorer.
    (scorer === undefined || isScorerResponse(scorer)) &&
    Array.isArray(changeHistory) &&
    changeHistory.every(isGameChange) &&
    // Only a published game has its result.
    (result === undefined || isPublishedGameResult(result)) &&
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
 * Schedules a game (board), optionally with its umpires and its scorer. Rejects with `400 GAME_TEAMS_SAME`,
 * `GAME_DATE_OUTSIDE_TOURNAMENT`, `GAME_UMPIRES_INVALID` or `VALIDATION_FAILED`, `404 TEAM_ENTRY_NOT_FOUND`,
 * `VENUE_NOT_FOUND` or `UMPIRE_NOT_FOUND`, `409 VENUE_INACTIVE`, `UMPIRE_INACTIVE`, `GAME_TEAM_BUSY`,
 * `GAME_VENUE_BUSY`, `GAME_UMPIRE_BUSY`, `GAME_SCORER_INVALID` or `TOURNAMENT_CLOSED`.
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

/**
 * Edits the start, the venue, the teams, the umpires or the scorer of a game (board), from the `revision` it read.
 * Answers the game with its new revision and history. Rejects with `400 GAME_REASON_REQUIRED`,
 * `GAME_TEAMS_SAME`, `GAME_DATE_OUTSIDE_TOURNAMENT`, `GAME_UMPIRES_INVALID` or `VALIDATION_FAILED`, `404
 * GAME_NOT_FOUND` or `UMPIRE_NOT_FOUND`, `409 GAME_REVISION_CONFLICT` (someone changed the game since),
 * `GAME_CANCELLED`, `GAME_TEAM_BUSY`, `GAME_VENUE_BUSY`, `GAME_UMPIRE_BUSY`, `VENUE_INACTIVE`,
 * `UMPIRE_INACTIVE`, `GAME_SCORER_INVALID` or `TOURNAMENT_CLOSED`.
 */
export async function updateGame(
  client: HttpClient,
  leagueId: string,
  tournamentId: string,
  gameId: string,
  body: UpdateGameRequest,
): Promise<GameResponse> {
  const response = await client.patch(`${gamesPath(leagueId, tournamentId)}/${encodeURIComponent(gameId)}`, { body });
  if (!isGameResponse(response)) {
    throw unexpectedResponse();
  }
  return response;
}

/**
 * Moves a game along `GAME_STATUS_TRANSITIONS` (board): postpone, reschedule a postponed game with a new
 * start, or cancel. Answers the game with its new status, revision and history. Rejects with `400
 * GAME_REASON_REQUIRED`, `GAME_DATE_OUTSIDE_TOURNAMENT` or `VALIDATION_FAILED`, `404 GAME_NOT_FOUND`, `409
 * GAME_STATUS_TRANSITION_INVALID`, `GAME_REVISION_CONFLICT`, `TOURNAMENT_CLOSED`, and on a reschedule
 * `VENUE_INACTIVE`, `GAME_TEAM_BUSY`, `GAME_VENUE_BUSY` or `GAME_UMPIRE_BUSY`.
 */
export async function changeGameStatus(
  client: HttpClient,
  leagueId: string,
  tournamentId: string,
  gameId: string,
  body: ChangeGameStatusRequest,
): Promise<GameResponse> {
  const path = `${gamesPath(leagueId, tournamentId)}/${encodeURIComponent(gameId)}/status`;
  const response = await client.patch(path, { body });
  if (!isGameResponse(response)) {
    throw unexpectedResponse();
  }
  return response;
}
