import { MAX_PAGE_LIMIT } from '@baseball-tournaments/contracts/core';
import { describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../../../src/core/http/api-error';
import type { BodyRequestOptions, HttpClient, RequestOptions } from '../../../../src/core/http/http-client';
import {
  fetchAllLeagueMembers,
  isMembershipWithAccountResponse,
} from '../../../../src/features/league-roles/services/league-roles-api';
import { FAKE_ORGANIZATION_ID } from '../../../builders/me-response';
import { buildMemberWithAccount } from '../../../builders/membership-with-account-response';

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
  return { items, total: items.length, page: 1, limit: MAX_PAGE_LIMIT };
}

describe('league roles api', () => {
  it('accepts a member with or without a display name or a scope', () => {
    const withoutName = buildMemberWithAccount({ account: { email: 'scorer1@example.test', active: false } });
    const scoped = buildMemberWithAccount({ role: 'manager', scope: { type: 'team', id: 'fake-team' } });

    for (const value of [buildMemberWithAccount(), withoutName, scoped]) {
      expect(isMembershipWithAccountResponse(value)).toBe(true);
    }
  });

  it.each([
    ['null', null],
    ['an array', []],
    ['an empty id', { ...buildMemberWithAccount(), id: '' }],
    ['a role that is not a string', { ...buildMemberWithAccount(), role: 1 }],
    ['a malformed scope', { ...buildMemberWithAccount(), scope: { type: 'team' } }],
    ['no account', { ...buildMemberWithAccount(), account: undefined }],
    ['an account without email', { ...buildMemberWithAccount(), account: { active: true } }],
    [
      'an account whose active is not a boolean',
      { ...buildMemberWithAccount(), account: { email: 'x', active: 'yes' } },
    ],
    [
      'a display name that is not a string',
      { ...buildMemberWithAccount(), account: { email: 'x', displayName: 1, active: true } },
    ],
  ])('rejects %s', (_case, value) => {
    expect(isMembershipWithAccountResponse(value)).toBe(false);
  });

  it('reads every member of the league, with the id encoded in the path', async () => {
    const client = fakeClient(page([buildMemberWithAccount()]));

    const members = await fetchAllLeagueMembers(client, 'fake/league');

    expect(members).toEqual([buildMemberWithAccount()]);
    expect(client.get).toHaveBeenCalledWith(
      '/organizations/fake%2Fleague/members',
      expect.objectContaining({ query: { page: 1, limit: MAX_PAGE_LIMIT } }),
    );
  });

  it('rejects a malformed answer with UNEXPECTED_RESPONSE', async () => {
    const client = fakeClient(page([{ ...buildMemberWithAccount(), account: null }]));

    const error = await fetchAllLeagueMembers(client, FAKE_ORGANIZATION_ID).then(
      () => null,
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ code: 'UNEXPECTED_RESPONSE' });
  });
});
