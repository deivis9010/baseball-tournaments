import type { VenueResponse } from '@baseball-tournaments/contracts/baseball';

import { FAKE_ORGANIZATION_ID } from './me-response';

/** Invented venue id (ObjectId shape). */
export const FAKE_VENUE_ID = '665f1c2a9b1e8a00cccc0001';

/** An active venue of the invented league, without address or location. Override only what the test cares about. */
export function buildVenue(overrides: Partial<VenueResponse> = {}): VenueResponse {
  return {
    id: FAKE_VENUE_ID,
    leagueId: FAKE_ORGANIZATION_ID,
    name: 'Fake Ballpark',
    active: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}
