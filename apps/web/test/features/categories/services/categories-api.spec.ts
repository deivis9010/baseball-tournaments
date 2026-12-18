import { describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../../../src/core/http/api-error';
import type { BodyRequestOptions, HttpClient, RequestOptions } from '../../../../src/core/http/http-client';
import {
  createCategory,
  deleteCategory,
  fetchCategoryPage,
  isCategoryResponse,
  updateCategory,
} from '../../../../src/features/categories/services/categories-api';
import { FAKE_ORGANIZATION_ID } from '../../../builders/me-response';
import { buildCategory, FAKE_CATEGORY_ID } from '../../../builders/category-response';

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

const LIST_PATH = `/organizations/${FAKE_ORGANIZATION_ID}/categories`;

function page(items: unknown[], total = items.length) {
  return { items, total, page: 1, limit: 20 };
}

describe('categories api', () => {
  describe('isCategoryResponse', () => {
    it('accepts a category without slug and description', () => {
      const value: unknown = buildCategory();

      const accepted = isCategoryResponse(value);

      expect(accepted).toBe(true);
    });

    it('accepts a category with slug and description', () => {
      const value: unknown = buildCategory({ slug: 'fake-wood', description: 'Invented description' });

      const accepted = isCategoryResponse(value);

      expect(accepted).toBe(true);
    });

    it.each([
      null,
      [],
      'category',
      { ...buildCategory(), id: '' },
      { ...buildCategory(), active: 'yes' },
      { ...buildCategory(), slug: null },
      { ...buildCategory(), description: 5 },
      { ...buildCategory(), name: undefined },
    ])('rejects %j', (value) => {
      const accepted = isCategoryResponse(value);

      expect(accepted).toBe(false);
    });
  });

  describe('fetchCategoryPage', () => {
    it('reads one page of the league, every category with the "all" filter', async () => {
      const client = fakeClient(() => page([buildCategory()]));
      const signal = new AbortController().signal;

      const result = await fetchCategoryPage(
        client,
        FAKE_ORGANIZATION_ID,
        { page: 2, limit: 20, filter: 'all' },
        signal,
      );

      expect(result.items).toEqual([buildCategory()]);
      expect(client.get).toHaveBeenCalledWith(LIST_PATH, {
        query: { page: 2, limit: 20, active: undefined },
        signal,
      });
    });

    it.each([
      ['active', true],
      ['inactive', false],
    ] as const)('sends the %s filter as active=%s', async (filter, active) => {
      const client = fakeClient(() => page([]));

      await fetchCategoryPage(client, FAKE_ORGANIZATION_ID, { page: 1, limit: 20, filter });

      expect(client.get).toHaveBeenCalledWith(
        LIST_PATH,
        expect.objectContaining({ query: { page: 1, limit: 20, active } }),
      );
    });

    it('encodes the league id taken from the address', async () => {
      const client = fakeClient(() => page([]));

      await fetchCategoryPage(client, 'a/b', { page: 1, limit: 20, filter: 'all' });

      expect(client.get).toHaveBeenCalledWith('/organizations/a%2Fb/categories', expect.anything());
    });

    it.each([{ items: 'none' }, page([{ id: 'x' }]), undefined])(
      'rejects the malformed body %j as UNEXPECTED_RESPONSE',
      async (body) => {
        const client = fakeClient(() => body);

        const result = fetchCategoryPage(client, FAKE_ORGANIZATION_ID, { page: 1, limit: 20, filter: 'all' });

        await expect(result).rejects.toMatchObject({ code: 'UNEXPECTED_RESPONSE' });
      },
    );
  });

  describe('createCategory', () => {
    it('posts the body and returns the created category', async () => {
      const created = buildCategory({ name: 'Fake Wood' });
      const client = fakeClient(() => created);

      const result = await createCategory(client, FAKE_ORGANIZATION_ID, { name: 'Fake Wood' });

      expect(result).toEqual(created);
      expect(client.post).toHaveBeenCalledWith(LIST_PATH, { body: { name: 'Fake Wood' } });
    });

    it('rejects a malformed body as UNEXPECTED_RESPONSE', async () => {
      const client = fakeClient(() => ({ name: 'Fake Wood' }));

      const result = createCategory(client, FAKE_ORGANIZATION_ID, { name: 'Fake Wood' });

      await expect(result).rejects.toMatchObject({ code: 'UNEXPECTED_RESPONSE' });
    });

    it('passes the error of the API through', async () => {
      const client = fakeClient(() => undefined);
      client.post.mockRejectedValue(new ApiError({ status: 409, code: 'CATEGORY_NAME_TAKEN' }));

      const result = createCategory(client, FAKE_ORGANIZATION_ID, { name: 'Fake Wood' });

      await expect(result).rejects.toMatchObject({ status: 409, code: 'CATEGORY_NAME_TAKEN' });
    });
  });

  describe('updateCategory', () => {
    it('patches the category and returns it', async () => {
      const updated = buildCategory({ active: false });
      const client = fakeClient(() => updated);

      const result = await updateCategory(client, FAKE_ORGANIZATION_ID, FAKE_CATEGORY_ID, { active: false });

      expect(result).toEqual(updated);
      expect(client.patch).toHaveBeenCalledWith(`${LIST_PATH}/${FAKE_CATEGORY_ID}`, { body: { active: false } });
    });

    it('rejects a malformed body as UNEXPECTED_RESPONSE', async () => {
      const client = fakeClient(() => 'ok');

      const result = updateCategory(client, FAKE_ORGANIZATION_ID, FAKE_CATEGORY_ID, { slug: '' });

      await expect(result).rejects.toMatchObject({ code: 'UNEXPECTED_RESPONSE' });
    });
  });

  describe('deleteCategory', () => {
    it('deletes the category', async () => {
      const client = fakeClient(() => undefined);

      await deleteCategory(client, FAKE_ORGANIZATION_ID, FAKE_CATEGORY_ID);

      expect(client.delete).toHaveBeenCalledWith(`${LIST_PATH}/${FAKE_CATEGORY_ID}`);
    });

    it('passes CATEGORY_IN_USE through', async () => {
      const client = fakeClient(() => undefined);
      client.delete.mockRejectedValue(new ApiError({ status: 409, code: 'CATEGORY_IN_USE' }));

      const result = deleteCategory(client, FAKE_ORGANIZATION_ID, FAKE_CATEGORY_ID);

      await expect(result).rejects.toMatchObject({ code: 'CATEGORY_IN_USE' });
    });
  });
});
