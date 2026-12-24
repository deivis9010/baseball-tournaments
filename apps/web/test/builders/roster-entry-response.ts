import type {
  PlayerRosterHistoryItem,
  ProposedRosterEntryResponse,
  RosterEntryResponse,
} from '@baseball-tournaments/contracts/baseball';

import { FAKE_ORGANIZATION_ID } from './me-response';
import { FAKE_PLAYER_ID } from './player-response';
import { FAKE_TEAM_ENTRY_ID } from './team-entry-response';
import { FAKE_TEAM_ID } from './team-response';
import { FAKE_TOURNAMENT_ID } from './tournament-response';

/** Invented roster entry id (ObjectId shape). */
export const FAKE_ROSTER_ENTRY_ID = '665f1c2a9b1e8a00ffff0001';

/** An invented proposed entry of the invented team, number 7, without a CURP. Override what the test needs. */
export function buildRosterEntry(overrides: Partial<RosterEntryResponse> = {}): RosterEntryResponse {
  return {
    id: FAKE_ROSTER_ENTRY_ID,
    leagueId: FAKE_ORGANIZATION_ID,
    tournamentId: FAKE_TOURNAMENT_ID,
    teamEntryId: FAKE_TEAM_ENTRY_ID,
    teamId: FAKE_TEAM_ID,
    playerId: FAKE_PLAYER_ID,
    player: { id: FAKE_PLAYER_ID, firstName: 'Jugador', lastName: 'Prueba Uno', hasCurp: false },
    number: 7,
    positions: ['pitcher'],
    status: 'proposed',
    active: true,
    linkedByCurp: false,
    proposedAt: '2027-03-01T12:00:00.000Z',
    resolvedAt: null,
    rejectionReason: null,
    releaseReason: null,
    from: null,
    to: null,
    curpExceptionReason: null,
    revision: 1,
    createdAt: '2027-03-01T12:00:00.000Z',
    updatedAt: '2027-03-01T12:00:00.000Z',
    ...overrides,
  };
}

/** The answer of a proposal: an entry and where its player came from. */
export function buildProposedRosterEntry(
  overrides: Partial<ProposedRosterEntryResponse> = {},
): ProposedRosterEntryResponse {
  return { ...buildRosterEntry(), playerSource: 'existing', ...overrides };
}

/** One entry of a player's history: an approved entry of the invented team and tournament. */
export function buildPlayerRosterHistoryItem(
  overrides: Partial<PlayerRosterHistoryItem> = {},
): PlayerRosterHistoryItem {
  return {
    ...buildRosterEntry({ status: 'approved', revision: 2, from: '2027-03-02' }),
    tournament: { id: FAKE_TOURNAMENT_ID, name: 'Torneo de Prueba' },
    team: { id: FAKE_TEAM_ID, name: 'Equipo de Prueba' },
    ...overrides,
  };
}
