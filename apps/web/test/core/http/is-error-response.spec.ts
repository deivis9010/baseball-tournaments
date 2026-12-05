import { describe, expect, it } from 'vitest';

import { parseErrorResponse } from '../../../src/core/http/is-error-response';

describe('parseErrorResponse', () => {
  it('reads a body with only a code', () => {
    const result = parseErrorResponse({ code: 'FORBIDDEN' });

    expect(result).toEqual({ code: 'FORBIDDEN' });
  });

  it('keeps object details and drops the message', () => {
    const details = { fields: [{ field: 'name', constraints: ['isString'] }] };

    const result = parseErrorResponse({ code: 'VALIDATION_FAILED', message: 'dev text', details });

    expect(result).toEqual({ code: 'VALIDATION_FAILED', details });
    expect(result).not.toHaveProperty('message');
  });

  it('keeps details without prototype', () => {
    const details: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
    details.reason = 'x';

    const result = parseErrorResponse({ code: 'CONFLICT', details });

    expect(result?.details).toBe(details);
  });

  it.each([
    ['a string', 'oops'],
    ['an array', [{ field: 'name' }]],
    ['a number', 42],
    ['null', null],
    ['a boolean', true],
    ['a class instance', new Date(0)],
    ['an object with another prototype', Object.create({ inherited: true }) as unknown],
  ])('drops details that are %s and keeps the code', (_label: string, details: unknown) => {
    const result = parseErrorResponse({ code: 'CONFLICT', details });

    expect(result).toEqual({ code: 'CONFLICT' });
    expect(result).not.toHaveProperty('details');
  });

  it('reads JSON with a __proto__ key without polluting any prototype', () => {
    const value: unknown = JSON.parse('{"code":"CONFLICT","details":{"__proto__":{"polluted":true}}}');

    const result = parseErrorResponse(value);

    expect(result?.code).toBe('CONFLICT');
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.getPrototypeOf(result?.details)).toBe(Object.prototype);
  });

  it('reads a body with an undefined message', () => {
    const result = parseErrorResponse({ code: 'CONFLICT', message: undefined });

    expect(result).toEqual({ code: 'CONFLICT' });
  });

  it('reads a body without prototype', () => {
    const body: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
    body.code = 'FORBIDDEN';

    const result = parseErrorResponse(body);

    expect(result).toEqual({ code: 'FORBIDDEN' });
  });

  it.each([
    ['undefined', undefined],
    ['null', null],
    ['a number', 404],
    ['a string', 'FORBIDDEN'],
    ['an array', [{ code: 'FORBIDDEN' }]],
    ['an empty object', {}],
    ['an object without code', { message: 'x' }],
    ['a numeric code', { code: 1 }],
    ['a null code', { code: null }],
    ['an empty code', { code: '' }],
    ['a whitespace-only code', { code: ' \t\n ' }],
    ['a non-string message', { code: 'FORBIDDEN', message: 3 }],
    ['a null message', { code: 'FORBIDDEN', message: null }],
  ])('rejects %s', (_label: string, value: unknown) => {
    const result = parseErrorResponse(value);

    expect(result).toBeUndefined();
  });
});
