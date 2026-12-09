import type { MeResponse } from '@baseball-tournaments/contracts/core';

/** Invented account id (ObjectId shape). */
export const FAKE_USER_ID = '665f1c2a9b1e8a0012345678';

/** A signed-in account with one organization role. Override only what the test cares about. */
export function buildMe(overrides: Partial<MeResponse> = {}): MeResponse {
  return {
    id: FAKE_USER_ID,
    email: 'scorer@example.test',
    platformRoles: [],
    memberships: [{ organizationId: '665f1c2a9b1e8a0087654321', role: 'scorer' }],
    mustChangePassword: false,
    ...overrides,
  };
}

/** An unsigned JWT-shaped token whose payload carries `sub`; enough for `readTokenSubject`. */
export function fakeAccessToken(sub: string): string {
  const encode = (value: object) =>
    btoa(JSON.stringify(value)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub, tv: 0 })}.fake-signature`;
}
