import type {
  GameReportResponse,
  GameReportRosterPlayer,
  GameReportRosterResponse,
} from '@baseball-tournaments/contracts/baseball';

import { buildGame, FAKE_GAME_ID } from './game-response';

const { home, away } = buildGame();

/** The team entries of `buildGame`: Fake Lions at home, Fake Bears away. */
export const FAKE_HOME_ENTRY_ID = home.entryId;
export const FAKE_AWAY_ENTRY_ID = away.entryId;

/** Invented roster entries: two of the home team, two of the away team. */
export const HOME_ROSTER_IDS = ['665f1c2a9b1e8a00aaaa0001', '665f1c2a9b1e8a00aaaa0002'] as const;
export const AWAY_ROSTER_IDS = ['665f1c2a9b1e8a00aaaa0011', '665f1c2a9b1e8a00aaaa0012'] as const;

/** A roster entry the capture offers, with an invented player. */
export function buildRosterPlayer(
  rosterEntryId: string,
  number: number,
  overrides: Partial<GameReportRosterPlayer> = {},
): GameReportRosterPlayer {
  return {
    rosterEntryId,
    number,
    status: 'approved',
    player: { id: `${rosterEntryId.slice(0, 20)}9999`, firstName: 'Fake', lastName: `Player ${String(number)}` },
    ...overrides,
  };
}

/** Both sides of `buildGame` with two players each (#1 and #2). */
export function buildGameReportRoster(overrides: Partial<GameReportRosterResponse> = {}): GameReportRosterResponse {
  return {
    home: {
      entryId: FAKE_HOME_ENTRY_ID,
      players: [buildRosterPlayer(HOME_ROSTER_IDS[0], 1), buildRosterPlayer(HOME_ROSTER_IDS[1], 2)],
    },
    away: {
      entryId: FAKE_AWAY_ENTRY_ID,
      players: [buildRosterPlayer(AWAY_ROSTER_IDS[0], 1), buildRosterPlayer(AWAY_ROSTER_IDS[1], 2)],
    },
    ...overrides,
  };
}

/** A draft of `buildGame` at revision 1: 5–3 in 7 innings, the first player of each side. */
export function buildGameReport(overrides: Partial<GameReportResponse> = {}): GameReportResponse {
  return {
    id: '665f1c2a9b1e8a00abcd0001',
    gameId: FAKE_GAME_ID,
    status: 'draft',
    result: { homeRuns: 5, awayRuns: 3, inningsPlayed: 7, type: 'regular' },
    participants: [
      {
        teamEntryId: FAKE_HOME_ENTRY_ID,
        rosterEntryId: HOME_ROSTER_IDS[0],
        number: 1,
        sheetNumber: '23/7',
        player: buildRosterPlayer(HOME_ROSTER_IDS[0], 1).player,
      },
      {
        teamEntryId: FAKE_AWAY_ENTRY_ID,
        rosterEntryId: AWAY_ROSTER_IDS[0],
        number: 1,
        player: buildRosterPlayer(AWAY_ROSTER_IDS[0], 1).player,
      },
    ],
    revision: 1,
    updatedAt: '2027-03-07T19:30:00.000Z',
    ...overrides,
  };
}
