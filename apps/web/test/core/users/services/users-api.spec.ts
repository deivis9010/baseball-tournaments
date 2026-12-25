import { describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../../../src/core/http/api-error';
import type { BodyRequestOptions, HttpClient, RequestOptions } from '../../../../src/core/http/http-client';
import { fetchUsersPage, isUserResponse } from '../../../../src/core/users/services/users-api';
import { buildUserResponse } from '../../../builders/user-response';

/** A client whose every method answers with `answer`. */
function fakeClient(answer: unknown) {
  const call = (_path: string, _options?: BodyRequestOptions | RequestOptions) => Promise.resolve(answer);
  return {
    get: vi.fn(call),
    post: vi.fn(call),
    put: vi.fn(call),
    patch: vi.fn(call),
    delete: vi.fn(call),
  } satisfies HttpClient;
}

function page(items: unknown[]) {
  return { items, total: items.length, page: 1, limit: 20 };
}

async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => {
      throw new Error('expected a rejection');
    },
    (error: unknown) => error,
  );
}

describe('users api', () => {
  it('accepts an account with or without a display name, and a super admin', () => {
    const { displayName: _name, ...withoutName } = buildUserResponse();

    expect(isUserResponse(buildUserResponse())).toBe(true);
    expect(isUserResponse(withoutName)).toBe(true);
    expect(isUserResponse(buildUserResponse({ status: 'inactive', platformRoles: ['superAdmin'] }))).toBe(true);
  });

  it.each([
    ['null', null],
    ['an array', []],
    ['an empty id', { ...buildUserResponse(), id: '' }],
    ['an unknown status', { ...buildUserResponse(), status: 'locked' }],
    ['an unknown platform role', { ...buildUserResponse(), platformRoles: ['root'] }],
    ['a non-boolean mustChangePassword', { ...buildUserResponse(), mustChangePassword: 'no' }],
    ['a null display name', { ...buildUserResponse(), displayName: null }],
  ])('rejects %s', (_case, value) => {
    expect(isUserResponse(value)).toBe(false);
  });

  it('reads one page of accounts with the email prefix', async () => {
    const body = page([buildUserResponse()]);
    const client = fakeClient(body);
    const signal = new AbortController().signal;

    const result = await fetchUsersPage(client, { page: 2, limit: 20, email: 'ana' }, signal);

    expect(result).toEqual(body);
    expect(client.get).toHaveBeenCalledWith('/users', { query: { page: 2, limit: 20, email: 'ana' }, signal });
  });

  it('leaves the email out of the query when the search is empty', async () => {
    const client = fakeClient(page([]));

    await fetchUsersPage(client, { page: 1, limit: 20, email: '' });

    expect(client.get).toHaveBeenCalledWith('/users', {
      query: { page: 1, limit: 20, email: undefined },
      signal: undefined,
    });
  });

  it('rejects a malformed page with UNEXPECTED_RESPONSE', async () => {
    const client = fakeClient(page([{ id: 'x' }]));

    const error = await rejectionOf(fetchUsersPage(client, { page: 1, limit: 20, email: '' }));

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ code: 'UNEXPECTED_RESPONSE' });
  });
});
