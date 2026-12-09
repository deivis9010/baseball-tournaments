import { describe, expect, it, vi } from 'vitest';

import { fetchMe, isMeResponse } from '../../../src/core/auth/account-api';
import { ApiError } from '../../../src/core/http/api-error';
import type { HttpClient } from '../../../src/core/http/http-client';
import { buildMe } from '../../builders/me-response';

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
      buildMe({ memberships: [{ organizationId: 'org', role: 'manager', scope: { type: 'team', id: 't1' } }] }),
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
