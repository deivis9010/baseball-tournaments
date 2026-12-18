import { describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../../../src/core/http/api-error';
import type { BodyRequestOptions, HttpClient, RequestOptions } from '../../../../src/core/http/http-client';
import {
  createTeam,
  fetchTeamPage,
  isTeamResponse,
  updateTeam,
} from '../../../../src/features/teams/services/teams-api';
import { FAKE_ORGANIZATION_ID } from '../../../builders/me-response';
import { buildTeam, FAKE_TEAM_ID } from '../../../builders/team-response';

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

const LIST_PATH = `/organizations/${FAKE_ORGANIZATION_ID}/teams`;

const BODY = { name: 'Fake Tigers', slug: 'fake-tigers', colors: { primary: '#00aa00' } };

function page(items: unknown[], total = items.length) {
  return { items, total, page: 1, limit: 20 };
}

describe('teams api', () => {
  describe('isTeamResponse', () => {
    it('accepts a team with one or two colors', () => {
      const one: unknown = buildTeam();
      const two: unknown = buildTeam({ colors: { primary: '#aa0000', secondary: '#ffffff' } });

      expect(isTeamResponse(one)).toBe(true);
      expect(isTeamResponse(two)).toBe(true);
    });

    it.each([
      null,
      [],
      'team',
      { ...buildTeam(), id: '' },
      { ...buildTeam(), slug: undefined },
      { ...buildTeam(), active: 1 },
      { ...buildTeam(), colors: null },
      { ...buildTeam(), colors: {} },
      { ...buildTeam(), colors: { primary: 5 } },
      { ...buildTeam(), colors: { primary: '#aa0000', secondary: null } },
    ])('rejects %j', (value) => {
      const accepted = isTeamResponse(value);

      expect(accepted).toBe(false);
    });
  });

  describe('fetchTeamPage', () => {
    it('reads one page of the league, every team with the "all" filter', async () => {
      const client = fakeClient(() => page([buildTeam()]));
      const signal = new AbortController().signal;

      const result = await fetchTeamPage(client, FAKE_ORGANIZATION_ID, { page: 2, limit: 20, filter: 'all' }, signal);

      expect(result.items).toEqual([buildTeam()]);
      expect(client.get).toHaveBeenCalledWith(LIST_PATH, { query: { page: 2, limit: 20, active: undefined }, signal });
    });

    it.each([
      ['active', true],
      ['inactive', false],
    ] as const)('sends the %s filter as active=%s', async (filter, active) => {
      const client = fakeClient(() => page([]));

      await fetchTeamPage(client, FAKE_ORGANIZATION_ID, { page: 1, limit: 20, filter });

      expect(client.get).toHaveBeenCalledWith(
        LIST_PATH,
        expect.objectContaining({ query: { page: 1, limit: 20, active } }),
      );
    });

    it('encodes the league id taken from the address', async () => {
      const client = fakeClient(() => page([]));

      await fetchTeamPage(client, 'a/b', { page: 1, limit: 20, filter: 'all' });

      expect(client.get).toHaveBeenCalledWith('/organizations/a%2Fb/teams', expect.anything());
    });

    it.each([{ items: 'none' }, page([{ id: 'x' }]), undefined])(
      'rejects the malformed body %j as UNEXPECTED_RESPONSE',
      async (body) => {
        const client = fakeClient(() => body);

        const result = fetchTeamPage(client, FAKE_ORGANIZATION_ID, { page: 1, limit: 20, filter: 'all' });

        await expect(result).rejects.toMatchObject({ code: 'UNEXPECTED_RESPONSE' });
      },
    );
  });

  describe('createTeam', () => {
    it('posts the body and returns the created team', async () => {
      const created = buildTeam(BODY);
      const client = fakeClient(() => created);

      const result = await createTeam(client, FAKE_ORGANIZATION_ID, BODY);

      expect(result).toEqual(created);
      expect(client.post).toHaveBeenCalledWith(LIST_PATH, { body: BODY });
    });

    it('rejects a malformed body as UNEXPECTED_RESPONSE', async () => {
      const client = fakeClient(() => ({ name: 'Fake Tigers' }));

      const result = createTeam(client, FAKE_ORGANIZATION_ID, BODY);

      await expect(result).rejects.toMatchObject({ code: 'UNEXPECTED_RESPONSE' });
    });

    it('passes TEAM_SLUG_TAKEN through', async () => {
      const client = fakeClient(() => undefined);
      client.post.mockRejectedValue(new ApiError({ status: 409, code: 'TEAM_SLUG_TAKEN' }));

      const result = createTeam(client, FAKE_ORGANIZATION_ID, BODY);

      await expect(result).rejects.toMatchObject({ status: 409, code: 'TEAM_SLUG_TAKEN' });
    });
  });

  describe('updateTeam', () => {
    it('patches the team and returns it', async () => {
      const updated = buildTeam({ active: false });
      const client = fakeClient(() => updated);

      const result = await updateTeam(client, FAKE_ORGANIZATION_ID, FAKE_TEAM_ID, { active: false });

      expect(result).toEqual(updated);
      expect(client.patch).toHaveBeenCalledWith(`${LIST_PATH}/${FAKE_TEAM_ID}`, { body: { active: false } });
    });

    it('rejects a malformed body as UNEXPECTED_RESPONSE', async () => {
      const client = fakeClient(() => 'ok');

      const result = updateTeam(client, FAKE_ORGANIZATION_ID, FAKE_TEAM_ID, { active: true });

      await expect(result).rejects.toMatchObject({ code: 'UNEXPECTED_RESPONSE' });
    });
  });
});
