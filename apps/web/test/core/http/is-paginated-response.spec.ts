import { describe, expect, it } from 'vitest';

import { isPaginatedResponse } from '../../../src/core/http/is-paginated-response';

function isNumber(value: unknown): value is number {
  return typeof value === 'number';
}

describe('isPaginatedResponse', () => {
  it('accepts a page whose items all pass the item guard', () => {
    const value: unknown = { items: [1, 2], total: 2, page: 1, limit: 20 };

    const accepted = isPaginatedResponse(value, isNumber);

    expect(accepted).toBe(true);
  });

  it.each([
    null,
    [],
    { items: [1, 'two'], total: 2, page: 1, limit: 20 },
    { items: [], total: '0', page: 1, limit: 20 },
    { items: [], total: 0, limit: 20 },
    { total: 0, page: 1, limit: 20 },
  ])('rejects %j', (value) => {
    const accepted = isPaginatedResponse(value, isNumber);

    expect(accepted).toBe(false);
  });
});
