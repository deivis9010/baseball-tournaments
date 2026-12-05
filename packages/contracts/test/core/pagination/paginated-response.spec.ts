import { describe, expectTypeOf, it } from 'vitest';
import type { PaginatedResponse } from '../../../src/core/index.js';

interface Item {
  readonly id: string;
}

describe('paginated response contract', () => {
  it('types the items by the type argument', () => {
    expectTypeOf<PaginatedResponse<Item>['items']>().toEqualTypeOf<Item[]>();
    expectTypeOf<PaginatedResponse<number>['items']>().toEqualTypeOf<number[]>();
  });

  it('carries total, page and limit as numbers', () => {
    expectTypeOf<PaginatedResponse<Item>>().toEqualTypeOf<{
      readonly items: Item[];
      readonly total: number;
      readonly page: number;
      readonly limit: number;
    }>();
  });
});
