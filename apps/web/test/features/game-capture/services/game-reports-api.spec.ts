import { describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../../../src/core/http/api-error';
import type { HttpClient, RequestOptions } from '../../../../src/core/http/http-client';
import {
  fetchCaptureGame,
  fetchGameReport,
  fetchGameReportRoster,
  isGameReportResponse,
  isGameReportRosterResponse,
  isSubmitGameReportResponse,
  saveGameReportDraft,
  submitGameReport,
} from '../../../../src/features/game-capture/services/game-reports-api';
import { buildGameReport, buildGameReportRoster, buildRosterPlayer } from '../../../builders/game-report-response';
import { buildGame, FAKE_GAME_ID } from '../../../builders/game-response';
import { FAKE_ORGANIZATION_ID } from '../../../builders/me-response';
import { FAKE_TOURNAMENT_ID } from '../../../builders/tournament-response';

const GAME_PATH = `/organizations/${FAKE_ORGANIZATION_ID}/tournaments/${FAKE_TOURNAMENT_ID}/games/${FAKE_GAME_ID}`;

/** A client whose calls answer with `answer(path, options)`, or reject with what it throws. */
function fakeClient(answer: (path: string, options?: RequestOptions) => unknown) {
  const call = (path: string, options?: RequestOptions) => Promise.resolve().then(() => answer(path, options));
  return {
    get: vi.fn(call),
    post: vi.fn(call),
    put: vi.fn(call),
    patch: vi.fn(call),
    delete: vi.fn(call),
  } satisfies HttpClient;
}

describe('game reports api', () => {
  describe('isGameReportResponse', () => {
    it('accepts a draft without a version and a submitted version', () => {
      expect(isGameReportResponse(buildGameReport())).toBe(true);
      expect(isGameReportResponse(buildGameReport({ status: 'submitted', version: 2, reviewComment: 'Fake' }))).toBe(
        true,
      );
    });

    it('accepts a tie decided by a coin toss and a participant hidden as null', () => {
      const [first, second] = buildGameReport().participants;
      if (first === undefined || second === undefined) throw new Error('expected two participants');
      const report = buildGameReport({
        result: {
          homeRuns: 2,
          awayRuns: 2,
          inningsPlayed: 9,
          type: 'regular',
          tiebreak: { method: 'coinToss', winnerEntryId: first.teamEntryId },
        },
        participants: [first, { ...second, player: null }],
      });

      expect(isGameReportResponse(report)).toBe(true);
    });

    it.each([
      ['an unknown status', { status: 'lost' }],
      ['a version that is not an integer', { version: 1.5 }],
      ['runs that are not integers', { result: { homeRuns: 1.5, awayRuns: 0, inningsPlayed: 7, type: 'regular' } }],
      ['an unknown result type', { result: { homeRuns: 1, awayRuns: 0, inningsPlayed: 7, type: 'tie' } }],
      [
        'a tiebreak that is not a coin toss',
        { result: { homeRuns: 1, awayRuns: 1, inningsPlayed: 7, type: 'regular', tiebreak: { method: 'dice' } } },
      ],
      ['participants that are not a list', { participants: {} }],
      ['a participant without a number', { participants: [{ teamEntryId: 'a', rosterEntryId: 'b', player: null }] }],
      ['a revision that is not a number', { revision: '1' }],
    ])('rejects %s', (_case, overrides) => {
      expect(isGameReportResponse({ ...buildGameReport(), ...overrides })).toBe(false);
    });

    it('rejects a value that is not an object', () => {
      expect(isGameReportResponse(null)).toBe(false);
    });
  });

  describe('isGameReportRosterResponse', () => {
    it('accepts both sides, with a hidden player', () => {
      const roster = buildGameReportRoster();

      expect(isGameReportRosterResponse(roster)).toBe(true);
      expect(
        isGameReportRosterResponse({
          ...roster,
          home: { ...roster.home, players: [buildRosterPlayer('665f1c2a9b1e8a00aaaa0003', 3, { player: null })] },
        }),
      ).toBe(true);
    });

    it.each([
      ['a missing side', { away: undefined }],
      [
        'a player with an unknown status',
        { home: { entryId: 'e', players: [{ rosterEntryId: 'r', number: 1, status: 'x', player: null }] } },
      ],
      ['a side without players', { home: { entryId: 'e' } }],
    ])('rejects %s', (_case, overrides) => {
      expect(isGameReportRosterResponse({ ...buildGameReportRoster(), ...overrides })).toBe(false);
    });
  });

  describe('requests', () => {
    it('reads the game, the roster and the report under the game path', async () => {
      const client = fakeClient((path) =>
        path.endsWith('/roster') ? buildGameReportRoster() : path.endsWith('/report') ? buildGameReport() : buildGame(),
      );

      const game = await fetchCaptureGame(client, FAKE_ORGANIZATION_ID, FAKE_TOURNAMENT_ID, FAKE_GAME_ID);
      const roster = await fetchGameReportRoster(client, FAKE_ORGANIZATION_ID, FAKE_TOURNAMENT_ID, FAKE_GAME_ID);
      const report = await fetchGameReport(client, FAKE_ORGANIZATION_ID, FAKE_TOURNAMENT_ID, FAKE_GAME_ID);

      expect(client.get.mock.calls.map(([path]) => path)).toEqual([
        GAME_PATH,
        `${GAME_PATH}/report/roster`,
        `${GAME_PATH}/report`,
      ]);
      expect(game.id).toBe(FAKE_GAME_ID);
      expect(roster).toEqual(buildGameReportRoster());
      expect(report).toEqual(buildGameReport());
    });

    it('answers null when the game has no report yet', async () => {
      const client = fakeClient(() => {
        throw new ApiError({ status: 404, code: 'GAME_REPORT_NOT_FOUND' });
      });

      await expect(fetchGameReport(client, FAKE_ORGANIZATION_ID, FAKE_TOURNAMENT_ID, FAKE_GAME_ID)).resolves.toBeNull();
    });

    it('rejects with any other error of the report', async () => {
      const client = fakeClient(() => {
        throw new ApiError({ status: 403, code: 'FORBIDDEN' });
      });

      await expect(
        fetchGameReport(client, FAKE_ORGANIZATION_ID, FAKE_TOURNAMENT_ID, FAKE_GAME_ID),
      ).rejects.toMatchObject({
        code: 'FORBIDDEN',
      });
    });

    it.each([
      [
        'the game',
        () =>
          fetchCaptureGame(
            fakeClient(() => ({})),
            FAKE_ORGANIZATION_ID,
            FAKE_TOURNAMENT_ID,
            FAKE_GAME_ID,
          ),
      ],
      [
        'the roster',
        () =>
          fetchGameReportRoster(
            fakeClient(() => ({})),
            FAKE_ORGANIZATION_ID,
            FAKE_TOURNAMENT_ID,
            FAKE_GAME_ID,
          ),
      ],
      [
        'the report',
        () =>
          fetchGameReport(
            fakeClient(() => ({})),
            FAKE_ORGANIZATION_ID,
            FAKE_TOURNAMENT_ID,
            FAKE_GAME_ID,
          ),
      ],
    ])('rejects an unexpected answer for %s with UNEXPECTED_RESPONSE', async (_case, call) => {
      await expect(call()).rejects.toMatchObject({ code: 'UNEXPECTED_RESPONSE' });
    });

    it('saves the draft with PUT and answers the saved one', async () => {
      const client = fakeClient(() => buildGameReport({ revision: 2 }));
      const body = {
        revision: 1,
        result: { homeRuns: 1, awayRuns: 0, inningsPlayed: 7, type: 'regular' },
        participants: [],
      } as const;

      const saved = await saveGameReportDraft(client, FAKE_ORGANIZATION_ID, FAKE_TOURNAMENT_ID, FAKE_GAME_ID, body);

      expect(client.put).toHaveBeenCalledWith(`${GAME_PATH}/report`, { body });
      expect(saved.revision).toBe(2);
    });

    it('rejects an unexpected answer to a save', async () => {
      const client = fakeClient(() => ({ id: 'x' }));

      await expect(
        saveGameReportDraft(client, FAKE_ORGANIZATION_ID, FAKE_TOURNAMENT_ID, FAKE_GAME_ID, {
          result: { homeRuns: 1, awayRuns: 0, inningsPlayed: 7, type: 'regular' },
          participants: [],
        }),
      ).rejects.toMatchObject({ code: 'UNEXPECTED_RESPONSE' });
    });

    it('submits the draft with POST and answers the version and the game', async () => {
      const report = buildGameReport({ status: 'submitted', version: 1, submittedAt: '2027-03-10T18:00:00.000Z' });
      const client = fakeClient(() => ({ report, game: { status: 'submitted', revision: 3 } }));
      const body = { gameRevision: 2, reportRevision: 4 };

      const submitted = await submitGameReport(client, FAKE_ORGANIZATION_ID, FAKE_TOURNAMENT_ID, FAKE_GAME_ID, body);

      expect(client.post).toHaveBeenCalledWith(`${GAME_PATH}/report/submission`, { body });
      expect(submitted).toEqual({ report, game: { status: 'submitted', revision: 3 } });
    });

    it('rejects an unexpected answer to a submission', async () => {
      const client = fakeClient(() => ({ report: buildGameReport() }));

      await expect(
        submitGameReport(client, FAKE_ORGANIZATION_ID, FAKE_TOURNAMENT_ID, FAKE_GAME_ID, {
          gameRevision: 1,
          reportRevision: 1,
        }),
      ).rejects.toMatchObject({ code: 'UNEXPECTED_RESPONSE' });
    });
  });

  describe('isSubmitGameReportResponse', () => {
    it.each([
      ['a game status that does not exist', { report: buildGameReport(), game: { status: 'done', revision: 2 } }],
      ['a revision as text', { report: buildGameReport(), game: { status: 'submitted', revision: '2' } }],
      [
        'a submittedAt that is not text',
        { report: { ...buildGameReport(), submittedAt: 5 }, game: { status: 'submitted', revision: 2 } },
      ],
      ['no game', { report: buildGameReport() }],
    ])('refuses %s', (_case, value) => {
      expect(isSubmitGameReportResponse(value)).toBe(false);
    });
  });
});
