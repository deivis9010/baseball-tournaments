import type { MembershipWithAccountResponse } from '@baseball-tournaments/contracts/core';

import { FAKE_ORGANIZATION_ID } from './me-response';

/** A board membership of the invented league with an active, named account. Override only what the test cares about. */
export function buildMemberWithAccount(
  overrides: Partial<MembershipWithAccountResponse> = {},
): MembershipWithAccountResponse {
  return {
    id: '665f1c2a9b1e8a00dddd0001',
    userId: '665f1c2a9b1e8a00ffff0101',
    organizationId: FAKE_ORGANIZATION_ID,
    role: 'board',
    createdAt: '2026-02-01T15:00:00.000Z',
    account: { email: 'board1@example.test', displayName: 'Fake Ana', active: true },
    ...overrides,
  };
}
