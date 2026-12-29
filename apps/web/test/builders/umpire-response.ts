import type { UmpireResponse } from '@baseball-tournaments/contracts/baseball';

import { FAKE_ORGANIZATION_ID } from './me-response';

/** Invented umpire id (ObjectId shape). */
export const FAKE_UMPIRE_ID = '665f1c2a9b1e8a00dddd0001';

/** An active umpire of the invented league. Override only what the test cares about. */
export function buildUmpire(overrides: Partial<UmpireResponse> = {}): UmpireResponse {
  return {
    id: FAKE_UMPIRE_ID,
    leagueId: FAKE_ORGANIZATION_ID,
    name: 'Fake Umpire 1',
    active: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}
