import type { TeamResponse } from '@baseball-tournaments/contracts/baseball';

import { FAKE_ORGANIZATION_ID } from './me-response';

/** Invented team id (ObjectId shape). */
export const FAKE_TEAM_ID = '665f1c2a9b1e8a00dddd0001';

/** An active team of the invented league with only a primary color. Override only what the test cares about. */
export function buildTeam(overrides: Partial<TeamResponse> = {}): TeamResponse {
  return {
    id: FAKE_TEAM_ID,
    leagueId: FAKE_ORGANIZATION_ID,
    name: 'Fake Lions',
    slug: 'fake-lions',
    colors: { primary: '#aa0000' },
    active: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}
