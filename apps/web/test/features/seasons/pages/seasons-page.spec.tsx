import type {
  CreateSeasonRequest,
  SeasonResponse,
  SeasonStatus,
  UpdateSeasonRequest,
} from '@baseball-tournaments/contracts/baseball';
import type { PaginatedResponse } from '@baseball-tournaments/contracts/core';
import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../../../src/core/http/api-error';
import type { SeasonPageQuery } from '../../../../src/features/seasons/services/seasons-api';
import { renderAppRoute } from '../../../app/render-app-route';
import { buildMe, buildMembership, FAKE_ORGANIZATION_ID } from '../../../builders/me-response';
import { buildSeason } from '../../../builders/season-response';
import { createFakeSession } from '../../../helpers/fake-session';

const api = vi.hoisted(() => ({
  fetchSeasonPage:
    vi.fn<(client: unknown, leagueId: string, query: SeasonPageQuery) => Promise<PaginatedResponse<SeasonResponse>>>(),
  fetchAllSeasons: vi.fn<(client: unknown, leagueId: string) => Promise<SeasonResponse[]>>(),
  createSeason: vi.fn<(client: unknown, leagueId: string, body: CreateSeasonRequest) => Promise<SeasonResponse>>(),
  updateSeason:
    vi.fn<(client: unknown, leagueId: string, id: string, body: UpdateSeasonRequest) => Promise<SeasonResponse>>(),
  changeSeasonStatus:
    vi.fn<(client: unknown, leagueId: string, id: string, status: SeasonStatus) => Promise<SeasonResponse>>(),
  deleteSeason: vi.fn<(client: unknown, leagueId: string, id: string) => Promise<void>>(),
}));

// The real routes and page, with the season API calls replaced: no network.
vi.mock('../../../../src/features/seasons/services/seasons-api', () => api);

const PATH = `/admin/leagues/${FAKE_ORGANIZATION_ID}/seasons`;

const S2027 = buildSeason({ id: '665f1c2a9b1e8a00bbbb0027', year: 2027, status: 'planned' });
const S2026 = buildSeason({ id: '665f1c2a9b1e8a00bbbb0026', year: 2026, status: 'active', name: 'Fake Cup' });
const S2025 = buildSeason({ id: '665f1c2a9b1e8a00bbbb0025', year: 2025, status: 'finished' });

/** In-memory seasons behind the mocked API, newest year first as the API sorts them. */
let stored: SeasonResponse[] = [];

