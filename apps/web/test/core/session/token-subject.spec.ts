import { describe, expect, it } from 'vitest';

import { readTokenSubject } from '../../../src/core/session/token-subject';
import { fakeAccessToken } from '../../builders/me-response';

function tokenWithPayload(payload: string): string {
  return `header.${payload}.signature`;
}

describe('readTokenSubject', () => {
  it('reads the sub claim of a JWT', () => {
    const subject = readTokenSubject(fakeAccessToken('665f1c2a9b1e8a0012345678'));

    expect(subject).toBe('665f1c2a9b1e8a0012345678');
  });

  it.each([
    ['not a JWT', 'opaque-token'],
    ['an empty payload', tokenWithPayload('')],
    ['a payload that is not base64 JSON', tokenWithPayload('%%%')],
    ['a payload without sub', tokenWithPayload(btoa(JSON.stringify({ tv: 1 })))],
    ['a numeric sub', tokenWithPayload(btoa(JSON.stringify({ sub: 42 })))],
    ['a JSON null payload', tokenWithPayload(btoa('null'))],
  ])('returns undefined for %s', (_label, token) => {
    const subject = readTokenSubject(token);

    expect(subject).toBeUndefined();
  });
});
