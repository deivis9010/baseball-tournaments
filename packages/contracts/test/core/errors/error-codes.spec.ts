import { describe, expect, expectTypeOf, it } from 'vitest';
import { COMMON_ERROR_CODES, ERROR_CODES, EXAMPLE_ERROR_CODES, type ErrorCode } from '../../../src/core/index.js';

const CODE_FORMAT = /^[A-Z][A-Z0-9_]*$/;

describe('ERROR_CODES', () => {
  it('uses each key as its own value', () => {
    const entries = Object.entries(ERROR_CODES);

    for (const [key, value] of entries) {
      expect(value).toBe(key);
    }
  });

  it('only has UPPER_SNAKE_CASE codes', () => {
    const values = Object.values(ERROR_CODES);

    for (const value of values) {
      expect(value).toMatch(CODE_FORMAT);
    }
  });

  it('does not repeat a key between groups', () => {
    const commonKeys = Object.keys(COMMON_ERROR_CODES);
    const exampleKeys = Object.keys(EXAMPLE_ERROR_CODES);

    const repeated = commonKeys.filter((key) => exampleKeys.includes(key));

    expect(repeated).toEqual([]);
  });

  it('combines every group without losing a code', () => {
    const groupCount = Object.keys(COMMON_ERROR_CODES).length + Object.keys(EXAMPLE_ERROR_CODES).length;

    const combinedCount = Object.keys(ERROR_CODES).length;

    expect(combinedCount).toBe(groupCount);
    expect(ERROR_CODES).toEqual({ ...COMMON_ERROR_CODES, ...EXAMPLE_ERROR_CODES });
  });

  it('types ErrorCode as the union of the code values', () => {
    expectTypeOf<ErrorCode>().toEqualTypeOf<(typeof ERROR_CODES)[keyof typeof ERROR_CODES]>();
    expectTypeOf<ErrorCode>().toEqualTypeOf<
      | 'INTERNAL_ERROR'
      | 'VALIDATION_FAILED'
      | 'REQUEST_MALFORMED'
      | 'REQUEST_REJECTED'
      | 'UNAUTHENTICATED'
      | 'FORBIDDEN'
      | 'CONFLICT'
      | 'ROUTE_NOT_FOUND'
      | 'PAYLOAD_TOO_LARGE'
      | 'RATE_LIMIT_EXCEEDED'
      | 'SERVICE_UNAVAILABLE'
      | 'EXAMPLE_NOT_FOUND'
      | 'EXAMPLE_NAME_TAKEN'
    >();
  });
});
