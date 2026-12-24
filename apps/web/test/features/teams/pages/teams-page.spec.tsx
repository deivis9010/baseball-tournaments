import type { CreateTeamRequest, TeamResponse, UpdateTeamRequest } from '@baseball-tournaments/contracts/baseball';
import type { PaginatedResponse } from '@baseball-tournaments/contracts/core';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../../../src/core/http/api-error';
import type { TeamPageQuery } from '../../../../src/features/teams/services/teams-api';
import { renderAppRoute } from '../../../app/render-app-route';
import { buildMe, buildMembership, FAKE_ORGANIZATION_ID } from '../../../builders/me-response';
import { buildTeam } from '../../../builders/team-response';
import { createFakeSession } from '../../../helpers/fake-session';

const api = vi.hoisted(() => ({
  fetchTeamPage:
    vi.fn<(client: unknown, leagueId: string, query: TeamPageQuery) => Promise<PaginatedResponse<TeamResponse>>>(),
  createTeam: vi.fn<(client: unknown, leagueId: string, body: CreateTeamRequest) => Promise<TeamResponse>>(),
  updateTeam:
    vi.fn<(client: unknown, leagueId: string, id: string, body: UpdateTeamRequest) => Promise<TeamResponse>>(),
}));

// The real routes and page, with the team API calls replaced: no network.
vi.mock('../../../../src/features/teams/services/teams-api', () => api);

const PATH = `/admin/leagues/${FAKE_ORGANIZATION_ID}/teams`;

const LIONS = buildTeam({
  id: '665f1c2a9b1e8a00dddd0001',
  name: 'Fake Lions',
  slug: 'fake-lions',
  colors: { primary: '#aa0000', secondary: '#ffffff' },
});
const TIGERS = buildTeam({
  id: '665f1c2a9b1e8a00dddd0002',
  name: 'Fake Tigers',
  slug: 'fake-tigers',
  colors: { primary: '#00aa00' },
  active: false,
});

/** An in-memory list behind the mocked API, so a change shows up on the next list read. */
let teams: TeamResponse[] = [];

function serveTeams() {
  api.fetchTeamPage.mockImplementation((_client, _leagueId, { page, limit, filter }) => {
    const matching = teams.filter(({ active }) => filter === 'all' || active === (filter === 'active'));
    return Promise.resolve({
      items: matching.slice((page - 1) * limit, page * limit),
      total: matching.length,
      page,
      limit,
    });
  });
  api.createTeam.mockImplementation((_client, _leagueId, body) => {
    const created = buildTeam({ id: '665f1c2a9b1e8a00dddd0099', ...body });
    teams = [...teams, created];
    return Promise.resolve(created);
  });
  api.updateTeam.mockImplementation((_client, _leagueId, id, body) => {
    const current = teams.find((team) => team.id === id) ?? buildTeam({ id });
    const updated = { ...current, ...body };
    teams = teams.map((team) => (team.id === id ? updated : team));
    return Promise.resolve(updated);
  });
}

function signedInAs(role: 'board' | 'scorer') {
  return createFakeSession({ me: buildMe({ memberships: [buildMembership({ role })] }) }).controller;
}

function itemOf(name: string): HTMLElement {
  const item = screen.getByText(name).closest('li');
  if (item === null) {
    throw new Error(`No list item for ${name}.`);
  }
  return item;
}

async function openCreateForm() {
  const user = userEvent.setup();
  renderAppRoute(PATH, 'es', signedInAs('board'));
  await user.click(await screen.findByRole('button', { name: 'Nuevo equipo' }));
  return user;
}

async function openEditForm(name: string) {
  const user = userEvent.setup();
  renderAppRoute(PATH, 'es', signedInAs('board'));
  await screen.findByRole('list', { name: 'Equipos' });
  await user.click(within(screen.getByRole('group', { name })).getByRole('button', { name: 'Editar' }));
  return user;
}

