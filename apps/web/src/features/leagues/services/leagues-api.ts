import { ERROR_CODES, type OrganizationResponse } from '@baseball-tournaments/contracts/core';

import { ApiError } from '../../../core/http/api-error';
import { WEB_ERROR_CODES } from '../../../core/http/error-codes';
import type { HttpClient } from '../../../core/http/http-client';
import { isPaginatedResponse } from '../../../core/http/is-paginated-response';
import { fetchAllOrganizations, ORGANIZATIONS_PATH } from '../../../core/organizations/services/organizations-api';

/** A league is an organization: the organization list and its guard live in core (`core/organizations`). */

function isAnything(_item: unknown): _item is unknown {
  return true;
}

function unexpectedResponse(): ApiError {
  return new ApiError({ status: 200, code: WEB_ERROR_CODES.UNEXPECTED_RESPONSE });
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
