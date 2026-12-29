import { MAX_PAGE_LIMIT } from '@baseball-tournaments/contracts/core';
import { describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../../../src/core/http/api-error';
import type { BodyRequestOptions, HttpClient, RequestOptions } from '../../../../src/core/http/http-client';
import { createGame, fetchAllGames, isGameResponse } from '../../../../src/features/games/services/games-api';
import { buildGame } from '../../../builders/game-response';
import { FAKE_ORGANIZATION_ID } from '../../../builders/me-response';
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

const LIST_PATH = `/organizations/${FAKE_ORGANIZATION_ID}/tournaments/${FAKE_TOURNAMENT_ID}/games`;

function page(items: unknown[], total = items.length, pageNumber = 1) {
  return { items, total, page: pageNumber, limit: MAX_PAGE_LIMIT };
}

describe('games api', () => {
  describe('isGameResponse', () => {
    it('accepts a game with its teams, venue and umpire ids', () => {
      const game: unknown = buildGame();
      const withUmpires: unknown = buildGame({ umpires: ['665f1c2a9b1e8a00aaaa0001'] });

      expect(isGameResponse(game)).toBe(true);
      expect(isGameResponse(withUmpires)).toBe(true);
    });

    it.each([
      null,
      [],
      { ...buildGame(), id: '' },
      { ...buildGame(), status: 'published' },
      { ...buildGame(), revision: '1' },
      { ...buildGame(), revision: 1.5 },
      { ...buildGame(), startTime: undefined },
      { ...buildGame(), venue: { id: 'fake-venue' } },
      { ...buildGame(), home: { entryId: 'fake-entry', team: null } },
      { ...buildGame(), away: undefined },
      { ...buildGame(), umpires: [{ umpireId: 'fake', position: 'plate' }] },
      { ...buildGame(), changeHistory: [{}] },
      { ...buildGame(), createdAt: 5 },
    ])('rejects %j', (value) => {
      expect(isGameResponse(value)).toBe(false);
    });
  });

  describe('fetchAllGames', () => {
    it('reads every page of the tournament games, with the ids encoded', async () => {
      const client = fakeClient((_path, options) =>
        options?.query?.page === 1 ? page([buildGame()], 2) : page([buildGame({ id: 'game-2' })], 2, 2),
      );

      const games = await fetchAllGames(client, FAKE_ORGANIZATION_ID, FAKE_TOURNAMENT_ID);

      expect(games.map(({ id }) => id)).toEqual([buildGame().id, 'game-2']);
      expect(client.get).toHaveBeenCalledWith(
        LIST_PATH,
        expect.objectContaining({ query: { page: 1, limit: MAX_PAGE_LIMIT } }),
      );
    });

    it('rejects a malformed page with UNEXPECTED_RESPONSE', async () => {
      const client = fakeClient(() => page([{ id: 'not-a-game' }]));

      await expect(fetchAllGames(client, FAKE_ORGANIZATION_ID, FAKE_TOURNAMENT_ID)).rejects.toMatchObject({
        code: 'UNEXPECTED_RESPONSE',
      });
    });
  });

  describe('createGame', () => {
    it('posts the body and returns the created game', async () => {
      const client = fakeClient(() => buildGame());
      const body = {
        homeEntryId: 'entry-1',
        awayEntryId: 'entry-2',
        startDate: '2027-03-07',
        startTime: '10:00',
        venueId: 'venue-1',
      };

      const created = await createGame(client, FAKE_ORGANIZATION_ID, FAKE_TOURNAMENT_ID, body);

      expect(created).toEqual(buildGame());
      expect(client.post).toHaveBeenCalledWith(LIST_PATH, { body });
    });

    it('rejects a body that is not a game with UNEXPECTED_RESPONSE', async () => {
      const client = fakeClient(() => ({ id: 'fake' }));

      const error: unknown = await createGame(client, FAKE_ORGANIZATION_ID, FAKE_TOURNAMENT_ID, {
        homeEntryId: 'a',
        awayEntryId: 'b',
        startDate: '2027-03-07',
        startTime: '10:00',
        venueId: 'c',
      }).catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(ApiError);
      expect(error).toMatchObject({ code: 'UNEXPECTED_RESPONSE' });
    });
  });
});
