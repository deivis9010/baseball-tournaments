import type { MeMembership, MeResponse } from '@baseball-tournaments/contracts/core';

/** Invented account id (ObjectId shape). */
export const FAKE_USER_ID = '665f1c2a9b1e8a0012345678';

/** Invented organization id (ObjectId shape). */
export const FAKE_ORGANIZATION_ID = '665f1c2a9b1e8a0087654321';

/** A second invented organization id (ObjectId shape). */
export const SECOND_FAKE_ORGANIZATION_ID = '665f1c2a9b1e8a0011112222';

/** A membership of the invented league with the role `scorer`. Override only what the test cares about. */
export function buildMembership(overrides: Partial<MeMembership> = {}): MeMembership {
  return {
    organizationId: FAKE_ORGANIZATION_ID,
    organizationName: 'Fake League',
    organizationSlug: 'fake-league',
    role: 'scorer',
    ...overrides,
  };
}

/** A signed-in account with one organization role. Override only what the test cares about. */
export function buildMe(overrides: Partial<MeResponse> = {}): MeResponse {
  return {
    id: FAKE_USER_ID,
    email: 'scorer@example.test',
    platformRoles: [],
    memberships: [buildMembership()],
    mustChangePassword: false,
    ...overrides,
  };
}

/** A signed-in account with roles in two invented leagues, so `/admin` shows the league picker. */
export function buildMeWithTwoLeagues(overrides: Partial<MeResponse> = {}): MeResponse {
  return buildMe({
    memberships: [
      buildMembership({ role: 'board' }),
      buildMembership({
        organizationId: SECOND_FAKE_ORGANIZATION_ID,
        organizationName: 'Second Fake League',
        organizationSlug: 'second-fake-league',
      }),
    ],
    ...overrides,
  });
}

/** An unsigned JWT-shaped token whose payload carries `sub`; enough for `readTokenSubject`. */
export function fakeAccessToken(sub: string): string {
  const encode = (value: object) =>
    btoa(JSON.stringify(value)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub, tv: 0 })}.fake-signature`;
}
