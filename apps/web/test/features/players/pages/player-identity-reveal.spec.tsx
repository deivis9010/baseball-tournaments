import type {
  PlayerIdentityResponse,
  PlayerResponse,
  SetPlayerIdentityRequest,
} from '@baseball-tournaments/contracts/baseball';
import { act, fireEvent, screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as RostersApi from '../../../../src/features/rosters/services/rosters-api';

import { ApiError } from '../../../../src/core/http/api-error';
import { renderAppRoute } from '../../../app/render-app-route';
import { buildIdentity, buildSyntheticCurp } from '../../../builders/curp';
import { buildMe, buildMembership, FAKE_ORGANIZATION_ID } from '../../../builders/me-response';
import { buildPlayer, FAKE_PLAYER_ID } from '../../../builders/player-response';
import { createFakeSession } from '../../../helpers/fake-session';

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
  fetchPlayerIdentity: vi.fn<() => Promise<PlayerIdentityResponse>>(),
  savePlayerIdentity: vi.fn<SaveIdentity>(),
  revealPlayerIdentity: vi.fn<(client: unknown, leagueId: string, playerId: string) => Promise<string>>(),
  searchPlayerByCurp: vi.fn(),
}));

// The real route and page, with the API calls replaced: no network.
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

function render(role: 'board' | 'superAdmin' = 'board') {
  const me =
    role === 'superAdmin'
      ? buildMe({ platformRoles: ['superAdmin'] })
      : buildMe({ memberships: [buildMembership({ role })] });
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

/** Renders the player with a CURP, waits for the card, then moves to fake timers for the countdown. */
async function renderWithCurp() {
  const view = render();
  const card = await screen.findByRole('region', { name: 'Identidad' });
  const button = await within(card).findByRole('button', { name: 'Ver CURP' });
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  return { ...view, card, button };
}

/** Clicks and lets the reveal request settle. */
async function click(element: HTMLElement) {
  await act(async () => {
    element.click();
    await Promise.resolve();
  });
}

function setVisibility(state: DocumentVisibilityState) {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

beforeEach(() => {
  playersApi.fetchPlayer.mockImplementation((_client, _leagueId, playerId) =>
    Promise.resolve(buildPlayer({ id: playerId })),
  );
  identityApi.fetchPlayerIdentity.mockResolvedValue(buildIdentity());
  identityApi.savePlayerIdentity.mockResolvedValue(buildIdentity({ curpMasked: '••••••••••••••XX01' }));
  identityApi.revealPlayerIdentity.mockResolvedValue(CURP);
});

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
  // Back to the value of the document itself.
  Reflect.deleteProperty(document, 'visibilityState');
  window.localStorage.clear();
  document.title = '';
});

