import { describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../../../src/core/http/api-error';
import type { BodyRequestOptions, HttpClient, RequestOptions } from '../../../../src/core/http/http-client';
import {
  changeTournamentStatus,
  createTournament,
  deleteTournament,
  fetchTournament,
  fetchTournamentPage,
  updateTournament,
  updateTournamentSettings,
} from '../../../../src/features/tournaments/services/tournaments-api';
import { FAKE_ORGANIZATION_ID } from '../../../builders/me-response';
import { FAKE_SEASON_ID } from '../../../builders/season-response';
import { buildTournament, FAKE_TOURNAMENT_ID } from '../../../builders/tournament-response';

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

const LIST_PATH = `/organizations/${FAKE_ORGANIZATION_ID}/tournaments`;

const CREATE_BODY = {
  seasonId: FAKE_SEASON_ID,
  categoryId: '665f1c2a9b1e8a00aaaa0001',
  name: 'Fake Aluminum Cup',
  slug: 'fake-aluminum-cup',
  startsOn: '2027-03-01',
  endsOn: '2027-08-30',
};

function page(items: unknown[], total = items.length) {
  return { items, total, page: 1, limit: 20 };
}

describe('tournaments api', () => {
  describe('fetchTournamentPage', () => {
    it('reads one page of the tournaments of a season', async () => {
      const client = fakeClient(() => page([buildTournament()]));
      const signal = new AbortController().signal;

      const result = await fetchTournamentPage(
        client,
        FAKE_ORGANIZATION_ID,
        { page: 2, limit: 20, seasonId: FAKE_SEASON_ID },
        signal,
      );

      expect(result.items).toEqual([buildTournament()]);
      expect(client.get).toHaveBeenCalledWith(LIST_PATH, {
        query: { page: 2, limit: 20, seasonId: FAKE_SEASON_ID },
        signal,
      });
    });

    it('encodes the league id taken from the address', async () => {
      const client = fakeClient(() => page([]));

      await fetchTournamentPage(client, 'a/b', { page: 1, limit: 20, seasonId: FAKE_SEASON_ID });

      expect(client.get).toHaveBeenCalledWith('/organizations/a%2Fb/tournaments', expect.anything());
    });

    it.each([{ items: 'none' }, page([{ id: 'x' }]), page([{ ...buildTournament(), settings: {} }]), undefined])(
      'rejects the malformed body %j as UNEXPECTED_RESPONSE',
      async (body) => {
        const client = fakeClient(() => body);

        const result = fetchTournamentPage(client, FAKE_ORGANIZATION_ID, {
          page: 1,
          limit: 20,
          seasonId: FAKE_SEASON_ID,
        });

        await expect(result).rejects.toMatchObject({ code: 'UNEXPECTED_RESPONSE' });
      },
    );
  });

  describe('createTournament', () => {
    it('posts the body and returns the created tournament', async () => {
      const created = buildTournament();
      const client = fakeClient(() => created);

      const result = await createTournament(client, FAKE_ORGANIZATION_ID, CREATE_BODY);

      expect(result).toEqual(created);
      expect(client.post).toHaveBeenCalledWith(LIST_PATH, { body: CREATE_BODY });
    });

    it('rejects a malformed body as UNEXPECTED_RESPONSE', async () => {
      const client = fakeClient(() => ({ name: 'Fake Aluminum Cup' }));

      const result = createTournament(client, FAKE_ORGANIZATION_ID, CREATE_BODY);

      await expect(result).rejects.toMatchObject({ code: 'UNEXPECTED_RESPONSE' });
    });

    it.each(['SEASON_FINISHED', 'CATEGORY_INACTIVE', 'TOURNAMENT_END_TOO_LATE'])('passes %s through', async (code) => {
      const client = fakeClient(() => undefined);
      client.post.mockRejectedValue(new ApiError({ status: 409, code }));

      const result = createTournament(client, FAKE_ORGANIZATION_ID, CREATE_BODY);

      await expect(result).rejects.toMatchObject({ code });
    });
  });

  describe('updateTournament', () => {
    it('patches the tournament and returns it', async () => {
      const updated = buildTournament({ name: 'Fake Wood Cup' });
      const client = fakeClient(() => updated);

      const result = await updateTournament(client, FAKE_ORGANIZATION_ID, FAKE_TOURNAMENT_ID, {
        name: 'Fake Wood Cup',
      });

      expect(result).toEqual(updated);
      expect(client.patch).toHaveBeenCalledWith(`${LIST_PATH}/${FAKE_TOURNAMENT_ID}`, {
        body: { name: 'Fake Wood Cup' },
      });
    });

    it('rejects a malformed body as UNEXPECTED_RESPONSE', async () => {
      const client = fakeClient(() => 'ok');

      const result = updateTournament(client, FAKE_ORGANIZATION_ID, FAKE_TOURNAMENT_ID, { slug: 'fake-cup' });

      await expect(result).rejects.toMatchObject({ code: 'UNEXPECTED_RESPONSE' });
    });
  });

  describe('changeTournamentStatus', () => {
    it('patches the status endpoint and returns the tournament', async () => {
      const updated = buildTournament({ status: 'active' });
      const client = fakeClient(() => updated);

      const result = await changeTournamentStatus(client, FAKE_ORGANIZATION_ID, FAKE_TOURNAMENT_ID, 'active');

      expect(result).toEqual(updated);
      expect(client.patch).toHaveBeenCalledWith(`${LIST_PATH}/${FAKE_TOURNAMENT_ID}/status`, {
        body: { status: 'active' },
      });
    });

    it('rejects a malformed body as UNEXPECTED_RESPONSE', async () => {
      const client = fakeClient(() => ({ ...buildTournament(), status: 'paused' }));

      const result = changeTournamentStatus(client, FAKE_ORGANIZATION_ID, FAKE_TOURNAMENT_ID, 'active');

      await expect(result).rejects.toMatchObject({ code: 'UNEXPECTED_RESPONSE' });
    });
  });

  describe('deleteTournament', () => {
    it('deletes the tournament', async () => {
      const client = fakeClient(() => undefined);

      await deleteTournament(client, FAKE_ORGANIZATION_ID, FAKE_TOURNAMENT_ID);

      expect(client.delete).toHaveBeenCalledWith(`${LIST_PATH}/${FAKE_TOURNAMENT_ID}`);
    });

    it('passes TOURNAMENT_NOT_DRAFT through', async () => {
      const client = fakeClient(() => undefined);
      client.delete.mockRejectedValue(new ApiError({ status: 409, code: 'TOURNAMENT_NOT_DRAFT' }));

      const result = deleteTournament(client, FAKE_ORGANIZATION_ID, FAKE_TOURNAMENT_ID);

      await expect(result).rejects.toMatchObject({ code: 'TOURNAMENT_NOT_DRAFT' });
    });
  });
  describe('fetchTournament', () => {
    it('reads one tournament with its settings and history', async () => {
      const tournament = buildTournament({
        changeHistory: [
          {
            at: '2027-03-10T18:00:00.000Z',
            actorId: '665f1c2a9b1e8a00dddd0001',
            field: 'minAppearances',
            from: 5,
            to: 4,
            reason: 'Fake board meeting',
          },
        ],
      });
      const client = fakeClient(() => tournament);
      const signal = new AbortController().signal;

      const result = await fetchTournament(client, FAKE_ORGANIZATION_ID, FAKE_TOURNAMENT_ID, signal);

      expect(result).toEqual(tournament);
      expect(client.get).toHaveBeenCalledWith(`${LIST_PATH}/${FAKE_TOURNAMENT_ID}`, { signal });
    });

    it.each([
      { ...buildTournament(), changeHistory: [{ field: 'unknownSetting' }] },
      { ...buildTournament(), settings: { ...buildTournament().settings, gameTiebreak: { method: 'replay' } } },
      null,
    ])('rejects the malformed body %j as UNEXPECTED_RESPONSE', async (body) => {
      const client = fakeClient(() => body);

      const result = fetchTournament(client, FAKE_ORGANIZATION_ID, FAKE_TOURNAMENT_ID);

      await expect(result).rejects.toMatchObject({ code: 'UNEXPECTED_RESPONSE' });
    });
  });

  describe('updateTournamentSettings', () => {
    const BODY = { changes: { forfeitRuns: 7, innings: null }, reason: 'Fake board meeting' };

    it('patches the settings endpoint and returns the tournament', async () => {
      const updated = buildTournament({ settings: { ...buildTournament().settings, forfeitRuns: 7 } });
      const client = fakeClient(() => updated);

      const result = await updateTournamentSettings(client, FAKE_ORGANIZATION_ID, FAKE_TOURNAMENT_ID, BODY);

      expect(result).toEqual(updated);
      expect(client.patch).toHaveBeenCalledWith(`${LIST_PATH}/${FAKE_TOURNAMENT_ID}/settings`, { body: BODY });
    });

    it('rejects a malformed body as UNEXPECTED_RESPONSE', async () => {
      const client = fakeClient(() => ({ ...buildTournament(), changeHistory: 'none' }));

      const result = updateTournamentSettings(client, FAKE_ORGANIZATION_ID, FAKE_TOURNAMENT_ID, BODY);

      await expect(result).rejects.toMatchObject({ code: 'UNEXPECTED_RESPONSE' });
    });

    it('passes TOURNAMENT_CLOSED through', async () => {
      const client = fakeClient(() => undefined);
      client.patch.mockRejectedValue(new ApiError({ status: 409, code: 'TOURNAMENT_CLOSED' }));

      const result = updateTournamentSettings(client, FAKE_ORGANIZATION_ID, FAKE_TOURNAMENT_ID, BODY);

      await expect(result).rejects.toMatchObject({ code: 'TOURNAMENT_CLOSED' });
    });
  });
});
