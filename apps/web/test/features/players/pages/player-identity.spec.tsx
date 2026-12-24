import type {
  PlayerIdentityResponse,
  PlayerResponse,
  SetPlayerIdentityRequest,
} from '@baseball-tournaments/contracts/baseball';
import { act, screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as RostersApi from '../../../../src/features/rosters/services/rosters-api';

import { ApiError } from '../../../../src/core/http/api-error';
import type { Locale } from '../../../../src/core/i18n/types';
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
  fetchPlayer: vi.fn<() => Promise<PlayerResponse>>(),
  createPlayer: vi.fn(),
  updatePlayer: vi.fn(),
}));
const identityApi = vi.hoisted(() => ({
  fetchPlayerIdentity: vi.fn<() => Promise<PlayerIdentityResponse>>(),
  savePlayerIdentity: vi.fn<SaveIdentity>(),
  revealPlayerIdentity: vi.fn(),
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

const PATH = `/admin/leagues/${FAKE_ORGANIZATION_ID}/players/${FAKE_PLAYER_ID}`;
const CURP = buildSyntheticCurp();
/** Born in 2099: a minor whatever the day the test runs. */
const MINOR_CURP = buildSyntheticCurp('990101', 'A');
const ACCEPT = 'El jugador leyó y acepta este aviso de privacidad.';

function render(role: 'board' | 'scorer' | 'manager' | 'superAdmin' = 'board', locale: Locale = 'es') {
  const me =
    role === 'superAdmin'
      ? buildMe({ platformRoles: ['superAdmin'] })
      : buildMe({ memberships: [buildMembership({ role })] });
  return renderAppRoute(PATH, locale, createFakeSession({ me }).controller);
}

async function openForm(action: 'Agregar CURP' | 'Corregir CURP') {
  const user = userEvent.setup();
  const view = render();
  await user.click(await screen.findByRole('button', { name: action }));
  return { user, ...view };
}

async function fill(user: ReturnType<typeof userEvent.setup>, curp = CURP) {
  await user.type(screen.getByLabelText('CURP'), curp);
  await user.click(screen.getByRole('checkbox', { name: ACCEPT }));
}

function save() {
  return screen.getByRole('button', { name: 'Guardar CURP' });
}

beforeEach(() => {
  playersApi.fetchPlayer.mockResolvedValue(buildPlayer());
  identityApi.fetchPlayerIdentity.mockResolvedValue({ hasCurp: false });
  identityApi.savePlayerIdentity.mockResolvedValue(buildIdentity());
});

afterEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  document.documentElement.lang = '';
  document.title = '';
});

describe('player identity card', () => {
  it('shows the masked CURP with a short reading, and the notice accepted', async () => {
    identityApi.fetchPlayerIdentity.mockResolvedValue(buildIdentity());
    render();

    const card = await screen.findByRole('region', { name: 'Identidad' });

    expect(await within(card).findByText('••••••••••••••XX09')).toHaveAttribute('aria-hidden', 'true');
    expect(within(card).getByText('Oculta, termina en XX09')).toBeInTheDocument();
    expect(within(card).getByText(/^Versión v1, el 15 de enero de 2026/)).toBeInTheDocument();
    expect(within(card).queryByRole('button', { name: 'Agregar CURP' })).not.toBeInTheDocument();
  });

  it.each(['board', 'superAdmin'] as const)('offers a %s to add the missing CURP', async (role) => {
    render(role);

    expect(await screen.findByText('Este jugador aún no tiene CURP registrada.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Agregar CURP' })).toBeInTheDocument();
  });

  it.each(['scorer', 'manager'] as const)('shows a %s nothing and requests nothing', async (role) => {
    render(role);

    expect(await screen.findByText('Batea')).toBeInTheDocument();
    expect(screen.queryByText(/CURP|Identidad/)).not.toBeInTheDocument();
    expect(identityApi.fetchPlayerIdentity).not.toHaveBeenCalled();
  });

  it('shows the error of the load and tries again', async () => {
    const user = userEvent.setup();
    identityApi.fetchPlayerIdentity.mockRejectedValueOnce(new ApiError({ status: 0, code: 'NETWORK_ERROR' }));
    render();

    expect(await screen.findByRole('alert')).toHaveTextContent('No hay conexión con el servidor.');
    await user.click(screen.getByRole('button', { name: 'Intentar de nuevo' }));

    expect(await screen.findByRole('button', { name: 'Agregar CURP' })).toBeInTheDocument();
  });

  it('adds a CURP and announces it, without leaving it anywhere', async () => {
    const logged = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) => vi.spyOn(console, method));
    const { user, router, container } = await openForm('Agregar CURP');
    expect(screen.getByRole('heading', { level: 3, name: 'Agregar CURP' })).toHaveFocus();
    expect(screen.getByLabelText('CURP')).toHaveAttribute('autocomplete', 'off');
    expect(screen.getByLabelText('CURP')).toHaveAttribute('spellcheck', 'false');
    expect(screen.getByLabelText('CURP')).not.toHaveAttribute('name');
    expect(screen.getByText(/^Tu CURP se usa únicamente para identificarte/)).toBeInTheDocument();

    await fill(user, CURP.toLowerCase());
    await user.click(save());

    const message = await screen.findByText('Se guardó la CURP.');
    expect(message.closest('[role="status"]')).toHaveFocus();
    expect(screen.getByText('••••••••••••••XX09')).toBeInTheDocument();
    expect(identityApi.savePlayerIdentity).toHaveBeenCalledWith(
      expect.anything(),
      FAKE_ORGANIZATION_ID,
      FAKE_PLAYER_ID,
      { curp: CURP, noticeVersion: 'v1', noticeAccepted: true },
    );
    const { pathname, search, hash } = router.state.location;
    const places = [
      container.innerHTML,
      document.title,
      pathname + search + hash,
      JSON.stringify(Object.entries(window.localStorage)),
      JSON.stringify(Object.entries(window.sessionStorage)),
      JSON.stringify(logged.flatMap((spy) => spy.mock.calls)),
    ];
    expect(places.join('\n')).not.toMatch(/XXXX\d/i);
    logged.forEach((spy) => {
      spy.mockRestore();
    });
  });

  it('corrects a CURP from an empty form, asking for the notice again', async () => {
    identityApi.fetchPlayerIdentity.mockResolvedValue(buildIdentity());
    identityApi.savePlayerIdentity.mockResolvedValue(buildIdentity({ curpMasked: '••••••••••••••XX01' }));
    const { user } = await openForm('Corregir CURP');
    expect(screen.getByLabelText('CURP')).toHaveValue('');
    expect(screen.getByRole('checkbox', { name: ACCEPT })).not.toBeChecked();

    await fill(user);
    await user.click(save());

    expect(await screen.findByText('Se corrigió la CURP.')).toBeInTheDocument();
    expect(screen.getByText('••••••••••••••XX01')).toBeInTheDocument();
    expect(identityApi.savePlayerIdentity.mock.lastCall?.[3]).toMatchObject({ curp: CURP, replace: true });
  });

  it('does not save without the notice, and moves the focus to the checkbox', async () => {
    const { user } = await openForm('Agregar CURP');
    await user.type(screen.getByLabelText('CURP'), CURP);

    await user.click(save());

    const checkbox = screen.getByRole('checkbox', { name: ACCEPT });
    expect(checkbox).toHaveFocus();
    expect(checkbox).toHaveAccessibleDescription(/^Para guardar la CURP, el jugador debe aceptar el aviso/);
    expect(identityApi.savePlayerIdentity).not.toHaveBeenCalled();
  });

  it.each([
    ['', /Escribe la CURP del jugador\./],
    [`${CURP.slice(0, 17)}X`, /Esa CURP no es válida\./],
    [MINOR_CURP, /menor de 18 años/],
  ])('explains next to the field why %j is not sent', async (curp, text) => {
    const { user } = await openForm('Agregar CURP');
    if (curp !== '') {
      await user.type(screen.getByLabelText('CURP'), curp);
    }

    await user.click(save());

    expect(screen.getByLabelText('CURP')).toHaveFocus();
    expect(screen.getByLabelText('CURP')).toHaveAccessibleDescription(text);
    expect(identityApi.savePlayerIdentity).not.toHaveBeenCalled();
  });

  it.each([
    [400, 'PLAYER_CURP_INVALID', 'Esa CURP no es válida.'],
    [409, 'PLAYER_CURP_TAKEN', 'Esa CURP ya está registrada en la liga con otro jugador.'],
    [409, 'PLAYER_CURP_ALREADY_SET', 'Este jugador ya tiene una CURP registrada.'],
    [400, 'PLAYER_CURP_MINOR', 'La CURP es de una persona menor de 18 años.'],
    [400, 'PLAYER_NOTICE_NOT_ACCEPTED', 'Hay que aceptar el aviso de privacidad vigente.'],
  ] as const)('shows the translated %s %s and keeps the form', async (status, code, text) => {
    identityApi.savePlayerIdentity.mockRejectedValueOnce(new ApiError({ status, code }));
    const { user } = await openForm('Agregar CURP');
    await fill(user);

    await user.click(save());

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(text);
    expect(alert.parentElement).toHaveFocus();
    expect(screen.getByLabelText('CURP')).toHaveValue(CURP);
    expect(save()).toBeEnabled();
  });

  it('loads the CURP someone else saved meanwhile when the form is cancelled', async () => {
    identityApi.savePlayerIdentity.mockRejectedValueOnce(
      new ApiError({ status: 409, code: 'PLAYER_CURP_ALREADY_SET' }),
    );
    const { user } = await openForm('Agregar CURP');
    await fill(user);
    await user.click(save());
    await screen.findByRole('alert');
    identityApi.fetchPlayerIdentity.mockResolvedValue(buildIdentity());

    await user.click(screen.getByRole('button', { name: 'Cancelar' }));

    expect(screen.getByRole('heading', { level: 2, name: 'Identidad' })).toHaveFocus();
    expect(await screen.findByRole('button', { name: 'Corregir CURP' })).toBeInTheDocument();
  });

  it('forgets what was typed when the form is cancelled', async () => {
    const { user } = await openForm('Agregar CURP');
    await fill(user);

    await user.click(screen.getByRole('button', { name: 'Cancelar' }));
    await user.click(screen.getByRole('button', { name: 'Agregar CURP' }));

    expect(screen.getByLabelText('CURP')).toHaveValue('');
    expect(identityApi.fetchPlayerIdentity).toHaveBeenCalledTimes(1);
  });

  it('sends only one request for two clicks before the page updates', async () => {
    const { user } = await openForm('Agregar CURP');
    await fill(user);
    const button = save();

    // Both clicks inside one act: the second one runs before React renders the disabled button.
    act(() => {
      button.click();
      button.click();
    });

    expect(await screen.findByText('Se guardó la CURP.')).toBeInTheDocument();
    expect(identityApi.savePlayerIdentity).toHaveBeenCalledTimes(1);
  });

  it('shows the form and the notice in english', async () => {
    const user = userEvent.setup();
    render('board', 'en');

    await user.click(await screen.findByRole('button', { name: 'Add CURP' }));

    expect(screen.getByText(/^Your CURP is used only to identify you as a player/)).toBeInTheDocument();
    expect(
      screen.getByRole('checkbox', { name: 'The player has read and accepts this privacy notice.' }),
    ).toBeInTheDocument();
  });
});
