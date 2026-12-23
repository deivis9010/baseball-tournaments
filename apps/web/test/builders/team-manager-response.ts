import type { MyTeamResponse, TeamManagerResponse } from '@baseball-tournaments/contracts/baseball';

import { FAKE_TEAM_ID } from './team-response';
import { FAKE_TOURNAMENT_ID } from './tournament-response';

/** A manager of the invented team with an active account. Override only what the test cares about. */
export function buildTeamManager(overrides: Partial<TeamManagerResponse> = {}): TeamManagerResponse {
  return {
    id: '665f1c2a9b1e8a00eeee0001',
    userId: '665f1c2a9b1e8a00ffff0001',
    email: 'manager1@example.test',
    displayName: 'Fake Manager',
    accountActive: true,
    createdAt: '2026-02-01T15:00:00.000Z',
    ...overrides,
  };
}

/** A managed team with one draft tournament. Override only what the test cares about. */
export function buildMyTeam(overrides: Partial<MyTeamResponse> = {}): MyTeamResponse {
  return {
    id: FAKE_TEAM_ID,
    name: 'Fake Lions',
    slug: 'fake-lions',
    colors: { primary: '#aa0000' },
    active: true,
    tournaments: [
      {
        teamEntryId: '665f1c2a9b1e8a00cccc0001',
        tournamentId: FAKE_TOURNAMENT_ID,
        name: 'Fake Aluminum Cup',
        status: 'draft',
        joinedOn: '2026-02-01',
      },
    ],
    ...overrides,
  };
}
