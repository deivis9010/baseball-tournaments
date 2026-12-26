import { describe, expect, it } from 'vitest';

import { ApiError } from '../../../src/core/http/api-error';
import {
  ACCOUNT_LIMITS,
  accountProblemsOf,
  checkAccountForm,
  firstAccountProblemField,
  toCreateUserRequest,
} from '../../../src/core/users/account-form';

/** A valid email of exactly `length` characters (code points), ending in `@example.test`. */
function emailOf(length: number, letter = 'a'): string {
  const domain = '@example.test';
  return `${letter.repeat(length - domain.length)}${domain}`;
}

function validationError(fields: { field: string; constraints: string[] }[]): ApiError {
  return new ApiError({ status: 400, code: 'VALIDATION_FAILED', details: { fields } });
}

describe('account form', () => {
  it('accepts an email with no display name', () => {
    expect(checkAccountForm({ email: ' persona1@example.test ', displayName: '' })).toEqual({});
  });

  it('requires the email, also when it is only spaces', () => {
    expect(checkAccountForm({ email: '   ', displayName: '' })).toEqual({ email: 'required' });
  });

  it('rejects a text that does not look like an email', () => {
    expect(checkAccountForm({ email: 'persona1', displayName: '' })).toEqual({ email: 'invalid' });
  });

  it('counts the email length in characters, not UTF-16 units', () => {
    const atLimit = emailOf(ACCOUNT_LIMITS.emailMaxLength, '😀');

    expect(atLimit.length).toBeGreaterThan(ACCOUNT_LIMITS.emailMaxLength);
    expect(checkAccountForm({ email: atLimit, displayName: '' })).toEqual({});
    expect(checkAccountForm({ email: emailOf(ACCOUNT_LIMITS.emailMaxLength + 1), displayName: '' })).toEqual({
      email: 'maxLength',
    });
  });

  it('accepts a display name at its limit in characters and rejects one past it, trimmed', () => {
    const atLimit = `  ${'é'.repeat(ACCOUNT_LIMITS.displayNameMaxLength)}  `;

    expect(checkAccountForm({ email: 'persona1@example.test', displayName: atLimit })).toEqual({});
    expect(
      checkAccountForm({
        email: 'persona1@example.test',
        displayName: 'a'.repeat(ACCOUNT_LIMITS.displayNameMaxLength + 1),
      }),
    ).toEqual({ displayName: 'maxLength' });
  });

  it('finds the first field with a problem in the order shown', () => {
    expect(firstAccountProblemField({ displayName: 'maxLength', email: 'required' })).toBe('email');
    expect(firstAccountProblemField({ displayName: 'maxLength' })).toBe('displayName');
    expect(firstAccountProblemField({})).toBeUndefined();
  });

  it('sends trimmed values and leaves an empty display name out', () => {
    expect(toCreateUserRequest({ email: ' persona1@example.test ', displayName: '  ' })).toEqual({
      email: 'persona1@example.test',
    });
    expect(toCreateUserRequest({ email: 'persona1@example.test', displayName: ' Persona Uno ' })).toEqual({
      email: 'persona1@example.test',
      displayName: 'Persona Uno',
    });
  });

  it('reads the field problems the API reports', () => {
    const error = validationError([
      { field: 'email', constraints: ['isEmail'] },
      { field: 'displayName', constraints: ['maxLength'] },
    ]);

    expect(accountProblemsOf(error)).toEqual({ email: 'invalid', displayName: 'maxLength' });
  });

  it('reads a too long email reported by the API', () => {
    expect(accountProblemsOf(validationError([{ field: 'email', constraints: ['maxLength', 'isEmail'] }]))).toEqual({
      email: 'maxLength',
    });
  });

  it.each([
    ['another code', new ApiError({ status: 409, code: 'USER_EMAIL_TAKEN' })],
    ['a validation error without details', new ApiError({ status: 400, code: 'VALIDATION_FAILED' })],
    ['only unknown fields', validationError([{ field: 'role', constraints: ['whitelistValidation'] }])],
    ['an unknown rule', validationError([{ field: 'email', constraints: ['isUnique'] }])],
    ['an error that is not from the API', new Error('boom')],
  ])('leaves %s to the general message', (_case, error) => {
    expect(accountProblemsOf(error)).toBeUndefined();
  });
});
