import type { PlayerResponse } from '@baseball-tournaments/contracts/baseball';
import type { PaginatedResponse } from '@baseball-tournaments/contracts/core';
import { act, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../../../src/core/http/api-error';
import type { Locale } from '../../../../src/core/i18n/types';
import { renderAppRoute } from '../../../app/render-app-route';
import { buildSyntheticCurp } from '../../../builders/curp';
import { buildMe, buildMembership, FAKE_ORGANIZATION_ID } from '../../../builders/me-response';
import { buildPlayer, FAKE_PLAYER_ID } from '../../../builders/player-response';
import { createFakeSession } from '../../../helpers/fake-session';

type Role = 'board' | 'scorer' | 'manager' | 'superAdmin';

const playersApi = vi.hoisted(() => ({
  fetchPlayerPage: vi.fn<() => Promise<PaginatedResponse<PlayerResponse>>>(),
  fetchPlayer: vi.fn<() => Promise<PlayerResponse>>(),
  createPlayer: vi.fn(),
  updatePlayer: vi.fn(),
}));
const identityApi = vi.hoisted(() => ({
  fetchPlayerIdentity: vi.fn(() => Promise.resolve({ hasCurp: false })),
  savePlayerIdentity: vi.fn(),
  revealPlayerIdentity: vi.fn(),
  searchPlayerByCurp: vi.fn<(client: unknown, leagueId: string, curp: string) => Promise<PlayerResponse | null>>(),
}));

// The real routes and pages, with the API calls replaced: no network.
vi.mock('../../../../src/features/players/services/players-api', () => playersApi);
vi.mock('../../../../src/features/players/services/player-identity-api', () => identityApi);

const LIST_PATH = `/admin/leagues/${FAKE_ORGANIZATION_ID}/players`;
const SEARCH_PATH = `${LIST_PATH}/search-by-curp`;
const CURP = buildSyntheticCurp();
const PLAYER = buildPlayer({ lastName: 'Prueba Uno' });

function render(path: string, role: Role = 'board', locale: Locale = 'es') {
  const me =
    role === 'superAdmin'
      ? buildMe({ platformRoles: ['superAdmin'] })
      : buildMe({ memberships: [buildMembership({ role })] });
  return renderAppRoute(path, locale, createFakeSession({ me }).controller);
}

async function openSearch(role: Role = 'board') {
  const user = userEvent.setup();
  const view = render(SEARCH_PATH, role);
  await screen.findByRole('heading', { level: 1, name: 'Buscar por CURP' });
  return { user, ...view };
}

function submit() {
  return screen.getByRole('button', { name: 'Buscar' });
}

/** Every place of the browser a typed CURP must never reach. */
function placesOf(router: ReturnType<typeof render>['router']): string {
  const { pathname, search, hash } = router.state.location;
  const state: unknown = router.state.location.state;
  return [
    pathname + search + hash,
    JSON.stringify(state),
    JSON.stringify(window.history.state as unknown),
    document.title,
    JSON.stringify(Object.entries(window.localStorage)),
    JSON.stringify(Object.entries(window.sessionStorage)),
  ].join('\n');
}

beforeEach(() => {
  playersApi.fetchPlayerPage.mockResolvedValue({ items: [PLAYER], total: 1, page: 1, limit: 20 });
  playersApi.fetchPlayer.mockResolvedValue(PLAYER);
  identityApi.searchPlayerByCurp.mockResolvedValue(PLAYER);
});

afterEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  document.title = '';
});

