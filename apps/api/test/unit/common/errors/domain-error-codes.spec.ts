import { ERROR_CODES } from '@baseball-tournaments/contracts/core';
import { describe, expect, it } from '@jest/globals';
import { AppError } from '../../../../src/common/errors/app-error';
import { defineErrorCodes } from '../../../../src/common/errors/domain-error-codes';

describe('defineErrorCodes', () => {
  it('returns the same codes', () => {
    const codes = defineErrorCodes({ FAKE_NOT_FOUND: 'FAKE_NOT_FOUND', FAKE_2_TAKEN: 'FAKE_2_TAKEN' });

    expect({ ...codes }).toEqual({ FAKE_NOT_FOUND: 'FAKE_NOT_FOUND', FAKE_2_TAKEN: 'FAKE_2_TAKEN' });
  });

  it('returns a frozen object', () => {
    const codes = defineErrorCodes({ FAKE_NOT_FOUND: 'FAKE_NOT_FOUND' });

    expect(Object.isFrozen(codes)).toBe(true);
  });

  it('cannot be changed after it is declared', () => {
    const codes = defineErrorCodes({ FAKE_NOT_FOUND: 'FAKE_NOT_FOUND' });

    const changed = Reflect.set(codes, 'FAKE_NOT_FOUND', 'OTHER_CODE');
    const added = Reflect.set(codes, 'FAKE_ADDED', 'FAKE_ADDED');

    expect([changed, added]).toEqual([false, false]);
    expect({ ...codes }).toEqual({ FAKE_NOT_FOUND: 'FAKE_NOT_FOUND' });
  });

  it('rejects a value that is not a string, at compile time and at load', () => {
    // @ts-expect-error A code must be a string.
    const declare = (): unknown => defineErrorCodes({ FAKE: 404 });

    expect(declare).toThrow('Malformed error code: 404');
  });

  it('does not freeze or keep a reference to the object it was given', () => {
    const input = { FAKE_NOT_FOUND: 'FAKE_NOT_FOUND' };

    const codes = defineErrorCodes(input);

    expect(Object.isFrozen(input)).toBe(false);
    expect(codes).not.toBe(input);
  });

  it.each([
    'fake_not_found',
    'FakeNotFound',
    'FAKE-NOT-FOUND',
    '_FAKE',
    'FAKE_',
    'FAKE__CODE',
    '1FAKE',
    '',
    'F'.repeat(65),
  ])('rejects the malformed code %j', (code) => {
    expect(() => defineErrorCodes({ FAKE: code })).toThrow(`Malformed error code: ${code}`);
  });

  it('accepts a code of 64 characters', () => {
    const code = 'F'.repeat(64);

    expect(defineErrorCodes({ FAKE: code }).FAKE).toBe(code);
  });

  it.each([ERROR_CODES.CONFLICT, ERROR_CODES.USER_NOT_FOUND])('rejects the core code %s', (code) => {
    expect(() => defineErrorCodes({ FAKE: code })).toThrow(`Error code is already a core code: ${code}`);
  });

  it('rejects a code repeated within the same declaration', () => {
    const codes = { FAKE_A: 'FAKE_REPEATED', FAKE_B: 'FAKE_REPEATED' };

    const declare = (): unknown => defineErrorCodes(codes);

    expect(declare).toThrow('Error code is declared twice: FAKE_REPEATED');
  });

  it('gives codes that AppError accepts', () => {
    const codes = defineErrorCodes({ FAKE_DEADLINE_PASSED: 'FAKE_DEADLINE_PASSED' });

    const error = new AppError(codes.FAKE_DEADLINE_PASSED, 409);

    expect(error.code).toBe('FAKE_DEADLINE_PASSED');
    expect(error.status).toBe(409);
  });

  it('keeps plain string literals out of AppError at compile time', () => {
    // Type test, checked by `npm run typecheck`: a literal is neither a core code nor a declared one.
    // @ts-expect-error A plain string literal is not an ErrorCode or a DomainErrorCode.
    const error = new AppError('ANY_LITERAL', 404);

    expect(error.code).toBe('ANY_LITERAL');
  });
});
