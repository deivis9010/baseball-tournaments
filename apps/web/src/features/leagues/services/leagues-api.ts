import {
  ERROR_CODES,
  MAX_PAGE,
  MAX_PAGE_LIMIT,
  ORGANIZATION_STATUSES,
  type OrganizationResponse,
  type PaginatedResponse,
} from '@baseball-tournaments/contracts/core';

import { ApiError } from '../../../core/http/api-error';
import { WEB_ERROR_CODES } from '../../../core/http/error-codes';
import type { HttpClient } from '../../../core/http/http-client';

/** `GET /api/organizations`: every organization, paginated. Super admin only. */
const ORGANIZATIONS_PATH = '/organizations';

const KNOWN_STATUSES: readonly string[] = Object.values(ORGANIZATION_STATUSES);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Narrows an untrusted value to an `OrganizationResponse`. An unknown status fails it. */
export function isOrganizationResponse(value: unknown): value is OrganizationResponse {
  if (!isRecord(value)) {
    return false;
  }
  const { id, name, slug, status, createdAt, updatedAt } = value;
  return (
    typeof id === 'string' &&
    id !== '' &&
    typeof name === 'string' &&
    typeof slug === 'string' &&
    typeof status === 'string' &&
    KNOWN_STATUSES.includes(status) &&
    typeof createdAt === 'string' &&
    typeof updatedAt === 'string'
  );
}

/** Narrows an untrusted body to a page of items that pass `isItem`. */
export function isPaginatedResponse<T>(
  value: unknown,
  isItem: (item: unknown) => item is T,
): value is PaginatedResponse<T> {
  if (!isRecord(value)) {
    return false;
  }
  const { items, total, page, limit } = value;
  return (
    Array.isArray(items) &&
    items.every(isItem) &&
    typeof total === 'number' &&
    typeof page === 'number' &&
    typeof limit === 'number'
  );
}

function isAnything(_item: unknown): _item is unknown {
  return true;
}

function unexpectedResponse(): ApiError {
  return new ApiError({ status: 200, code: WEB_ERROR_CODES.UNEXPECTED_RESPONSE });
}

/**
 * Every organization, for a super admin (`GET /api/organizations`, pages of `MAX_PAGE_LIMIT`). A league
 * is an organization. It stops at the `total` the API reports, at an empty page or at `MAX_PAGE`.
 * Rejects with the `ApiError` of the API, or `UNEXPECTED_RESPONSE` for a malformed body.
 */
export async function fetchAllOrganizations(client: HttpClient, signal?: AbortSignal): Promise<OrganizationResponse[]> {
  const organizations: OrganizationResponse[] = [];
  for (let page = 1; page <= MAX_PAGE; page++) {
    const response = await client.get(ORGANIZATIONS_PATH, { query: { page, limit: MAX_PAGE_LIMIT }, signal });
    if (!isPaginatedResponse(response, isOrganizationResponse)) {
      throw unexpectedResponse();
    }
    organizations.push(...response.items);
    if (response.items.length === 0 || organizations.length >= response.total) {
      break;
    }
  }
  return organizations;
}

/**
 * One organization for a super admin. The API has no `GET /api/organizations/:id`, so it is looked up
 * in the full list; an id that is not there rejects with `404 ORGANIZATION_NOT_FOUND`, the code the API
 * uses for a missing organization.
 */
export async function findOrganization(
  client: HttpClient,
  organizationId: string,
  signal?: AbortSignal,
): Promise<OrganizationResponse> {
  const organizations = await fetchAllOrganizations(client, signal);
  const organization = organizations.find(({ id }) => id === organizationId.toLowerCase());
  if (organization === undefined) {
    throw new ApiError({ status: 404, code: ERROR_CODES.ORGANIZATION_NOT_FOUND });
  }
  return organization;
}

/**
 * Asks the API whether the account may read the league, with the lightest league read there is
 * (`GET /api/organizations/:id/categories?limit=1`, any member). Resolves when it may; otherwise
 * rejects with the API's error: `403 FORBIDDEN` for a league the account does not belong to,
 * `400 VALIDATION_FAILED` for an id that is not an ObjectId.
 */
export async function checkLeagueAccess(client: HttpClient, leagueId: string, signal?: AbortSignal): Promise<void> {
  const response = await client.get(`${ORGANIZATIONS_PATH}/${encodeURIComponent(leagueId)}/categories`, {
    query: { limit: 1 },
    signal,
  });
  if (!isPaginatedResponse(response, isAnything)) {
    throw unexpectedResponse();
  }
}
