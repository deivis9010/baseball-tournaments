import { describe, expect, it, vi } from 'vitest';

import type { BodyRequestOptions, HttpClient, RequestOptions } from '../../../../src/core/http/http-client';
import {
  createPlayer,
  fetchPlayer,
  fetchPlayerPage,
  isPlayerResponse,
  updatePlayer,
} from '../../../../src/features/players/services/players-api';
import { FAKE_ORGANIZATION_ID } from '../../../builders/me-response';
import { buildPlayer, FAKE_PLAYER_ID } from '../../../builders/player-response';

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

const LIST_PATH = `/organizations/${FAKE_ORGANIZATION_ID}/players`;
const ONE_PATH = `${LIST_PATH}/${FAKE_PLAYER_ID}`;
const PAGE = { items: [buildPlayer()], total: 1, page: 1, limit: 20 };

describe('players api', () => {
  it('accepts a player with or without sides', () => {
    expect(isPlayerResponse(buildPlayer())).toBe(true);
    expect(isPlayerResponse(buildPlayer({ bats: 'switch', throws: 'left' }))).toBe(true);
  });

  it.each([
    null,
    [],
    { ...buildPlayer(), id: '' },
    { ...buildPlayer(), lastName: undefined },
    { ...buildPlayer(), revision: '1' },
    { ...buildPlayer(), bats: 'both' },
    { ...buildPlayer(), throws: null },
  ])('rejects %j as a player', (value) => {
    expect(isPlayerResponse(value)).toBe(false);
  });

  it('reads a page, sending the search only when there is one', async () => {
    const client = fakeClient(PAGE);
    const signal = new AbortController().signal;

    const all = await fetchPlayerPage(client, FAKE_ORGANIZATION_ID, { page: 1, limit: 20, search: '' }, signal);
    await fetchPlayerPage(client, FAKE_ORGANIZATION_ID, { page: 2, limit: 20, search: 'prueba' }, signal);

    expect(all).toEqual(PAGE);
    expect(client.get).toHaveBeenNthCalledWith(1, LIST_PATH, { query: { page: 1, limit: 20, q: undefined }, signal });
    expect(client.get).toHaveBeenNthCalledWith(2, LIST_PATH, { query: { page: 2, limit: 20, q: 'prueba' }, signal });
  });

  it('reads, creates and updates one player, with its id encoded', async () => {
    const client = fakeClient(buildPlayer());
    const body = { firstName: 'Jugador', lastName: 'Prueba Uno' };

    expect(await fetchPlayer(client, FAKE_ORGANIZATION_ID, 'a/b')).toEqual(buildPlayer());
    await createPlayer(client, FAKE_ORGANIZATION_ID, body);
    await updatePlayer(client, FAKE_ORGANIZATION_ID, FAKE_PLAYER_ID, { revision: 1, bats: '' });

    expect(client.get).toHaveBeenCalledWith(`${LIST_PATH}/a%2Fb`, { signal: undefined });
    expect(client.post).toHaveBeenCalledWith(LIST_PATH, { body });
    expect(client.patch).toHaveBeenCalledWith(ONE_PATH, { body: { revision: 1, bats: '' } });
  });

  it('rejects malformed bodies as UNEXPECTED_RESPONSE', async () => {
    const client = fakeClient({ items: [{ id: 'x' }], total: 1, page: 1, limit: 20 });
    const unexpected = { code: 'UNEXPECTED_RESPONSE' };

    await expect(
      fetchPlayerPage(client, FAKE_ORGANIZATION_ID, { page: 1, limit: 20, search: '' }),
    ).rejects.toMatchObject(unexpected);
    await expect(fetchPlayer(client, FAKE_ORGANIZATION_ID, FAKE_PLAYER_ID)).rejects.toMatchObject(unexpected);
  });
});
