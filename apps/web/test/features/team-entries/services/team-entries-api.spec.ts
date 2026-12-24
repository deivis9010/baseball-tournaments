import { MAX_PAGE_LIMIT } from '@baseball-tournaments/contracts/core';
import { describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../../../src/core/http/api-error';
import type { BodyRequestOptions, HttpClient, RequestOptions } from '../../../../src/core/http/http-client';
import {
  createTeamEntry,
  fetchAllTeamEntries,
  isTeamEntryResponse,
} from '../../../../src/features/team-entries/services/team-entries-api';
import { FAKE_ORGANIZATION_ID } from '../../../builders/me-response';
import { buildTeamEntry } from '../../../builders/team-entry-response';
import { FAKE_TEAM_ID } from '../../../builders/team-response';
import { FAKE_TOURNAMENT_ID } from '../../../builders/tournament-response';

type Answer = (path: string, options?: BodyRequestOptions) => unknown;

/** A client whose every method answers with `answer(path, options)`. */
function fakeClient(answer: Answer) {
  const call = (path: string, options?: BodyRequestOptions | RequestOptions) => Promise.resolve(answer(path, options));
  const client = {
    get: vi.fn(call),
    post: vi.fn(call),
    put: vi.fn(call),
    patch: vi.fn(call),
    delete: vi.fn(call),
  } satisfies HttpClient;
  return client;
}

const LIST_PATH = `/organizations/${FAKE_ORGANIZATION_ID}/tournaments/${FAKE_TOURNAMENT_ID}/team-entries`;

function page(items: unknown[], total = items.length, pageNumber = 1) {
  return { items, total, page: pageNumber, limit: MAX_PAGE_LIMIT };
}

describe('team entries api', () => {
  describe('isTeamEntryResponse', () => {
    it('accepts an entry with one or two team colors', () => {
      const one: unknown = buildTeamEntry();
      const two: unknown = buildTeamEntry({
        team: { id: FAKE_TEAM_ID, name: 'Fake', slug: 'fake', colors: { primary: '#aa0000', secondary: '#ffffff' } },
      });

      expect(isTeamEntryResponse(one)).toBe(true);
      expect(isTeamEntryResponse(two)).toBe(true);
    });

    it.each([
      null,
      [],
      { ...buildTeamEntry(), id: '' },
      { ...buildTeamEntry(), status: 'disqualified' },
      { ...buildTeamEntry(), joinedOn: 5 },
      { ...buildTeamEntry(), team: null },
      { ...buildTeamEntry(), team: { id: FAKE_TEAM_ID, name: 'Fake', slug: 'fake' } },
      { ...buildTeamEntry(), team: { id: FAKE_TEAM_ID, name: 'Fake', slug: 'fake', colors: { primary: 1 } } },
    ])('rejects %j', (value) => {
      expect(isTeamEntryResponse(value)).toBe(false);
    });
  });

  describe('fetchAllTeamEntries', () => {
    it('reads every page of the tournament in pages of MAX_PAGE_LIMIT', async () => {
      const first = Array.from({ length: MAX_PAGE_LIMIT }, (_, index) =>
        buildTeamEntry({ id: `entry-${String(index)}` }),
      );
      const last = buildTeamEntry({ id: 'entry-last' });
      const client = fakeClient((_path, options) =>
        options?.query?.page === 1 ? page(first, MAX_PAGE_LIMIT + 1) : page([last], MAX_PAGE_LIMIT + 1, 2),
      );
      const signal = new AbortController().signal;

      const result = await fetchAllTeamEntries(client, FAKE_ORGANIZATION_ID, FAKE_TOURNAMENT_ID, signal);

      expect(result).toHaveLength(MAX_PAGE_LIMIT + 1);
      expect(client.get).toHaveBeenNthCalledWith(1, LIST_PATH, { query: { page: 1, limit: MAX_PAGE_LIMIT }, signal });
      expect(client.get).toHaveBeenNthCalledWith(2, LIST_PATH, { query: { page: 2, limit: MAX_PAGE_LIMIT }, signal });
    });

    it('encodes the ids taken from the address', async () => {
      const client = fakeClient(() => page([]));

      await fetchAllTeamEntries(client, 'a/b', 'c?d');

      expect(client.get).toHaveBeenCalledWith('/organizations/a%2Fb/tournaments/c%3Fd/team-entries', expect.anything());
    });

    it('rejects a malformed body as UNEXPECTED_RESPONSE', async () => {
      const client = fakeClient(() => page([{ id: 'x' }]));

      const result = fetchAllTeamEntries(client, FAKE_ORGANIZATION_ID, FAKE_TOURNAMENT_ID);

      await expect(result).rejects.toMatchObject({ code: 'UNEXPECTED_RESPONSE' });
    });
  });

  describe('createTeamEntry', () => {
    it('posts the team id and returns the entry', async () => {
      const created = buildTeamEntry();
      const client = fakeClient(() => created);

      const result = await createTeamEntry(client, FAKE_ORGANIZATION_ID, FAKE_TOURNAMENT_ID, { teamId: FAKE_TEAM_ID });

      expect(result).toEqual(created);
      expect(client.post).toHaveBeenCalledWith(LIST_PATH, { body: { teamId: FAKE_TEAM_ID } });
    });

    it('rejects a malformed body as UNEXPECTED_RESPONSE', async () => {
      const client = fakeClient(() => ({ id: 'x' }));

      const result = createTeamEntry(client, FAKE_ORGANIZATION_ID, FAKE_TOURNAMENT_ID, { teamId: FAKE_TEAM_ID });

      await expect(result).rejects.toMatchObject({ code: 'UNEXPECTED_RESPONSE' });
    });

    it('passes TEAM_ENTRY_EXISTS through', async () => {
      const client = fakeClient(() => undefined);
      client.post.mockRejectedValue(new ApiError({ status: 409, code: 'TEAM_ENTRY_EXISTS' }));

      const result = createTeamEntry(client, FAKE_ORGANIZATION_ID, FAKE_TOURNAMENT_ID, { teamId: FAKE_TEAM_ID });

      await expect(result).rejects.toMatchObject({ status: 409, code: 'TEAM_ENTRY_EXISTS' });
    });
  });
});