describe('search by CURP', () => {
  it.each(['board', 'superAdmin'] as const)('is linked from the players for a %s', async (role) => {
    const user = userEvent.setup();
    const { router } = render(LIST_PATH, role);

    await user.click(await screen.findByRole('link', { name: 'Buscar por CURP' }));

    expect(router.state.location.pathname).toBe(SEARCH_PATH);
    expect(screen.getByRole('heading', { level: 1, name: 'Buscar por CURP' })).toBeInTheDocument();
  });

  it.each(['scorer', 'manager'] as const)('is neither linked nor opened for a %s', async (role) => {
    render(LIST_PATH, role);
    await screen.findByText('Prueba Uno', { exact: false });

    expect(screen.queryByRole('link', { name: 'Buscar por CURP' })).not.toBeInTheDocument();
  });

  it.each(['scorer', 'manager'] as const)('refuses the address to a %s, and searches nothing', async (role) => {
    render(SEARCH_PATH, role);

    expect(await screen.findByRole('heading', { level: 1, name: 'Sin acceso' })).toBeInTheDocument();
    expect(screen.queryByLabelText('CURP')).not.toBeInTheDocument();
    expect(identityApi.searchPlayerByCurp).not.toHaveBeenCalled();
  });

  it('finds the player and links to their page, keeping the CURP out of the browser', async () => {
    const { user, router } = await openSearch();
    const input = screen.getByLabelText('CURP');
    expect(input).toHaveAttribute('autocomplete', 'off');
    expect(input).toHaveAttribute('spellcheck', 'false');
    expect(input).not.toHaveAttribute('name');

    await user.type(input, ` ${CURP.toLowerCase()} `);
    await user.click(submit());

    const link = await screen.findByRole('link', { name: /Prueba Uno/ });
    expect(screen.getByText('Este jugador de la liga tiene esa CURP:').closest('[role="status"]')).not.toBeNull();
    expect(identityApi.searchPlayerByCurp).toHaveBeenCalledWith(expect.anything(), FAKE_ORGANIZATION_ID, CURP);
    expect(placesOf(router)).not.toContain(CURP);

    await user.click(link);

    expect(router.state.location.pathname).toBe(`${LIST_PATH}/${FAKE_PLAYER_ID}`);
    expect(placesOf(router)).not.toContain(CURP);
  });

  it('says so when no player of the league has the CURP', async () => {
    identityApi.searchPlayerByCurp.mockResolvedValueOnce(null);
    const { user } = await openSearch();
    await user.type(screen.getByLabelText('CURP'), CURP);

    await user.click(submit());

    const message = await screen.findByText('Ningún jugador de la liga tiene esa CURP.');
    expect(message.closest('[role="status"]')).not.toBeNull();
    expect(screen.queryByRole('link', { name: /Prueba Uno/ })).not.toBeInTheDocument();
  });

  it.each([
    ['', /Escribe la CURP del jugador\./],
    [`${CURP.slice(0, 17)}X`, /Esa CURP no es válida\./],
  ])('explains next to the field why %j is not searched', async (curp, text) => {
    const { user } = await openSearch();
    if (curp !== '') {
      await user.type(screen.getByLabelText('CURP'), curp);
    }

    await user.click(submit());

    expect(screen.getByLabelText('CURP')).toHaveFocus();
    expect(screen.getByLabelText('CURP')).toHaveAccessibleDescription(text);
    expect(identityApi.searchPlayerByCurp).not.toHaveBeenCalled();
  });

  it('shows the translated error of the API and keeps what was typed', async () => {
    identityApi.searchPlayerByCurp.mockRejectedValueOnce(new ApiError({ status: 400, code: 'PLAYER_CURP_INVALID' }));
    const { user } = await openSearch();
    await user.type(screen.getByLabelText('CURP'), CURP);

    await user.click(submit());

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Esa CURP no es válida.');
    expect(alert.parentElement).toHaveFocus();
    expect(screen.getByLabelText('CURP')).toHaveValue(CURP);
  });

  it('clears the result when the CURP is edited', async () => {
    const { user } = await openSearch();
    await user.type(screen.getByLabelText('CURP'), CURP);
    await user.click(submit());
    await screen.findByRole('link', { name: /Prueba Uno/ });

    await user.type(screen.getByLabelText('CURP'), '{Backspace}');

    expect(screen.queryByRole('link', { name: /Prueba Uno/ })).not.toBeInTheDocument();
  });

  it('forgets the CURP and the result when leaving and coming back', async () => {
    const { user, router } = await openSearch();
    await user.type(screen.getByLabelText('CURP'), CURP);
    await user.click(submit());
    await screen.findByRole('link', { name: /Prueba Uno/ });

    await act(() => router.navigate(LIST_PATH));
    await act(() => router.navigate(SEARCH_PATH));

    expect(await screen.findByLabelText('CURP')).toHaveValue('');
    expect(screen.queryByRole('link', { name: /Prueba Uno/ })).not.toBeInTheDocument();
  });

  it('forgets the CURP and the result when the page is hidden for the back-forward cache (pagehide)', async () => {
    const { user } = await openSearch();
    await user.type(screen.getByLabelText('CURP'), CURP);
    await user.click(submit());
    await screen.findByRole('link', { name: /Prueba Uno/ });

    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });

    expect(screen.getByLabelText('CURP')).toHaveValue('');
    expect(screen.queryByRole('link', { name: /Prueba Uno/ })).not.toBeInTheDocument();
  });

  it('drops the answer of a search that arrives after pagehide', async () => {
    let answer: (player: PlayerResponse | null) => void = () => undefined;
    identityApi.searchPlayerByCurp.mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    const { user } = await openSearch();
    await user.type(screen.getByLabelText('CURP'), CURP);
    await user.click(submit());

    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });
    await act(async () => {
      answer(PLAYER);
      await Promise.resolve();
    });

    expect(screen.queryByRole('link', { name: /Prueba Uno/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Buscar' })).toBeEnabled();
  });

  it('turns autofill off on the form and the field', async () => {
    await openSearch();

    expect(screen.getByRole('search')).toHaveAttribute('autocomplete', 'off');
    expect(screen.getByLabelText('CURP')).toHaveAttribute('autocomplete', 'off');
  });

  it('sends only one request for two clicks before the page updates', async () => {
    const { user } = await openSearch();
    await user.type(screen.getByLabelText('CURP'), CURP);
    const button = submit();

    // Both clicks inside one act: the second one runs before React renders the disabled button.
    act(() => {
      button.click();
      button.click();
    });

    expect(await screen.findByRole('link', { name: /Prueba Uno/ })).toBeInTheDocument();
    expect(identityApi.searchPlayerByCurp).toHaveBeenCalledTimes(1);
  });

  it('is in english too', async () => {
    const user = userEvent.setup();
    identityApi.searchPlayerByCurp.mockResolvedValueOnce(null);
    render(SEARCH_PATH, 'board', 'en');
    await user.type(await screen.findByLabelText('CURP'), CURP);

    await user.click(screen.getByRole('button', { name: 'Search' }));

    expect(await screen.findByText('No player of the league has that CURP.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Search by CURP' })).toBeInTheDocument();
  });
  it('shows an empty search again when coming back with the browser back button', async () => {
    const { user, router } = await openSearch();
    await user.type(screen.getByLabelText('CURP'), CURP);
    await user.click(submit());
    await user.click(await screen.findByRole('link', { name: /Prueba Uno/ }));
    expect(router.state.location.pathname).toBe(`${LIST_PATH}/${FAKE_PLAYER_ID}`);

    await act(() => router.navigate(-1));

    expect(await screen.findByLabelText('CURP')).toHaveValue('');
    expect(screen.queryByRole('link', { name: /Prueba Uno/ })).not.toBeInTheDocument();
    expect(placesOf(router)).not.toContain(CURP);
  });

  it('writes the typed CURP to no console', async () => {
    const logged = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) => vi.spyOn(console, method));
    identityApi.searchPlayerByCurp.mockRejectedValueOnce(new ApiError({ status: 500, code: 'INTERNAL_ERROR' }));
    const { user } = await openSearch();
    await user.type(screen.getByLabelText('CURP'), CURP);

    await user.click(submit());
    await screen.findByRole('alert');

    expect(JSON.stringify(logged.flatMap((spy) => spy.mock.calls))).not.toContain(CURP);
    logged.forEach((spy) => {
      spy.mockRestore();
    });
  });

  it('refuses the address to an account of no league of this organization', async () => {
    renderAppRoute(SEARCH_PATH, 'es', createFakeSession({ me: buildMe({ memberships: [] }) }).controller);

    expect(await screen.findByRole('heading', { level: 1 })).not.toHaveAccessibleName('Buscar por CURP');
    expect(screen.queryByLabelText('CURP')).not.toBeInTheDocument();
    expect(identityApi.searchPlayerByCurp).not.toHaveBeenCalled();
  });
});
