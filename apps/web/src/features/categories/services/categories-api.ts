import type {
  CategoryResponse,
  CreateCategoryRequest,
  UpdateCategoryRequest,
} from '@baseball-tournaments/contracts/baseball';
import type { PaginatedResponse } from '@baseball-tournaments/contracts/core';

import { ApiError } from '../../../core/http/api-error';
import { WEB_ERROR_CODES } from '../../../core/http/error-codes';
import type { HttpClient } from '../../../core/http/http-client';
import { isPaginatedResponse } from '../../../core/http/is-paginated-response';

/** Which categories a list shows: every one, or only the active or the inactive ones (`?active`). */
export type CategoryFilter = 'all' | 'active' | 'inactive';

export interface CategoryPageQuery {
  /** 1-based page. */
  readonly page: number;
  readonly limit: number;
  readonly filter: CategoryFilter;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isOptionalString(value: unknown): boolean {
  return value === undefined || typeof value === 'string';
}

/** Narrows an untrusted value to a `CategoryResponse`. */
export function isCategoryResponse(value: unknown): value is CategoryResponse {
  if (!isRecord(value)) {
    return false;
  }
  const { id, leagueId, name, slug, description, active, createdAt, updatedAt } = value;
  return (
    typeof id === 'string' &&
    id !== '' &&
    typeof leagueId === 'string' &&
    typeof name === 'string' &&
    isOptionalString(slug) &&
    isOptionalString(description) &&
    typeof active === 'boolean' &&
    typeof createdAt === 'string' &&
    typeof updatedAt === 'string'
  );
}

function unexpectedResponse(): ApiError {
  return new ApiError({ status: 200, code: WEB_ERROR_CODES.UNEXPECTED_RESPONSE });
}

/** `/organizations/:leagueId/categories`, or one category under it. Ids are encoded: they come from the address. */
function categoriesPath(leagueId: string, categoryId?: string): string {
  const list = `/organizations/${encodeURIComponent(leagueId)}/categories`;
  return categoryId === undefined ? list : `${list}/${encodeURIComponent(categoryId)}`;
}

function activeQuery(filter: CategoryFilter): boolean | undefined {
  switch (filter) {
    case 'all':
      return undefined;
    case 'active':
      return true;
    case 'inactive':
      return false;
  }
}

function toCategory(response: unknown): CategoryResponse {
  if (!isCategoryResponse(response)) {
    throw unexpectedResponse();
  }
  return response;
}

/**
 * One page of the league's categories, sorted by name by the API. Rejects with the `ApiError` of the
 * API, or `UNEXPECTED_RESPONSE` for a malformed body.
 */
export async function fetchCategoryPage(
  client: HttpClient,
  leagueId: string,
  { page, limit, filter }: CategoryPageQuery,
  signal?: AbortSignal,
): Promise<PaginatedResponse<CategoryResponse>> {
  const response = await client.get(categoriesPath(leagueId), {
    query: { page, limit, active: activeQuery(filter) },
    signal,
  });
  if (!isPaginatedResponse(response, isCategoryResponse)) {
    throw unexpectedResponse();
  }
  return response;
}

/** Creates a category (board). It starts active. */
export async function createCategory(
  client: HttpClient,
  leagueId: string,
  body: CreateCategoryRequest,
): Promise<CategoryResponse> {
  return toCategory(await client.post(categoriesPath(leagueId), { body }));
}

/**
 * Changes a category (board). Only the fields present change; an empty `slug` or `description`
 * removes it, and `active` deactivates (`false`) or reactivates (`true`) it.
 */
export async function updateCategory(
  client: HttpClient,
  leagueId: string,
  categoryId: string,
  body: UpdateCategoryRequest,
): Promise<CategoryResponse> {
  return toCategory(await client.patch(categoriesPath(leagueId, categoryId), { body }));
}

/** Deletes a category (board). A category a tournament uses rejects with `409 CATEGORY_IN_USE`. */
export async function deleteCategory(client: HttpClient, leagueId: string, categoryId: string): Promise<void> {
  await client.delete(categoriesPath(leagueId, categoryId));
}
