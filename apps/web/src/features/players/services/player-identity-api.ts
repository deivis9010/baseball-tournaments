import {
  BASEBALL_ERROR_CODES,
  type PlayerIdentityResponse,
  type PlayerResponse,
  type SearchPlayerByCurpRequest,
  type SetPlayerIdentityRequest,
} from '@baseball-tournaments/contracts/baseball';

import { ApiError } from '../../../core/http/api-error';
import { WEB_ERROR_CODES } from '../../../core/http/error-codes';
import type { HttpClient } from '../../../core/http/http-client';
import { isPlayerResponse } from './players-api';

/** Narrows an untrusted value to a `PlayerIdentityResponse`: with a CURP, everything about it must be there. */
export function isPlayerIdentityResponse(value: unknown): value is PlayerIdentityResponse {
  if (typeof value !== 'object' || value === null || !('hasCurp' in value)) {
    return false;
  }
  if (value.hasCurp === false) {
    return true;
  }
  return (
    value.hasCurp === true &&
    'curpMasked' in value &&
    typeof value.curpMasked === 'string' &&
    'noticeVersion' in value &&
    typeof value.noticeVersion === 'string' &&
    'noticeAcceptedAt' in value &&
    typeof value.noticeAcceptedAt === 'string'
  );
}

/** Only ids go in the address, never a CURP. They are encoded: they come from the browser's address. */
function identityPath(leagueId: string, playerId: string): string {
  return `/organizations/${encodeURIComponent(leagueId)}/players/${encodeURIComponent(playerId)}/identity`;
}

function unexpectedResponse(): ApiError {
  return new ApiError({ status: 200, code: WEB_ERROR_CODES.UNEXPECTED_RESPONSE });
}

function toIdentity(response: unknown): PlayerIdentityResponse {
  if (!isPlayerIdentityResponse(response)) {
    throw unexpectedResponse();
  }
  return response;
}

/** The CURP of a player, masked (board only: other members get `403`). */
export async function fetchPlayerIdentity(
  client: HttpClient,
  leagueId: string,
  playerId: string,
  signal?: AbortSignal,
): Promise<PlayerIdentityResponse> {
  return toIdentity(await client.get(identityPath(leagueId, playerId), { signal }));
}

/** Saves the first CURP of a player or, with `replace: true`, corrects it. Answers it masked. */
export async function savePlayerIdentity(
  client: HttpClient,
  leagueId: string,
  playerId: string,
  body: SetPlayerIdentityRequest,
): Promise<PlayerIdentityResponse> {
  return toIdentity(await client.put(identityPath(leagueId, playerId), { body }));
}

/**
 * The full CURP of a player (board only). The API records every call and answers `no-store`; it is a
 * `POST`, which browsers do not cache. The caller keeps the value only in the state of the screen.
 * `404 PLAYER_CURP_NOT_SET` when the player has none.
 */
export async function revealPlayerIdentity(client: HttpClient, leagueId: string, playerId: string): Promise<string> {
  const response = await client.post(`${identityPath(leagueId, playerId)}/reveal`);
  if (typeof response !== 'object' || response === null || !('curp' in response) || typeof response.curp !== 'string') {
    throw unexpectedResponse();
  }
  return response.curp;
}

/**
 * The player of the league with this CURP, or `null` when nobody has it (board only; the API records
 * every search). The CURP goes in the body of a `POST`, never in the address.
 */
export async function searchPlayerByCurp(
  client: HttpClient,
  leagueId: string,
  curp: string,
): Promise<PlayerResponse | null> {
  const body: SearchPlayerByCurpRequest = { curp };
  let response: unknown;
  try {
    response = await client.post(`/organizations/${encodeURIComponent(leagueId)}/players/search-by-curp`, { body });
  } catch (error: unknown) {
    if (error instanceof ApiError && error.code === BASEBALL_ERROR_CODES.PLAYER_NOT_FOUND) {
      return null;
    }
    throw error;
  }
  if (!isPlayerResponse(response)) {
    throw unexpectedResponse();
  }
  return response;
}
