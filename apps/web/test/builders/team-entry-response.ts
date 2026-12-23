import type { TeamEntryResponse } from '@baseball-tournaments/contracts/baseball';

import { FAKE_ORGANIZATION_ID } from './me-response';
import { FAKE_TEAM_ID } from './team-response';
import { FAKE_TOURNAMENT_ID } from './tournament-response';

/** Invented team entry id (ObjectId shape). */
export const FAKE_TEAM_ENTRY_ID = '665f1c2a9b1e8a00eeee0001';

/**
 * The invented team registered in the invented tournament, with only a primary color. Override only
 * what the test cares about.
 */
export function buildTeamEntry(overrides: Partial<TeamEntryResponse> = {}): TeamEntryResponse {
  return {
    id: FAKE_TEAM_ENTRY_ID,
    leagueId: FAKE_ORGANIZATION_ID,
    tournamentId: FAKE_TOURNAMENT_ID,
    teamId: FAKE_TEAM_ID,
    joinedOn: '2027-02-15',
    status: 'active',
    team: { id: FAKE_TEAM_ID, name: 'Fake Lions', slug: 'fake-lions', colors: { primary: '#aa0000' } },
    createdAt: '2027-02-15T12:00:00.000Z',
    updatedAt: '2027-02-15T12:00:00.000Z',
    ...overrides,
  };
}
