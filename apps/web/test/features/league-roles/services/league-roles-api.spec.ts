import { MAX_PAGE_LIMIT } from '@baseball-tournaments/contracts/core';
import { describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../../../src/core/http/api-error';
import type { BodyRequestOptions, HttpClient, RequestOptions } from '../../../../src/core/http/http-client';
import {
  addLeagueRole,
  fetchAllLeagueMembers,
  isMembershipResponse,
  isMembershipWithAccountResponse,
  removeLeagueRole,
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

  describe('addLeagueRole', () => {
    const USER_ID = '665f1c2a9b1e8a00ffff0101';
    const created = {
      id: '665f1c2a9b1e8a00dddd0009',
      userId: USER_ID,
      organizationId: FAKE_ORGANIZATION_ID,
      role: 'board',
      createdAt: '2026-02-01T15:00:00.000Z',
    };

    it('posts the account and the role to the memberships of the league and returns the membership', async () => {
      const client = fakeClient(created);

      const membership = await addLeagueRole(client, FAKE_ORGANIZATION_ID, { userId: USER_ID, role: 'board' });

      expect(membership).toEqual(created);
      expect(client.post).toHaveBeenCalledWith(`/organizations/${FAKE_ORGANIZATION_ID}/memberships`, {
        body: { userId: USER_ID, role: 'board' },
      });
    });

    it('encodes the league id and accepts the answer in lowercase for an uppercase address', async () => {
      const client = fakeClient(created);

      await addLeagueRole(client, FAKE_ORGANIZATION_ID.toUpperCase(), { userId: USER_ID, role: 'board' });

      expect(client.post).toHaveBeenCalledWith(
        `/organizations/${FAKE_ORGANIZATION_ID.toUpperCase()}/memberships`,
        expect.anything(),
      );
    });

    it.each([
      ['a malformed body', { ...created, createdAt: 1 }],
      ['another account', { ...created, userId: '665f1c2a9b1e8a00ffff0199' }],
      ['another league', { ...created, organizationId: '665f1c2a9b1e8a00eeee0099' }],
      ['another role', { ...created, role: 'scorer' }],
    ])('rejects %s with UNEXPECTED_RESPONSE', async (_case, answer) => {
      const client = fakeClient(answer);

      const error = await addLeagueRole(client, FAKE_ORGANIZATION_ID, { userId: USER_ID, role: 'board' }).then(
        () => null,
        (caught: unknown) => caught,
      );

      expect(error).toBeInstanceOf(ApiError);
      expect(error).toMatchObject({ code: 'UNEXPECTED_RESPONSE' });
    });

    it.each([
      ['null', null],
      ['an empty id', { ...created, id: '' }],
      ['a malformed scope', { ...created, scope: { id: 'x' } }],
      ['no user id', { ...created, userId: undefined }],
    ])('does not take %s for a membership', (_case, value) => {
      expect(isMembershipResponse(value)).toBe(false);
    });
  });

  describe('removeLeagueRole', () => {
    it('deletes the membership of the league, with both ids encoded, and resolves on 204', async () => {
      const client = fakeClient(undefined);

      await expect(removeLeagueRole(client, 'fake/league', 'fake?membership')).resolves.toBeUndefined();

      expect(client.delete).toHaveBeenCalledTimes(1);
      expect(client.delete).toHaveBeenCalledWith('/organizations/fake%2Fleague/memberships/fake%3Fmembership');
    });

    it('rejects with the error of the API', async () => {
      const client = fakeClient(undefined);
      const notFound = new ApiError({ status: 404, code: 'MEMBERSHIP_NOT_FOUND' });
      client.delete.mockRejectedValue(notFound);

      const error = await removeLeagueRole(client, FAKE_ORGANIZATION_ID, '665f1c2a9b1e8a00dddd0001').then(
        () => null,
        (caught: unknown) => caught,
      );

      expect(error).toBe(notFound);
    });
  });
});
