import {
  type DecideRosterEntryRequest,
  PLAYER_POSITIONS,
  type ProposedRosterEntryResponse,
  type ProposeRosterEntryRequest,
  ROSTER_ENTRY_STATUSES,
  ROSTER_PLAYER_SOURCES,
  type RosterEntryPlayer,
  type RosterEntryResponse,
} from '@baseball-tournaments/contracts/baseball';
import type { PaginatedResponse } from '@baseball-tournaments/contracts/core';

import { ApiError } from '../../../core/http/api-error';
import { WEB_ERROR_CODES } from '../../../core/http/error-codes';
import { fetchAllPages } from '../../../core/http/fetch-all-pages';
import type { HttpClient } from '../../../core/http/http-client';
import { isPaginatedResponse } from '../../../core/http/is-paginated-response';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const STATUSES: readonly unknown[] = Object.values(ROSTER_ENTRY_STATUSES);
const POSITIONS: readonly unknown[] = Object.values(PLAYER_POSITIONS);
const SOURCES: readonly unknown[] = Object.values(ROSTER_PLAYER_SOURCES);

function isRosterEntryPlayer(value: unknown): value is RosterEntryPlayer {
  if (!isRecord(value)) {
    return false;
  }
  const { id, firstName, lastName, hasCurp } = value;
  return (
    typeof id === 'string' &&
    typeof firstName === 'string' &&
    typeof lastName === 'string' &&
    typeof hasCurp === 'boolean'
  );
}

/** Narrows an untrusted value to a `RosterEntryResponse`. */
export function isRosterEntryResponse(value: unknown): value is RosterEntryResponse {
  if (!isRecord(value)) {
    return false;
  }
  const { id, leagueId, tournamentId, teamEntryId, teamId, playerId, player, number, positions, status, active } =
    value;
  return (
    typeof id === 'string' &&
    id !== '' &&
    typeof leagueId === 'string' &&
    typeof tournamentId === 'string' &&
    typeof teamEntryId === 'string' &&
    typeof teamId === 'string' &&
    // Both `null` when the caller may not know the player (linked by CURP, not approved yet).
    ((typeof playerId === 'string' && isRosterEntryPlayer(player)) || (playerId === null && player === null)) &&
    typeof value.linkedByCurp === 'boolean' &&
    typeof number === 'number' &&
    Array.isArray(positions) &&
    positions.every((position) => POSITIONS.includes(position)) &&
    STATUSES.includes(status) &&
    typeof active === 'boolean' &&
    typeof value.proposedAt === 'string' &&
    isTextOrNull(value.resolvedAt) &&
    isTextOrNull(value.rejectionReason) &&
    isTextOrNull(value.curpExceptionReason) &&
    typeof value.revision === 'number' &&
    typeof value.createdAt === 'string' &&
    typeof value.updatedAt === 'string'
  );
}

function isTextOrNull(value: unknown): boolean {
  return value === null || typeof value === 'string';
}

function isProposedRosterEntryResponse(value: unknown): value is ProposedRosterEntryResponse {
  return isRosterEntryResponse(value) && isRecord(value) && SOURCES.includes(value.playerSource);
}

function unexpectedResponse(): ApiError {
  return new ApiError({ status: 200, code: WEB_ERROR_CODES.UNEXPECTED_RESPONSE });
}

/** `/organizations/:leagueId/tournaments/:tournamentId/team-entries/:teamEntryId/roster-entries`, ids encoded. */
function rosterPath(leagueId: string, tournamentId: string, teamEntryId: string): string {
  return (
    `/organizations/${encodeURIComponent(leagueId)}/tournaments/${encodeURIComponent(tournamentId)}` +
    `/team-entries/${encodeURIComponent(teamEntryId)}/roster-entries`
  );
}

/**
 * The whole roster of a team entry, by number (read with `fetchAllPages`). Board, scorers and the team's
 * managers read it; another manager gets `403 FORBIDDEN`.
 */
export function fetchAllRosterEntries(
  client: HttpClient,
  leagueId: string,
  tournamentId: string,
  teamEntryId: string,
  signal?: AbortSignal,
): Promise<RosterEntryResponse[]> {
  return fetchAllPages(async (page, limit): Promise<PaginatedResponse<RosterEntryResponse>> => {
    const response = await client.get(rosterPath(leagueId, tournamentId, teamEntryId), {
      query: { page, limit },
      signal,
    });
    if (!isPaginatedResponse(response, isRosterEntryResponse)) {
      throw unexpectedResponse();
    }
    return response;
  });
}

/**
 * Proposes a player for the roster (board or a manager of the team). Rejects with the code of the
 * broken rule, for example `409 ROSTER_PLAYER_ALREADY_REGISTERED` or `ROSTER_NUMBER_TAKEN`.
 */
export async function proposeRosterEntry(
  client: HttpClient,
  leagueId: string,
  tournamentId: string,
  teamEntryId: string,
  body: ProposeRosterEntryRequest,
): Promise<ProposedRosterEntryResponse> {
  const response = await client.post(rosterPath(leagueId, tournamentId, teamEntryId), { body });
  if (!isProposedRosterEntryResponse(response)) {
    throw unexpectedResponse();
  }
  return response;
}

/**
 * The board's decision on a proposed entry (approve, or reject with a reason), based on the `revision` it
 * read. Rejects with the code of the broken rule, for example `409 ROSTER_ENTRY_REVISION_CONFLICT`,
 * `ROSTER_CURP_REQUIRED` or `ROSTER_NUMBER_TAKEN`.
 */
export async function decideRosterEntry(
  client: HttpClient,
  leagueId: string,
  tournamentId: string,
  teamEntryId: string,
  id: string,
  body: DecideRosterEntryRequest,
): Promise<RosterEntryResponse> {
  const response = await client.patch(
    `${rosterPath(leagueId, tournamentId, teamEntryId)}/${encodeURIComponent(id)}/status`,
    { body },
  );
  if (!isRosterEntryResponse(response)) {
    throw unexpectedResponse();
  }
  return response;
}
