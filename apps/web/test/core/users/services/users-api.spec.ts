import { describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../../../src/core/http/api-error';
import type { BodyRequestOptions, HttpClient, RequestOptions } from '../../../../src/core/http/http-client';
import {
  createPasswordSetupLink,
  createUser,
  fetchUsersPage,
  isCreateUserResponse,
  isPasswordSetupLinkResponse,
  isUserResponse,
  setUserStatus,
} from '../../../../src/core/users/services/users-api';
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

  describe('create', () => {
    const CREATED = {
      user: buildUserResponse({ email: 'persona1@example.test', displayName: undefined }),
      setupLink: { token: 'fake-token', expiresAt: '2026-12-26T15:00:00.000Z' },
    };

    it('accepts the new account with its invitation link', () => {
      expect(isCreateUserResponse(CREATED)).toBe(true);
    });

    it.each([
      ['null', null],
      ['no setup link', { user: CREATED.user }],
      ['a malformed account', { ...CREATED, user: { ...CREATED.user, status: 'locked' } }],
      ['an empty token', { ...CREATED, setupLink: { ...CREATED.setupLink, token: '' } }],
      ['a token that is not text', { ...CREATED, setupLink: { ...CREATED.setupLink, token: 42 } }],
      ['an expiry that is not a date', { ...CREATED, setupLink: { ...CREATED.setupLink, expiresAt: 'tomorrow' } }],
      ['no expiry', { ...CREATED, setupLink: { token: 'fake-token' } }],
    ])('rejects a creation answer with %s', (_case, value) => {
      expect(isCreateUserResponse(value)).toBe(false);
    });

    it('posts the body to the accounts endpoint and returns the answer', async () => {
      const client = fakeClient(CREATED);

      const result = await createUser(client, { email: 'persona1@example.test' });

      expect(result).toEqual(CREATED);
      expect(client.post).toHaveBeenCalledWith('/users', { body: { email: 'persona1@example.test' } });
    });

    it('rejects a malformed creation answer with UNEXPECTED_RESPONSE', async () => {
      const client = fakeClient({ user: CREATED.user });

      const error = await rejectionOf(createUser(client, { email: 'persona1@example.test' }));

      expect(error).toBeInstanceOf(ApiError);
      expect(error).toMatchObject({ code: 'UNEXPECTED_RESPONSE' });
    });
  });

  describe('new link', () => {
    const LINK = { token: 'fake-reset-token', expiresAt: '2026-12-26T15:00:00.000Z' };

    it('accepts a link with a token and an expiry', () => {
      expect(isPasswordSetupLinkResponse(LINK)).toBe(true);
    });

    it.each([
      ['null', null],
      ['an array', []],
      ['an empty token', { ...LINK, token: '' }],
      ['a token that is not text', { ...LINK, token: 42 }],
      ['no token', { expiresAt: LINK.expiresAt }],
      ['an expiry that is not a date', { ...LINK, expiresAt: 'tomorrow' }],
      ['no expiry', { token: LINK.token }],
    ])('rejects a link with %s', (_case, value) => {
      expect(isPasswordSetupLinkResponse(value)).toBe(false);
    });

    it('posts to the links of the account and returns the answer', async () => {
      const client = fakeClient(LINK);

      const result = await createPasswordSetupLink(client, '665f1c2a9b1e8a00dddd0001');

      expect(result).toEqual(LINK);
      expect(client.post).toHaveBeenCalledWith('/users/665f1c2a9b1e8a00dddd0001/password-setup-links');
    });

    it('encodes the account id in the path', async () => {
      const client = fakeClient(LINK);

      await createPasswordSetupLink(client, 'a/b?c');

      expect(client.post).toHaveBeenCalledWith('/users/a%2Fb%3Fc/password-setup-links');
    });

    it('rejects a malformed link with UNEXPECTED_RESPONSE', async () => {
      const client = fakeClient({ token: '' });

      const error = await rejectionOf(createPasswordSetupLink(client, '665f1c2a9b1e8a00dddd0001'));

      expect(error).toBeInstanceOf(ApiError);
      expect(error).toMatchObject({ code: 'UNEXPECTED_RESPONSE' });
    });
  });

  describe('status', () => {
    const ID = '665f1c2a9b1e8a00dddd0001';

    it('patches the status of the account and returns the answer', async () => {
      const answer = buildUserResponse({ status: 'inactive' });
      const client = fakeClient(answer);

      const result = await setUserStatus(client, ID, 'inactive');

      expect(result).toEqual(answer);
      expect(client.patch).toHaveBeenCalledWith(`/users/${ID}/status`, { body: { status: 'inactive' } });
    });

    it('encodes the account id in the path', async () => {
      const client = fakeClient(buildUserResponse({ id: 'a/b?c' }));

      await setUserStatus(client, 'a/b?c', 'active');

      expect(client.patch).toHaveBeenCalledWith('/users/a%2Fb%3Fc/status', { body: { status: 'active' } });
    });

    it.each([
      ['a malformed account', { ...buildUserResponse({ status: 'inactive' }), status: 'locked' }],
      ['another account', buildUserResponse({ id: '665f1c2a9b1e8a00dddd0009', status: 'inactive' })],
      ['another status', buildUserResponse({ status: 'active' })],
    ])('rejects %s with UNEXPECTED_RESPONSE', async (_case, answer) => {
      const error = await rejectionOf(setUserStatus(fakeClient(answer), ID, 'inactive'));

      expect(error).toBeInstanceOf(ApiError);
      expect(error).toMatchObject({ code: 'UNEXPECTED_RESPONSE' });
    });
  });
});
