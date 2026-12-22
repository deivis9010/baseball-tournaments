import type { PlayerIdentityResponse, SetPlayerIdentityRequest } from '@baseball-tournaments/contracts/baseball';

import { ApiError } from '../../../core/http/api-error';
import { WEB_ERROR_CODES } from '../../../core/http/error-codes';
import type { HttpClient } from '../../../core/http/http-client';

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

function toIdentity(response: unknown): PlayerIdentityResponse {
  if (!isPlayerIdentityResponse(response)) {
    throw new ApiError({ status: 200, code: WEB_ERROR_CODES.UNEXPECTED_RESPONSE });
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
