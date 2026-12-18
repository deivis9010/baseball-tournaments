import { MAX_PAGE, MAX_PAGE_LIMIT, type PaginatedResponse } from '@baseball-tournaments/contracts/core';

/** Reads one page (1-based) of a list endpoint with `limit` items at most. */
export type PageReader<T> = (page: number, limit: number) => Promise<PaginatedResponse<T>>;

/**
 * Every item of a list endpoint, read in pages of `MAX_PAGE_LIMIT`, for short lists a screen needs
 * whole (for example the options of a select). It stops at the `total` the API reports, at an empty
 * page or at `MAX_PAGE`. A rejection of any page rejects the whole read.
 */
export async function fetchAllPages<T>(readPage: PageReader<T>): Promise<T[]> {
  const items: T[] = [];
  for (let page = 1; page <= MAX_PAGE; page++) {
    const response = await readPage(page, MAX_PAGE_LIMIT);
    items.push(...response.items);
    if (response.items.length === 0 || items.length >= response.total) {
      break;
    }
  }
  return items;
}
