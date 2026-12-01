import { describe, expect, it } from 'vitest';

import { sessionConfig } from '../../../src/core/session/session-config';

// TODO(H6): replace with the real refresh and expiry behavior once the API has auth endpoints.
describe('sessionConfig', () => {
  it('reports no session until the refresh endpoint exists', async () => {
    const token = await sessionConfig.refreshSession();

    expect(token).toBeNull();
  });

  it('treats no path as the refresh request until the endpoint exists', () => {
    const isRefresh = sessionConfig.isRefreshRequest('/auth/refresh');

    expect(isRefresh).toBe(false);
  });

  it('ends the session without throwing', () => {
    const expire = (): void => {
      sessionConfig.onSessionExpired();
    };

    expect(expire).not.toThrow();
  });
});
