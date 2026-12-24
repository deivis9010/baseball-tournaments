import type {
  PlayerIdentityResponse,
  PlayerResponse,
  SetPlayerIdentityRequest,
} from '@baseball-tournaments/contracts/baseball';
import { act, screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as RostersApi from '../../../../src/features/rosters/services/rosters-api';

import { renderAppRoute } from '../../../app/render-app-route';
import { buildIdentity, buildSyntheticCurp } from '../../../builders/curp';
import { buildMe, buildMembership, FAKE_ORGANIZATION_ID } from '../../../builders/me-response';
import { buildPlayer, FAKE_PLAYER_ID } from '../../../builders/player-response';
import { createFakeSession } from '../../../helpers/fake-session';

type FetchIdentity = (
  client: unknown,
  leagueId: string,
  playerId: string,
  signal?: AbortSignal,
) => Promise<PlayerIdentityResponse>;
type SaveIdentity = (
  client: unknown,
  leagueId: string,
  playerId: string,
  body: SetPlayerIdentityRequest,
) => Promise<PlayerIdentityResponse>;

const playersApi = vi.hoisted(() => ({
  fetchPlayerPage: vi.fn(),
  fetchPlayer: vi.fn<(client: unknown, leagueId: string, playerId: string) => Promise<PlayerResponse>>(),
  createPlayer: vi.fn(),
  updatePlayer: vi.fn(),
}));
const identityApi = vi.hoisted(() => ({
  fetchPlayerIdentity: vi.fn<FetchIdentity>(),
  savePlayerIdentity: vi.fn<SaveIdentity>(),
  revealPlayerIdentity: vi.fn(),
  searchPlayerByCurp: vi.fn(),
}));

vi.mock('../../../../src/features/players/services/players-api', () => playersApi);
// The player's roster history has its own specs; here it answers an empty history.
vi.mock('../../../../src/features/rosters/services/rosters-api', async (importOriginal) => ({
  ...(await importOriginal<typeof RostersApi>()),
  fetchPlayerRosterHistory: () => Promise.resolve([]),
}));
vi.mock('../../../../src/features/players/services/player-identity-api', () => identityApi);

const OTHER_PLAYER_ID = '665f1c2a9b1e8a00eeee0002';
const pathOf = (playerId: string) => `/admin/leagues/${FAKE_ORGANIZATION_ID}/players/${playerId}`;
const CURP = buildSyntheticCurp();
const ACCEPT = 'El jugador leyó y acepta este aviso de privacidad.';

function render() {
  const me = buildMe({ memberships: [buildMembership({ role: 'board' })] });
  return renderAppRoute(pathOf(FAKE_PLAYER_ID), 'es', createFakeSession({ me }).controller);
}

/** A promise the test settles by hand, to answer after the page has moved on. */
function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

beforeEach(() => {
  playersApi.fetchPlayer.mockImplementation((_client, _leagueId, playerId) =>
    Promise.resolve(buildPlayer({ id: playerId, lastName: playerId === FAKE_PLAYER_ID ? 'Prueba Uno' : 'Prueba Dos' })),
  );
  identityApi.fetchPlayerIdentity.mockResolvedValue({ hasCurp: false });
  identityApi.savePlayerIdentity.mockResolvedValue(buildIdentity());
});

afterEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  document.title = '';
});

describe('player identity card across players', () => {
  it('keeps no typed CURP when another player is opened', async () => {
    const user = userEvent.setup();
    const { router } = render();
    await user.click(await screen.findByRole('button', { name: 'Agregar CURP' }));
    await user.type(screen.getByLabelText('CURP'), CURP);
    await user.click(screen.getByRole('checkbox', { name: ACCEPT }));

    await act(() => router.navigate(pathOf(OTHER_PLAYER_ID)));
    await user.click(await screen.findByRole('button', { name: 'Agregar CURP' }));

    expect(screen.getByLabelText('CURP')).toHaveValue('');
    expect(screen.getByRole('checkbox', { name: ACCEPT })).not.toBeChecked();
    expect(identityApi.fetchPlayerIdentity).toHaveBeenLastCalledWith(
      expect.anything(),
      FAKE_ORGANIZATION_ID,
      OTHER_PLAYER_ID,
      expect.any(AbortSignal),
    );
  });

  it('does not show the CURP of the previous player when its answer arrives late', async () => {
    const late = deferred<PlayerIdentityResponse>();
    identityApi.fetchPlayerIdentity.mockImplementation((_client, _leagueId, playerId) =>
      playerId === FAKE_PLAYER_ID ? late.promise : Promise.resolve({ hasCurp: false }),
    );
    const { router } = render();
    await screen.findByRole('heading', { level: 2, name: 'Identidad' });

    await act(() => router.navigate(pathOf(OTHER_PLAYER_ID)));
    const card = await screen.findByRole('region', { name: 'Identidad' });
    await within(card).findByText('Este jugador aún no tiene CURP registrada.');
    await act(async () => {
      late.resolve(buildIdentity());
      await late.promise;
    });

    expect(within(card).queryByText(/XX09/)).not.toBeInTheDocument();
    expect(within(card).getByText('Este jugador aún no tiene CURP registrada.')).toBeInTheDocument();
  });

  it('does not show on another player the result of a save that finished after leaving', async () => {
    const user = userEvent.setup();
    const late = deferred<PlayerIdentityResponse>();
    identityApi.savePlayerIdentity.mockReturnValueOnce(late.promise);
    const { router } = render();
    await user.click(await screen.findByRole('button', { name: 'Agregar CURP' }));
    await user.type(screen.getByLabelText('CURP'), CURP);
    await user.click(screen.getByRole('checkbox', { name: ACCEPT }));
    await user.click(screen.getByRole('button', { name: 'Guardar CURP' }));

    await act(() => router.navigate(pathOf(OTHER_PLAYER_ID)));
    const card = await screen.findByRole('region', { name: 'Identidad' });
    await within(card).findByText('Este jugador aún no tiene CURP registrada.');
    await act(async () => {
      late.resolve(buildIdentity());
      await late.promise;
    });

    expect(screen.queryByText('Se guardó la CURP.')).not.toBeInTheDocument();
    expect(within(card).queryByText(/XX09/)).not.toBeInTheDocument();
  });
});
