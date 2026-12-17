import type { CreateVenueRequest, UpdateVenueRequest, VenueResponse } from '@baseball-tournaments/contracts/baseball';
import type { PaginatedResponse } from '@baseball-tournaments/contracts/core';
import { act, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../../../src/core/http/api-error';
import type { VenuePageQuery } from '../../../../src/features/venues/services/venues-api';
import { renderAppRoute } from '../../../app/render-app-route';
import { buildMe, buildMembership, FAKE_ORGANIZATION_ID } from '../../../builders/me-response';
import { buildVenue } from '../../../builders/venue-response';
import { createFakeSession } from '../../../helpers/fake-session';

const api = vi.hoisted(() => ({
  fetchVenuePage:
    vi.fn<(client: unknown, leagueId: string, query: VenuePageQuery) => Promise<PaginatedResponse<VenueResponse>>>(),
  createVenue: vi.fn<(client: unknown, leagueId: string, body: CreateVenueRequest) => Promise<VenueResponse>>(),
  updateVenue:
    vi.fn<(client: unknown, leagueId: string, id: string, body: UpdateVenueRequest) => Promise<VenueResponse>>(),
}));

// The real routes and page, with the venue API calls replaced: no network.
vi.mock('../../../../src/features/venues/services/venues-api', () => api);

const PATH = `/admin/leagues/${FAKE_ORGANIZATION_ID}/venues`;

const BALLPARK = buildVenue({
  id: '665f1c2a9b1e8a00cccc0001',
  name: 'Fake Ballpark',
  address: 'Fake Street 1',
  location: { latitude: 20.97, longitude: -89.62 },
});
const FIELD = buildVenue({ id: '665f1c2a9b1e8a00cccc0002', name: 'Fake Field', active: false });

/** An in-memory list behind the mocked API, so a change shows up on the next list read. */
let venues: VenueResponse[] = [];

function serveVenues() {
  api.fetchVenuePage.mockImplementation((_client, _leagueId, { page, limit, filter }) => {
    const matching = venues.filter(({ active }) => filter === 'all' || active === (filter === 'active'));
    return Promise.resolve({
      items: matching.slice((page - 1) * limit, page * limit),
      total: matching.length,
      page,
      limit,
    });
  });
  api.createVenue.mockImplementation((_client, _leagueId, body) => {
    const created = buildVenue({ id: '665f1c2a9b1e8a00cccc0099', ...body });
    venues = [...venues, created];
    return Promise.resolve(created);
  });
  api.updateVenue.mockImplementation((_client, _leagueId, id, body) => {
    const current = venues.find((venue) => venue.id === id) ?? buildVenue({ id });
    const { location, address, ...rest } = body;
    const updated: VenueResponse = {
      ...current,
      ...rest,
      ...(address === undefined ? {} : { address }),
      ...(location === undefined || location === null ? {} : { location }),
    };
    venues = venues.map((venue) => (venue.id === id ? updated : venue));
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
  await user.click(await screen.findByRole('button', { name: 'Nuevo estadio' }));
  return user;
}

describe('venues page', () => {
  beforeEach(() => {
    venues = [BALLPARK, FIELD];
    serveVenues();
  });

  afterEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    document.documentElement.lang = '';
    document.title = '';
  });

  it('lists the venues of the league, the inactive ones marked in text', async () => {
    renderAppRoute(PATH, 'es', signedInAs('board'));

    const list = await screen.findByRole('list', { name: 'Estadios' });

    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('Fake Ballpark');
    expect(items[0]).toHaveTextContent('Fake Street 1');
    expect(items[0]).not.toHaveTextContent('Inactivo');
    expect(items[1]).toHaveTextContent('Fake Field Inactivo');
    await waitFor(() => {
      expect(document.title).toBe('Estadios — Pokbol');
    });
  });

  it('links a venue with a location to the map in a new tab, safely', async () => {
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await screen.findByRole('list', { name: 'Estadios' });

    const link = within(itemOf('Fake Ballpark')).getByRole('link', { name: /Ver en el mapa/ });

    expect(link).toHaveAttribute('href', 'https://www.openstreetmap.org/?mlat=20.97&mlon=-89.62#map=17/20.97/-89.62');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(link).toHaveAccessibleName('Ver en el mapa (se abre en una pestaña nueva)');
    expect(within(itemOf('Fake Field')).queryByRole('link')).not.toBeInTheDocument();
  });

  it('asks only for the active or the inactive ones with the filter', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await screen.findByRole('list', { name: 'Estadios' });

    await user.selectOptions(screen.getByLabelText('Mostrar'), 'Inactivos');

    await waitFor(() => {
      expect(within(screen.getByRole('list', { name: 'Estadios' })).getAllByRole('listitem')).toHaveLength(1);
    });
    expect(api.fetchVenuePage).toHaveBeenLastCalledWith(
      expect.anything(),
      FAKE_ORGANIZATION_ID,
      { page: 1, limit: 20, filter: 'inactive' },
      expect.anything(),
    );
  });

  it('says so when there are no venues', async () => {
    venues = [];
    renderAppRoute(PATH, 'es', signedInAs('board'));

    expect(await screen.findByText('No hay estadios que mostrar.')).toBeInTheDocument();
  });

  it('shows the error of the list and loads it again on retry', async () => {
    const user = userEvent.setup();
    api.fetchVenuePage.mockRejectedValueOnce(new ApiError({ status: 200, code: 'UNEXPECTED_RESPONSE' }));
    renderAppRoute(PATH, 'es', signedInAs('board'));

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Intentar de nuevo' }));

    expect(await screen.findByRole('list', { name: 'Estadios' })).toBeInTheDocument();
  });

  it('pages through the list with previous and next', async () => {
    const user = userEvent.setup();
    venues = Array.from({ length: 21 }, (_, index) =>
      buildVenue({ id: `665f1c2a9b1e8a00cccc${String(index).padStart(4, '0')}`, name: `Fake ${String(index + 1)}` }),
    );
    renderAppRoute(PATH, 'es', signedInAs('scorer'));
    const pagination = await screen.findByRole('navigation', { name: 'Páginas de estadios' });

    await user.click(within(pagination).getByRole('button', { name: 'Siguiente' }));

    expect(await screen.findByText('Página 2 de 2')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Anterior' }));
    expect(await screen.findByText('Página 1 de 2')).toBeInTheDocument();
  });

  it('creates a venue with its address and location', async () => {
    const user = await openCreateForm();
    expect(screen.getByRole('heading', { level: 2, name: 'Nuevo estadio' })).toHaveFocus();

    await user.type(screen.getByLabelText('Nombre'), ' Fake Park ');
    await user.type(screen.getByLabelText('Dirección (opcional)'), 'Fake Street 2');
    await user.type(screen.getByLabelText('Latitud'), '20,95');
    await user.type(screen.getByLabelText('Longitud'), '-89.6');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(await screen.findByText('Se creó el estadio «Fake Park».')).toBeInTheDocument();
    expect(await screen.findByRole('list', { name: 'Estadios' })).toHaveTextContent('Fake Park');
    expect(api.createVenue).toHaveBeenCalledWith(expect.anything(), FAKE_ORGANIZATION_ID, {
      name: 'Fake Park',
      address: 'Fake Street 2',
      location: { latitude: 20.95, longitude: -89.6 },
    });
  });

  it('asks for a name before sending', async () => {
    const user = await openCreateForm();

    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    const name = screen.getByLabelText('Nombre');
    expect(name).toHaveFocus();
    expect(name).toHaveAccessibleDescription(/Escribe el nombre del estadio\./);
    expect(api.createVenue).not.toHaveBeenCalled();
  });

  it('asks for both coordinates and puts the problem next to the missing one', async () => {
    const user = await openCreateForm();

    await user.type(screen.getByLabelText('Nombre'), 'Fake Park');
    await user.type(screen.getByLabelText('Latitud'), '20.95');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    const longitude = screen.getByLabelText('Longitud');
    expect(longitude).toHaveFocus();
    expect(longitude).toHaveAttribute('aria-invalid', 'true');
    expect(longitude).toHaveAccessibleDescription(/Escribe las dos coordenadas o deja ambas vacías\./);
    expect(api.createVenue).not.toHaveBeenCalled();
  });

  it('rejects a latitude out of range before sending', async () => {
    const user = await openCreateForm();

    await user.type(screen.getByLabelText('Nombre'), 'Fake Park');
    await user.type(screen.getByLabelText('Latitud'), '95');
    await user.type(screen.getByLabelText('Longitud'), '-89.6');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(screen.getByLabelText('Latitud')).toHaveAccessibleDescription(/entre -90 y 90\./);
    expect(api.createVenue).not.toHaveBeenCalled();
  });

  it('shows the translated VENUE_NAME_TAKEN and keeps the form', async () => {
    api.createVenue.mockRejectedValueOnce(new ApiError({ status: 409, code: 'VENUE_NAME_TAKEN' }));
    const user = await openCreateForm();

    await user.type(screen.getByLabelText('Nombre'), 'FAKE BALLPARK');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Ya existe un estadio con ese nombre. Elige otro.');
    expect(screen.getByLabelText('Nombre')).toHaveValue('FAKE BALLPARK');
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeEnabled();
  });

  it('puts a coordinate rule the API reports next to its field', async () => {
    api.createVenue.mockRejectedValueOnce(
      new ApiError({
        status: 400,
        code: 'VALIDATION_FAILED',
        details: { fields: [{ field: 'location.longitude', constraints: ['max'] }] },
      }),
    );
    const user = await openCreateForm();

    await user.type(screen.getByLabelText('Nombre'), 'Fake Park');
    await user.type(screen.getByLabelText('Latitud'), '1');
    await user.type(screen.getByLabelText('Longitud'), '2');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    const longitude = await screen.findByLabelText('Longitud');
    await waitFor(() => {
      expect(longitude).toHaveFocus();
    });
    expect(longitude).toHaveAccessibleDescription(/entre -180 y 180\./);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('sends only one create for two clicks before the page updates', async () => {
    const user = await openCreateForm();
    await user.type(screen.getByLabelText('Nombre'), 'Fake Park');
    const save = screen.getByRole('button', { name: 'Guardar' });

    // Both clicks inside one act: the second one runs before React renders the disabled button.
    act(() => {
      save.click();
      save.click();
    });

    expect(await screen.findByText('Se creó el estadio «Fake Park».')).toBeInTheDocument();
    expect(api.createVenue).toHaveBeenCalledTimes(1);
  });

  it('removes the address and the location of a venue', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await screen.findByRole('list', { name: 'Estadios' });

    await user.click(
      within(screen.getByRole('group', { name: 'Fake Ballpark' })).getByRole('button', { name: 'Editar' }),
    );
    expect(screen.getByLabelText('Latitud')).toHaveValue('20.97');
    await user.clear(screen.getByLabelText('Dirección (opcional)'));
    await user.clear(screen.getByLabelText('Latitud'));
    await user.clear(screen.getByLabelText('Longitud'));
    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(await screen.findByText('Se guardó el estadio «Fake Ballpark».')).toBeInTheDocument();
    expect(api.updateVenue).toHaveBeenCalledWith(expect.anything(), FAKE_ORGANIZATION_ID, BALLPARK.id, {
      address: '',
      location: null,
    });
  });

  it('closes the edit form without a request when nothing changed', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await screen.findByRole('list', { name: 'Estadios' });

    await user.click(
      within(screen.getByRole('group', { name: 'Fake Ballpark' })).getByRole('button', { name: 'Editar' }),
    );
    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(await screen.findByRole('list', { name: 'Estadios' })).toBeInTheDocument();
    expect(api.updateVenue).not.toHaveBeenCalled();
  });

  it('cancels the create form and goes back to the list', async () => {
    const user = await openCreateForm();

    await user.click(screen.getByRole('button', { name: 'Cancelar' }));

    expect(screen.getByRole('list', { name: 'Estadios' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 2 })).not.toBeInTheDocument();
  });

  it('deactivates and reactivates a venue, offering no delete', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await screen.findByRole('list', { name: 'Estadios' });
    expect(screen.queryByRole('button', { name: 'Eliminar' })).not.toBeInTheDocument();

    await user.click(
      within(screen.getByRole('group', { name: 'Fake Ballpark' })).getByRole('button', { name: 'Desactivar' }),
    );
    expect(await screen.findByText('Se desactivó el estadio «Fake Ballpark».')).toBeInTheDocument();
    await user.click(
      within(await screen.findByRole('group', { name: 'Fake Ballpark' })).getByRole('button', { name: 'Reactivar' }),
    );

    expect(await screen.findByText('Se reactivó el estadio «Fake Ballpark».')).toBeInTheDocument();
    expect(api.updateVenue).toHaveBeenNthCalledWith(1, expect.anything(), FAKE_ORGANIZATION_ID, BALLPARK.id, {
      active: false,
    });
    expect(api.updateVenue).toHaveBeenNthCalledWith(2, expect.anything(), FAKE_ORGANIZATION_ID, BALLPARK.id, {
      active: true,
    });
  });

  it('shows the error of a failed deactivation in the item', async () => {
    const user = userEvent.setup();
    api.updateVenue.mockRejectedValueOnce(new ApiError({ status: 404, code: 'VENUE_NOT_FOUND' }));
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await screen.findByRole('list', { name: 'Estadios' });

    await user.click(
      within(screen.getByRole('group', { name: 'Fake Ballpark' })).getByRole('button', { name: 'Desactivar' }),
    );

    expect(await within(itemOf('Fake Ballpark')).findByRole('alert')).toHaveTextContent('No encontramos el estadio.');
    expect(within(itemOf('Fake Ballpark')).getByRole('button', { name: 'Desactivar' })).toBeEnabled();
  });

  it('goes back a page when deactivating hides the only venue of the last page', async () => {
    const user = userEvent.setup();
    venues = Array.from({ length: 21 }, (_, index) =>
      buildVenue({ id: `665f1c2a9b1e8a00cccc${String(index).padStart(4, '0')}`, name: `Fake ${String(index + 1)}` }),
    );
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await screen.findByRole('list', { name: 'Estadios' });
    await user.selectOptions(screen.getByLabelText('Mostrar'), 'Activos');
    await user.click(await screen.findByRole('button', { name: 'Siguiente' }));
    await screen.findByText('Página 2 de 2');

    await user.click(
      within(screen.getByRole('group', { name: 'Fake 21' })).getByRole('button', { name: 'Desactivar' }),
    );

    expect(await screen.findByText('Se desactivó el estadio «Fake 21».')).toBeInTheDocument();
    await waitFor(() => {
      expect(within(screen.getByRole('list', { name: 'Estadios' })).getAllByRole('listitem')).toHaveLength(20);
    });
  });

  it('shows a scorer the list read-only, map link included', async () => {
    renderAppRoute(PATH, 'es', signedInAs('scorer'));

    const list = await screen.findByRole('list', { name: 'Estadios' });

    expect(screen.getByText('Puedes consultar los estadios; solo la directiva puede cambiarlos.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Nuevo estadio' })).not.toBeInTheDocument();
    expect(within(list).queryAllByRole('button')).toHaveLength(0);
    expect(within(list).getByRole('link', { name: /Ver en el mapa/ })).toBeInTheDocument();
  });

  it('shows the screen in english', async () => {
    renderAppRoute(PATH, 'en', signedInAs('board'));

    expect(await screen.findByRole('heading', { level: 1, name: 'Venues' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New venue' })).toBeInTheDocument();
    expect(itemOf('Fake Field')).toHaveTextContent('Inactive');
    expect(screen.getByRole('link', { name: 'View on the map (opens in a new tab)' })).toBeInTheDocument();
  });
});
