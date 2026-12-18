import { describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../../../src/core/http/api-error';
import type { BodyRequestOptions, HttpClient, RequestOptions } from '../../../../src/core/http/http-client';
import {
  changeSeasonStatus,
  createSeason,
  deleteSeason,
  fetchAllSeasons,
  fetchSeasonPage,
  isSeasonResponse,
  updateSeason,
} from '../../../../src/features/seasons/services/seasons-api';
import { FAKE_ORGANIZATION_ID } from '../../../builders/me-response';
import { buildSeason, FAKE_SEASON_ID } from '../../../builders/season-response';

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

const LIST_PATH = `/organizations/${FAKE_ORGANIZATION_ID}/seasons`;

function page(items: unknown[], total = items.length) {
  return { items, total, page: 1, limit: 20 };
}

describe('seasons api', () => {
  describe('isSeasonResponse', () => {
    it('accepts a season without name', () => {
      const value: unknown = buildSeason();

      const accepted = isSeasonResponse(value);

      expect(accepted).toBe(true);
    });

    it('accepts a season with name', () => {
      const value: unknown = buildSeason({ name: 'Fake Cup' });

      const accepted = isSeasonResponse(value);

      expect(accepted).toBe(true);
    });

    it.each([
      null,
      [],
      'season',
      { ...buildSeason(), id: '' },
      { ...buildSeason(), year: '2027' },
      { ...buildSeason(), year: 2027.5 },
      { ...buildSeason(), status: 'closed' },
      { ...buildSeason(), name: null },
      { ...buildSeason(), createdAt: undefined },
    ])('rejects %j', (value) => {
      const accepted = isSeasonResponse(value);

      expect(accepted).toBe(false);
    });
  });

  describe('fetchSeasonPage', () => {
    it('reads one page of the league', async () => {
      const client = fakeClient(() => page([buildSeason()]));
      const signal = new AbortController().signal;

      const result = await fetchSeasonPage(client, FAKE_ORGANIZATION_ID, { page: 2, limit: 20 }, signal);

      expect(result.items).toEqual([buildSeason()]);
      expect(client.get).toHaveBeenCalledWith(LIST_PATH, { query: { page: 2, limit: 20 }, signal });
    });

    it('encodes the league id taken from the address', async () => {
      const client = fakeClient(() => page([]));

      await fetchSeasonPage(client, 'a/b', { page: 1, limit: 20 });

      expect(client.get).toHaveBeenCalledWith('/organizations/a%2Fb/seasons', expect.anything());
    });

    it.each([{ items: 'none' }, page([{ id: 'x' }]), undefined])(
      'rejects the malformed body %j as UNEXPECTED_RESPONSE',
      async (body) => {
        const client = fakeClient(() => body);

        const result = fetchSeasonPage(client, FAKE_ORGANIZATION_ID, { page: 1, limit: 20 });

        await expect(result).rejects.toMatchObject({ code: 'UNEXPECTED_RESPONSE' });
      },
    );
  });

  describe('fetchAllSeasons', () => {
    it('reads every season in pages of the largest size', async () => {
      const client = fakeClient(() => page([buildSeason()]));

      const result = await fetchAllSeasons(client, FAKE_ORGANIZATION_ID);

      expect(result).toEqual([buildSeason()]);
      expect(client.get).toHaveBeenCalledWith(LIST_PATH, expect.objectContaining({ query: { page: 1, limit: 100 } }));
    });

    it('passes the abort signal to every page it reads', async () => {
      const seasons = Array.from({ length: 101 }, (_, index) => buildSeason({ year: 2000 + (index % 100) }));
      const client = fakeClient((_path, options) => {
        const query = options?.query ?? {};
        const pageNumber = Number(query.page);
        return {
          items: seasons.slice((pageNumber - 1) * 100, pageNumber * 100),
          total: 101,
          page: pageNumber,
          limit: 100,
        };
      });
      const controller = new AbortController();

      const result = await fetchAllSeasons(client, FAKE_ORGANIZATION_ID, controller.signal);

      expect(result).toHaveLength(101);
      expect(client.get).toHaveBeenCalledTimes(2);
      for (const [, options] of client.get.mock.calls) {
        expect(options?.signal).toBe(controller.signal);
      }
    });

    it('rejects a malformed page as UNEXPECTED_RESPONSE', async () => {
      const client = fakeClient(() => page([{ ...buildSeason(), status: 'archived' }]));

      const result = fetchAllSeasons(client, FAKE_ORGANIZATION_ID);

      await expect(result).rejects.toMatchObject({ code: 'UNEXPECTED_RESPONSE' });
    });
  });

  describe('createSeason', () => {
    it('posts the body and returns the created season', async () => {
      const created = buildSeason({ name: 'Fake Cup' });
      const client = fakeClient(() => created);

      const result = await createSeason(client, FAKE_ORGANIZATION_ID, { year: 2027, name: 'Fake Cup' });

      expect(result).toEqual(created);
      expect(client.post).toHaveBeenCalledWith(LIST_PATH, { body: { year: 2027, name: 'Fake Cup' } });
    });

    it('rejects a malformed body as UNEXPECTED_RESPONSE', async () => {
      const client = fakeClient(() => ({ year: 2027 }));

      const result = createSeason(client, FAKE_ORGANIZATION_ID, { year: 2027 });

      await expect(result).rejects.toMatchObject({ code: 'UNEXPECTED_RESPONSE' });
    });

    it('passes SEASON_YEAR_TAKEN through', async () => {
      const client = fakeClient(() => undefined);
      client.post.mockRejectedValue(new ApiError({ status: 409, code: 'SEASON_YEAR_TAKEN' }));

      const result = createSeason(client, FAKE_ORGANIZATION_ID, { year: 2027 });

      await expect(result).rejects.toMatchObject({ status: 409, code: 'SEASON_YEAR_TAKEN' });
    });
  });

  describe('updateSeason', () => {
    it('patches the season and returns it', async () => {
      const updated = buildSeason();
      const client = fakeClient(() => updated);

      const result = await updateSeason(client, FAKE_ORGANIZATION_ID, FAKE_SEASON_ID, { name: '' });

      expect(result).toEqual(updated);
      expect(client.patch).toHaveBeenCalledWith(`${LIST_PATH}/${FAKE_SEASON_ID}`, { body: { name: '' } });
    });

    it('rejects a malformed body as UNEXPECTED_RESPONSE', async () => {
      const client = fakeClient(() => 'ok');

      const result = updateSeason(client, FAKE_ORGANIZATION_ID, FAKE_SEASON_ID, { name: 'Fake Cup' });

      await expect(result).rejects.toMatchObject({ code: 'UNEXPECTED_RESPONSE' });
    });
  });

  describe('changeSeasonStatus', () => {
    it('patches the status endpoint and returns the season', async () => {
      const updated = buildSeason({ status: 'active' });
      const client = fakeClient(() => updated);

      const result = await changeSeasonStatus(client, FAKE_ORGANIZATION_ID, FAKE_SEASON_ID, 'active');

      expect(result).toEqual(updated);
      expect(client.patch).toHaveBeenCalledWith(`${LIST_PATH}/${FAKE_SEASON_ID}/status`, {
        body: { status: 'active' },
      });
    });

    it('rejects a malformed body as UNEXPECTED_RESPONSE', async () => {
      const client = fakeClient(() => ({ status: 'active' }));

      const result = changeSeasonStatus(client, FAKE_ORGANIZATION_ID, FAKE_SEASON_ID, 'active');

      await expect(result).rejects.toMatchObject({ code: 'UNEXPECTED_RESPONSE' });
    });
  });

  describe('deleteSeason', () => {
    it('deletes the season', async () => {
      const client = fakeClient(() => undefined);

      await deleteSeason(client, FAKE_ORGANIZATION_ID, FAKE_SEASON_ID);

      expect(client.delete).toHaveBeenCalledWith(`${LIST_PATH}/${FAKE_SEASON_ID}`);
    });

    it('passes SEASON_HAS_TOURNAMENTS through', async () => {
      const client = fakeClient(() => undefined);
      client.delete.mockRejectedValue(new ApiError({ status: 409, code: 'SEASON_HAS_TOURNAMENTS' }));

      const result = deleteSeason(client, FAKE_ORGANIZATION_ID, FAKE_SEASON_ID);

      await expect(result).rejects.toMatchObject({ code: 'SEASON_HAS_TOURNAMENTS' });
    });
  });
});
