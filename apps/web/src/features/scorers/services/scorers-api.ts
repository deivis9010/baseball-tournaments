import type { ScorerResponse } from '@baseball-tournaments/contracts/baseball';

import { ApiError } from '../../../core/http/api-error';
import { WEB_ERROR_CODES } from '../../../core/http/error-codes';
import type { HttpClient } from '../../../core/http/http-client';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Narrows an untrusted value to a `ScorerResponse` (an account with the scorer role in the league). */
export function isScorerResponse(value: unknown): value is ScorerResponse {
  if (!isRecord(value)) {
    return false;
  }
  const { userId, email, displayName } = value;
  return (
    typeof userId === 'string' &&
    userId !== '' &&
    typeof email === 'string' &&
    (displayName === undefined || typeof displayName === 'string')
  );
}

/**
 * The active scorers of a league (board), by name then email, to choose the scorer of a game. The list
 * is not paged. Rejects with `403` for an account that is not the league's board.
 */
export async function fetchScorers(
  client: HttpClient,
  leagueId: string,
  signal?: AbortSignal,
): Promise<ScorerResponse[]> {
  const response = await client.get(`/organizations/${encodeURIComponent(leagueId)}/scorers`, { signal });
  if (!Array.isArray(response) || !response.every(isScorerResponse)) {
    throw new ApiError({ status: 200, code: WEB_ERROR_CODES.UNEXPECTED_RESPONSE });
  }
  return response;
}
