import { describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../../../src/core/http/api-error';
import type { BodyRequestOptions, HttpClient, RequestOptions } from '../../../../src/core/http/http-client';
import {
  createUmpire,
  fetchUmpirePage,
  isUmpireResponse,
  updateUmpire,
} from '../../../../src/features/umpires/services/umpires-api';
import { FAKE_ORGANIZATION_ID } from '../../../builders/me-response';
import { buildUmpire, FAKE_UMPIRE_ID } from '../../../builders/umpire-response';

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

const LIST_PATH = `/organizations/${FAKE_ORGANIZATION_ID}/umpires`;

function page(items: unknown[], total = items.length) {
  return { items, total, page: 1, limit: 20 };
}

describe('umpires api', () => {
  describe('isUmpireResponse', () => {
    it('accepts an umpire', () => {
      const umpire: unknown = buildUmpire();

      expect(isUmpireResponse(umpire)).toBe(true);
    });

    it.each([
      null,
      [],
      'umpire',
      { ...buildUmpire(), id: '' },
      { ...buildUmpire(), active: 'yes' },
      { ...buildUmpire(), name: undefined },
      { ...buildUmpire(), createdAt: 1 },
    ])('rejects %j', (value) => {
      const accepted = isUmpireResponse(value);

      expect(accepted).toBe(false);
    });
  });

  describe('fetchUmpirePage', () => {
    it('reads one page of the league, every umpire with the "all" filter', async () => {
      const client = fakeClient(() => page([buildUmpire()]));
      const signal = new AbortController().signal;

      const result = await fetchUmpirePage(client, FAKE_ORGANIZATION_ID, { page: 2, limit: 20, filter: 'all' }, signal);

      expect(result.items).toEqual([buildUmpire()]);
      expect(client.get).toHaveBeenCalledWith(LIST_PATH, { query: { page: 2, limit: 20, active: undefined }, signal });
    });

    it.each([
      ['active', true],
      ['inactive', false],
    ] as const)('sends the %s filter as active=%s', async (filter, active) => {
      const client = fakeClient(() => page([]));

      await fetchUmpirePage(client, FAKE_ORGANIZATION_ID, { page: 1, limit: 20, filter });

      expect(client.get).toHaveBeenCalledWith(
        LIST_PATH,
        expect.objectContaining({ query: { page: 1, limit: 20, active } }),
      );
    });

    it('encodes the league id taken from the address', async () => {
      const client = fakeClient(() => page([]));

      await fetchUmpirePage(client, 'a/b', { page: 1, limit: 20, filter: 'all' });

      expect(client.get).toHaveBeenCalledWith('/organizations/a%2Fb/umpires', expect.anything());
    });

    it.each([{ items: 'none' }, page([{ id: 'x' }]), undefined])(
      'rejects the malformed body %j as UNEXPECTED_RESPONSE',
      async (body) => {
        const client = fakeClient(() => body);

        const result = fetchUmpirePage(client, FAKE_ORGANIZATION_ID, { page: 1, limit: 20, filter: 'all' });

        await expect(result).rejects.toMatchObject({ code: 'UNEXPECTED_RESPONSE' });
      },
    );
  });

  describe('createUmpire', () => {
    it('posts the body and returns the created umpire', async () => {
      const created = buildUmpire({ name: 'Fake Umpire 2' });
      const client = fakeClient(() => created);

      const result = await createUmpire(client, FAKE_ORGANIZATION_ID, { name: 'Fake Umpire 2' });

      expect(result).toEqual(created);
      expect(client.post).toHaveBeenCalledWith(LIST_PATH, { body: { name: 'Fake Umpire 2' } });
    });

    it('rejects a malformed body as UNEXPECTED_RESPONSE', async () => {
      const client = fakeClient(() => ({ name: 'Fake Umpire 2' }));

      const result = createUmpire(client, FAKE_ORGANIZATION_ID, { name: 'Fake Umpire 2' });

      await expect(result).rejects.toMatchObject({ code: 'UNEXPECTED_RESPONSE' });
    });

    it('passes UMPIRE_NAME_TAKEN through', async () => {
      const client = fakeClient(() => undefined);
      client.post.mockRejectedValue(new ApiError({ status: 409, code: 'UMPIRE_NAME_TAKEN' }));

      const result = createUmpire(client, FAKE_ORGANIZATION_ID, { name: 'Fake Umpire 2' });

      await expect(result).rejects.toMatchObject({ status: 409, code: 'UMPIRE_NAME_TAKEN' });
    });
  });

  describe('updateUmpire', () => {
    it('patches the umpire and returns it', async () => {
      const updated = buildUmpire({ active: false });
      const client = fakeClient(() => updated);

      const result = await updateUmpire(client, FAKE_ORGANIZATION_ID, FAKE_UMPIRE_ID, { active: false });

      expect(result).toEqual(updated);
      expect(client.patch).toHaveBeenCalledWith(`${LIST_PATH}/${FAKE_UMPIRE_ID}`, { body: { active: false } });
    });

    it('rejects a malformed body as UNEXPECTED_RESPONSE', async () => {
      const client = fakeClient(() => 'ok');

      const result = updateUmpire(client, FAKE_ORGANIZATION_ID, FAKE_UMPIRE_ID, { active: true });

      await expect(result).rejects.toMatchObject({ code: 'UNEXPECTED_RESPONSE' });
    });
  });
});
