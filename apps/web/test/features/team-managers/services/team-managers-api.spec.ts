import { MAX_PAGE_LIMIT } from '@baseball-tournaments/contracts/core';
import { describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../../../src/core/http/api-error';
import type { BodyRequestOptions, HttpClient, RequestOptions } from '../../../../src/core/http/http-client';
import { fetchAllMyTeams, isMyTeamResponse } from '../../../../src/features/leagues/services/my-teams-api';
import {
  assignTeamManager,
  fetchAllTeamManagers,
  findTeamManagerCandidate,
  isTeamManagerCandidateResponse,
  isTeamManagerResponse,
  removeTeamManager,
} from '../../../../src/features/team-managers/services/team-managers-api';
import { FAKE_ORGANIZATION_ID } from '../../../builders/me-response';
import { buildMyTeam, buildTeamManager } from '../../../builders/team-manager-response';
import { FAKE_TEAM_ID } from '../../../builders/team-response';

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

const MANAGERS_PATH = `/organizations/${FAKE_ORGANIZATION_ID}/teams/${FAKE_TEAM_ID}/managers`;

function page(items: unknown[]) {
  return { items, total: items.length, page: 1, limit: MAX_PAGE_LIMIT };
}

async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => {
      throw new Error('expected a rejection');
    },
    (error: unknown) => error,
  );
}

describe('team managers api', () => {
  it('checks an email with a POST that carries it in the body, and returns the active account', async () => {
    const client = fakeClient({ userId: 'fake-user-id', email: 'manager@example.test' });

    const found = await findTeamManagerCandidate(client, FAKE_ORGANIZATION_ID, FAKE_TEAM_ID, 'manager@example.test');

    expect(found).toStrictEqual({ userId: 'fake-user-id', email: 'manager@example.test' });
    expect(client.post).toHaveBeenCalledWith(`${MANAGERS_PATH}/candidate`, {
      body: { email: 'manager@example.test' },
    });
  });

  it('rejects an answer that is not a candidate as an unexpected response', async () => {
    const client = fakeClient({ userId: '', email: 'manager@example.test' });

    const error = await rejectionOf(findTeamManagerCandidate(client, FAKE_ORGANIZATION_ID, FAKE_TEAM_ID, 'x@y.z'));

    expect(error).toBeInstanceOf(ApiError);
    expect(isTeamManagerCandidateResponse({ userId: 'a', email: 'b', displayName: 3 })).toBe(false);
  });

  it('accepts a manager with or without a display name and rejects malformed ones', () => {
    const { displayName: _name, ...withoutName } = buildTeamManager();

    expect(isTeamManagerResponse(buildTeamManager())).toBe(true);
    expect(isTeamManagerResponse(withoutName)).toBe(true);
    for (const value of [
      null,
      [],
      { ...buildTeamManager(), id: '' },
      { ...buildTeamManager(), accountActive: 'yes' },
    ]) {
      expect(isTeamManagerResponse(value)).toBe(false);
    }
  });

  it('reads every manager of a team, with the ids encoded in the path', async () => {
    const client = fakeClient(page([buildTeamManager()]));

    const managers = await fetchAllTeamManagers(client, FAKE_ORGANIZATION_ID, FAKE_TEAM_ID);

    expect(managers).toEqual([buildTeamManager()]);
    expect(client.get).toHaveBeenCalledWith(
      MANAGERS_PATH,
      expect.objectContaining({ query: { page: 1, limit: MAX_PAGE_LIMIT } }),
    );
  });

  it('assigns with the email in the body and removes by membership id', async () => {
    const client = fakeClient(buildTeamManager());

    const created = await assignTeamManager(client, FAKE_ORGANIZATION_ID, FAKE_TEAM_ID, {
      email: 'manager1@example.test',
    });
    await removeTeamManager(client, FAKE_ORGANIZATION_ID, FAKE_TEAM_ID, 'fake/id');

    expect(created).toEqual(buildTeamManager());
    expect(client.post).toHaveBeenCalledWith(MANAGERS_PATH, { body: { email: 'manager1@example.test' } });
    expect(client.delete).toHaveBeenCalledWith(`${MANAGERS_PATH}/fake%2Fid`);
  });

  it('rejects malformed answers with UNEXPECTED_RESPONSE', async () => {
    const client = fakeClient({ id: 1 });

    const list = await rejectionOf(fetchAllTeamManagers(client, FAKE_ORGANIZATION_ID, FAKE_TEAM_ID));
    const created = await rejectionOf(assignTeamManager(client, FAKE_ORGANIZATION_ID, FAKE_TEAM_ID, { email: 'x' }));

    for (const error of [list, created]) {
      expect(error).toBeInstanceOf(ApiError);
      expect(error).toMatchObject({ code: 'UNEXPECTED_RESPONSE' });
    }
  });
});

describe('my teams api', () => {
  it('accepts a managed team and rejects malformed ones', () => {
    expect(isMyTeamResponse(buildMyTeam())).toBe(true);
    expect(isMyTeamResponse(buildMyTeam({ tournaments: [] }))).toBe(true);
    for (const value of [
      null,
      { ...buildMyTeam(), id: '' },
      { ...buildMyTeam(), colors: { primary: 1 } },
      { ...buildMyTeam(), tournaments: [{ tournamentId: 'x' }] },
      { ...buildMyTeam(), tournaments: [{ ...buildMyTeam().tournaments[0], status: 'paused' }] },
      { ...buildMyTeam(), tournaments: null },
    ]) {
      expect(isMyTeamResponse(value)).toBe(false);
    }
  });

  it('reads every managed team of the league', async () => {
    const client = fakeClient(page([buildMyTeam()]));

    const teams = await fetchAllMyTeams(client, FAKE_ORGANIZATION_ID);

    expect(teams).toEqual([buildMyTeam()]);
    expect(client.get).toHaveBeenCalledWith(`/organizations/${FAKE_ORGANIZATION_ID}/my-teams`, expect.anything());
  });

  it('rejects a malformed answer with UNEXPECTED_RESPONSE', async () => {
    const error = await rejectionOf(fetchAllMyTeams(fakeClient({ items: [{}] }), FAKE_ORGANIZATION_ID));

    expect(error).toMatchObject({ code: 'UNEXPECTED_RESPONSE' });
  });
});
