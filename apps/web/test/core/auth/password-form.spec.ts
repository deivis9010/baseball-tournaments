import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@baseball-tournaments/contracts/core';
import { describe, expect, it } from 'vitest';

import { checkConfirmation, checkNewPassword, newPasswordConstraintOf } from '../../../src/core/auth/password-form';
import { ApiError } from '../../../src/core/http/api-error';

function validationError(fields: unknown): ApiError {
  return new ApiError({ status: 400, code: 'VALIDATION_FAILED', details: { fields } });
}

describe('checkNewPassword', () => {
  it('asks for a password when it is empty', () => {
    expect(checkNewPassword('')).toBe('required');
  });

  it('rejects one character less than the minimum of the contracts', () => {
    expect(checkNewPassword('a'.repeat(PASSWORD_MIN_LENGTH - 1))).toBe('minLength');
  });

  it('accepts exactly the minimum of the contracts', () => {
    expect(checkNewPassword('a'.repeat(PASSWORD_MIN_LENGTH))).toBeUndefined();
  });

  it('rejects one character more than the maximum of the contracts', () => {
    expect(checkNewPassword('a'.repeat(PASSWORD_MAX_LENGTH + 1))).toBe('maxLength');
  });

  it('counts an emoji as one character, as the API does', () => {
    // Twice as many UTF-16 units as characters: counted in units it would pass the minimum.
    const emojis = '🧢'.repeat(PASSWORD_MIN_LENGTH - 1);

    expect(checkNewPassword(emojis)).toBe('minLength');
  });
});

describe('checkConfirmation', () => {
  it('asks for the confirmation when it is empty', () => {
    expect(checkConfirmation('correct horse battery', '')).toBe('required');
  });

  it('reports a confirmation that differs, also only in spaces', () => {
    expect(checkConfirmation('correct horse battery', 'correct horse battery ')).toBe('mismatch');
  });

  it('accepts the same password', () => {
    expect(checkConfirmation('correct horse battery', 'correct horse battery')).toBeUndefined();
  });
});

describe('newPasswordConstraintOf', () => {
  it.each(['differsFromEmail', 'differsFromCurrent', 'minLength', 'maxLength'])(
    'reads the %s rule of newPassword',
    (constraint) => {
      const found = newPasswordConstraintOf(validationError([{ field: 'newPassword', constraints: [constraint] }]));

      expect(found).toBe(constraint);
    },
  );

  it('skips rules it does not know and returns the first known one', () => {
    const error = validationError([{ field: 'newPassword', constraints: ['isString', 'differsFromEmail'] }]);

    expect(newPasswordConstraintOf(error)).toBe('differsFromEmail');
  });

  it.each([
    ['another field', validationError([{ field: 'currentPassword', constraints: ['maxLength'] }])],
    ['only unknown rules', validationError([{ field: 'newPassword', constraints: ['isString'] }])],
    ['details of another shape', validationError('newPassword')],
    ['another code', new ApiError({ status: 400, code: 'CURRENT_PASSWORD_INCORRECT' })],
    ['a value that is not an ApiError', new Error('VALIDATION_FAILED')],
  ])('returns nothing for %s', (_label, error) => {
    expect(newPasswordConstraintOf(error)).toBeUndefined();
  });
});
