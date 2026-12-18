import { DEFAULT_TOURNAMENT_SETTINGS, type TournamentResponse } from '@baseball-tournaments/contracts/baseball';

import { FAKE_CATEGORY_ID } from './category-response';
import { FAKE_ORGANIZATION_ID } from './me-response';
import { FAKE_SEASON_ID } from './season-response';

/** Invented tournament id (ObjectId shape). */
export const FAKE_TOURNAMENT_ID = '665f1c2a9b1e8a00cccc0001';

/**
 * A `draft` tournament of the invented season 2027 and category, with the default settings and no
 * history. Override only what the test cares about.
 */
export function buildTournament(overrides: Partial<TournamentResponse> = {}): TournamentResponse {
  return {
    id: FAKE_TOURNAMENT_ID,
    leagueId: FAKE_ORGANIZATION_ID,
    seasonId: FAKE_SEASON_ID,
    categoryId: FAKE_CATEGORY_ID,
    name: 'Fake Aluminum Cup',
    slug: 'fake-aluminum-cup',
    sport: 'baseball',
    status: 'draft',
    startsOn: '2027-03-01',
    endsOn: '2027-08-30',
    settings: DEFAULT_TOURNAMENT_SETTINGS,
    changeHistory: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}
