import { describe, expect, it } from 'vitest';

import { ERROR_CODES, isKnownErrorCode } from '../../../src/core/http/error-codes';
import { coreEn } from '../../../src/core/i18n/locales/en';
import { coreEs } from '../../../src/core/i18n/locales/es';

// TODO(H4): iterate the core error codes of @baseball-tournaments/contracts instead.
const codes = Object.values(ERROR_CODES);

describe('ERROR_CODES', () => {
  it.each(codes)('%s has a Spanish text', (code) => {
    const text: unknown = Reflect.get(coreEs.errors, code);

    expect(text).toEqual(expect.stringMatching(/\S/));
  });

  it.each(codes)('%s has an English text', (code) => {
    const text: unknown = Reflect.get(coreEn.errors, code);

    expect(text).toEqual(expect.stringMatching(/\S/));
  });
});

describe('isKnownErrorCode', () => {
  it('accepts a listed code', () => {
    const result = isKnownErrorCode('FORBIDDEN');

    expect(result).toBe(true);
  });

  it('rejects a code the web does not know', () => {
    const result = isKnownErrorCode('ROSTER_DEADLINE_PASSED');

    expect(result).toBe(false);
  });

  it('rejects a value that is not a string', () => {
    const result = isKnownErrorCode(403);

    expect(result).toBe(false);
  });
});
