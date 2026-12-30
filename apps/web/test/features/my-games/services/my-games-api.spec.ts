import { MAX_PAGE_LIMIT } from '@baseball-tournaments/contracts/core';
import { describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../../../src/core/http/api-error';
import type { HttpClient, RequestOptions } from '../../../../src/core/http/http-client';
import { fetchAllMyGames, isMyGameResponse } from '../../../../src/features/my-games/services/my-games-api';
import { buildMyGame } from '../../../builders/game-response';
import { FAKE_ORGANIZATION_ID } from '../../../builders/me-response';

/** A client whose `get` answers with `answer(path, options)`. */
function fakeClient(answer: (path: string, options?: RequestOptions) => unknown) {
  const call = (path: string, options?: RequestOptions) => Promise.resolve(answer(path, options));
  return {
    get: vi.fn(call),
    post: vi.fn(call),
    put: vi.fn(call),
    patch: vi.fn(call),
    delete: vi.fn(call),
  } satisfies HttpClient;
}

function page(items: unknown[], total = items.length, pageNumber = 1) {
  return { items, total, page: pageNumber, limit: MAX_PAGE_LIMIT };
}

describe('my games api', () => {
  describe('isMyGameResponse', () => {
    it.each(['scheduled', 'returned', 'submitted', 'published'] as const)('accepts a %s game', (status) => {
      expect(isMyGameResponse(buildMyGame({ status }))).toBe(true);
    });

    it.each([
      ['a postponed game', { status: 'postponed' }],
      ['a game without its tournament', { tournament: undefined }],
      ['a tournament without a name', { tournament: { id: '665f1c2a9b1e8a00bbbb0001' } }],
      ['a game without an id', { id: '' }],
      ['a revision that is not an integer', { revision: 1.5 }],
      ['a side without its team', { home: { entryId: '665f1c2a9b1e8a00eeee0001' } }],
      ['a venue without a name', { venue: { id: '665f1c2a9b1e8a00cccc0001' } }],
    ])('rejects %s', (_case, overrides) => {
      expect(isMyGameResponse({ ...buildMyGame(), ...overrides })).toBe(false);
    });

    it('rejects a value that is not an object', () => {
      expect(isMyGameResponse([buildMyGame()])).toBe(false);
      expect(isMyGameResponse(null)).toBe(false);
    });
  });

  describe('fetchAllMyGames', () => {
    it('reads every page of the league’s my games, without a status filter', async () => {
      const first = buildMyGame();
      const second = buildMyGame({ id: '665f1c2a9b1e8a00ffff0002', status: 'returned' });
      const client = fakeClient((_path, options) =>
        options?.query?.page === 1 ? page([first], 2, 1) : page([second], 2, 2),
      );

      const games = await fetchAllMyGames(client, FAKE_ORGANIZATION_ID);

      expect(games).toEqual([first, second]);
      expect(client.get).toHaveBeenCalledWith(`/organizations/${FAKE_ORGANIZATION_ID}/my-games`, {
        query: { page: 1, limit: MAX_PAGE_LIMIT },
        signal: undefined,
      });
    });

    it('rejects an answer with a malformed game as UNEXPECTED_RESPONSE', async () => {
      const client = fakeClient(() => page([{ ...buildMyGame(), status: 'cancelled' }]));

      const error: unknown = await fetchAllMyGames(client, FAKE_ORGANIZATION_ID).catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(ApiError);
      expect(error).toMatchObject({ code: 'UNEXPECTED_RESPONSE' });
    });
  });
});
