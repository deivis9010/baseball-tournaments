import type { PlayerResponse } from '@baseball-tournaments/contracts/baseball';

import { FAKE_ORGANIZATION_ID } from './me-response';

/** Invented player id (ObjectId shape). */
export const FAKE_PLAYER_ID = '665f1c2a9b1e8a00eeee0001';

/** An invented player at revision 1 with no known sides. Override only what the test cares about. */
export function buildPlayer(overrides: Partial<PlayerResponse> = {}): PlayerResponse {
  return {
    id: FAKE_PLAYER_ID,
    leagueId: FAKE_ORGANIZATION_ID,
    firstName: 'Jugador',
    lastName: 'Prueba Uno',
    revision: 1,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}
