import { describe, expect, it } from 'vitest';

import { isErrorResponse } from '../../../src/core/http/is-error-response';

describe('isErrorResponse', () => {
  it('accepts a body with only a code', () => {
    const result = isErrorResponse({ code: 'FORBIDDEN' });

    expect(result).toBe(true);
  });

  it('accepts a body with a message and details', () => {
    const result = isErrorResponse({ code: 'VALIDATION_FAILED', message: 'dev text', details: { fields: [] } });

    expect(result).toBe(true);
  });

  it.each([
    ['null', null],
    ['a string', 'FORBIDDEN'],
    ['an array', [{ code: 'FORBIDDEN' }]],
    ['an object without code', { message: 'x' }],
    ['a numeric code', { code: 1 }],
    ['an empty code', { code: '' }],
    ['a whitespace-only code', { code: ' \t\n ' }],
    ['a non-string message', { code: 'FORBIDDEN', message: 3 }],
  ])('rejects %s', (_label: string, value: unknown) => {
    const result = isErrorResponse(value);

    expect(result).toBe(false);
  });

  it('accepts a body with null details and an undefined message', () => {
    const result = isErrorResponse({ code: 'CONFLICT', message: undefined, details: null });

    expect(result).toBe(true);
  });

  it('accepts a body without prototype', () => {
    const body: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
    body.code = 'FORBIDDEN';

    const result = isErrorResponse(body);

    expect(result).toBe(true);
  });

  it.each([
    ['undefined', undefined],
    ['a number', 404],
    ['an empty object', {}],
    ['a null code', { code: null }],
    ['a null message', { code: 'FORBIDDEN', message: null }],
  ])('also rejects %s', (_label: string, value: unknown) => {
    const result = isErrorResponse(value);

    expect(result).toBe(false);
  });
});
