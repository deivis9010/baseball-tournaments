import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  DEFAULT_PAGE,
  DEFAULT_PAGE_LIMIT,
  MAX_PAGE,
  MAX_PAGE_LIMIT,
  type PaginationQuery,
} from '../../../src/core/index.js';

describe('pagination query contract', () => {
  it('starts on page 1', () => {
    expect(DEFAULT_PAGE).toBe(1);
  });

  it('pages 20 items by default and at most 100', () => {
    expect(DEFAULT_PAGE_LIMIT).toBe(20);
    expect(MAX_PAGE_LIMIT).toBe(100);
  });

  it('accepts at most page 1000, so one request skips under 100 000 documents', () => {
    expect(MAX_PAGE).toBe(1000);
    expect((MAX_PAGE - 1) * MAX_PAGE_LIMIT).toBeLessThan(100_000);
  });

  it('keeps the default page size within the maximum', () => {
    expect(DEFAULT_PAGE_LIMIT).toBeLessThanOrEqual(MAX_PAGE_LIMIT);
  });

  it('types page and limit as optional numbers', () => {
    expectTypeOf<PaginationQuery>().toEqualTypeOf<{ readonly page?: number; readonly limit?: number }>();
    expectTypeOf<Record<string, never>>().toExtend<PaginationQuery>();
  });
});
