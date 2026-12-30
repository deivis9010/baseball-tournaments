import { describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../../../src/core/http/api-error';
import type { HttpClient, RequestOptions } from '../../../../src/core/http/http-client';
import { fetchScorers, isScorerResponse } from '../../../../src/features/scorers/services/scorers-api';
import { FAKE_ORGANIZATION_ID } from '../../../builders/me-response';

const SCORER = { userId: '665f1c2a9b1e8a00cccc0001', displayName: 'Fake Scorer Uno', email: 'scorer.uno@example.test' };

/** A client whose `get` answers with `answer`. */
function fakeClient(answer: unknown) {
  const call = (_path: string, _options?: RequestOptions) => Promise.resolve(answer);
  return {
    get: vi.fn(call),
    post: vi.fn(call),
    put: vi.fn(call),
    patch: vi.fn(call),
    delete: vi.fn(call),
  } satisfies HttpClient;
}

describe('scorers api', () => {
  it('accepts a scorer with or without a display name', () => {
    expect(isScorerResponse(SCORER)).toBe(true);
    expect(isScorerResponse({ userId: SCORER.userId, email: SCORER.email })).toBe(true);
  });

  it('rejects a scorer without an id or an email', () => {
    expect(isScorerResponse({ ...SCORER, userId: '' })).toBe(false);
    expect(isScorerResponse({ userId: SCORER.userId, displayName: 'Fake Scorer Uno' })).toBe(false);
    expect(isScorerResponse([SCORER])).toBe(false);
  });

  it('reads the scorers of the league', async () => {
    const client = fakeClient([SCORER]);

    const scorers = await fetchScorers(client, FAKE_ORGANIZATION_ID);

    expect(scorers).toEqual([SCORER]);
    expect(client.get).toHaveBeenCalledWith(`/organizations/${FAKE_ORGANIZATION_ID}/scorers`, { signal: undefined });
  });

  it('rejects an answer that is not a list of scorers', async () => {
    const client = fakeClient({ items: [SCORER] });

    await expect(fetchScorers(client, FAKE_ORGANIZATION_ID)).rejects.toBeInstanceOf(ApiError);
  });
});
