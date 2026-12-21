import {
  type CreatePlayerRequest,
  HANDEDNESS,
  type Handedness,
  type PlayerResponse,
  type UpdatePlayerRequest,
} from '@baseball-tournaments/contracts/baseball';
import type { PaginatedResponse } from '@baseball-tournaments/contracts/core';

import { ApiError } from '../../../core/http/api-error';
import { WEB_ERROR_CODES } from '../../../core/http/error-codes';
import type { HttpClient } from '../../../core/http/http-client';
import { isPaginatedResponse } from '../../../core/http/is-paginated-response';

export interface PlayerPageQuery {
  /** 1-based page. */
  readonly page: number;
  readonly limit: number;
  /** Words the name must contain; empty lists every player. */
  readonly search: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isHandedness(value: unknown): value is Handedness {
  return Object.values(HANDEDNESS).some((side) => side === value);
}

/** Narrows an untrusted value to a `PlayerResponse`. */
export function isPlayerResponse(value: unknown): value is PlayerResponse {
  if (!isRecord(value)) {
    return false;
  }
  const { id, leagueId, firstName, lastName, bats, throws, revision, createdAt, updatedAt } = value;
  return (
    typeof id === 'string' &&
    id !== '' &&
    typeof leagueId === 'string' &&
    typeof firstName === 'string' &&
    typeof lastName === 'string' &&
    (bats === undefined || isHandedness(bats)) &&
    (throws === undefined || isHandedness(throws)) &&
    typeof revision === 'number' &&
    typeof createdAt === 'string' &&
    typeof updatedAt === 'string'
  );
}

function unexpectedResponse(): ApiError {
  return new ApiError({ status: 200, code: WEB_ERROR_CODES.UNEXPECTED_RESPONSE });
}

/** `/organizations/:leagueId/players`, or one player under it. Ids are encoded: they come from the address. */
function playersPath(leagueId: string, playerId?: string): string {
  const list = `/organizations/${encodeURIComponent(leagueId)}/players`;
  return playerId === undefined ? list : `${list}/${encodeURIComponent(playerId)}`;
}

function toPlayer(response: unknown): PlayerResponse {
  if (!isPlayerResponse(response)) {
    throw unexpectedResponse();
  }
  return response;
}

/**
 * One page of the league's players, sorted by name by the API. Rejects with the `ApiError` of the API,
 * or `UNEXPECTED_RESPONSE` for a malformed body.
 */
export async function fetchPlayerPage(
  client: HttpClient,
  leagueId: string,
  { page, limit, search }: PlayerPageQuery,
  signal?: AbortSignal,
): Promise<PaginatedResponse<PlayerResponse>> {
  const response = await client.get(playersPath(leagueId), {
    query: { page, limit, q: search === '' ? undefined : search },
    signal,
  });
  if (!isPaginatedResponse(response, isPlayerResponse)) {
    throw unexpectedResponse();
  }
  return response;
}

/** One player of the league; `404 PLAYER_NOT_FOUND` when it is not there. */
export async function fetchPlayer(
  client: HttpClient,
  leagueId: string,
  playerId: string,
  signal?: AbortSignal,
): Promise<PlayerResponse> {
  return toPlayer(await client.get(playersPath(leagueId, playerId), { signal }));
}

/** Creates a player (board). Two players may share a name. */
export async function createPlayer(
  client: HttpClient,
  leagueId: string,
  body: CreatePlayerRequest,
): Promise<PlayerResponse> {
  return toPlayer(await client.post(playersPath(leagueId), { body }));
}

/**
 * Changes a player (board). Only the fields present change; `revision` is the one the change is based
 * on, and `409 PLAYER_REVISION_CONFLICT` means someone else changed the player since.
 */
export async function updatePlayer(
  client: HttpClient,
  leagueId: string,
  playerId: string,
  body: UpdatePlayerRequest,
): Promise<PlayerResponse> {
  return toPlayer(await client.patch(playersPath(leagueId, playerId), { body }));
}
