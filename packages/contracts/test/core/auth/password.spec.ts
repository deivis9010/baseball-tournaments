import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  type ChangePasswordRequest,
  type PasswordResetRequest,
  type PasswordSetupLinkResponse,
} from '../../../src/core/index.js';

describe('password contract', () => {
  it('allows passwords from 12 to 128 characters', () => {
    expect(PASSWORD_MIN_LENGTH).toBe(12);
    expect(PASSWORD_MAX_LENGTH).toBe(128);
  });

  it('has the request and link shapes', () => {
    expectTypeOf<keyof ChangePasswordRequest>().toEqualTypeOf<'currentPassword' | 'newPassword'>();
    expectTypeOf<keyof PasswordResetRequest>().toEqualTypeOf<'token' | 'newPassword'>();
    expectTypeOf<PasswordSetupLinkResponse>().toEqualTypeOf<{
      readonly token: string;
      readonly expiresAt: string;
    }>();
  });
});
