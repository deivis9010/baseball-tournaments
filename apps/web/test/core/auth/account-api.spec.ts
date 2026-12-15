import { afterEach, describe, expect, it, vi } from 'vitest';

import { changePassword, fetchMe, isMeResponse, PASSWORD_CHANGE_TIMEOUT_MS } from '../../../src/core/auth/account-api';
import { ApiError } from '../../../src/core/http/api-error';
import type { BodyRequestOptions, HttpClient } from '../../../src/core/http/http-client';
import { buildMe, buildMembership } from '../../builders/me-response';

function clientReturning(body: unknown): { client: HttpClient; get: ReturnType<typeof vi.fn> } {
  const get = vi.fn(() => Promise.resolve(body));
  return { get, client: { get, post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() } };
}

describe('isMeResponse', () => {
  it.each([
    ['a regular account', buildMe()],
    ['a super admin with a display name', buildMe({ platformRoles: ['superAdmin'], displayName: 'Test Admin' })],
    [
      'a scoped membership',
      buildMe({ memberships: [buildMembership({ role: 'manager', scope: { type: 'team', id: 't1' } })] }),
    ],
  ])('accepts %s', (_label, body) => {
    const valid = isMeResponse(body);

    expect(valid).toBe(true);
  });

  it.each([
    ['null', null],
    ['an array', []],
    ['an empty id', { ...buildMe(), id: '' }],
    ['a missing email', { ...buildMe(), email: undefined }],
    ['a numeric display name', { ...buildMe(), displayName: 3 }],
    ['an unknown platform role', { ...buildMe(), platformRoles: ['root'] }],
    ['memberships that are not a list', { ...buildMe(), memberships: {} }],
    ['a membership without a role', { ...buildMe(), memberships: [{ organizationId: 'org' }] }],
    [
      'a membership without the organization name',
      { ...buildMe(), memberships: [{ organizationId: 'org', organizationSlug: 'org', role: 'manager' }] },
    ],
    [
      'a membership without the organization slug',
      { ...buildMe(), memberships: [{ organizationId: 'org', organizationName: 'Org', role: 'manager' }] },
    ],
    ['a membership that is not an object', { ...buildMe(), memberships: ['org'] }],
    [
      'a malformed scope',
      { ...buildMe(), memberships: [{ organizationId: 'org', role: 'manager', scope: { type: 'team' } }] },
    ],
    ['a missing mustChangePassword', { ...buildMe(), mustChangePassword: 'no' }],
  ])('rejects %s', (_label, body) => {
    const valid = isMeResponse(body);

    expect(valid).toBe(false);
  });
});

describe('fetchMe', () => {
  it('loads the account from /me', async () => {
    const me = buildMe();
    const { client, get } = clientReturning(me);

    const result = await fetchMe(client);

    expect(result).toEqual(me);
    expect(get).toHaveBeenCalledWith('/me');
  });

  it('fails with UNEXPECTED_RESPONSE when the body is not an account', async () => {
    const { client } = clientReturning({ id: 1 });

    const error = await fetchMe(client).catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).code).toBe('UNEXPECTED_RESPONSE');
  });
});

describe('changePassword', () => {
  const body = { currentPassword: 'old pass phrase', newPassword: 'a new long pass phrase' };

  function clientPutting(response: () => Promise<unknown>): { client: HttpClient; put: ReturnType<typeof vi.fn> } {
    const put = vi.fn(response);
    return { put, client: { get: vi.fn(), post: vi.fn(), put, patch: vi.fn(), delete: vi.fn() } };
  }

  it('puts the body to /me/password without a nested refresh and returns the new access token', async () => {
    const { client, put } = clientPutting(() => Promise.resolve({ accessToken: 'new-token', expiresIn: 900 }));

    const response = await changePassword(client, body);

    expect(response).toEqual({ accessToken: 'new-token', expiresIn: 900 });
    expect(put).toHaveBeenCalledWith(
      '/me/password',
      expect.objectContaining({ body, skipSessionRefresh: true, signal: expect.any(AbortSignal) as unknown }),
    );
  });

  it('fails as UNEXPECTED_RESPONSE when the body is not a token', async () => {
    const { client } = clientPutting(() => Promise.resolve({ ok: true }));

    await expect(changePassword(client, body)).rejects.toMatchObject({ code: 'UNEXPECTED_RESPONSE' });
  });

  it('passes the API error through', async () => {
    const failure = new ApiError({ status: 400, code: 'CURRENT_PASSWORD_INCORRECT' });
    const { client } = clientPutting(() => Promise.reject(failure));

    await expect(changePassword(client, body)).rejects.toBe(failure);
  });
});

describe('changePassword timeout', () => {
  const body = { currentPassword: 'old pass phrase', newPassword: 'a new long pass phrase' };

  afterEach(() => {
    vi.useRealTimers();
  });

  /** A client whose PUT never answers, but stops when its signal aborts (as `fetch` does). */
  function hungClient(): HttpClient {
    const put = vi.fn(
      (_path: string, options?: BodyRequestOptions) =>
        new Promise<unknown>((_resolve, reject) => {
          options?.signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted.', 'AbortError'));
          });
        }),
    );
    return { get: vi.fn(), post: vi.fn(), put, patch: vi.fn(), delete: vi.fn() };
  }

  it('fails as NETWORK_ERROR when the API does not answer in time', async () => {
    vi.useFakeTimers();
    const change = changePassword(hungClient(), body).catch((caught: unknown) => caught);

    await vi.advanceTimersByTimeAsync(PASSWORD_CHANGE_TIMEOUT_MS);

    expect(await change).toMatchObject({ status: 0, code: 'NETWORK_ERROR' });
  });

  it('leaves no timer pending after an answer', async () => {
    vi.useFakeTimers();
    const put = vi.fn(() => Promise.resolve({ accessToken: 'new-token', expiresIn: 900 }));
    const client: HttpClient = { get: vi.fn(), post: vi.fn(), put, patch: vi.fn(), delete: vi.fn() };

    await changePassword(client, body);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('leaves no timer pending after a failure', async () => {
    vi.useFakeTimers();
    const put = vi.fn(() => Promise.reject(new ApiError({ status: 400, code: 'CURRENT_PASSWORD_INCORRECT' })));
    const client: HttpClient = { get: vi.fn(), post: vi.fn(), put, patch: vi.fn(), delete: vi.fn() };

    await changePassword(client, body).catch(() => undefined);

    expect(vi.getTimerCount()).toBe(0);
  });
});
