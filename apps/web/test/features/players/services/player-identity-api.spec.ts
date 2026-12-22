import { CURP_NOTICE_VERSION } from '@baseball-tournaments/contracts/baseball';
import { describe, expect, it, vi } from 'vitest';

import type { BodyRequestOptions, HttpClient, RequestOptions } from '../../../../src/core/http/http-client';
import {
  fetchPlayerIdentity,
  isPlayerIdentityResponse,
  savePlayerIdentity,
} from '../../../../src/features/players/services/player-identity-api';
import { buildIdentity, buildSyntheticCurp } from '../../../builders/curp';
import { FAKE_ORGANIZATION_ID } from '../../../builders/me-response';

/** A client whose every method answers with `body`. */
function fakeClient(body: unknown) {
  const call = (_path: string, _options?: BodyRequestOptions | RequestOptions) => Promise.resolve(body);
  return {
    get: vi.fn(call),
    post: vi.fn(call),
    put: vi.fn(call),
    patch: vi.fn(call),
    delete: vi.fn(call),
  } satisfies HttpClient;
}

const PATH = `/organizations/${FAKE_ORGANIZATION_ID}/players/a%2Fb/identity`;

describe('player identity api', () => {
  it('accepts an identity with or without a CURP', () => {
    expect(isPlayerIdentityResponse({ hasCurp: false })).toBe(true);
    expect(isPlayerIdentityResponse(buildIdentity())).toBe(true);
  });

  it.each([
    null,
    {},
    { hasCurp: 'true' },
    { hasCurp: true },
    buildIdentity({ curpMasked: undefined }),
    buildIdentity({ noticeVersion: undefined }),
    buildIdentity({ noticeAcceptedAt: undefined }),
  ])('rejects %j', (value) => {
    expect(isPlayerIdentityResponse(value)).toBe(false);
  });

  it('reads and saves under the player, with the CURP only in the body', async () => {
    const client = fakeClient(buildIdentity());
    const signal = new AbortController().signal;
    const body = { curp: buildSyntheticCurp(), noticeVersion: CURP_NOTICE_VERSION, noticeAccepted: true } as const;

    expect(await fetchPlayerIdentity(client, FAKE_ORGANIZATION_ID, 'a/b', signal)).toEqual(buildIdentity());
    expect(await savePlayerIdentity(client, FAKE_ORGANIZATION_ID, 'a/b', body)).toEqual(buildIdentity());

    expect(client.get).toHaveBeenCalledWith(PATH, { signal });
    expect(client.put).toHaveBeenCalledWith(PATH, { body });
  });

  it('rejects a malformed body as UNEXPECTED_RESPONSE', async () => {
    const client = fakeClient({ hasCurp: true });

    await expect(fetchPlayerIdentity(client, FAKE_ORGANIZATION_ID, 'a')).rejects.toMatchObject({
      code: 'UNEXPECTED_RESPONSE',
    });
  });
});
