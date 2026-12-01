import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient } from '../../../src/core/http/api-client';
import { accessTokenStore } from '../../../src/core/session/access-token-store';

const FAKE_TOKEN = 'fake-access-token';

function unauthenticated(): Response {
  return new Response(JSON.stringify({ code: 'UNAUTHENTICATED' }), {
    status: 401,
    headers: { 'content-type': 'application/json' },
  });
}

async function caught(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error: unknown) {
    return error;
  }
  throw new Error('Expected the promise to reject.');
}

// TODO(H6): assert the retry with the refreshed token once `sessionConfig.refreshSession` calls the API.
describe('apiClient session wiring', () => {
  beforeEach(() => {
    // The store is a module singleton: `set` leaves any expired state left by another test and
    // `clear` drops the token, so each test starts with no token and a session that is not expired.
    accessTokenStore.set(FAKE_TOKEN);
    accessTokenStore.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends the app token and expires the app session when the refresh yields no token', async () => {
    const fetchFn = vi.fn<typeof fetch>(() => Promise.resolve(unauthenticated()));
    vi.stubGlobal('fetch', fetchFn);
    accessTokenStore.set(FAKE_TOKEN);

    const error = await caught(apiClient.get('/teams'));

    expect(error).toMatchObject({ status: 401, code: 'UNAUTHENTICATED' });
    expect(fetchFn).toHaveBeenCalledOnce();
    expect(fetchFn.mock.calls[0]?.[1]?.headers).toMatchObject({ Authorization: `Bearer ${FAKE_TOKEN}` });
    expect(accessTokenStore.get()).toBeNull();
    expect(accessTokenStore.isExpired()).toBe(true);
  });
});
