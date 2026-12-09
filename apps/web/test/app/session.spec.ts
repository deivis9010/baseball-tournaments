import { describe, expect, it } from 'vitest';

import { apiClient, authApi } from '../../src/app/session';

describe('app session composition', () => {
  it('exposes the API client and the auth calls', () => {
    const clientMethods = Object.keys(apiClient).sort();
    const authMethods = Object.keys(authApi).sort();

    expect(clientMethods).toEqual(['delete', 'get', 'patch', 'post', 'put']);
    expect(authMethods).toEqual(['login', 'logout', 'refresh', 'resetPassword']);
  });
});
