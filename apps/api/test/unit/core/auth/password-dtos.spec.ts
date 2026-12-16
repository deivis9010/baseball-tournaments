// class-validator reads decorator metadata; in the app Nest loads this polyfill, here nothing else does.
import 'reflect-metadata';
import { PASSWORD_MAX_LENGTH } from '@baseball-tournaments/contracts/core';
import { describe, expect, it } from '@jest/globals';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { ChangePasswordDto } from '../../../../src/core/auth/dto/change-password.dto';
import { LoginDto } from '../../../../src/core/auth/dto/login.dto';
import { PasswordResetDto } from '../../../../src/core/auth/dto/password-reset.dto';
import { passwordPolicyViolations } from '../../../../src/core/users/password-policy';

const FAKE_EMAIL = 'fake.user@example.test';
const FAKE_TOKEN = 'fake-token';

/** The longest password the policy accepts, made of hearts with their variation selector (2 code points each). */
const LONGEST_HEARTS = '❤️'.repeat(PASSWORD_MAX_LENGTH / 2);
/** One code point more than the policy accepts, while class-validator's `isLength` would count only 65. */
const TOO_LONG_HEARTS = `${LONGEST_HEARTS}x`;

/** Returns the `property.constraint` keys of the failures. */
function failuresOf(type: new () => object, body: Record<string, unknown>): string[] {
  return validateSync(plainToInstance(type, body)).flatMap((error) =>
    Object.keys(error.constraints ?? {}).map((constraint) => `${error.property}.${constraint}`),
  );
}

describe('password DTOs', () => {
  it('the policy accepts the longest password of hearts with variation selectors', () => {
    expect(passwordPolicyViolations(LONGEST_HEARTS, FAKE_EMAIL)).toEqual([]);
  });

  it('accepts at login every password the policy accepts at its maximum', () => {
    const failures = failuresOf(LoginDto, { email: FAKE_EMAIL, password: LONGEST_HEARTS });

    expect(failures).toEqual([]);
  });

  it('accepts the longest password as the current one when changing it', () => {
    const failures = failuresOf(ChangePasswordDto, { currentPassword: LONGEST_HEARTS, newPassword: LONGEST_HEARTS });

    expect(failures).toEqual([]);
  });

  it('rejects one code point over the maximum with maxLength in every DTO, as the policy does', () => {
    const login = failuresOf(LoginDto, { email: FAKE_EMAIL, password: TOO_LONG_HEARTS });
    const change = failuresOf(ChangePasswordDto, { currentPassword: 'fake', newPassword: TOO_LONG_HEARTS });
    const reset = failuresOf(PasswordResetDto, { token: FAKE_TOKEN, newPassword: TOO_LONG_HEARTS });

    expect(login).toEqual(['password.maxLength']);
    expect(change).toEqual(['newPassword.maxLength']);
    expect(reset).toEqual(['newPassword.maxLength']);
    expect(passwordPolicyViolations(TOO_LONG_HEARTS, FAKE_EMAIL)).toEqual(['maxLength']);
  });

  it('rejects an empty password at login with minLength, not the old isLength key', () => {
    const failures = failuresOf(LoginDto, { email: FAKE_EMAIL, password: '' });

    expect(failures).toEqual(['password.minLength']);
  });

  it('rejects an empty token with minLength', () => {
    const failures = failuresOf(PasswordResetDto, { token: '', newPassword: 'fake-password-long' });

    expect(failures).toEqual(['token.minLength']);
  });
});
