import { MAX_PAGE_LIMIT } from '@baseball-tournaments/contracts/core';
import { describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../../../src/core/http/api-error';
import type { BodyRequestOptions, HttpClient, RequestOptions } from '../../../../src/core/http/http-client';
import {
  changeGameStatus,
  createGame,
  fetchAllGames,
  isGameResponse,
  isPublishedGameResult,
  updateGame,
} from '../../../../src/features/games/services/games-api';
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
  describe('isPublishedGameResult', () => {
    const RESULT = { homeRuns: 5, awayRuns: 3, inningsPlayed: 7, type: 'regular', winnerEntryId: 'entry-1' };

    it('accepts a published result, with or without a coin toss', () => {
      const tie: unknown = {
        ...RESULT,
        awayRuns: 5,
        tiebreak: { method: 'coinToss', winnerEntryId: 'entry-1' },
      };

      expect(isPublishedGameResult(RESULT)).toBe(true);
      expect(isPublishedGameResult(tie)).toBe(true);
    });

    it.each([
      null,
      { ...RESULT, homeRuns: '5' },
      { ...RESULT, inningsPlayed: 1.5 },
      { ...RESULT, type: 'unknown' },
      { ...RESULT, winnerEntryId: '' },
      { ...RESULT, tiebreak: { method: 'other', winnerEntryId: 'entry-1' } },
      { ...RESULT, tiebreak: { method: 'coinToss' } },
    ])('rejects a malformed result %#', (value) => {
      expect(isPublishedGameResult(value)).toBe(false);
    });

    it('lets a game carry its published result and rejects a malformed one', () => {
      const published: unknown = { ...buildGame({ status: 'published' }), result: RESULT };
      const malformed: unknown = { ...buildGame({ status: 'published' }), result: { homeRuns: 5 } };

      expect(isGameResponse(published)).toBe(true);
      expect(isGameResponse(malformed)).toBe(false);
    });
  });

  describe('isGameResponse', () => {
    it('accepts a game with its teams, venue and umpires with their names', () => {
      const game: unknown = buildGame();
      const withUmpires: unknown = buildGame({
        umpires: [{ id: '665f1c2a9b1e8a00aaaa0001', name: 'Fake Umpire Uno' }],
      });

      expect(isGameResponse(game)).toBe(true);
      expect(isGameResponse(withUmpires)).toBe(true);
    });

    it('accepts a game with or without its scorer, and rejects a malformed one', () => {
      const scorer = {
        userId: '665f1c2a9b1e8a00cccc0001',
        displayName: 'Fake Scorer Uno',
        email: 'scorer.uno@example.test',
      };
      const withScorer: unknown = buildGame({ scorer });
      const malformed: unknown = { ...buildGame(), scorer: { userId: '', email: 'scorer.uno@example.test' } };

      expect(isGameResponse(withScorer)).toBe(true);
      expect(isGameResponse(malformed)).toBe(false);
    });

    it('accepts a game with its history of changes', () => {
      const game: unknown = buildGame({
        changeHistory: [
          {
            at: '2027-03-01T18:30:00.000Z',
            field: 'startsAt',
            from: '2027-03-07T16:00:00.000Z',
            to: '2027-03-07T18:00:00.000Z',
            reason: 'Fake reason: field maintenance',
          },
        ],
      });

      expect(isGameResponse(game)).toBe(true);
    });

    it.each([
      null,
      [],
      { ...buildGame(), id: '' },
      { ...buildGame(), status: 'finished' },
      { ...buildGame(), revision: '1' },
      { ...buildGame(), revision: 1.5 },
      { ...buildGame(), startTime: undefined },
      { ...buildGame(), venue: { id: 'fake-venue' } },
      { ...buildGame(), home: { entryId: 'fake-entry', team: null } },
      { ...buildGame(), away: undefined },
      { ...buildGame(), umpires: [{ umpireId: 'fake', position: 'plate' }] },
      { ...buildGame(), umpires: ['665f1c2a9b1e8a00aaaa0001'] },
      { ...buildGame(), umpires: [{ id: '', name: 'Fake Umpire Uno' }] },
      { ...buildGame(), umpires: [{ id: '665f1c2a9b1e8a00aaaa0001' }] },
      { ...buildGame(), changeHistory: [{}] },
      { ...buildGame(), changeHistory: null },
      { ...buildGame(), changeHistory: [{ at: 1, field: 'venueId', from: 'a', to: 'b', reason: 'r' }] },
      { ...buildGame(), changeHistory: [{ at: 'x', field: 'venueId', from: null, to: 'b', reason: 'r' }] },
      { ...buildGame(), changeHistory: [{ at: 'x', field: 'venueId', from: 'a', to: 'b', reason: 7 }] },
      { ...buildGame(), changeHistory: ['startsAt'] },
      { ...buildGame(), changeHistory: [{ at: 'x', field: 'umpires', from: 'a', to: 'b', reason: 'r' }] },
      { ...buildGame(), changeHistory: [{ at: 'x', field: 'venueId', from: 'a', to: 'b' }] },
      { ...buildGame(), changeHistory: {} },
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

  describe('updateGame', () => {
    it('patches the game with the ids encoded and returns it', async () => {
      const client = fakeClient(() => buildGame({ revision: 2 }));
      const body = { revision: 1, venueId: 'venue-2', reason: 'Fake reason' };

      const updated = await updateGame(client, FAKE_ORGANIZATION_ID, FAKE_TOURNAMENT_ID, 'game/1', body);

      expect(updated).toEqual(buildGame({ revision: 2 }));
      expect(client.patch).toHaveBeenCalledWith(`${LIST_PATH}/game%2F1`, { body });
    });

    it('rejects a body that is not a game with UNEXPECTED_RESPONSE', async () => {
      const client = fakeClient(() => ({ id: 'fake' }));

      const error: unknown = await updateGame(client, FAKE_ORGANIZATION_ID, FAKE_TOURNAMENT_ID, 'game-1', {
        revision: 1,
        venueId: 'venue-2',
      }).catch((caught: unknown) => caught);

      expect(error).toMatchObject({ code: 'UNEXPECTED_RESPONSE' });
    });
  });

  describe('changeGameStatus', () => {
    it('patches the status of the game with the ids encoded and returns it', async () => {
      const client = fakeClient(() => buildGame({ status: 'postponed', revision: 2 }));
      const body = { revision: 1, status: 'postponed', reason: 'Fake: lluvia' } as const;

      const changed = await changeGameStatus(client, FAKE_ORGANIZATION_ID, FAKE_TOURNAMENT_ID, 'game/1', body);

      expect(changed).toMatchObject({ status: 'postponed' });
      expect(client.patch).toHaveBeenCalledWith(`${LIST_PATH}/game%2F1/status`, { body });
    });

    it('rejects a body that is not a game with UNEXPECTED_RESPONSE', async () => {
      const client = fakeClient(() => null);

      const error: unknown = await changeGameStatus(client, FAKE_ORGANIZATION_ID, FAKE_TOURNAMENT_ID, 'game-1', {
        revision: 1,
        status: 'cancelled',
        reason: 'Fake reason',
      }).catch((caught: unknown) => caught);

      expect(error).toMatchObject({ code: 'UNEXPECTED_RESPONSE' });
    });
  });
});
