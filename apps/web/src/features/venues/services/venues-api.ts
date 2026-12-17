import type {
  CreateVenueRequest,
  GeoLocation,
  UpdateVenueRequest,
  VenueResponse,
} from '@baseball-tournaments/contracts/baseball';
import type { PaginatedResponse } from '@baseball-tournaments/contracts/core';

import { ApiError } from '../../../core/http/api-error';
import { WEB_ERROR_CODES } from '../../../core/http/error-codes';
import type { HttpClient } from '../../../core/http/http-client';
import { isPaginatedResponse } from '../../../core/http/is-paginated-response';

/** Which venues a list shows: every one, or only the active or the inactive ones (`?active`). */
export type VenueFilter = 'all' | 'active' | 'inactive';

export interface VenuePageQuery {
  /** 1-based page. */
  readonly page: number;
  readonly limit: number;
  readonly filter: VenueFilter;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** Narrows an untrusted value to a `GeoLocation`: both coordinates, finite numbers. */
function isGeoLocation(value: unknown): value is GeoLocation {
  return isRecord(value) && isFiniteNumber(value.latitude) && isFiniteNumber(value.longitude);
}

/** Narrows an untrusted value to a `VenueResponse`. */
export function isVenueResponse(value: unknown): value is VenueResponse {
  if (!isRecord(value)) {
    return false;
  }
  const { id, leagueId, name, address, location, active, createdAt, updatedAt } = value;
  return (
    typeof id === 'string' &&
    id !== '' &&
    typeof leagueId === 'string' &&
    typeof name === 'string' &&
    (address === undefined || typeof address === 'string') &&
    (location === undefined || isGeoLocation(location)) &&
    typeof active === 'boolean' &&
    typeof createdAt === 'string' &&
    typeof updatedAt === 'string'
  );
}

function unexpectedResponse(): ApiError {
  return new ApiError({ status: 200, code: WEB_ERROR_CODES.UNEXPECTED_RESPONSE });
}

/** `/organizations/:leagueId/venues`, or one venue under it. Ids are encoded: they come from the address. */
function venuesPath(leagueId: string, venueId?: string): string {
  const list = `/organizations/${encodeURIComponent(leagueId)}/venues`;
  return venueId === undefined ? list : `${list}/${encodeURIComponent(venueId)}`;
}

function activeQuery(filter: VenueFilter): boolean | undefined {
  switch (filter) {
    case 'all':
      return undefined;
    case 'active':
      return true;
    case 'inactive':
      return false;
  }
}

function toVenue(response: unknown): VenueResponse {
  if (!isVenueResponse(response)) {
    throw unexpectedResponse();
  }
  return response;
}

/**
 * One page of the league's venues, sorted by name by the API. Rejects with the `ApiError` of the
 * API, or `UNEXPECTED_RESPONSE` for a malformed body.
 */
export async function fetchVenuePage(
  client: HttpClient,
  leagueId: string,
  { page, limit, filter }: VenuePageQuery,
  signal?: AbortSignal,
): Promise<PaginatedResponse<VenueResponse>> {
  const response = await client.get(venuesPath(leagueId), {
    query: { page, limit, active: activeQuery(filter) },
    signal,
  });
  if (!isPaginatedResponse(response, isVenueResponse)) {
    throw unexpectedResponse();
  }
  return response;
}

/** Creates a venue (board). It starts active; a name already used rejects with `409 VENUE_NAME_TAKEN`. */
export async function createVenue(
  client: HttpClient,
  leagueId: string,
  body: CreateVenueRequest,
): Promise<VenueResponse> {
  return toVenue(await client.post(venuesPath(leagueId), { body }));
}

/**
 * Changes a venue (board). Only the fields present change; an empty `address` or `location: null`
 * removes it, and `active` deactivates (`false`) or reactivates (`true`) it. There is no delete.
 */
export async function updateVenue(
  client: HttpClient,
  leagueId: string,
  venueId: string,
  body: UpdateVenueRequest,
): Promise<VenueResponse> {
  return toVenue(await client.patch(venuesPath(leagueId, venueId), { body }));
}
