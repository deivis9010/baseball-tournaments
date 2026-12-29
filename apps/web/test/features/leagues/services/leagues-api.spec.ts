import type { OrganizationResponse } from '@baseball-tournaments/contracts/core';
import { describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../../../src/core/http/api-error';
import type { HttpClient, RequestOptions } from '../../../../src/core/http/http-client';
import { checkLeagueAccess, findOrganization } from '../../../../src/features/leagues/services/leagues-api';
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

function page(items: unknown[], total: number, pageNumber = 1) {
  return { items, total, page: pageNumber, limit: 100 };
}

describe('leagues api', () => {
  describe('findOrganization', () => {
    it('returns the organization with the id, in any letter case', async () => {
      const organization = buildOrganization();
      const { client } = fakeClient(() => page([organization], 1));

      const found = await findOrganization(client, FAKE_ORGANIZATION_ID.toUpperCase());

      expect(found).toEqual(organization);
    });

    it('finds an organization listed on a later page', async () => {
      const first = Array.from({ length: 100 }, () => buildOrganization());
      const wanted = buildOrganization({ id: '665f1c2a9b1e8a00aaaabbbb', name: 'Later League' });
      const { client } = fakeClient((_path, options) =>
        options?.query?.page === 1 ? page(first, 101) : page([wanted], 101, 2),
      );

      const found = await findOrganization(client, '665f1c2a9b1e8a00aaaabbbb');

      expect(found).toEqual(wanted);
    });

    it('rejects an id that is not in the list with 404 ORGANIZATION_NOT_FOUND', async () => {
      const { client } = fakeClient(() => page([buildOrganization()], 1));

      const result = findOrganization(client, '665f1c2a9b1e8a00ffffffff');

      await expect(result).rejects.toEqual(new ApiError({ status: 404, code: 'ORGANIZATION_NOT_FOUND' }));
      await expect(result).rejects.toMatchObject({ status: 404 });
    });
  });

  describe('checkLeagueAccess', () => {
    it('reads one category of the league', async () => {
      const { client, get } = fakeClient(() => page([], 0));

      await checkLeagueAccess(client, FAKE_ORGANIZATION_ID);

      expect(get).toHaveBeenCalledWith(`/organizations/${FAKE_ORGANIZATION_ID}/categories`, {
        query: { limit: 1 },
        signal: undefined,
      });
    });

    it('resolves when the league has categories', async () => {
      const { client } = fakeClient(() => page([{ id: 'category' }], 3));

      const result = checkLeagueAccess(client, FAKE_ORGANIZATION_ID);

      await expect(result).resolves.toBeUndefined();
    });

    it('encodes the id taken from the address', async () => {
      const { client, get } = fakeClient(() => page([], 0));

      await checkLeagueAccess(client, 'a/b');

      expect(get).toHaveBeenCalledWith('/organizations/a%2Fb/categories', expect.anything());
    });

    it('passes the error of the API through', async () => {
      const forbidden = new ApiError({ status: 403, code: 'FORBIDDEN' });
      const unused = () => Promise.reject(new Error('Not used by this test.'));
      const client: HttpClient = {
        get: () => Promise.reject(forbidden),
        post: unused,
        put: unused,
        patch: unused,
        delete: unused,
      };

      const result = checkLeagueAccess(client, FAKE_ORGANIZATION_ID);

      await expect(result).rejects.toBe(forbidden);
    });

    it('rejects a body that is not a page as UNEXPECTED_RESPONSE', async () => {
      const { client } = fakeClient(() => '<html></html>');

      const result = checkLeagueAccess(client, FAKE_ORGANIZATION_ID);

      await expect(result).rejects.toMatchObject({ code: 'UNEXPECTED_RESPONSE' });
    });
  });
});
