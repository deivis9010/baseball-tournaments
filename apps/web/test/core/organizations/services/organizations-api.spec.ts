import { MAX_PAGE, type OrganizationResponse } from '@baseball-tournaments/contracts/core';
import { describe, expect, it, vi } from 'vitest';

import type { HttpClient, RequestOptions } from '../../../../src/core/http/http-client';
import {
  createOrganization,
  fetchAllOrganizations,
  isOrganizationResponse,
  updateOrganization,
} from '../../../../src/core/organizations/services/organizations-api';
import { FAKE_ORGANIZATION_ID } from '../../../builders/me-response';

function buildOrganization(overrides: Partial<OrganizationResponse> = {}): OrganizationResponse {
  return {
    id: FAKE_ORGANIZATION_ID,
    name: 'Fake League',
    slug: 'fake-league',
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

/** A client whose `get` answers with `answer(path, options)`; the other methods are never used here. */
function fakeClient(answer: (path: string, options?: RequestOptions) => unknown) {
  const get = vi.fn((path: string, options?: RequestOptions) => Promise.resolve(answer(path, options)));
  const unused = () => Promise.reject(new Error('Not used by this test.'));
  const client: HttpClient = { get, post: unused, put: unused, patch: unused, delete: unused };
  return { client, get };
}

/** A client whose `post` and `patch` answer with `answer`; reading is never used here. */
function writingClient(answer: unknown) {
  const post = vi.fn((_path: string, _options?: RequestOptions) => Promise.resolve(answer));
  const patch = vi.fn((_path: string, _options?: RequestOptions) => Promise.resolve(answer));
  const unused = () => Promise.reject(new Error('Not used by this test.'));
  const client: HttpClient = { get: unused, post, put: unused, patch, delete: unused };
  return { client, post, patch };
}

function page(items: unknown[], total: number, pageNumber = 1) {
  return { items, total, page: pageNumber, limit: 100 };
}

describe('organizations api', () => {
  describe('isOrganizationResponse', () => {
    it('accepts an organization as the API returns it', () => {
      const value: unknown = buildOrganization();

      const accepted = isOrganizationResponse(value);

      expect(accepted).toBe(true);
    });

    it.each([null, [], 'org', { ...buildOrganization(), id: '' }, { ...buildOrganization(), status: 'archived' }])(
      'rejects %j',
      (value) => {
        const accepted = isOrganizationResponse(value);

        expect(accepted).toBe(false);
      },
    );
  });

  describe('fetchAllOrganizations', () => {
    it('reads every page until the total is reached', async () => {
      const first = buildOrganization();
      const second = buildOrganization({ id: '665f1c2a9b1e8a0011112222', name: 'Second' });
      const { client, get } = fakeClient((_path, options) =>
        options?.query?.page === 1 ? page([first], 2) : page([second], 2, 2),
      );

      const organizations = await fetchAllOrganizations(client);

      expect(organizations).toEqual([first, second]);
      expect(get).toHaveBeenCalledTimes(2);
      expect(get).toHaveBeenNthCalledWith(1, '/organizations', { query: { page: 1, limit: 100 }, signal: undefined });
    });

    it('reads a second page when a super admin has more organizations than one page holds', async () => {
      const organizations = Array.from({ length: 150 }, (_, index) =>
        buildOrganization({ id: `665f1c2a9b1e8a00${String(index).padStart(8, '0')}`, name: `League ${String(index)}` }),
      );
      const { client, get } = fakeClient((_path, options) => {
        const pageNumber = Number(options?.query?.page);
        return page(organizations.slice((pageNumber - 1) * 100, pageNumber * 100), 150, pageNumber);
      });

      const result = await fetchAllOrganizations(client);

      expect(result).toHaveLength(150);
      expect(result.at(-1)?.name).toBe('League 149');
      expect(get).toHaveBeenCalledTimes(2);
      expect(get).toHaveBeenNthCalledWith(2, '/organizations', { query: { page: 2, limit: 100 }, signal: undefined });
    });

    it('never asks for a page beyond the last page the API accepts', async () => {
      const full = Array.from({ length: 100 }, () => buildOrganization());
      const { client, get } = fakeClient(() => page(full, Number.MAX_SAFE_INTEGER));

      await fetchAllOrganizations(client);

      expect(get).toHaveBeenCalledTimes(MAX_PAGE);
      expect(get).toHaveBeenLastCalledWith('/organizations', {
        query: { page: MAX_PAGE, limit: 100 },
        signal: undefined,
      });
    });

    it('passes the abort signal to every request', async () => {
      const controller = new AbortController();
      const { client, get } = fakeClient(() => page([buildOrganization()], 1));

      await fetchAllOrganizations(client, controller.signal);

      expect(get).toHaveBeenCalledWith('/organizations', { query: { page: 1, limit: 100 }, signal: controller.signal });
    });

    it('rejects a body that is not a page as UNEXPECTED_RESPONSE', async () => {
      const { client } = fakeClient(() => [buildOrganization()]);

      const result = fetchAllOrganizations(client);

      await expect(result).rejects.toMatchObject({ code: 'UNEXPECTED_RESPONSE' });
    });

    it('stops at an empty page even if the total says otherwise', async () => {
      const { client, get } = fakeClient(() => page([], 5));

      const organizations = await fetchAllOrganizations(client);

      expect(organizations).toEqual([]);
      expect(get).toHaveBeenCalledOnce();
    });

    it('rejects a malformed body as UNEXPECTED_RESPONSE', async () => {
      const { client } = fakeClient(() => ({ items: [{ id: 1 }], total: 1, page: 1, limit: 100 }));

      const result = fetchAllOrganizations(client);

      await expect(result).rejects.toMatchObject({ code: 'UNEXPECTED_RESPONSE' });
    });
  });

  describe('createOrganization', () => {
    it('posts the body to /organizations and returns the organization', async () => {
      const created = buildOrganization({ name: 'Fake Liga Norte', slug: 'fake-liga-norte' });
      const { client, post } = writingClient(created);

      const result = await createOrganization(client, { name: 'Fake Liga Norte', slug: 'fake-liga-norte' });

      expect(result).toEqual(created);
      expect(post).toHaveBeenCalledWith('/organizations', {
        body: { name: 'Fake Liga Norte', slug: 'fake-liga-norte' },
      });
    });

    it.each([null, {}, { ...buildOrganization(), status: 'archived' }])(
      'rejects the answer %j as UNEXPECTED_RESPONSE',
      async (answer) => {
        const { client } = writingClient(answer);

        const result = createOrganization(client, { name: 'Fake Liga Norte', slug: 'fake-liga-norte' });

        await expect(result).rejects.toMatchObject({ code: 'UNEXPECTED_RESPONSE' });
      },
    );
  });

  describe('updateOrganization', () => {
    it('patches only the body given to /organizations/:id', async () => {
      const updated = buildOrganization({ name: 'Fake Liga Norte' });
      const { client, patch } = writingClient(updated);

      const result = await updateOrganization(client, FAKE_ORGANIZATION_ID, { name: 'Fake Liga Norte' });

      expect(result).toEqual(updated);
      expect(patch).toHaveBeenCalledWith(`/organizations/${FAKE_ORGANIZATION_ID}`, {
        body: { name: 'Fake Liga Norte' },
      });
    });

    it('encodes the id', async () => {
      const { client, patch } = writingClient(buildOrganization({ id: 'a/b' }));

      await updateOrganization(client, 'a/b', { slug: 'fake-liga-norte' });

      expect(patch).toHaveBeenCalledWith('/organizations/a%2Fb', expect.anything());
    });

    it('rejects an answer for another organization as UNEXPECTED_RESPONSE', async () => {
      const { client } = writingClient(buildOrganization({ id: '665f1c2a9b1e8a00ffffffff' }));

      const result = updateOrganization(client, FAKE_ORGANIZATION_ID, { name: 'Fake Liga Norte' });

      await expect(result).rejects.toMatchObject({ code: 'UNEXPECTED_RESPONSE' });
    });

    it('rejects a malformed answer as UNEXPECTED_RESPONSE', async () => {
      const { client } = writingClient({ id: FAKE_ORGANIZATION_ID });

      const result = updateOrganization(client, FAKE_ORGANIZATION_ID, { name: 'Fake Liga Norte' });

      await expect(result).rejects.toMatchObject({ code: 'UNEXPECTED_RESPONSE' });
    });
  });
});
