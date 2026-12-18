import type { CategoryResponse } from '@baseball-tournaments/contracts/baseball';

import { FAKE_ORGANIZATION_ID } from './me-response';

/** Invented category id (ObjectId shape). */
export const FAKE_CATEGORY_ID = '665f1c2a9b1e8a00aaaa0001';

/** An active category of the invented league, without slug or description. Override only what the test cares about. */
export function buildCategory(overrides: Partial<CategoryResponse> = {}): CategoryResponse {
  return {
    id: FAKE_CATEGORY_ID,
    leagueId: FAKE_ORGANIZATION_ID,
    name: 'Fake Aluminum',
    active: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}
