import type {
  CreatePlayerRequest,
  PlayerResponse,
  UpdatePlayerRequest,
} from '@baseball-tournaments/contracts/baseball';
import type { PaginatedResponse } from '@baseball-tournaments/contracts/core';
import { act, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as RostersApi from '../../../../src/features/rosters/services/rosters-api';

import { ApiError } from '../../../../src/core/http/api-error';
import type { PlayerPageQuery } from '../../../../src/features/players/services/players-api';
import { renderAppRoute } from '../../../app/render-app-route';
import { buildMe, buildMembership, FAKE_ORGANIZATION_ID } from '../../../builders/me-response';
import { buildPlayer } from '../../../builders/player-response';
import { createFakeSession } from '../../../helpers/fake-session';

type PlayerPageResponse = PaginatedResponse<PlayerResponse>;

const api = vi.hoisted(() => ({
  fetchPlayerPage: vi.fn<(client: unknown, leagueId: string, query: PlayerPageQuery) => Promise<PlayerPageResponse>>(),
  fetchPlayer: vi.fn<(client: unknown, leagueId: string, id: string) => Promise<PlayerResponse>>(),
  createPlayer: vi.fn<(client: unknown, leagueId: string, body: CreatePlayerRequest) => Promise<PlayerResponse>>(),
  updatePlayer:
    vi.fn<(client: unknown, leagueId: string, id: string, body: UpdatePlayerRequest) => Promise<PlayerResponse>>(),
}));

// The real routes and pages, with the player API calls replaced: no network.
vi.mock('../../../../src/features/players/services/players-api', () => api);
// The player's roster history has its own specs; here it answers an empty history.
vi.mock('../../../../src/features/rosters/services/rosters-api', async (importOriginal) => ({
  ...(await importOriginal<typeof RostersApi>()),
  fetchPlayerRosterHistory: () => Promise.resolve([]),
}));
// The CURP card of the player page has its own spec (`player-identity.spec.tsx`).
vi.mock('../../../../src/features/players/services/player-identity-api', () => ({
  fetchPlayerIdentity: () => Promise.resolve({ hasCurp: false }),
  savePlayerIdentity: vi.fn(),
  revealPlayerIdentity: vi.fn(),
  searchPlayerByCurp: vi.fn(),
}));

const LIST_PATH = `/admin/leagues/${FAKE_ORGANIZATION_ID}/players`;
const UNO = buildPlayer({ id: '665f1c2a9b1e8a00eeee0001', lastName: 'Prueba Uno', bats: 'left', throws: 'right' });
const DOS = buildPlayer({ id: '665f1c2a9b1e8a00eeee0002', lastName: 'Prueba Dos' });
const UNO_PATH = `${LIST_PATH}/${UNO.id}`;
const CONFLICT = 'Alguien más cambió los datos de este jugador mientras lo editabas.';

/** An in-memory league behind the mocked API, with the revision check of the real one. */
let players: PlayerResponse[] = [];

function pageOf(items: PlayerResponse[], page = 1, limit = 20): PlayerPageResponse {
  return { items: items.slice((page - 1) * limit, page * limit), total: items.length, page, limit };
}

/** `current` with the fields of `body`, an empty side removed like the API does. */
function applied(current: PlayerResponse, body: Partial<CreatePlayerRequest>): PlayerResponse {
  const { bats = current.bats, throws = current.throws, ...names } = body;
  return {
    ...current,
    ...names,
    bats: bats === '' ? undefined : bats,
    throws: throws === '' ? undefined : throws,
  };
}

function servePlayers() {
  api.fetchPlayerPage.mockImplementation((_client, _leagueId, { page, limit, search }) => {
    const matching = players.filter(({ firstName, lastName }) =>
      `${firstName} ${lastName}`.toLowerCase().includes(search.toLowerCase()),
    );
    return Promise.resolve(pageOf(matching, page, limit));
  });
  api.fetchPlayer.mockImplementation((_client, _leagueId, id) => {
    const found = players.find((player) => player.id === id);
    return found === undefined
      ? Promise.reject(new ApiError({ status: 404, code: 'PLAYER_NOT_FOUND' }))
      : Promise.resolve(found);
  });
  api.createPlayer.mockImplementation((_client, _leagueId, body) => {
    const created = applied(buildPlayer({ id: '665f1c2a9b1e8a00eeee0099' }), body);
    players = [...players, created];
    return Promise.resolve(created);
  });
  api.updatePlayer.mockImplementation((_client, _leagueId, id, { revision, ...body }) => {
    const current = players.find((player) => player.id === id);
    if (current?.revision !== revision) {
      return Promise.reject(new ApiError({ status: 409, code: 'PLAYER_REVISION_CONFLICT' }));
    }
    const updated = { ...applied(current, body), revision: revision + 1 };
    players = players.map((player) => (player.id === id ? updated : player));
    return Promise.resolve(updated);
  });
}

function signedInAs(role: 'board' | 'scorer') {
  return createFakeSession({ me: buildMe({ memberships: [buildMembership({ role })] }) }).controller;
}

async function openCreateForm() {
  const user = userEvent.setup();
  renderAppRoute(LIST_PATH, 'es', signedInAs('board'));
  await user.click(await screen.findByRole('button', { name: 'Nuevo jugador' }));
  return user;
}

async function openEditForm() {
  const user = userEvent.setup();
  renderAppRoute(UNO_PATH, 'es', signedInAs('board'));
  await user.click(await screen.findByRole('button', { name: 'Editar' }));
  return user;
}

async function retype(user: ReturnType<typeof userEvent.setup>, label: string, text: string) {
  await user.clear(screen.getByLabelText(label));
  await user.type(screen.getByLabelText(label), text);
}

beforeEach(() => {
  players = [DOS, UNO];
  servePlayers();
});

afterEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  document.documentElement.lang = '';
  document.title = '';
});

