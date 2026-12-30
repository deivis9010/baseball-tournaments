import type { GameResponse, MyGameResponse } from '@baseball-tournaments/contracts/baseball';

import { FAKE_ORGANIZATION_ID } from './me-response';
import { FAKE_TOURNAMENT_ID } from './tournament-response';
import { FAKE_VENUE_ID } from './venue-response';

/** Invented game id (ObjectId shape). */
export const FAKE_GAME_ID = '665f1c2a9b1e8a00ffff0001';

/**
 * A `scheduled` game of the invented tournament on March 7, 2027 at 10:00 league time (16:00 UTC):
 * Fake Lions at home against Fake Bears, at Fake Ballpark. Override only what the test cares about.
 */
export function buildGame(overrides: Partial<GameResponse> = {}): GameResponse {
  return {
    id: FAKE_GAME_ID,
    leagueId: FAKE_ORGANIZATION_ID,
    tournamentId: FAKE_TOURNAMENT_ID,
    status: 'scheduled',
    revision: 1,
    startsAt: '2027-03-07T16:00:00.000Z',
    startDate: '2027-03-07',
    startTime: '10:00',
    venue: { id: FAKE_VENUE_ID, name: 'Fake Ballpark' },
    home: {
      entryId: '665f1c2a9b1e8a00eeee0001',
      team: { id: '665f1c2a9b1e8a00dddd0001', name: 'Fake Lions', slug: 'fake-lions', colors: { primary: '#aa0000' } },
    },
    away: {
      entryId: '665f1c2a9b1e8a00eeee0002',
      team: { id: '665f1c2a9b1e8a00dddd0002', name: 'Fake Bears', slug: 'fake-bears', colors: { primary: '#0000aa' } },
    },
    umpires: [],
    changeHistory: [],
    createdAt: '2027-02-15T12:00:00.000Z',
    updatedAt: '2027-02-15T12:00:00.000Z',
    ...overrides,
  };
}

/**
 * A `scheduled` game of "my games" with the same teams, venue and start as `buildGame`, in the invented
 * tournament "Fake Aluminum Cup". Override only what the test cares about.
 */
export function buildMyGame(overrides: Partial<MyGameResponse> = {}): MyGameResponse {
  const { id, revision, startsAt, startDate, startTime, venue, home, away } = buildGame();
  return {
    id,
    tournament: { id: FAKE_TOURNAMENT_ID, name: 'Fake Aluminum Cup' },
    status: 'scheduled',
    revision,
    startsAt,
    startDate,
    startTime,
    venue,
    home,
    away,
    ...overrides,
  };
}
