import { describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../../../src/core/http/api-error';
import type { BodyRequestOptions, HttpClient, RequestOptions } from '../../../../src/core/http/http-client';
import {
  createVenue,
  fetchVenuePage,
  isVenueResponse,
  updateVenue,
} from '../../../../src/features/venues/services/venues-api';
import { FAKE_ORGANIZATION_ID } from '../../../builders/me-response';
import { buildVenue, FAKE_VENUE_ID } from '../../../builders/venue-response';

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

const LIST_PATH = `/organizations/${FAKE_ORGANIZATION_ID}/venues`;

function page(items: unknown[], total = items.length) {
  return { items, total, page: 1, limit: 20 };
}

describe('venues api', () => {
  describe('isVenueResponse', () => {
    it('accepts a venue with and without address and location', () => {
      const bare: unknown = buildVenue();
      const full: unknown = buildVenue({ address: 'Fake Street 1', location: { latitude: 0, longitude: -89.62 } });

      expect(isVenueResponse(bare)).toBe(true);
      expect(isVenueResponse(full)).toBe(true);
    });

    it.each([
      null,
      [],
      'venue',
      { ...buildVenue(), id: '' },
      { ...buildVenue(), active: 'yes' },
      { ...buildVenue(), address: null },
      { ...buildVenue(), location: null },
      { ...buildVenue(), location: { latitude: 20.97 } },
      { ...buildVenue(), location: { latitude: '20.97', longitude: -89.62 } },
      { ...buildVenue(), name: undefined },
    ])('rejects %j', (value) => {
      const accepted = isVenueResponse(value);

      expect(accepted).toBe(false);
    });
  });

  describe('fetchVenuePage', () => {
    it('reads one page of the league, every venue with the "all" filter', async () => {
      const client = fakeClient(() => page([buildVenue()]));
      const signal = new AbortController().signal;

      const result = await fetchVenuePage(client, FAKE_ORGANIZATION_ID, { page: 2, limit: 20, filter: 'all' }, signal);

      expect(result.items).toEqual([buildVenue()]);
      expect(client.get).toHaveBeenCalledWith(LIST_PATH, { query: { page: 2, limit: 20, active: undefined }, signal });
    });

    it.each([
      ['active', true],
      ['inactive', false],
    ] as const)('sends the %s filter as active=%s', async (filter, active) => {
      const client = fakeClient(() => page([]));

      await fetchVenuePage(client, FAKE_ORGANIZATION_ID, { page: 1, limit: 20, filter });

      expect(client.get).toHaveBeenCalledWith(
        LIST_PATH,
        expect.objectContaining({ query: { page: 1, limit: 20, active } }),
      );
    });

    it('encodes the league id taken from the address', async () => {
      const client = fakeClient(() => page([]));

      await fetchVenuePage(client, 'a/b', { page: 1, limit: 20, filter: 'all' });

      expect(client.get).toHaveBeenCalledWith('/organizations/a%2Fb/venues', expect.anything());
    });

    it.each([{ items: 'none' }, page([{ id: 'x' }]), undefined])(
      'rejects the malformed body %j as UNEXPECTED_RESPONSE',
      async (body) => {
        const client = fakeClient(() => body);

        const result = fetchVenuePage(client, FAKE_ORGANIZATION_ID, { page: 1, limit: 20, filter: 'all' });

        await expect(result).rejects.toMatchObject({ code: 'UNEXPECTED_RESPONSE' });
      },
    );
  });

  describe('createVenue', () => {
    it('posts the body and returns the created venue', async () => {
      const created = buildVenue({ name: 'Fake Field' });
      const client = fakeClient(() => created);

      const result = await createVenue(client, FAKE_ORGANIZATION_ID, { name: 'Fake Field' });

      expect(result).toEqual(created);
      expect(client.post).toHaveBeenCalledWith(LIST_PATH, { body: { name: 'Fake Field' } });
    });

    it('rejects a malformed body as UNEXPECTED_RESPONSE', async () => {
      const client = fakeClient(() => ({ name: 'Fake Field' }));

      const result = createVenue(client, FAKE_ORGANIZATION_ID, { name: 'Fake Field' });

      await expect(result).rejects.toMatchObject({ code: 'UNEXPECTED_RESPONSE' });
    });

    it('passes VENUE_NAME_TAKEN through', async () => {
      const client = fakeClient(() => undefined);
      client.post.mockRejectedValue(new ApiError({ status: 409, code: 'VENUE_NAME_TAKEN' }));

      const result = createVenue(client, FAKE_ORGANIZATION_ID, { name: 'Fake Field' });

      await expect(result).rejects.toMatchObject({ status: 409, code: 'VENUE_NAME_TAKEN' });
    });
  });

  describe('updateVenue', () => {
    it('patches the venue and returns it', async () => {
      const updated = buildVenue({ active: false });
      const client = fakeClient(() => updated);

      const result = await updateVenue(client, FAKE_ORGANIZATION_ID, FAKE_VENUE_ID, { location: null });

      expect(result).toEqual(updated);
      expect(client.patch).toHaveBeenCalledWith(`${LIST_PATH}/${FAKE_VENUE_ID}`, { body: { location: null } });
    });

    it('rejects a malformed body as UNEXPECTED_RESPONSE', async () => {
      const client = fakeClient(() => 'ok');

      const result = updateVenue(client, FAKE_ORGANIZATION_ID, FAKE_VENUE_ID, { active: true });

      await expect(result).rejects.toMatchObject({ code: 'UNEXPECTED_RESPONSE' });
    });
  });
});