describe('players page', () => {
  it('lists the players with their known sides, each linked to their screen', async () => {
    const user = userEvent.setup();
    const { router } = renderAppRoute(LIST_PATH, 'es', signedInAs('board'));

    const list = await screen.findByRole('list', { name: 'Jugadores' });

    const links = within(list).getAllByRole('link');
    expect(links).toHaveLength(2);
    expect(links[0]).toHaveTextContent('Jugador Prueba Dos');
    expect(links[0]).not.toHaveTextContent('Batea');
    expect(links[1]).toHaveTextContent('Jugador Prueba Uno Batea: Zurdo · Lanza: Derecho');
    await waitFor(() => {
      expect(document.title).toBe('Jugadores — Pokbol');
    });
    await user.click(within(list).getByRole('link', { name: /Prueba Uno/ }));
    expect(router.state.location.pathname).toBe(UNO_PATH);
    expect(await screen.findByRole('heading', { level: 1, name: 'Jugador Prueba Uno' })).toBeInTheDocument();
  });

  it('searches by name and shows every player again, with the focus back on the box', async () => {
    const user = userEvent.setup();
    renderAppRoute(LIST_PATH, 'es', signedInAs('board'));
    const box = await screen.findByRole('searchbox', { name: 'Buscar por nombre' });

    await user.type(box, ' uno {Enter}');

    expect(await screen.findByText('Resultados de «uno»: 1')).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Jugadores' })).getAllByRole('listitem')).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Ver todos' }));
    expect(await screen.findByRole('link', { name: /Prueba Dos/ })).toBeInTheDocument();
    expect(box).toHaveValue('');
    expect(box).toHaveFocus();
    expect(screen.queryByRole('button', { name: 'Ver todos' })).not.toBeInTheDocument();
  });

  it('tells no results apart from a league without players', async () => {
    const user = userEvent.setup();
    renderAppRoute(LIST_PATH, 'es', signedInAs('board'));

    await user.type(await screen.findByRole('searchbox'), 'nadie{Enter}');

    expect(await screen.findByText('Ningún jugador coincide con «nadie».')).toBeInTheDocument();
    expect(screen.queryByText(/Aún no hay jugadores/)).not.toBeInTheDocument();
  });

  it.each([
    ['board', 'Aún no hay jugadores. Agrega el primero.'],
    ['scorer', 'Aún no hay jugadores.'],
  ] as const)('shows the empty state to a %s', async (role, text) => {
    players = [];
    renderAppRoute(LIST_PATH, 'es', signedInAs(role));

    expect(await screen.findByText(text)).toBeInTheDocument();
  });

  it('never shows the late answer of an older search', async () => {
    const user = userEvent.setup();
    renderAppRoute(LIST_PATH, 'es', signedInAs('board'));
    const box = await screen.findByRole('searchbox');
    let answerSlow: (page: PlayerPageResponse) => void = () => undefined;
    api.fetchPlayerPage.mockReturnValueOnce(
      new Promise((resolve) => {
        answerSlow = resolve;
      }),
    );

    await user.type(box, 'dos{Enter}');
    await user.clear(box);
    await user.type(box, 'uno{Enter}');
    await screen.findByText('Resultados de «uno»: 1');
    await act(async () => {
      answerSlow(pageOf([DOS]));
      await Promise.resolve();
    });

    expect(screen.getByRole('link', { name: /Prueba Uno/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Prueba Dos/ })).not.toBeInTheDocument();
  });

  it('pages with previous and next, and a new search starts at the first page', async () => {
    const user = userEvent.setup();
    players = Array.from({ length: 21 }, (_, index) =>
      buildPlayer({ id: `665f1c2a9b1e8a00eeee${String(index).padStart(4, '0')}`, lastName: `Prueba ${String(index)}` }),
    );
    renderAppRoute(LIST_PATH, 'es', signedInAs('scorer'));

    await user.click(await screen.findByRole('button', { name: 'Siguiente' }));
    expect(await screen.findByText('Página 2 de 2')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Anterior' }));
    expect(await screen.findByText('Página 1 de 2')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Siguiente' }));
    await screen.findByText('Página 2 de 2');
    await user.type(screen.getByRole('searchbox'), 'prueba{Enter}');

    expect(await screen.findByText('Página 1 de 2')).toBeInTheDocument();
    expect(api.fetchPlayerPage).toHaveBeenLastCalledWith(
      expect.anything(),
      FAKE_ORGANIZATION_ID,
      { page: 1, limit: 20, search: 'prueba' },
      expect.anything(),
    );
  });

  it('keeps the pagination and the focus while a page loads, and ignores a second press', async () => {
    const user = userEvent.setup();
    players = Array.from({ length: 41 }, (_, index) =>
      buildPlayer({ id: `665f1c2a9b1e8a00eeee${String(index).padStart(4, '0')}`, lastName: `Prueba ${String(index)}` }),
    );
    renderAppRoute(LIST_PATH, 'es', signedInAs('scorer'));
    const next = await screen.findByRole('button', { name: 'Siguiente' });
    let answer: () => void = () => undefined;
    api.fetchPlayerPage.mockReturnValueOnce(
      new Promise((resolve) => {
        answer = () => {
          resolve(pageOf(players, 2));
        };
      }),
    );

    await user.click(next);
    expect(screen.getByText('Cargando los jugadores…')).toBeInTheDocument();
    expect(next).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(screen.getByText('Página 2 de 3')).toBeInTheDocument();
    act(() => {
      answer();
    });

    expect(await screen.findByRole('list', { name: 'Jugadores' })).toBeInTheDocument();
    expect(screen.getByText('Página 2 de 3')).toBeInTheDocument();
    expect(next).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('link', { name: /Prueba 40/ })).toBeInTheDocument();
    expect(screen.getByText('Página 3 de 3')).toHaveFocus();
  });

  it('shows the error of the list and loads it again on retry', async () => {
    const user = userEvent.setup();
    api.fetchPlayerPage.mockRejectedValueOnce(new ApiError({ status: 0, code: 'NETWORK_ERROR' }));
    renderAppRoute(LIST_PATH, 'es', signedInAs('board'));

    expect(await screen.findByRole('alert')).toHaveTextContent('No hay conexión con el servidor.');
    await user.click(screen.getByRole('button', { name: 'Intentar de nuevo' }));

    expect(await screen.findByRole('list', { name: 'Jugadores' })).toBeInTheDocument();
  });

  it('adds a player and announces it', async () => {
    const user = await openCreateForm();
    expect(screen.getByRole('heading', { level: 2, name: 'Nuevo jugador' })).toHaveFocus();

    await user.type(screen.getByLabelText('Nombre'), ' Jugador ');
    await user.type(screen.getByLabelText('Apellidos'), 'Prueba Tres');
    await user.selectOptions(screen.getByLabelText('Batea (opcional)'), 'Ambidiestro');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    const message = await screen.findByText('Se agregó a «Jugador Prueba Tres».');
    expect(message.closest('[role="status"]')).toHaveFocus();
    expect(await screen.findByRole('link', { name: /Prueba Tres/ })).toBeInTheDocument();
    expect(api.createPlayer).toHaveBeenCalledWith(expect.anything(), FAKE_ORGANIZATION_ID, {
      firstName: 'Jugador',
      lastName: 'Prueba Tres',
      bats: 'switch',
    });
  });

  it('asks for both names before sending, and cancelling goes back to the list', async () => {
    const user = await openCreateForm();

    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(screen.getByLabelText('Nombre')).toHaveFocus();
    expect(screen.getByLabelText('Nombre')).toHaveAccessibleDescription(/Escribe el nombre del jugador\./);
    expect(screen.getByLabelText('Apellidos')).toHaveAccessibleDescription(/Escribe los apellidos del jugador\./);
    expect(api.createPlayer).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.getByRole('list', { name: 'Jugadores' })).toBeInTheDocument();
  });

  it('puts a rule the API reports next to its field', async () => {
    api.createPlayer.mockRejectedValueOnce(
      new ApiError({
        status: 400,
        code: 'VALIDATION_FAILED',
        details: { fields: [{ field: 'lastName', constraints: ['maxLength'] }] },
      }),
    );
    const user = await openCreateForm();
    await user.type(screen.getByLabelText('Nombre'), 'Jugador');
    await user.type(screen.getByLabelText('Apellidos'), 'Prueba');

    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    await waitFor(() => {
      expect(screen.getByLabelText('Apellidos')).toHaveFocus();
    });
    expect(screen.getByLabelText('Apellidos')).toHaveAccessibleDescription(/Puede tener hasta 80 caracteres\./);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('sends only one create for two clicks before the page updates', async () => {
    const user = await openCreateForm();
    await user.type(screen.getByLabelText('Nombre'), 'Jugador');
    await user.type(screen.getByLabelText('Apellidos'), 'Prueba');
    const save = screen.getByRole('button', { name: 'Guardar' });

    // Both clicks inside one act: the second one runs before React renders the disabled button.
    act(() => {
      save.click();
      save.click();
    });

    expect(await screen.findByText('Se agregó a «Jugador Prueba».')).toBeInTheDocument();
    expect(api.createPlayer).toHaveBeenCalledTimes(1);
  });

  it('shows a scorer the list and the search, without a create action', async () => {
    renderAppRoute(LIST_PATH, 'es', signedInAs('scorer'));

    expect(await screen.findByRole('list', { name: 'Jugadores' })).toBeInTheDocument();
    expect(screen.getByRole('searchbox')).toBeInTheDocument();
    expect(screen.getByText('Puedes consultar los jugadores; solo la directiva puede cambiarlos.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Nuevo jugador' })).not.toBeInTheDocument();
  });

  it('shows the screen in english', async () => {
    renderAppRoute(LIST_PATH, 'en', signedInAs('board'));

    expect(await screen.findByRole('heading', { level: 1, name: 'Players' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New player' })).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: /Bats: Left · Throws: Right/ })).toBeInTheDocument();
  });
});

describe('player page', () => {
  it('shows the player and the way back to the list', async () => {
    const user = userEvent.setup();
    const { router } = renderAppRoute(`${LIST_PATH}/${DOS.id}`, 'es', signedInAs('board'));

    expect(await screen.findByRole('heading', { level: 1, name: 'Jugador Prueba Dos' })).toBeInTheDocument();
    expect(screen.getAllByText('Sin especificar')).toHaveLength(2);
    await waitFor(() => {
      expect(document.title).toBe('Jugador Prueba Dos — Pokbol');
    });
    await user.click(screen.getByRole('link', { name: 'Volver a los jugadores' }));
    expect(router.state.location.pathname).toBe(LIST_PATH);
  });

  it('shows the translated PLAYER_NOT_FOUND', async () => {
    renderAppRoute(`${LIST_PATH}/665f1c2a9b1e8a00eeeeffff`, 'es', signedInAs('board'));

    expect(await screen.findByRole('alert')).toHaveTextContent('No encontramos al jugador en esta liga.');
    expect(screen.queryByRole('button', { name: 'Editar' })).not.toBeInTheDocument();
  });

  it('saves only what changed, and a second edit starts from the saved revision', async () => {
    const user = await openEditForm();

    await retype(user, 'Apellidos', 'Prueba Cambiado');
    await user.selectOptions(screen.getByLabelText('Batea (opcional)'), 'Sin especificar');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    const message = await screen.findByText('Se guardaron los datos de «Jugador Prueba Cambiado».');
    expect(message.closest('[role="status"]')).toHaveFocus();
    expect(screen.getByRole('heading', { level: 1, name: 'Jugador Prueba Cambiado' })).toBeInTheDocument();
    expect(api.updatePlayer).toHaveBeenLastCalledWith(expect.anything(), FAKE_ORGANIZATION_ID, UNO.id, {
      revision: 1,
      lastName: 'Prueba Cambiado',
      bats: '',
    });

    await user.click(screen.getByRole('button', { name: 'Editar' }));
    expect(screen.queryByText(/Se guardaron los datos/)).not.toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Lanza (opcional)'), 'Zurdo');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(await screen.findByText('Se guardaron los datos de «Jugador Prueba Cambiado».')).toBeInTheDocument();
    expect(api.updatePlayer).toHaveBeenLastCalledWith(expect.anything(), FAKE_ORGANIZATION_ID, UNO.id, {
      revision: 2,
      throws: 'left',
    });
  });

  it('explains a revision conflict, keeps what was typed, and shows the current data on cancel', async () => {
    const user = await openEditForm();
    await retype(user, 'Apellidos', 'Prueba Mio');
    // Another tab saves first.
    players = [{ ...UNO, lastName: 'Prueba Ajeno', revision: 2 }];

    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(CONFLICT);
    expect(screen.getByLabelText('Apellidos')).toHaveValue('Prueba Mio');
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeEnabled();

    await user.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Jugador Prueba Ajeno' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Editar' }));
    await retype(user, 'Apellidos', 'Prueba Mio');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(await screen.findByText('Se guardaron los datos de «Jugador Prueba Mio».')).toBeInTheDocument();
  });

  it('shows the current data when the original value is typed back after a conflict', async () => {
    const user = await openEditForm();
    await retype(user, 'Apellidos', 'Prueba Mio');
    players = [{ ...UNO, lastName: 'Prueba Ajeno', revision: 2 }];
    await user.click(screen.getByRole('button', { name: 'Guardar' }));
    await screen.findByRole('alert');

    await retype(user, 'Apellidos', UNO.lastName);
    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Jugador Prueba Ajeno' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Editar' })).toBeInTheDocument();
    expect(api.updatePlayer).toHaveBeenCalledTimes(1);
  });

  it('closes the form without a request when nothing changed', async () => {
    const user = await openEditForm();

    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(await screen.findByRole('button', { name: 'Editar' })).toBeInTheDocument();
    expect(api.updatePlayer).not.toHaveBeenCalled();
    expect(screen.queryByText(/Se guardaron los datos/)).not.toBeInTheDocument();
  });

  it('shows a scorer the player without an edit action', async () => {
    renderAppRoute(UNO_PATH, 'es', signedInAs('scorer'));

    expect(await screen.findByRole('heading', { level: 1, name: 'Jugador Prueba Uno' })).toBeInTheDocument();
    expect(screen.getByText('Zurdo')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Editar' })).not.toBeInTheDocument();
  });
});
