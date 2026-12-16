import { MAX_PAGE, MAX_PAGE_LIMIT, type PaginatedResponse } from '@baseball-tournaments/contracts/core';
import { describe, expect, it, vi } from 'vitest';

import { fetchAllPages } from '../../../src/core/http/fetch-all-pages';

/** A reader over `items` that answers pages of `limit` and reports `total` (by default the real count). */
function readerOver(items: readonly number[], total = items.length) {
  return vi.fn((page: number, limit: number): Promise<PaginatedResponse<number>> =>
    Promise.resolve({ items: items.slice((page - 1) * limit, page * limit), total, page, limit }),
  );
}

describe('fetchAllPages', () => {
  it('reads one page when everything fits', async () => {
    const read = readerOver([1, 2, 3]);

    const items = await fetchAllPages(read);

    expect(items).toEqual([1, 2, 3]);
    expect(read).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledWith(1, MAX_PAGE_LIMIT);
  });

  it('reads page after page until the total', async () => {
    const all = Array.from({ length: MAX_PAGE_LIMIT + 5 }, (_, index) => index);
    const read = readerOver(all);

    const items = await fetchAllPages(read);

    expect(items).toEqual(all);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('stops at an empty page even when the total says there is more', async () => {
    const read = readerOver([1], 50);

    const items = await fetchAllPages(read);

    expect(items).toEqual([1]);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('stops at MAX_PAGE even when every page is full and the total never comes', async () => {
    const read = vi.fn((page: number, limit: number): Promise<PaginatedResponse<number>> =>
      Promise.resolve({ items: [page], total: Number.MAX_SAFE_INTEGER, page, limit }),
    );

    const items = await fetchAllPages(read);

    expect(read).toHaveBeenCalledTimes(MAX_PAGE);
    expect(read).toHaveBeenLastCalledWith(MAX_PAGE, MAX_PAGE_LIMIT);
    expect(items).toHaveLength(MAX_PAGE);
  });

  it('passes a rejection through', async () => {
    const read = vi.fn(() => Promise.reject(new Error('offline')));

    const result = fetchAllPages(read);

    await expect(result).rejects.toThrow('offline');
  });
});
