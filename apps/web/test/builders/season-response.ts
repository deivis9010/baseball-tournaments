import type { SeasonResponse } from '@baseball-tournaments/contracts/baseball';

import { FAKE_ORGANIZATION_ID } from './me-response';

/** Invented season id (ObjectId shape). */
export const FAKE_SEASON_ID = '665f1c2a9b1e8a00bbbb0001';

/** A `planned` 2027 season of the invented league, without name. Override only what the test cares about. */
export function buildSeason(overrides: Partial<SeasonResponse> = {}): SeasonResponse {
  return {
    id: FAKE_SEASON_ID,
    leagueId: FAKE_ORGANIZATION_ID,
    year: 2027,
    status: 'planned',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}
