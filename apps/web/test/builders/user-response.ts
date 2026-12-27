import type { UserResponse } from '@baseball-tournaments/contracts/core';

/** An active account without platform roles. Override only what the test cares about. */
export function buildUserResponse(overrides: Partial<UserResponse> = {}): UserResponse {
  return {
    id: '665f1c2a9b1e8a00dddd0001',
    email: 'ana@example.test',
    displayName: 'Fake Ana',
    status: 'active',
    platformRoles: [],
    mustChangePassword: false,
    createdAt: '2026-02-01T15:00:00.000Z',
    updatedAt: '2026-02-01T15:00:00.000Z',
    ...overrides,
  };
}
