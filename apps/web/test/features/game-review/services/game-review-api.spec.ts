import type { GameParticipantsResponse, GameReportReviewResponse } from '@baseball-tournaments/contracts/baseball';
import { describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../../../src/core/http/api-error';
import type { HttpClient, RequestOptions } from '../../../../src/core/http/http-client';
import {
  approveGameReport,
  correctGameReport,
  fetchGameParticipants,
  isGameParticipantsResponse,
  returnGameReport,
} from '../../../../src/features/game-review/services/game-review-api';
import { buildGameReport } from '../../../builders/game-report-response';
import { FAKE_GAME_ID } from '../../../builders/game-response';
import { FAKE_ORGANIZATION_ID } from '../../../builders/me-response';
import { FAKE_TOURNAMENT_ID } from '../../../builders/tournament-response';

const GAME_PATH = `/organizations/${FAKE_ORGANIZATION_ID}/tournaments/${FAKE_TOURNAMENT_ID}/games/${FAKE_GAME_ID}`;

/** A client whose calls answer with `answer(path, options)`. */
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

const REVIEWED: GameReportReviewResponse = {
  report: buildGameReport({ status: 'approved', version: 1, revision: 3 }),
  game: { status: 'published', revision: 5 },
};

const PARTICIPANTS: GameParticipantsResponse = {
  gameId: FAKE_GAME_ID,
  participants: buildGameReport().participants,
};

describe('game review api', () => {
  it('returns the version with the comment', async () => {
    const client = fakeClient(() => ({ ...REVIEWED, game: { status: 'returned', revision: 5 } }));
    const body = { gameRevision: 4, reportRevision: 2, comment: 'Fake comentario' };

    const answer = await returnGameReport(client, FAKE_ORGANIZATION_ID, FAKE_TOURNAMENT_ID, FAKE_GAME_ID, body);

    expect(answer.game.status).toBe('returned');
    expect(client.post).toHaveBeenCalledWith(`${GAME_PATH}/report/return`, { body });
  });

  it('approves the version', async () => {
    const client = fakeClient(() => REVIEWED);
    const body = { gameRevision: 4, reportRevision: 2 };

    await expect(
      approveGameReport(client, FAKE_ORGANIZATION_ID, FAKE_TOURNAMENT_ID, FAKE_GAME_ID, body),
    ).resolves.toEqual(REVIEWED);
    expect(client.post).toHaveBeenCalledWith(`${GAME_PATH}/report/approval`, { body });
  });

  it('corrects the published result with the whole report and the reason', async () => {
    const corrected = { ...REVIEWED, report: { ...REVIEWED.report, version: 2, correctionReason: 'Fake motivo' } };
    const client = fakeClient(() => corrected);
    const { result, participants } = buildGameReport();
    const body = { gameRevision: 5, result, participants, reason: 'Fake motivo' };

    await expect(
      correctGameReport(client, FAKE_ORGANIZATION_ID, FAKE_TOURNAMENT_ID, FAKE_GAME_ID, body),
    ).resolves.toEqual(corrected);
    expect(client.post).toHaveBeenCalledWith(`${GAME_PATH}/report/correction`, { body });
  });

  it('rejects a corrected version whose reason is not text', async () => {
    const client = fakeClient(() => ({ ...REVIEWED, report: { ...REVIEWED.report, correctionReason: 5 } }));
    const { result, participants } = buildGameReport();

    await expect(
      correctGameReport(client, 'l', 't', 'g', { gameRevision: 5, result, participants, reason: 'x' }),
    ).rejects.toMatchObject({ code: 'UNEXPECTED_RESPONSE' });
  });

  it('reads who played, passing the abort signal', async () => {
    const client = fakeClient(() => PARTICIPANTS);
    const signal = new AbortController().signal;

    await expect(
      fetchGameParticipants(client, FAKE_ORGANIZATION_ID, FAKE_TOURNAMENT_ID, FAKE_GAME_ID, signal),
    ).resolves.toEqual(PARTICIPANTS);
    expect(client.get).toHaveBeenCalledWith(`${GAME_PATH}/participants`, { signal });
  });

  it('encodes the ids of the address', async () => {
    const client = fakeClient(() => PARTICIPANTS);

    await fetchGameParticipants(client, 'a/b', 't?1', 'g#2');

    expect(client.get).toHaveBeenCalledWith('/organizations/a%2Fb/tournaments/t%3F1/games/g%232/participants', {
      signal: undefined,
    });
  });

  it.each([
    [
      'a return',
      () =>
        returnGameReport(
          fakeClient(() => ({})),
          'l',
          't',
          'g',
          { gameRevision: 1, reportRevision: 1, comment: 'x' },
        ),
    ],
    [
      'an approval',
      () =>
        approveGameReport(
          fakeClient(() => null),
          'l',
          't',
          'g',
          { gameRevision: 1, reportRevision: 1 },
        ),
    ],
    [
      'the participants',
      () =>
        fetchGameParticipants(
          fakeClient(() => ({ gameId: 'g' })),
          'l',
          't',
          'g',
        ),
    ],
  ])('rejects an unexpected answer to %s', async (_case, call) => {
    await expect(call()).rejects.toEqual(expect.any(ApiError));
    await expect(call()).rejects.toMatchObject({ code: 'UNEXPECTED_RESPONSE' });
  });

  it('accepts participants with a hidden player and rejects a malformed one', () => {
    const [first] = PARTICIPANTS.participants;
    if (first === undefined) throw new Error('expected a participant');

    expect(isGameParticipantsResponse({ ...PARTICIPANTS, participants: [{ ...first, player: null }] })).toBe(true);
    expect(isGameParticipantsResponse({ ...PARTICIPANTS, participants: [{ ...first, number: 'uno' }] })).toBe(false);
    expect(isGameParticipantsResponse([])).toBe(false);
  });
});
