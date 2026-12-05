import { ERROR_CODES, type ErrorCode } from '@baseball-tournaments/contracts/core';
import { describe, expect, expectTypeOf, it } from 'vitest';

import {
  CLIENT_ERROR_CODES,
  type ClientErrorCode,
  isKnownErrorCode,
  type WebErrorCode,
} from '../../../src/core/http/error-codes';
import { coreEn } from '../../../src/core/i18n/locales/en';
import { coreEs } from '../../../src/core/i18n/locales/es';

// The API codes come from the contracts package, so a new contract code without a text fails here.
const codes = [...Object.values(ERROR_CODES), ...Object.values(CLIENT_ERROR_CODES)];

describe('error codes', () => {
  it.each(codes)('%s has a Spanish text', (code) => {
    const text: unknown = Reflect.get(coreEs.errors, code);

    expect(text).toEqual(expect.stringMatching(/\S/));
  });

  it.each(codes)('%s has an English text', (code) => {
    const text: unknown = Reflect.get(coreEn.errors, code);

    expect(text).toEqual(expect.stringMatching(/\S/));
  });

  it('client-only codes do not reuse a contract code', () => {
    const contractCodes: readonly string[] = Object.values(ERROR_CODES);

    const overlap = Object.values(CLIENT_ERROR_CODES).filter((code) => contractCodes.includes(code));

    expect(overlap).toEqual([]);
    expectTypeOf<Extract<ClientErrorCode, ErrorCode>>().toEqualTypeOf<never>();
  });

  it('the errors texts cover exactly the web codes', () => {
    expectTypeOf<Exclude<keyof typeof coreEs.errors, 'UNKNOWN' | 'reference'>>().toEqualTypeOf<WebErrorCode>();
  });
});

describe('isKnownErrorCode', () => {
  it('accepts a listed code', () => {
    const result = isKnownErrorCode('FORBIDDEN');

    expect(result).toBe(true);
  });

  it('accepts a client-only code', () => {
    const result = isKnownErrorCode('NETWORK_ERROR');

    expect(result).toBe(true);
  });

  it('rejects a code the web does not know', () => {
    const result = isKnownErrorCode('ROSTER_DEADLINE_PASSED');

    expect(result).toBe(false);
  });

  it.each(codes)('accepts %s', (code) => {
    const result = isKnownErrorCode(code);

    expect(result).toBe(true);
  });

  it.each(['toString', '__proto__', 'constructor', 'hasOwnProperty', ''])(
    'rejects the object key %j that is not a code',
    (key) => {
      const result = isKnownErrorCode(key);

      expect(result).toBe(false);
    },
  );

  it('rejects a code written in another case', () => {
    const result = isKnownErrorCode('forbidden');

    expect(result).toBe(false);
  });

  it('rejects a value that is not a string', () => {
    const result = isKnownErrorCode(403);

    expect(result).toBe(false);
  });
});
