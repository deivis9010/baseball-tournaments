import { describe, expect, it } from 'vitest';

import { readResetToken } from '../../../src/core/auth/pages/ResetPasswordPage';
import { buildSetupLink } from '../../../src/core/users/setup-link';

const ORIGIN = 'https://app.example.test';
const TOKEN = 'fake-token_AbC-123';

describe('setup link', () => {
  it('opens the reset page of the origin with the token in the fragment', () => {
    expect(buildSetupLink(ORIGIN, '/reset-password', TOKEN)).toBe(
      'https://app.example.test/reset-password#token=fake-token_AbC-123',
    );
  });

  it('never puts the token in the query', () => {
    const url = new URL(buildSetupLink(ORIGIN, '/reset-password?token=old', TOKEN));

    expect(url.search).toBe('');
    expect(url.searchParams.has('token')).toBe(false);
    expect(url.hash).toBe(`#token=${TOKEN}`);
  });

  it('encodes a token with reserved characters so the reset page reads it back unchanged', () => {
    const token = 'a+b/c=d&e#f %g';

    const url = new URL(buildSetupLink(ORIGIN, '/reset-password', token));

    expect(url.hash).toBe(`#token=${encodeURIComponent(token)}`);
    expect(readResetToken(url.hash)).toBe(token);
  });

  it.each(['a+b', 'a/b', 'a=b', 'a&token=evil', 'a#b', 'a?b'])(
    'keeps the token %s whole in the fragment and out of the query',
    (token) => {
      const url = new URL(buildSetupLink(ORIGIN, '/reset-password', token));

      expect(url.search).toBe('');
      expect(url.pathname).toBe('/reset-password');
      expect(readResetToken(url.hash)).toBe(token);
    },
  );

  it('ignores the path and fragment of the origin it receives', () => {
    expect(buildSetupLink('http://localhost:5173/admin/accounts#x', '/reset-password', TOKEN)).toBe(
      'http://localhost:5173/reset-password#token=fake-token_AbC-123',
    );
  });
});
