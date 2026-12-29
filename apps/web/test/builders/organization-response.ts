import type { OrganizationResponse } from '@baseball-tournaments/contracts/core';

/** An active invented league (an organization). Override only what the test cares about. */
export function buildOrganizationResponse(overrides: Partial<OrganizationResponse> = {}): OrganizationResponse {
  return {
    id: '665f1c2a9b1e8a0087654321',
    name: 'Fake Liga Norte',
    slug: 'fake-liga-norte',
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}