function serveSeasons() {
  api.fetchSeasonPage.mockImplementation((_client, _leagueId, { page, limit }) => {
    const sorted = [...stored].sort((a, b) => b.year - a.year);
    return Promise.resolve({
      items: sorted.slice((page - 1) * limit, page * limit),
      total: sorted.length,
      page,
      limit,
    });
  });
  api.createSeason.mockImplementation((_client, _leagueId, body) => {
    const created = buildSeason({ id: '665f1c2a9b1e8a00bbbb0099', ...body });
    stored = [...stored, created];
    return Promise.resolve(created);
  });
  api.updateSeason.mockImplementation((_client, _leagueId, id, body) => {
    const current = stored.find((season) => season.id === id) ?? buildSeason({ id });
    const { name: _removed, ...rest } = current;
    const updated: SeasonResponse = body.name === '' ? rest : { ...current, ...body };
    stored = stored.map((season) => (season.id === id ? updated : season));
    return Promise.resolve(updated);
  });
  api.changeSeasonStatus.mockImplementation((_client, _leagueId, id, status) => {
    const current = stored.find((season) => season.id === id) ?? buildSeason({ id });
    const updated = { ...current, status };
    stored = stored.map((season) => (season.id === id ? updated : season));
    return Promise.resolve(updated);
  });
  api.deleteSeason.mockImplementation((_client, _leagueId, id) => {
    stored = stored.filter((season) => season.id !== id);
    return Promise.resolve();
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

function actionsOf(name: string): HTMLElement {
  return screen.getByRole('group', { name });
}

describe('seasons page', () => {
  beforeEach(() => {
    // Only the date is fake (January 10, 2027, local time): timers stay real for user-event.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2027, 0, 10, 12, 0));
    stored = [S2027, S2026, S2025];
    serveSeasons();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
    window.localStorage.clear();
    document.documentElement.lang = '';
    document.title = '';
  });

  it('lists the seasons newest first, with the default name and the status in text', async () => {
    renderAppRoute(PATH, 'es', signedInAs('board'));

    const list = await screen.findByRole('list', { name: 'Temporadas' });

    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent('Temporada 2027 Planeada');
    expect(items[1]).toHaveTextContent('Fake Cup Activa');
    expect(items[1]).toHaveTextContent('Año 2026');
    expect(items[2]).toHaveTextContent('Temporada 2025 Cerrada');
    await waitFor(() => {
      expect(document.title).toBe('Temporadas — Pokbol');
    });
  });

  it('alerts only on an open season whose year has ended', async () => {
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await screen.findByRole('list', { name: 'Temporadas' });

    expect(itemOf('Fake Cup')).toHaveTextContent(
      'El año 2026 ya terminó. Cierra la temporada cuando se jueguen sus partidos pendientes.',
    );
    expect(itemOf('Temporada 2027')).not.toHaveTextContent('ya terminó');
    expect(itemOf('Temporada 2025')).not.toHaveTextContent('ya terminó');
  });

  it('shows no alert on December 31 late at night, local time', async () => {
    vi.setSystemTime(new Date(2026, 11, 31, 23, 30));
    renderAppRoute(PATH, 'es', signedInAs('board'));

    await screen.findByRole('list', { name: 'Temporadas' });

    expect(itemOf('Fake Cup')).not.toHaveTextContent('ya terminó');
  });

  it('shows the alert from January 1, local time', async () => {
    vi.setSystemTime(new Date(2027, 0, 1, 0, 0, 30));
    renderAppRoute(PATH, 'es', signedInAs('board'));

    await screen.findByRole('list', { name: 'Temporadas' });

    expect(itemOf('Fake Cup')).toHaveTextContent('El año 2026 ya terminó.');
  });

  it('offers only the valid status moves of each season', async () => {
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await screen.findByRole('list', { name: 'Temporadas' });

    const planned = actionsOf('Temporada 2027');
    expect(within(planned).getByRole('button', { name: 'Activar' })).toBeInTheDocument();
    expect(within(planned).queryByRole('button', { name: 'Cerrar temporada' })).not.toBeInTheDocument();
    const active = actionsOf('Fake Cup');
    expect(within(active).getByRole('button', { name: 'Cerrar temporada' })).toBeInTheDocument();
    expect(within(active).queryByRole('button', { name: 'Activar' })).not.toBeInTheDocument();
    const finished = actionsOf('Temporada 2025');
    expect(within(finished).queryByRole('button', { name: 'Activar' })).not.toBeInTheDocument();
    expect(within(finished).queryByRole('button', { name: 'Cerrar temporada' })).not.toBeInTheDocument();
    expect(within(finished).getByRole('button', { name: 'Cambiar nombre' })).toBeInTheDocument();
  });

  it('activates a planned season', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await screen.findByRole('list', { name: 'Temporadas' });

    await user.click(within(actionsOf('Temporada 2027')).getByRole('button', { name: 'Activar' }));

    expect(await screen.findByText('Se activó la «Temporada 2027».')).toBeInTheDocument();
    expect(api.changeSeasonStatus).toHaveBeenCalledWith(expect.anything(), FAKE_ORGANIZATION_ID, S2027.id, 'active');
    await waitFor(() => {
      expect(itemOf('Temporada 2027')).toHaveTextContent('Activa');
    });
  });

  it('closes an active season only after confirming, and the alert goes away', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await screen.findByRole('list', { name: 'Temporadas' });

    await user.click(within(actionsOf('Fake Cup')).getByRole('button', { name: 'Cerrar temporada' }));
    expect(
      within(itemOf('Fake Cup')).getByText(
        '¿Cerrar la «Fake Cup»? Ya no aceptará torneos nuevos y no se puede volver a abrir.',
      ),
    ).toBeInTheDocument();
    expect(api.changeSeasonStatus).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Sí, cerrar' }));

    expect(await screen.findByText('Se cerró la «Fake Cup».')).toBeInTheDocument();
    expect(api.changeSeasonStatus).toHaveBeenCalledWith(expect.anything(), FAKE_ORGANIZATION_ID, S2026.id, 'finished');
    await waitFor(() => {
      expect(itemOf('Fake Cup')).not.toHaveTextContent('ya terminó');
    });
  });

  it('keeps the season open when closing is cancelled', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await screen.findByRole('list', { name: 'Temporadas' });

    await user.click(within(actionsOf('Fake Cup')).getByRole('button', { name: 'Cerrar temporada' }));
    await user.click(within(itemOf('Fake Cup')).getByRole('button', { name: 'Cancelar' }));

    expect(within(actionsOf('Fake Cup')).getByRole('button', { name: 'Cerrar temporada' })).toBeInTheDocument();
    expect(api.changeSeasonStatus).not.toHaveBeenCalled();
  });

  it('shows the translated error of a failed status move in the item', async () => {
    const user = userEvent.setup();
    api.changeSeasonStatus.mockRejectedValueOnce(
      new ApiError({ status: 409, code: 'SEASON_STATUS_TRANSITION_INVALID' }),
    );
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await screen.findByRole('list', { name: 'Temporadas' });

    await user.click(within(actionsOf('Temporada 2027')).getByRole('button', { name: 'Activar' }));

    expect(await within(itemOf('Temporada 2027')).findByRole('alert')).toHaveTextContent(
      'La temporada no puede pasar a ese estado.',
    );
  });

  it('creates a season with the year only and shows its default name', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await user.click(await screen.findByRole('button', { name: 'Nueva temporada' }));
    expect(screen.getByRole('heading', { level: 2, name: 'Nueva temporada' })).toHaveFocus();
    expect(screen.getByLabelText('Año')).toHaveValue(2027);

    await user.clear(screen.getByLabelText('Año'));
    await user.type(screen.getByLabelText('Año'), '2028');
    expect(screen.getByLabelText('Nombre (opcional)')).toHaveAccessibleDescription(
      'Hasta 60 caracteres. Sin nombre se muestra «Temporada 2028».',
    );
    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(await screen.findByText('Se creó la «Temporada 2028».')).toBeInTheDocument();
    expect(api.createSeason).toHaveBeenCalledWith(expect.anything(), FAKE_ORGANIZATION_ID, { year: 2028 });
  });

  it('checks the year limits before sending', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await user.click(await screen.findByRole('button', { name: 'Nueva temporada' }));

    await user.clear(screen.getByLabelText('Año'));
    await user.type(screen.getByLabelText('Año'), '1999');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    const year = screen.getByLabelText('Año');
    expect(year).toHaveFocus();
    expect(year).toHaveAttribute('aria-invalid', 'true');
    expect(year).toHaveAccessibleDescription(/Escribe un año entero entre 2000 y 2100\./);
    expect(api.createSeason).not.toHaveBeenCalled();
  });

  it('shows the translated SEASON_YEAR_TAKEN and keeps the form', async () => {
    const user = userEvent.setup();
    api.createSeason.mockRejectedValueOnce(new ApiError({ status: 409, code: 'SEASON_YEAR_TAKEN' }));
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await user.click(await screen.findByRole('button', { name: 'Nueva temporada' }));

    await user.type(screen.getByLabelText('Nombre (opcional)'), 'Fake Repeat');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Ya existe una temporada para ese año. Elige otro año.');
    expect(screen.getByLabelText('Nombre (opcional)')).toHaveValue('Fake Repeat');
  });

  it('puts a year rule the API reports next to the year', async () => {
    const user = userEvent.setup();
    api.createSeason.mockRejectedValueOnce(
      new ApiError({
        status: 400,
        code: 'VALIDATION_FAILED',
        details: { fields: [{ field: 'year', constraints: ['max'] }] },
      }),
    );
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await user.click(await screen.findByRole('button', { name: 'Nueva temporada' }));

    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    const year = screen.getByLabelText('Año');
    await waitFor(() => {
      expect(year).toHaveFocus();
    });
    expect(year).toHaveAccessibleDescription(/Escribe un año entero entre 2000 y 2100\./);
  });

  it('renames a season without its year, a cleared name sent as an empty string', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await screen.findByRole('list', { name: 'Temporadas' });

    await user.click(within(actionsOf('Fake Cup')).getByRole('button', { name: 'Cambiar nombre' }));
    expect(screen.queryByLabelText('Año')).not.toBeInTheDocument();
    expect(screen.getByText('Año 2026 (no se puede cambiar).')).toBeInTheDocument();
    await user.clear(screen.getByLabelText('Nombre (opcional)'));
    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(await screen.findByText('Se guardó la «Temporada 2026».')).toBeInTheDocument();
    expect(api.updateSeason).toHaveBeenCalledWith(expect.anything(), FAKE_ORGANIZATION_ID, S2026.id, { name: '' });
  });

  it('closes the rename form without a request when nothing changed', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await screen.findByRole('list', { name: 'Temporadas' });

    await user.click(within(actionsOf('Temporada 2025')).getByRole('button', { name: 'Cambiar nombre' }));
    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(await screen.findByRole('list', { name: 'Temporadas' })).toBeInTheDocument();
    expect(api.updateSeason).not.toHaveBeenCalled();
  });

  it('cancels the create form and goes back to the list', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await user.click(await screen.findByRole('button', { name: 'Nueva temporada' }));

    await user.click(screen.getByRole('button', { name: 'Cancelar' }));

    expect(screen.getByRole('list', { name: 'Temporadas' })).toBeInTheDocument();
  });

  it('deletes a season after confirming', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await screen.findByRole('list', { name: 'Temporadas' });

    await user.click(within(actionsOf('Temporada 2027')).getByRole('button', { name: 'Eliminar' }));
    expect(screen.getByText('¿Eliminar la «Temporada 2027»? No se puede deshacer.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Sí, eliminar' }));

    expect(await screen.findByText('Se eliminó la «Temporada 2027».')).toBeInTheDocument();
    await waitFor(() => {
      expect(within(screen.getByRole('list', { name: 'Temporadas' })).getAllByRole('listitem')).toHaveLength(2);
    });
    expect(api.deleteSeason).toHaveBeenCalledWith(expect.anything(), FAKE_ORGANIZATION_ID, S2027.id);
  });

  it('shows the translated SEASON_HAS_TOURNAMENTS when the season has tournaments', async () => {
    const user = userEvent.setup();
    api.deleteSeason.mockRejectedValueOnce(new ApiError({ status: 409, code: 'SEASON_HAS_TOURNAMENTS' }));
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await screen.findByRole('list', { name: 'Temporadas' });

    await user.click(within(actionsOf('Fake Cup')).getByRole('button', { name: 'Eliminar' }));
    await user.click(screen.getByRole('button', { name: 'Sí, eliminar' }));

    const item = itemOf('Fake Cup');
    expect(await within(item).findByRole('alert')).toHaveTextContent(
      'La temporada tiene torneos y no se puede eliminar.',
    );
    expect(within(item).getByRole('button', { name: 'Sí, eliminar' })).toBeEnabled();
  });

  it('shows the error of the list and loads it again on retry', async () => {
    const user = userEvent.setup();
    api.fetchSeasonPage.mockRejectedValueOnce(new ApiError({ status: 0, code: 'NETWORK_ERROR' }));
    renderAppRoute(PATH, 'es', signedInAs('board'));

    expect(await screen.findByRole('alert')).toHaveTextContent('No hay conexión con el servidor.');
    await user.click(screen.getByRole('button', { name: 'Intentar de nuevo' }));

    expect(await screen.findByRole('list', { name: 'Temporadas' })).toBeInTheDocument();
  });

  it('says so when there are no seasons', async () => {
    stored = [];
    renderAppRoute(PATH, 'es', signedInAs('board'));

    expect(await screen.findByText('Todavía no hay temporadas.')).toBeInTheDocument();
  });

  it('pages through the seasons and steps back when the last one of a page is deleted', async () => {
    const user = userEvent.setup();
    stored = Array.from({ length: 21 }, (_, index) =>
      buildSeason({ id: `665f1c2a9b1e8a00bbbb${String(index).padStart(4, '0')}`, year: 2000 + index }),
    );
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await user.click(await screen.findByRole('button', { name: 'Siguiente' }));
    await screen.findByText('Página 2 de 2');

    await user.click(within(actionsOf('Temporada 2000')).getByRole('button', { name: 'Eliminar' }));
    await user.click(screen.getByRole('button', { name: 'Sí, eliminar' }));

    expect(await screen.findByText('Se eliminó la «Temporada 2000».')).toBeInTheDocument();
    await waitFor(() => {
      expect(within(screen.getByRole('list', { name: 'Temporadas' })).getAllByRole('listitem')).toHaveLength(20);
    });
    expect(screen.queryByRole('navigation', { name: 'Páginas de temporadas' })).not.toBeInTheDocument();
  });

  it('shows a scorer the seasons read-only, with the alert for the board', async () => {
    renderAppRoute(PATH, 'es', signedInAs('scorer'));

    const list = await screen.findByRole('list', { name: 'Temporadas' });

    expect(
      screen.getByText('Puedes consultar las temporadas; solo la directiva puede cambiarlas.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Nueva temporada' })).not.toBeInTheDocument();
    expect(within(list).queryAllByRole('button')).toHaveLength(0);
    expect(itemOf('Fake Cup')).toHaveTextContent('La directiva cerrará la temporada');
  });

  it('shows the screen in english', async () => {
    renderAppRoute(PATH, 'en', signedInAs('board'));

    expect(await screen.findByRole('heading', { level: 1, name: 'Seasons' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New season' })).toBeInTheDocument();
    expect(itemOf('Season 2027')).toHaveTextContent('Planned');
    expect(itemOf('Fake Cup')).toHaveTextContent('The year 2026 has ended.');
    expect(within(actionsOf('Fake Cup')).getByRole('button', { name: 'Close season' })).toBeInTheDocument();
  });
});