describe('teams page', () => {
  beforeEach(() => {
    teams = [LIONS, TIGERS];
    serveTeams();
  });

  afterEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    document.documentElement.lang = '';
    document.title = '';
  });

  it('lists the teams with their colors named in text, the inactive ones marked in text', async () => {
    renderAppRoute(PATH, 'es', signedInAs('board'));

    const list = await screen.findByRole('list', { name: 'Equipos' });

    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('Fake Lions');
    expect(items[0]).toHaveTextContent('fake-lions');
    expect(items[0]).not.toHaveTextContent('Inactivo');
    expect(items[1]).toHaveTextContent('Fake Tigers Inactivo');
    const primary = within(itemOf('Fake Lions')).getByRole('img', { name: 'Color principal: #aa0000' });
    expect(primary).toHaveStyle({ backgroundColor: '#aa0000' });
    expect(within(itemOf('Fake Lions')).getByRole('img', { name: 'Color secundario: #ffffff' })).toBeInTheDocument();
    expect(within(itemOf('Fake Tigers')).getAllByRole('img')).toHaveLength(1);
    await waitFor(() => {
      expect(document.title).toBe('Equipos — Pokbol');
    });
  });

  it('draws no swatch for a color that is not a valid hex value', async () => {
    teams = [buildTeam({ name: 'Fake Odd', colors: { primary: 'red', secondary: 'url(x)' } })];
    renderAppRoute(PATH, 'es', signedInAs('board'));

    await screen.findByRole('list', { name: 'Equipos' });

    expect(within(itemOf('Fake Odd')).queryByRole('img')).not.toBeInTheDocument();
  });

  it('asks only for the active or the inactive ones with the filter', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await screen.findByRole('list', { name: 'Equipos' });

    await user.selectOptions(screen.getByLabelText('Mostrar'), 'Activos');

    await waitFor(() => {
      expect(within(screen.getByRole('list', { name: 'Equipos' })).getAllByRole('listitem')).toHaveLength(1);
    });
    expect(api.fetchTeamPage).toHaveBeenLastCalledWith(
      expect.anything(),
      FAKE_ORGANIZATION_ID,
      { page: 1, limit: 20, filter: 'active' },
      expect.anything(),
    );
  });

  it('says so when there are no teams', async () => {
    teams = [];
    renderAppRoute(PATH, 'es', signedInAs('board'));

    expect(await screen.findByText('No hay equipos que mostrar.')).toBeInTheDocument();
  });

  it('shows the error of the list and loads it again on retry', async () => {
    const user = userEvent.setup();
    api.fetchTeamPage.mockRejectedValueOnce(new ApiError({ status: 0, code: 'NETWORK_ERROR' }));
    renderAppRoute(PATH, 'es', signedInAs('board'));

    expect(await screen.findByRole('alert')).toHaveTextContent('No hay conexión con el servidor.');
    await user.click(screen.getByRole('button', { name: 'Intentar de nuevo' }));

    expect(await screen.findByRole('list', { name: 'Equipos' })).toBeInTheDocument();
  });

  it('pages through the list with previous and next', async () => {
    const user = userEvent.setup();
    teams = Array.from({ length: 21 }, (_, index) =>
      buildTeam({ id: `665f1c2a9b1e8a00dddd${String(index).padStart(4, '0')}`, name: `Fake ${String(index + 1)}` }),
    );
    renderAppRoute(PATH, 'es', signedInAs('scorer'));
    const pagination = await screen.findByRole('navigation', { name: 'Páginas de equipos' });

    await user.click(within(pagination).getByRole('button', { name: 'Siguiente' }));

    expect(await screen.findByText('Página 2 de 2')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Anterior' }));
    expect(await screen.findByText('Página 1 de 2')).toBeInTheDocument();
  });

  it('creates a team, the picker and the hex field kept in sync', async () => {
    const user = await openCreateForm();
    expect(screen.getByRole('heading', { level: 2, name: 'Nuevo equipo' })).toHaveFocus();

    await user.type(screen.getByLabelText('Nombre'), ' Fake Eagles ');
    await user.type(screen.getByLabelText('Identificador'), 'fake-eagles');
    fireEvent.change(screen.getByLabelText('Elegir el color principal'), { target: { value: '#123abc' } });
    expect(screen.getByLabelText('Color principal')).toHaveValue('#123abc');
    await user.type(screen.getByLabelText('Color secundario (opcional)'), '#FFCC00');
    expect(screen.getByLabelText('Elegir el color secundario')).toHaveValue('#ffcc00');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(await screen.findByText('Se creó el equipo «Fake Eagles».')).toBeInTheDocument();
    expect(await screen.findByRole('list', { name: 'Equipos' })).toHaveTextContent('Fake Eagles');
    expect(api.createTeam).toHaveBeenCalledWith(expect.anything(), FAKE_ORGANIZATION_ID, {
      name: 'Fake Eagles',
      slug: 'fake-eagles',
      colors: { primary: '#123abc', secondary: '#ffcc00' },
    });
  });

  it('never gives the picker an invalid typed color', async () => {
    const user = await openEditForm('Fake Lions');
    const hex = screen.getByLabelText('Color principal');

    await user.clear(hex);
    await user.type(hex, '#12345');

    expect(screen.getByLabelText('Elegir el color principal')).toHaveValue('#000000');
    await user.type(hex, '6');
    expect(screen.getByLabelText('Elegir el color principal')).toHaveValue('#123456');
  });

  it.each(['#12345', 'red'])('rejects the color %j before sending, next to its field', async (color) => {
    const user = await openCreateForm();
    await user.type(screen.getByLabelText('Nombre'), 'Fake Eagles');
    await user.type(screen.getByLabelText('Identificador'), 'fake-eagles');

    await user.clear(screen.getByLabelText('Color principal'));
    await user.type(screen.getByLabelText('Color principal'), color);
    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    const primary = screen.getByLabelText('Color principal');
    expect(primary).toHaveFocus();
    expect(primary).toHaveAttribute('aria-invalid', 'true');
    expect(primary).toHaveAccessibleDescription(/Escribe el color como # y seis dígitos hexadecimales/);
    expect(api.createTeam).not.toHaveBeenCalled();
  });

  it('asks for a name and an identifier before sending', async () => {
    const user = await openCreateForm();

    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(screen.getByLabelText('Nombre')).toHaveFocus();
    expect(screen.getByLabelText('Nombre')).toHaveAccessibleDescription(/Escribe el nombre del equipo\./);
    expect(screen.getByLabelText('Identificador')).toHaveAccessibleDescription(/Escribe el identificador del equipo\./);
    expect(api.createTeam).not.toHaveBeenCalled();
  });

  it('shows the translated TEAM_SLUG_TAKEN and keeps the form', async () => {
    api.createTeam.mockRejectedValueOnce(new ApiError({ status: 409, code: 'TEAM_SLUG_TAKEN' }));
    const user = await openCreateForm();

    await user.type(screen.getByLabelText('Nombre'), 'Fake Eagles');
    await user.type(screen.getByLabelText('Identificador'), 'fake-lions');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Ya existe un equipo con ese identificador. Elige otro.',
    );
    expect(screen.getByLabelText('Identificador')).toHaveValue('fake-lions');
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeEnabled();
  });

  it('shows the translated TEAM_NAME_TAKEN', async () => {
    api.createTeam.mockRejectedValueOnce(new ApiError({ status: 409, code: 'TEAM_NAME_TAKEN' }));
    const user = await openCreateForm();

    await user.type(screen.getByLabelText('Nombre'), 'FAKE LIONS');
    await user.type(screen.getByLabelText('Identificador'), 'fake-lions-2');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Ya existe un equipo con ese nombre. Elige otro.');
  });

  it('puts a color rule the API reports next to its field', async () => {
    api.updateTeam.mockRejectedValueOnce(
      new ApiError({
        status: 400,
        code: 'VALIDATION_FAILED',
        details: { fields: [{ field: 'colors.secondary', constraints: ['matches'] }] },
      }),
    );
    const user = await openEditForm('Fake Lions');

    await user.clear(screen.getByLabelText('Nombre'));
    await user.type(screen.getByLabelText('Nombre'), 'Fake Lions B');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    const secondary = await screen.findByLabelText('Color secundario (opcional)');
    await waitFor(() => {
      expect(secondary).toHaveFocus();
    });
    expect(secondary).toHaveAttribute('aria-invalid', 'true');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('sends only one create for two clicks before the page updates', async () => {
    const user = await openCreateForm();
    await user.type(screen.getByLabelText('Nombre'), 'Fake Eagles');
    await user.type(screen.getByLabelText('Identificador'), 'fake-eagles');
    const save = screen.getByRole('button', { name: 'Guardar' });

    // Both clicks inside one act: the second one runs before React renders the disabled button.
    act(() => {
      save.click();
      save.click();
    });

    expect(await screen.findByText('Se creó el equipo «Fake Eagles».')).toBeInTheDocument();
    expect(api.createTeam).toHaveBeenCalledTimes(1);
  });

  it('removes the secondary color by sending the colors without it', async () => {
    const user = await openEditForm('Fake Lions');

    await user.clear(screen.getByLabelText('Color secundario (opcional)'));
    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(await screen.findByText('Se guardó el equipo «Fake Lions».')).toBeInTheDocument();
    expect(api.updateTeam).toHaveBeenCalledWith(expect.anything(), FAKE_ORGANIZATION_ID, LIONS.id, {
      colors: { primary: '#aa0000' },
    });
  });

  it('closes the edit form without a request when nothing changed', async () => {
    const user = await openEditForm('Fake Lions');

    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(await screen.findByRole('list', { name: 'Equipos' })).toBeInTheDocument();
    expect(api.updateTeam).not.toHaveBeenCalled();
  });

  it('cancels the create form and goes back to the list', async () => {
    const user = await openCreateForm();

    await user.click(screen.getByRole('button', { name: 'Cancelar' }));

    expect(screen.getByRole('list', { name: 'Equipos' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 2 })).not.toBeInTheDocument();
  });

  it('reactivates and deactivates a team, offering no delete', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await screen.findByRole('list', { name: 'Equipos' });
    expect(screen.queryByRole('button', { name: 'Eliminar' })).not.toBeInTheDocument();

    await user.click(
      within(screen.getByRole('group', { name: 'Fake Tigers' })).getByRole('button', { name: 'Reactivar' }),
    );
    expect(await screen.findByText('Se reactivó el equipo «Fake Tigers».')).toBeInTheDocument();
    await user.click(
      within(await screen.findByRole('group', { name: 'Fake Tigers' })).getByRole('button', { name: 'Desactivar' }),
    );

    expect(await screen.findByText('Se desactivó el equipo «Fake Tigers».')).toBeInTheDocument();
    expect(api.updateTeam).toHaveBeenNthCalledWith(1, expect.anything(), FAKE_ORGANIZATION_ID, TIGERS.id, {
      active: true,
    });
    expect(api.updateTeam).toHaveBeenNthCalledWith(2, expect.anything(), FAKE_ORGANIZATION_ID, TIGERS.id, {
      active: false,
    });
  });

  it('shows the error of a failed deactivation in the item', async () => {
    const user = userEvent.setup();
    api.updateTeam.mockRejectedValueOnce(new ApiError({ status: 404, code: 'TEAM_NOT_FOUND' }));
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await screen.findByRole('list', { name: 'Equipos' });

    await user.click(
      within(screen.getByRole('group', { name: 'Fake Lions' })).getByRole('button', { name: 'Desactivar' }),
    );

    expect(await within(itemOf('Fake Lions')).findByRole('alert')).toHaveTextContent('No encontramos el equipo.');
  });

  it('links the board to the managers of each team', async () => {
    const user = userEvent.setup();
    const { router } = renderAppRoute(PATH, 'es', signedInAs('board'));

    await user.click(await screen.findByRole('link', { name: 'Managers de Fake Lions' }));

    expect(router.state.location.pathname).toBe(`${PATH}/${LIONS.id}/managers`);
  });

  it('shows a scorer the list read-only', async () => {
    renderAppRoute(PATH, 'es', signedInAs('scorer'));

    const list = await screen.findByRole('list', { name: 'Equipos' });

    expect(within(list).queryAllByRole('link')).toHaveLength(0);
    expect(screen.getByText('Puedes consultar los equipos; solo la directiva puede cambiarlos.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Nuevo equipo' })).not.toBeInTheDocument();
    expect(within(list).queryAllByRole('button')).toHaveLength(0);
  });

  it('shows the screen in english', async () => {
    renderAppRoute(PATH, 'en', signedInAs('board'));

    expect(await screen.findByRole('heading', { level: 1, name: 'Teams' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New team' })).toBeInTheDocument();
    expect(itemOf('Fake Tigers')).toHaveTextContent('Inactive');
    expect(screen.getByRole('img', { name: 'Primary color: #aa0000' })).toBeInTheDocument();
  });
});