describe('show the full CURP', () => {
  it('shows it for 30 seconds with a countdown, then masks it again, keeping the focus on the button', async () => {
    const { card, button } = await renderWithCurp();
    button.focus();

    await click(button);

    expect(within(card).getByText(CURP)).toBeInTheDocument();
    expect(within(card).getByText('Se oculta en 30 s')).toBeInTheDocument();
    expect(within(card).getByText('Se muestra la CURP completa durante 30 segundos.')).toBeInTheDocument();
    expect(button).toHaveFocus();
    expect(button).toHaveAccessibleName('Ocultar');
    expect(identityApi.revealPlayerIdentity).toHaveBeenCalledWith(
      expect.anything(),
      FAKE_ORGANIZATION_ID,
      FAKE_PLAYER_ID,
    );

    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(within(card).getByText('Se oculta en 20 s')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(20_000);
    });
    expect(within(card).queryByText(CURP)).not.toBeInTheDocument();
    expect(within(card).getByText('••••••••••••••XX09')).toBeInTheDocument();
    expect(within(card).getByText('La CURP volvió a ocultarse.')).toBeInTheDocument();
    expect(button).toHaveFocus();
    expect(button).toHaveAccessibleName('Ver CURP');
  });

  it('announces the change in a polite status region', async () => {
    const { card, button } = await renderWithCurp();

    await click(button);

    const announcement = within(card).getByText('Se muestra la CURP completa durante 30 segundos.');
    expect(announcement.closest('[role="status"]')).not.toBeNull();
  });

  it('hides it at once with "Ocultar"', async () => {
    const { card, button } = await renderWithCurp();
    await click(button);

    await click(within(card).getByRole('button', { name: 'Ocultar' }));

    expect(within(card).queryByText(CURP)).not.toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'Ver CURP' })).toBeInTheDocument();
  });

  it('hides it when the tab becomes hidden', async () => {
    const { card, button } = await renderWithCurp();
    await click(button);

    setVisibility('hidden');

    expect(within(card).queryByText(CURP)).not.toBeInTheDocument();
  });

  it('drops an answer that arrives after the tab was hidden', async () => {
    const late = deferred<string>();
    identityApi.revealPlayerIdentity.mockReturnValueOnce(late.promise);
    const { card, button } = await renderWithCurp();
    await click(button);

    setVisibility('hidden');
    setVisibility('visible');
    await act(async () => {
      late.resolve(CURP);
      await late.promise;
    });

    expect(within(card).queryByText(CURP)).not.toBeInTheDocument();
  });

  it('forgets it when leaving the page or opening another player, also an answer that arrives late', async () => {
    const { router, button } = await renderWithCurp();
    await click(button);
    expect(screen.getByText(CURP)).toBeInTheDocument();

    await act(() => router.navigate(pathOf(OTHER_PLAYER_ID)));
    expect(screen.queryByText(CURP)).not.toBeInTheDocument();

    const late = deferred<string>();
    identityApi.revealPlayerIdentity.mockReturnValueOnce(late.promise);
    vi.useRealTimers();
    const card = await screen.findByRole('region', { name: 'Identidad' });
    await click(await within(card).findByRole('button', { name: 'Ver CURP' }));
    await act(() => router.navigate(`/admin/leagues/${FAKE_ORGANIZATION_ID}`));
    await act(async () => {
      late.resolve(CURP);
      await late.promise;
    });
    await act(() => router.navigate(pathOf(OTHER_PLAYER_ID)));

    expect(await screen.findByRole('button', { name: 'Ver CURP' })).toBeInTheDocument();
    expect(screen.queryByText(CURP)).not.toBeInTheDocument();
  });

  it('hides it when the correction form opens', async () => {
    const { card, button } = await renderWithCurp();
    await click(button);

    await click(within(card).getByRole('button', { name: 'Corregir CURP' }));

    expect(within(card).queryByText(CURP)).not.toBeInTheDocument();
    expect(within(card).getByLabelText('CURP')).toHaveValue('');
  });

  it('sends only one request for two clicks before the page updates', async () => {
    const { button } = await renderWithCurp();

    await act(async () => {
      button.click();
      button.click();
      await Promise.resolve();
    });

    expect(identityApi.revealPlayerIdentity).toHaveBeenCalledTimes(1);
  });

  it('shows the translated error of the reveal and keeps the CURP masked', async () => {
    identityApi.revealPlayerIdentity.mockRejectedValueOnce(new ApiError({ status: 404, code: 'PLAYER_CURP_NOT_SET' }));
    const { card, button } = await renderWithCurp();

    await click(button);

    expect(within(card).getByRole('alert')).toHaveTextContent('Este jugador no tiene CURP registrada.');
    expect(within(card).getByText('••••••••••••••XX09')).toBeInTheDocument();
  });

  it('leaves the CURP nowhere but the card: not in the title, the address, storage or the console', async () => {
    const logged = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) => vi.spyOn(console, method));
    const { router, button } = await renderWithCurp();

    await click(button);

    const { pathname, search, hash } = router.state.location;
    const state: unknown = router.state.location.state;
    const places = [
      document.title,
      pathname + search + hash,
      JSON.stringify(state),
      JSON.stringify(window.history.state as unknown),
      JSON.stringify(Object.entries(window.localStorage)),
      JSON.stringify(Object.entries(window.sessionStorage)),
      JSON.stringify(logged.flatMap((spy) => spy.mock.calls)),
    ];
    expect(places.join('\n')).not.toContain(CURP);
    logged.forEach((spy) => {
      spy.mockRestore();
    });
  });

  it('offers no "Ver CURP" for a player without a CURP', async () => {
    identityApi.fetchPlayerIdentity.mockResolvedValue({ hasCurp: false });
    render('superAdmin');

    expect(await screen.findByRole('button', { name: 'Agregar CURP' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ver CURP' })).not.toBeInTheDocument();
  });
});

describe('show the full CURP, edge cases', () => {
  it('still shows it one millisecond before 30 seconds and hides it exactly at 30 seconds', async () => {
    const { card, button } = await renderWithCurp();
    await click(button);

    act(() => {
      vi.advanceTimersByTime(29_999);
    });
    expect(within(card).getByText(CURP)).toBeInTheDocument();
    expect(within(card).getByText('Se oculta en 1 s')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(within(card).queryByText(CURP)).not.toBeInTheDocument();
  });

  it('restarts the full 30 seconds when it is shown again after hiding it', async () => {
    const { card, button } = await renderWithCurp();
    await click(button);
    act(() => {
      vi.advanceTimersByTime(20_000);
    });
    await click(within(card).getByRole('button', { name: 'Ocultar' }));

    await click(within(card).getByRole('button', { name: 'Ver CURP' }));

    expect(within(card).getByText('Se oculta en 30 s')).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(29_000);
    });
    expect(within(card).getByText(CURP)).toBeInTheDocument();
    expect(identityApi.revealPlayerIdentity).toHaveBeenCalledTimes(2);
  });

  it('drops an answer that arrives after the correction form was opened', async () => {
    const late = deferred<string>();
    identityApi.revealPlayerIdentity.mockReturnValueOnce(late.promise);
    const { card, button } = await renderWithCurp();
    await click(button);

    await click(within(card).getByRole('button', { name: 'Corregir CURP' }));
    await act(async () => {
      late.resolve(CURP);
      await late.promise;
    });
    await click(within(card).getByRole('button', { name: 'Cancelar' }));

    expect(within(card).queryByText(CURP)).not.toBeInTheDocument();
    expect(within(card).getByText('••••••••••••••XX09')).toBeInTheDocument();
  });

  it('keeps hiding on time after the language changes while it is shown', async () => {
    const { card, button } = await renderWithCurp();
    await click(button);

    act(() => {
      vi.advanceTimersByTime(5_000);
    });
    fireEvent.change(screen.getByRole('combobox', { name: 'Idioma' }), { target: { value: 'en' } });

    expect(within(card).getByText(CURP)).toBeInTheDocument();
    expect(within(card).getByText('Hides in 25 s')).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(25_000);
    });
    expect(within(card).queryByText(CURP)).not.toBeInTheDocument();
  });

  it('stops its timers when the page is left, so nothing runs after it', async () => {
    const { router, button } = await renderWithCurp();
    await click(button);

    await act(() => router.navigate(`/admin/leagues/${FAKE_ORGANIZATION_ID}`));

    expect(screen.queryByText(CURP)).not.toBeInTheDocument();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('a stored CURP that cannot be read', () => {
  it('offers to correct it next to "Intentar de nuevo", without reading it', async () => {
    const user = userEvent.setup();
    identityApi.fetchPlayerIdentity.mockRejectedValue(new ApiError({ status: 500, code: 'INTERNAL_ERROR' }));
    render();
    const card = await screen.findByRole('region', { name: 'Identidad' });
    await within(card).findByRole('alert');
    expect(within(card).getByRole('button', { name: 'Intentar de nuevo' })).toBeInTheDocument();

    await user.click(within(card).getByRole('button', { name: 'Corregir CURP' }));
    await user.type(within(card).getByLabelText('CURP'), CURP);
    await user.click(within(card).getByRole('checkbox', { name: ACCEPT }));
    await user.click(within(card).getByRole('button', { name: 'Guardar CURP' }));

    expect(await within(card).findByText('Se corrigió la CURP.')).toBeInTheDocument();
    expect(within(card).getByText('••••••••••••••XX01')).toBeInTheDocument();
    expect(within(card).queryByRole('alert')).not.toBeInTheDocument();
    expect(identityApi.savePlayerIdentity.mock.lastCall?.[3]).toMatchObject({ curp: CURP, replace: true });
  });

  it('goes back to the error when the correction is cancelled', async () => {
    const user = userEvent.setup();
    identityApi.fetchPlayerIdentity.mockRejectedValue(new ApiError({ status: 500, code: 'INTERNAL_ERROR' }));
    render();
    const card = await screen.findByRole('region', { name: 'Identidad' });
    await user.click(await within(card).findByRole('button', { name: 'Corregir CURP' }));

    await user.click(within(card).getByRole('button', { name: 'Cancelar' }));

    expect(within(card).getByRole('alert')).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'Corregir CURP' })).toBeInTheDocument();
  });

  it('only offers to try again when there is no connection', async () => {
    identityApi.fetchPlayerIdentity.mockRejectedValue(new ApiError({ status: 0, code: 'NETWORK_ERROR' }));
    render();
    const card = await screen.findByRole('region', { name: 'Identidad' });

    await within(card).findByRole('alert');

    expect(within(card).getByRole('button', { name: 'Intentar de nuevo' })).toBeInTheDocument();
    expect(within(card).queryByRole('button', { name: 'Corregir CURP' })).not.toBeInTheDocument();
  });
});
