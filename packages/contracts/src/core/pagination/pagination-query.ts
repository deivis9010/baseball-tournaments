/** Page sent when `?page` is missing. Pages are 1-based. */
export const DEFAULT_PAGE = 1;

/** Page size sent when `?limit` is missing. */
export const DEFAULT_PAGE_LIMIT = 20;

/** Largest `?limit` the API accepts; a bigger one fails with 400 VALIDATION_FAILED. */
export const MAX_PAGE_LIMIT = 100;

/**
 * Largest `?page` the API accepts; a bigger one fails with 400 VALIDATION_FAILED. It bounds how many
 * documents one request may skip (`(MAX_PAGE - 1) * MAX_PAGE_LIMIT`, under 100 000), since a skip
 * costs the database a scan of every skipped document.
 */
export const MAX_PAGE = 1000;

/**
 * `?page&limit` of every list endpoint. Both are positive integers; a missing one takes
 * `DEFAULT_PAGE` or `DEFAULT_PAGE_LIMIT`; `page` is at most `MAX_PAGE` and `limit` at most
 * `MAX_PAGE_LIMIT`.
 */
export interface PaginationQuery {
  readonly page?: number;
  readonly limit?: number;
}
