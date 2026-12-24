import { MAX_PAGE_LIMIT } from '@baseball-tournaments/contracts/core';
import { describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../../../src/core/http/api-error';
import type { BodyRequestOptions, HttpClient, RequestOptions } from '../../../../src/core/http/http-client';
import {
  changeRosterEntryStatus,
  fetchAllRosterEntries,
  fetchPlayerRosterHistory,
  isPlayerRosterHistoryItem,
  isRosterEntryResponse,
  proposeRosterEntry,
} from '../../../../src/features/rosters/services/rosters-api';
import { FAKE_ORGANIZATION_ID } from '../../../builders/me-response';
import {
  buildPlayerRosterHistoryItem,
  buildProposedRosterEntry,
  buildRosterEntry,
} from '../../../builders/roster-entry-response';
import { FAKE_TEAM_ENTRY_ID } from '../../../builders/team-entry-response';
import { FAKE_TOURNAMENT_ID } from '../../../builders/tournament-response';

type Answer = (path: string, options?: BodyRequestOptions) => unknown;

function fakeClient(answer: Answer) {
  const call = (path: string, options?: BodyRequestOptions | RequestOptions) => Promise.resolve(answer(path, options));
  return {
    get: vi.fn(call),
    post: vi.fn(call),
    put: vi.fn(call),
    patch: vi.fn(call),
    delete: vi.fn(call),
  } satisfies HttpClient;
}

const PATH =
  `/organizations/${FAKE_ORGANIZATION_ID}/tournaments/${FAKE_TOURNAMENT_ID}` +
  `/team-entries/${FAKE_TEAM_ENTRY_ID}/roster-entries`;

describe('rosters api', () => {
  describe('isRosterEntryResponse', () => {
    it('accepts an entry', () => {
      expect(isRosterEntryResponse(buildRosterEntry())).toBe(true);
    });

    it.each([
      ['an unknown status', { status: 'pending' }],
      ['an unknown position', { positions: ['goalkeeper'] }],
      ['a player without hasCurp', { player: { id: 'x', firstName: 'a', lastName: 'b' } }],
      ['a number as text', { number: '7' }],
      ['an empty id', { id: '' }],
      ['a hidden player with an id', { playerId: 'x', player: null }],
      ['a player id without its player', { playerId: null }],
      ['no linkedByCurp', { linkedByCurp: undefined }],
      ['no revision', { revision: undefined }],
      ['a rejection reason that is not text', { rejectionReason: 1 }],
      ['no release reason', { releaseReason: undefined }],
      ['a from date that is not text', { from: 20270301 }],
      ['no to date', { to: undefined }],
    ])('rejects %s', (_case, overrides) => {
      const value: unknown = { ...buildRosterEntry(), ...overrides };

      expect(isRosterEntryResponse(value)).toBe(false);
    });

    it('accepts an entry whose player the API does not name', () => {
      expect(isRosterEntryResponse(buildRosterEntry({ linkedByCurp: true, playerId: null, player: null }))).toBe(true);
    });

    it('rejects a value that is not an object', () => {
      expect(isRosterEntryResponse(null)).toBe(false);
    });
  });

  it('reads every page of the roster of a team entry', async () => {
    const client = fakeClient(() => ({ items: [buildRosterEntry()], total: 1, page: 1, limit: MAX_PAGE_LIMIT }));

    const roster = await fetchAllRosterEntries(client, FAKE_ORGANIZATION_ID, FAKE_TOURNAMENT_ID, FAKE_TEAM_ENTRY_ID);

    expect(roster).toHaveLength(1);
    expect(client.get).toHaveBeenCalledWith(PATH, { query: { page: 1, limit: MAX_PAGE_LIMIT }, signal: undefined });
  });

  it('rejects a malformed page with UNEXPECTED_RESPONSE', async () => {
    const client = fakeClient(() => ({ items: [{}], total: 1, page: 1, limit: MAX_PAGE_LIMIT }));

    await expect(
      fetchAllRosterEntries(client, FAKE_ORGANIZATION_ID, FAKE_TOURNAMENT_ID, FAKE_TEAM_ENTRY_ID),
    ).rejects.toMatchObject({ code: 'UNEXPECTED_RESPONSE' });
  });

  it('posts a proposal and answers the entry with its player source', async () => {
    const client = fakeClient(() => buildProposedRosterEntry({ playerSource: 'matchedByCurp' }));
    const body = { playerId: 'x', number: 7, positions: [] };

    const created = await proposeRosterEntry(
      client,
      FAKE_ORGANIZATION_ID,
      FAKE_TOURNAMENT_ID,
      FAKE_TEAM_ENTRY_ID,
      body,
    );

    expect(created.playerSource).toBe('matchedByCurp');
    expect(client.post).toHaveBeenCalledWith(PATH, { body });
  });

  it('rejects an answer without a player source', async () => {
    const client = fakeClient(() => buildRosterEntry());

    const error = await proposeRosterEntry(client, FAKE_ORGANIZATION_ID, FAKE_TOURNAMENT_ID, FAKE_TEAM_ENTRY_ID, {
      playerId: 'x',
      number: 7,
      positions: [],
    }).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ code: 'UNEXPECTED_RESPONSE' });
  });

  it('patches the decision on the entry and answers the decided entry', async () => {
    const client = fakeClient(() => buildRosterEntry({ status: 'approved', revision: 2 }));
    const body = { status: 'approved', revision: 1 } as const;

    const decided = await changeRosterEntryStatus(
      client,
      FAKE_ORGANIZATION_ID,
      FAKE_TOURNAMENT_ID,
      FAKE_TEAM_ENTRY_ID,
      'entry/1',
      body,
    );

    expect(decided).toMatchObject({ status: 'approved', revision: 2 });
    expect(client.patch).toHaveBeenCalledWith(`${PATH}/entry%2F1/status`, { body });
  });

  it('patches a release with its reason and answers the released entry', async () => {
    const client = fakeClient(() =>
      buildRosterEntry({ status: 'released', active: false, revision: 3, releaseReason: 'Fake', to: '2027-04-01' }),
    );
    const body = { status: 'released', revision: 2, reason: 'Fake' } as const;

    const released = await changeRosterEntryStatus(
      client,
      FAKE_ORGANIZATION_ID,
      FAKE_TOURNAMENT_ID,
      FAKE_TEAM_ENTRY_ID,
      'x',
      body,
    );

    expect(released).toMatchObject({ status: 'released', releaseReason: 'Fake', to: '2027-04-01' });
    expect(client.patch).toHaveBeenCalledWith(`${PATH}/x/status`, { body });
  });

  describe('player roster history', () => {
    const HISTORY_PATH = `/organizations/${FAKE_ORGANIZATION_ID}/players/player%2F1/roster-entries`;

    it('reads every page of a player history', async () => {
      const client = fakeClient(() => ({
        items: [buildPlayerRosterHistoryItem()],
        total: 1,
        page: 1,
        limit: MAX_PAGE_LIMIT,
      }));

      const items = await fetchPlayerRosterHistory(client, FAKE_ORGANIZATION_ID, 'player/1');

      expect(items).toHaveLength(1);
      expect(client.get).toHaveBeenCalledWith(HISTORY_PATH, {
        query: { page: 1, limit: MAX_PAGE_LIMIT },
        signal: undefined,
      });
    });

    it.each([
      ['no tournament', { tournament: undefined }],
      ['a team without a name', { team: { id: 'x' } }],
    ])('rejects an item with %s', async (_case, overrides) => {
      const value: unknown = { ...buildPlayerRosterHistoryItem(), ...overrides };
      const client = fakeClient(() => ({ items: [value], total: 1, page: 1, limit: MAX_PAGE_LIMIT }));

      expect(isPlayerRosterHistoryItem(value)).toBe(false);
      await expect(fetchPlayerRosterHistory(client, FAKE_ORGANIZATION_ID, 'x')).rejects.toMatchObject({
        code: 'UNEXPECTED_RESPONSE',
      });
    });
  });

  it('rejects a malformed decided entry with UNEXPECTED_RESPONSE', async () => {
    const client = fakeClient(() => ({}));

    await expect(
      changeRosterEntryStatus(client, FAKE_ORGANIZATION_ID, FAKE_TOURNAMENT_ID, FAKE_TEAM_ENTRY_ID, 'x', {
        status: 'rejected',
        revision: 1,
        reason: 'Fake',
      }),
    ).rejects.toMatchObject({ code: 'UNEXPECTED_RESPONSE' });
  });
});
