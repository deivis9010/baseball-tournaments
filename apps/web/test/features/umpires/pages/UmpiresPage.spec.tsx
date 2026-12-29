import type {
  CreateUmpireRequest,
  UmpireResponse,
  UpdateUmpireRequest,
} from '@baseball-tournaments/contracts/baseball';
import type { PaginatedResponse } from '@baseball-tournaments/contracts/core';
import { act, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../../../src/core/http/api-error';
import type { UmpirePageQuery } from '../../../../src/features/umpires/services/umpires-api';
import { renderAppRoute } from '../../../app/render-app-route';
import { buildMe, buildMembership, FAKE_ORGANIZATION_ID } from '../../../builders/me-response';
import { buildUmpire } from '../../../builders/umpire-response';
import { createFakeSession } from '../../../helpers/fake-session';

const api = vi.hoisted(() => ({
  fetchUmpirePage:
    vi.fn<(client: unknown, leagueId: string, query: UmpirePageQuery) => Promise<PaginatedResponse<UmpireResponse>>>(),
  createUmpire: vi.fn<(client: unknown, leagueId: string, body: CreateUmpireRequest) => Promise<UmpireResponse>>(),
  updateUmpire:
    vi.fn<(client: unknown, leagueId: string, id: string, body: UpdateUmpireRequest) => Promise<UmpireResponse>>(),
}));

// The real routes and page, with the umpire API calls replaced: no network.
vi.mock('../../../../src/features/umpires/services/umpires-api', () => api);

const PATH = `/admin/leagues/${FAKE_ORGANIZATION_ID}/umpires`;

const UNO = buildUmpire({ id: '665f1c2a9b1e8a00dddd0001', name: 'Fake Umpire Uno' });
const DOS = buildUmpire({ id: '665f1c2a9b1e8a00dddd0002', name: 'Fake Umpire Dos', active: false });

/** An in-memory list behind the mocked API, so a change shows up on the next list read. */
let umpires: UmpireResponse[] = [];

function serveUmpires() {
  api.fetchUmpirePage.mockImplementation((_client, _leagueId, { page, limit, filter }) => {
    const matching = umpires.filter(({ active }) => filter === 'all' || active === (filter === 'active'));
    return Promise.resolve({
      items: matching.slice((page - 1) * limit, page * limit),
      total: matching.length,
      page,
      limit,
    });
  });
  api.createUmpire.mockImplementation((_client, _leagueId, body) => {
    const created = buildUmpire({ id: '665f1c2a9b1e8a00dddd0099', ...body });
    umpires = [...umpires, created];
    return Promise.resolve(created);
  });
  api.updateUmpire.mockImplementation((_client, _leagueId, id, body) => {
    const current = umpires.find((umpire) => umpire.id === id) ?? buildUmpire({ id });
    const updated: UmpireResponse = { ...current, ...body };
    umpires = umpires.map((umpire) => (umpire.id === id ? updated : umpire));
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
  await user.click(await screen.findByRole('button', { name: 'Nuevo árbitro' }));
  return user;
}

describe('umpires page', () => {
  beforeEach(() => {
    umpires = [UNO, DOS];
    serveUmpires();
  });

  afterEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    document.documentElement.lang = '';
    document.title = '';
  });

  it('lists the umpires of the league, the inactive ones marked in text', async () => {
    renderAppRoute(PATH, 'es', signedInAs('board'));

    const list = await screen.findByRole('list', { name: 'Árbitros' });

    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('Fake Umpire Uno');
    expect(items[0]).not.toHaveTextContent('Inactivo');
    expect(items[1]).toHaveTextContent('Fake Umpire Dos Inactivo');
    await waitFor(() => {
      expect(document.title).toBe('Árbitros — Pokbol');
    });
  });

  it('asks only for the inactive ones with the filter', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await screen.findByRole('list', { name: 'Árbitros' });

    await user.selectOptions(screen.getByLabelText('Mostrar'), 'Inactivos');

    await waitFor(() => {
      expect(within(screen.getByRole('list', { name: 'Árbitros' })).getAllByRole('listitem')).toHaveLength(1);
    });
    expect(api.fetchUmpirePage).toHaveBeenLastCalledWith(
      expect.anything(),
      FAKE_ORGANIZATION_ID,
      { page: 1, limit: 20, filter: 'inactive' },
      expect.anything(),
    );
  });

  it('asks for the active ones from the first page when the filter changes on a later page', async () => {
    const user = userEvent.setup();
    umpires = Array.from({ length: 21 }, (_, index) =>
      buildUmpire({
        id: `665f1c2a9b1e8a00eeee${String(index).padStart(4, '0')}`,
        name: `Fake Umpire ${String(index + 1)}`,
        active: index !== 0,
      }),
    );
    renderAppRoute(PATH, 'es', signedInAs('scorer'));
    const pagination = await screen.findByRole('navigation', { name: 'Páginas de árbitros' });
    await user.click(within(pagination).getByRole('button', { name: 'Siguiente' }));
    await screen.findByText('Página 2 de 2');

    await user.selectOptions(screen.getByLabelText('Mostrar'), 'Activos');

    await waitFor(() => {
      expect(within(screen.getByRole('list', { name: 'Árbitros' })).getAllByRole('listitem')).toHaveLength(20);
    });
    expect(api.fetchUmpirePage).toHaveBeenLastCalledWith(
      expect.anything(),
      FAKE_ORGANIZATION_ID,
      { page: 1, limit: 20, filter: 'active' },
      expect.anything(),
    );
    expect(screen.queryByText('Fake Umpire 1')).not.toBeInTheDocument();
  });

  it('says so when there are no umpires', async () => {
    umpires = [];
    renderAppRoute(PATH, 'es', signedInAs('board'));

    expect(await screen.findByText('No hay árbitros que mostrar.')).toBeInTheDocument();
  });

  it('shows the error of the list and loads it again on retry', async () => {
    const user = userEvent.setup();
    api.fetchUmpirePage.mockRejectedValueOnce(new ApiError({ status: 200, code: 'UNEXPECTED_RESPONSE' }));
    renderAppRoute(PATH, 'es', signedInAs('board'));

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Intentar de nuevo' }));

    expect(await screen.findByRole('list', { name: 'Árbitros' })).toBeInTheDocument();
  });

  it('pages through the list with previous and next', async () => {
    const user = userEvent.setup();
    umpires = Array.from({ length: 21 }, (_, index) =>
      buildUmpire({
        id: `665f1c2a9b1e8a00dddd${String(index).padStart(4, '0')}`,
        name: `Fake Umpire ${String(index + 1)}`,
      }),
    );
    renderAppRoute(PATH, 'es', signedInAs('scorer'));
    const pagination = await screen.findByRole('navigation', { name: 'Páginas de árbitros' });

    await user.click(within(pagination).getByRole('button', { name: 'Siguiente' }));

    expect(await screen.findByText('Página 2 de 2')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Anterior' }));
    expect(await screen.findByText('Página 1 de 2')).toBeInTheDocument();
  });

  it('creates an umpire with only a name, saying no personal data belongs there', async () => {
    const user = await openCreateForm();
    expect(screen.getByRole('heading', { level: 2, name: 'Nuevo árbitro' })).toHaveFocus();
    const name = screen.getByLabelText('Nombre');
    expect(name).toHaveAccessibleDescription(/Solo el nombre; sin teléfono ni datos personales\./);
    expect(screen.getAllByRole('textbox')).toHaveLength(1);

    await user.type(name, ' Fake Umpire Tres ');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(await screen.findByText('Se creó el árbitro «Fake Umpire Tres».')).toBeInTheDocument();
    expect(await screen.findByRole('list', { name: 'Árbitros' })).toHaveTextContent('Fake Umpire Tres');
    expect(api.createUmpire).toHaveBeenCalledWith(expect.anything(), FAKE_ORGANIZATION_ID, {
      name: 'Fake Umpire Tres',
    });
  });

  it('asks for a name before sending', async () => {
    const user = await openCreateForm();

    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    const name = screen.getByLabelText('Nombre');
    expect(name).toHaveFocus();
    expect(name).toHaveAttribute('aria-invalid', 'true');
    expect(name).toHaveAccessibleDescription(/Escribe el nombre del árbitro\./);
    expect(api.createUmpire).not.toHaveBeenCalled();
  });

  it('shows the translated UMPIRE_NAME_TAKEN and keeps the form', async () => {
    api.createUmpire.mockRejectedValueOnce(new ApiError({ status: 409, code: 'UMPIRE_NAME_TAKEN' }));
    const user = await openCreateForm();

    await user.type(screen.getByLabelText('Nombre'), 'FAKE UMPIRE UNO');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Ya existe un árbitro con ese nombre. Elige otro.');
    expect(screen.getByLabelText('Nombre')).toHaveValue('FAKE UMPIRE UNO');
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeEnabled();
  });

  it('puts a name rule the API reports next to the field', async () => {
    api.createUmpire.mockRejectedValueOnce(
      new ApiError({
        status: 400,
        code: 'VALIDATION_FAILED',
        details: { fields: [{ field: 'name', constraints: ['maxLength'] }] },
      }),
    );
    const user = await openCreateForm();

    await user.type(screen.getByLabelText('Nombre'), 'Fake Umpire');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    const name = await screen.findByLabelText('Nombre');
    await waitFor(() => {
      expect(name).toHaveFocus();
    });
    expect(name).toHaveAccessibleDescription(/hasta 80 caracteres\./);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('sends only one create for two clicks before the page updates', async () => {
    const user = await openCreateForm();
    await user.type(screen.getByLabelText('Nombre'), 'Fake Umpire Tres');
    const save = screen.getByRole('button', { name: 'Guardar' });

    // Both clicks inside one act: the second one runs before React renders the disabled button.
    act(() => {
      save.click();
      save.click();
    });

    expect(await screen.findByText('Se creó el árbitro «Fake Umpire Tres».')).toBeInTheDocument();
    expect(api.createUmpire).toHaveBeenCalledTimes(1);
  });

  it('renames an umpire', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await screen.findByRole('list', { name: 'Árbitros' });

    await user.click(
      within(screen.getByRole('group', { name: 'Fake Umpire Uno' })).getByRole('button', { name: 'Editar' }),
    );
    expect(screen.getByRole('heading', { level: 2, name: 'Editar árbitro' })).toHaveFocus();
    const name = screen.getByLabelText('Nombre');
    await user.clear(name);
    await user.type(name, 'Fake Umpire Cuatro');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(await screen.findByText('Se guardó el árbitro «Fake Umpire Cuatro».')).toBeInTheDocument();
    expect(api.updateUmpire).toHaveBeenCalledWith(expect.anything(), FAKE_ORGANIZATION_ID, UNO.id, {
      name: 'Fake Umpire Cuatro',
    });
  });

  it('closes the edit form without a request when nothing changed', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await screen.findByRole('list', { name: 'Árbitros' });

    await user.click(
      within(screen.getByRole('group', { name: 'Fake Umpire Uno' })).getByRole('button', { name: 'Editar' }),
    );
    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(await screen.findByRole('list', { name: 'Árbitros' })).toBeInTheDocument();
    expect(api.updateUmpire).not.toHaveBeenCalled();
  });

  it('cancels the create form and goes back to the list', async () => {
    const user = await openCreateForm();

    await user.click(screen.getByRole('button', { name: 'Cancelar' }));

    expect(screen.getByRole('list', { name: 'Árbitros' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 2 })).not.toBeInTheDocument();
  });

  it('deactivates and reactivates an umpire, offering no delete', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await screen.findByRole('list', { name: 'Árbitros' });
    expect(screen.queryByRole('button', { name: 'Eliminar' })).not.toBeInTheDocument();

    await user.click(
      within(screen.getByRole('group', { name: 'Fake Umpire Uno' })).getByRole('button', { name: 'Desactivar' }),
    );
    expect(await screen.findByText('Se desactivó el árbitro «Fake Umpire Uno».')).toBeInTheDocument();
    await user.click(
      within(await screen.findByRole('group', { name: 'Fake Umpire Uno' })).getByRole('button', { name: 'Reactivar' }),
    );

    expect(await screen.findByText('Se reactivó el árbitro «Fake Umpire Uno».')).toBeInTheDocument();
    expect(api.updateUmpire).toHaveBeenNthCalledWith(1, expect.anything(), FAKE_ORGANIZATION_ID, UNO.id, {
      active: false,
    });
    expect(api.updateUmpire).toHaveBeenNthCalledWith(2, expect.anything(), FAKE_ORGANIZATION_ID, UNO.id, {
      active: true,
    });
  });

  it('shows the error of a failed deactivation in the item', async () => {
    const user = userEvent.setup();
    api.updateUmpire.mockRejectedValueOnce(new ApiError({ status: 404, code: 'UMPIRE_NOT_FOUND' }));
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await screen.findByRole('list', { name: 'Árbitros' });

    await user.click(
      within(screen.getByRole('group', { name: 'Fake Umpire Uno' })).getByRole('button', { name: 'Desactivar' }),
    );

    expect(await within(itemOf('Fake Umpire Uno')).findByRole('alert')).toHaveTextContent(
      'No encontramos al árbitro en esta liga.',
    );
    expect(within(itemOf('Fake Umpire Uno')).getByRole('button', { name: 'Desactivar' })).toBeEnabled();
  });

  it('shows a scorer the list read-only', async () => {
    renderAppRoute(PATH, 'es', signedInAs('scorer'));

    const list = await screen.findByRole('list', { name: 'Árbitros' });

    expect(screen.getByText('Puedes consultar los árbitros; solo la directiva puede cambiarlos.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Nuevo árbitro' })).not.toBeInTheDocument();
    expect(within(list).queryAllByRole('button')).toHaveLength(0);
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
  });

  it('shows the screen in english', async () => {
    renderAppRoute(PATH, 'en', signedInAs('board'));

    expect(await screen.findByRole('heading', { level: 1, name: 'Umpires' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New umpire' })).toBeInTheDocument();
    expect(itemOf('Fake Umpire Dos')).toHaveTextContent('Inactive');
  });
});
