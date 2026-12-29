import {
  type CreateOrganizationRequest,
  ORGANIZATION_STATUSES,
  type OrganizationResponse,
  type UpdateOrganizationRequest,
} from '@baseball-tournaments/contracts/core';

import { ApiError } from '../../http/api-error';
import { WEB_ERROR_CODES } from '../../http/error-codes';
import { fetchAllPages } from '../../http/fetch-all-pages';
import type { HttpClient } from '../../http/http-client';
import { isPaginatedResponse } from '../../http/is-paginated-response';

/** The organization administration endpoints (super admin only). */
export const ORGANIZATIONS_PATH = '/organizations';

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

function unexpectedResponse(status: number): ApiError {
  return new ApiError({ status, code: WEB_ERROR_CODES.UNEXPECTED_RESPONSE });
}

/**
 * Every organization, for a super admin (`GET /api/organizations`, read whole with `fetchAllPages`). It
 * stops at the `total` the API reports, at an empty page or at `MAX_PAGE`. Rejects with the `ApiError`
 * of the API, or `UNEXPECTED_RESPONSE` for a malformed body.
 */
export function fetchAllOrganizations(client: HttpClient, signal?: AbortSignal): Promise<OrganizationResponse[]> {
  return fetchAllPages(async (page, limit) => {
    const response = await client.get(ORGANIZATIONS_PATH, { query: { page, limit }, signal });
    if (!isPaginatedResponse(response, isOrganizationResponse)) {
      throw unexpectedResponse(200);
    }
    return response;
  });
}

/**
 * Creates an organization (super admin only); it starts active. Rejects with the `ApiError` of the API
 * (for example `409 ORGANIZATION_SLUG_TAKEN` or `VALIDATION_FAILED`), or `UNEXPECTED_RESPONSE` for a
 * malformed body.
 */
export async function createOrganization(
  client: HttpClient,
  body: CreateOrganizationRequest,
): Promise<OrganizationResponse> {
  const response = await client.post(ORGANIZATIONS_PATH, { body });
  if (!isOrganizationResponse(response)) {
    throw unexpectedResponse(201);
  }
  return response;
}

/**
 * Renames an organization or changes its slug (super admin only) and returns it as the API answers.
 * Rejects with the `ApiError` of the API (for example `404 ORGANIZATION_NOT_FOUND` or
 * `409 ORGANIZATION_SLUG_TAKEN`), or `UNEXPECTED_RESPONSE` for a malformed body or an answer for
 * another organization.
 *
 * The names in `GET /api/me` are read at sign in, so the memberships of the session keep the old name
 * until the next sign in; the lists that read the organizations again show the new one at once.
 */
export async function updateOrganization(
  client: HttpClient,
  organizationId: string,
  body: UpdateOrganizationRequest,
): Promise<OrganizationResponse> {
  const response = await client.patch(`${ORGANIZATIONS_PATH}/${encodeURIComponent(organizationId)}`, { body });
  if (!isOrganizationResponse(response) || response.id !== organizationId.toLowerCase()) {
    throw unexpectedResponse(200);
  }
  return response;
}
