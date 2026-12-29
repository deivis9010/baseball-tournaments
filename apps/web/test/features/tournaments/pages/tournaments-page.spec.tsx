import type {
  CategoryResponse,
  CreateTournamentRequest,
  SeasonResponse,
  TournamentResponse,
  TournamentStatus,
  UpdateTournamentRequest,
} from '@baseball-tournaments/contracts/baseball';
import type { PaginatedResponse } from '@baseball-tournaments/contracts/core';
import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../../../src/core/http/api-error';
import type { CategoryPageQuery } from '../../../../src/features/categories/services/categories-api';
import type { TournamentPageQuery } from '../../../../src/features/tournaments/services/tournaments-api';
import { renderAppRoute } from '../../../app/render-app-route';
import { buildCategory } from '../../../builders/category-response';
import { buildMe, buildMembership, FAKE_ORGANIZATION_ID } from '../../../builders/me-response';
import { buildSeason } from '../../../builders/season-response';
import { buildTournament } from '../../../builders/tournament-response';
import { createFakeSession } from '../../../helpers/fake-session';

const api = vi.hoisted(() => ({
  fetchTournamentPage:
    vi.fn<
      (client: unknown, leagueId: string, query: TournamentPageQuery) => Promise<PaginatedResponse<TournamentResponse>>
    >(),
  createTournament:
    vi.fn<(client: unknown, leagueId: string, body: CreateTournamentRequest) => Promise<TournamentResponse>>(),
  updateTournament:
    vi.fn<
      (client: unknown, leagueId: string, id: string, body: UpdateTournamentRequest) => Promise<TournamentResponse>
    >(),
  changeTournamentStatus:
    vi.fn<(client: unknown, leagueId: string, id: string, status: TournamentStatus) => Promise<TournamentResponse>>(),
  deleteTournament: vi.fn<(client: unknown, leagueId: string, id: string) => Promise<void>>(),
  fetchTournament: vi.fn<(client: unknown, leagueId: string, id: string) => Promise<TournamentResponse>>(),
}));

const seasonsApi = vi.hoisted(() => ({
  fetchAllSeasons: vi.fn<(client: unknown, leagueId: string) => Promise<SeasonResponse[]>>(),
}));

const categoriesApi = vi.hoisted(() => ({
  fetchCategoryPage:
    vi.fn<
      (client: unknown, leagueId: string, query: CategoryPageQuery) => Promise<PaginatedResponse<CategoryResponse>>
    >(),
}));

// The real routes and page, with the API calls replaced: no network.
vi.mock('../../../../src/features/tournaments/services/tournaments-api', () => api);
vi.mock('../../../../src/features/seasons/services/seasons-api', () => seasonsApi);
vi.mock('../../../../src/features/categories/services/categories-api', () => categoriesApi);

const PATH = `/admin/leagues/${FAKE_ORGANIZATION_ID}/tournaments`;

const S2028 = buildSeason({ id: '665f1c2a9b1e8a00bbbb0028', year: 2028, status: 'planned' });
const S2027 = buildSeason({ id: '665f1c2a9b1e8a00bbbb0027', year: 2027, status: 'active' });
const S2026 = buildSeason({ id: '665f1c2a9b1e8a00bbbb0026', year: 2026, status: 'finished', name: 'Fake Old Cup' });

const ALUMINUM = buildCategory({ id: '665f1c2a9b1e8a00aaaa0001', name: 'Fake Aluminum' });
const WOOD = buildCategory({ id: '665f1c2a9b1e8a00aaaa0002', name: 'Fake Wood', active: false });

const DRAFT = buildTournament({ id: '665f1c2a9b1e8a00cccc0001', seasonId: S2027.id, name: 'Fake Draft Cup' });
const ACTIVE = buildTournament({
  id: '665f1c2a9b1e8a00cccc0002',
  seasonId: S2027.id,
  categoryId: WOOD.id,
  name: 'Fake Night Cup',
  slug: 'fake-night-cup',
  status: 'active',
});
const OLD = buildTournament({
  id: '665f1c2a9b1e8a00cccc0003',
  seasonId: S2026.id,
  name: 'Fake Old Final',
  slug: 'fake-old-final',
  status: 'finished',
  startsOn: '2026-03-01',
  endsOn: '2026-09-30',
});

let seasons: SeasonResponse[] = [];
let categories: CategoryResponse[] = [];
let tournaments: TournamentResponse[] = [];

function pageOf<T>(items: readonly T[], page: number, limit: number): PaginatedResponse<T> {
  return { items: items.slice((page - 1) * limit, page * limit), total: items.length, page, limit };
}

/** In-memory data behind the mocked API, so a change shows up on the next list read. */
function serve() {
  seasonsApi.fetchAllSeasons.mockImplementation(() => Promise.resolve(seasons));
  categoriesApi.fetchCategoryPage.mockImplementation((_client, _leagueId, { page, limit }) =>
    Promise.resolve(pageOf(categories, page, limit)),
  );
  api.fetchTournamentPage.mockImplementation((_client, _leagueId, { page, limit, seasonId }) =>
    Promise.resolve(
      pageOf(
        tournaments.filter((tournament) => tournament.seasonId === seasonId),
        page,
        limit,
      ),
    ),
  );
  api.createTournament.mockImplementation((_client, _leagueId, body) => {
    const created = buildTournament({ id: '665f1c2a9b1e8a00cccc0099', ...body });
    tournaments = [...tournaments, created];
    return Promise.resolve(created);
  });
  api.updateTournament.mockImplementation((_client, _leagueId, id, body) => {
    const current = tournaments.find((tournament) => tournament.id === id) ?? buildTournament({ id });
    const updated = { ...current, ...body };
    tournaments = tournaments.map((tournament) => (tournament.id === id ? updated : tournament));
    return Promise.resolve(updated);
  });
  api.changeTournamentStatus.mockImplementation((_client, _leagueId, id, status) => {
    const current = tournaments.find((tournament) => tournament.id === id) ?? buildTournament({ id });
    const updated = { ...current, status };
    tournaments = tournaments.map((tournament) => (tournament.id === id ? updated : tournament));
    return Promise.resolve(updated);
  });
  api.fetchTournament.mockImplementation((_client, _leagueId, id) =>
    Promise.resolve(tournaments.find((tournament) => tournament.id === id) ?? buildTournament({ id })),
  );
  api.deleteTournament.mockImplementation((_client, _leagueId, id) => {
    tournaments = tournaments.filter((tournament) => tournament.id !== id);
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

function buttonTexts(container: HTMLElement): (string | null)[] {
  return within(container)
    .getAllByRole('button')
    .map((button) => button.textContent);
}

function optionTexts(select: HTMLElement): (string | null)[] {
  return within(select)
    .getAllByRole('option')
    .map((option) => option.textContent);
}

/** Opens the create form and fills it with valid values for season 2027 (the default one). */
async function fillNewTournament(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: 'Nuevo torneo' }));
  await user.selectOptions(screen.getByLabelText('Categoría'), 'Fake Aluminum');
  await user.type(screen.getByLabelText('Nombre'), 'Fake Summer Cup');
  await user.type(screen.getByLabelText('Identificador'), 'fake-summer-cup');
  await user.type(screen.getByLabelText('Fecha de inicio'), '2027-11-01');
  await user.type(screen.getByLabelText('Fecha de fin'), '2028-01-31');
}

describe('tournaments page', () => {
  beforeEach(() => {
    seasons = [S2028, S2027, S2026];
    categories = [ALUMINUM, WOOD];
    tournaments = [DRAFT, ACTIVE, OLD];
    serve();
  });

  afterEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    document.documentElement.lang = '';
    document.title = '';
  });

  it('starts on the active season and lists its tournaments', async () => {
    renderAppRoute(PATH, 'es', signedInAs('board'));

    const list = await screen.findByRole('list', { name: 'Torneos' });

    const filter = screen.getByLabelText('Temporada');
    expect(filter).toHaveDisplayValue('Temporada 2027');
    expect(optionTexts(filter)).toEqual(['Temporada 2028', 'Temporada 2027', 'Fake Old Cup']);
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('Fake Draft Cup Borrador');
    expect(items[0]).toHaveTextContent('Categoría: Fake Aluminum · fake-aluminum-cup');
    expect(items[0]).toHaveTextContent('Del 1 de marzo de 2027 al 30 de agosto de 2027');
    expect(api.fetchTournamentPage).toHaveBeenCalledWith(
      expect.anything(),
      FAKE_ORGANIZATION_ID,
      { page: 1, limit: 20, seasonId: S2027.id },
      expect.anything(),
    );
    await waitFor(() => {
      expect(document.title).toBe('Torneos — Pokbol');
    });
  });

  it('shows the tournaments of the season chosen in the filter', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await screen.findByRole('list', { name: 'Torneos' });

    await user.selectOptions(screen.getByLabelText('Temporada'), 'Fake Old Cup');

    await waitFor(() => {
      expect(screen.getByRole('list', { name: 'Torneos' })).toHaveTextContent('Fake Old Final Terminado');
    });
    expect(within(screen.getByRole('list', { name: 'Torneos' })).getAllByRole('listitem')).toHaveLength(1);
  });

  it('says so when the season has no tournaments', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await screen.findByRole('list', { name: 'Torneos' });

    await user.selectOptions(screen.getByLabelText('Temporada'), 'Temporada 2028');

    expect(await screen.findByText('Esta temporada no tiene torneos.')).toBeInTheDocument();
  });

  it('offers only the valid status moves, and delete only for a draft', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await screen.findByRole('list', { name: 'Torneos' });

    expect(buttonTexts(actionsOf('Fake Draft Cup'))).toEqual(['Editar', 'Activar', 'Cancelar torneo', 'Eliminar']);
    expect(buttonTexts(actionsOf('Fake Night Cup'))).toEqual(['Editar', 'Terminar', 'Cancelar torneo']);
    await user.selectOptions(screen.getByLabelText('Temporada'), 'Fake Old Cup');
    const finished = await screen.findByRole('group', { name: 'Fake Old Final' });
    expect(buttonTexts(finished)).toEqual(['Editar']);
  });

  it('activates a draft at once', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await screen.findByRole('list', { name: 'Torneos' });

    await user.click(within(actionsOf('Fake Draft Cup')).getByRole('button', { name: 'Activar' }));

    expect(await screen.findByText('Se activó el torneo «Fake Draft Cup».')).toBeInTheDocument();
    expect(api.changeTournamentStatus).toHaveBeenCalledWith(
      expect.anything(),
      FAKE_ORGANIZATION_ID,
      DRAFT.id,
      'active',
    );
  });

  it('finishes a tournament only after confirming', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await screen.findByRole('list', { name: 'Torneos' });

    await user.click(within(actionsOf('Fake Night Cup')).getByRole('button', { name: 'Terminar' }));
    expect(screen.getByText('¿Terminar el torneo «Fake Night Cup»? No se puede volver a abrir.')).toBeInTheDocument();
    expect(api.changeTournamentStatus).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Sí, terminar' }));

    expect(await screen.findByText('Se terminó el torneo «Fake Night Cup».')).toBeInTheDocument();
    expect(api.changeTournamentStatus).toHaveBeenCalledWith(
      expect.anything(),
      FAKE_ORGANIZATION_ID,
      ACTIVE.id,
      'finished',
    );
  });

  it('cancels a tournament after confirming, and going back keeps it', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await screen.findByRole('list', { name: 'Torneos' });

    await user.click(within(actionsOf('Fake Draft Cup')).getByRole('button', { name: 'Cancelar torneo' }));
    await user.click(within(itemOf('Fake Draft Cup')).getByRole('button', { name: 'Volver' }));
    expect(api.changeTournamentStatus).not.toHaveBeenCalled();
    await user.click(within(actionsOf('Fake Draft Cup')).getByRole('button', { name: 'Cancelar torneo' }));
    expect(screen.getByText('¿Cancelar el torneo «Fake Draft Cup»? No se puede deshacer.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Sí, cancelar el torneo' }));

    expect(await screen.findByText('Se canceló el torneo «Fake Draft Cup».')).toBeInTheDocument();
    expect(api.changeTournamentStatus).toHaveBeenCalledWith(
      expect.anything(),
      FAKE_ORGANIZATION_ID,
      DRAFT.id,
      'cancelled',
    );
  });

  it('shows the translated error of a failed status move in the item', async () => {
    const user = userEvent.setup();
    api.changeTournamentStatus.mockRejectedValueOnce(
      new ApiError({ status: 409, code: 'TOURNAMENT_STATUS_TRANSITION_INVALID' }),
    );
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await screen.findByRole('list', { name: 'Torneos' });

    await user.click(within(actionsOf('Fake Draft Cup')).getByRole('button', { name: 'Activar' }));

    expect(await within(itemOf('Fake Draft Cup')).findByRole('alert')).toHaveTextContent(
      'El torneo no puede pasar a ese estado.',
    );
  });

  it('deletes a draft after confirming', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await screen.findByRole('list', { name: 'Torneos' });

    await user.click(within(actionsOf('Fake Draft Cup')).getByRole('button', { name: 'Eliminar' }));
    expect(screen.getByText('¿Eliminar el torneo «Fake Draft Cup»? No se puede deshacer.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Sí, eliminar' }));

    expect(await screen.findByText('Se eliminó el torneo «Fake Draft Cup».')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByRole('list', { name: 'Torneos' })).not.toHaveTextContent('Fake Draft Cup');
    });
    expect(api.deleteTournament).toHaveBeenCalledWith(expect.anything(), FAKE_ORGANIZATION_ID, DRAFT.id);
  });

  it('shows the translated TOURNAMENT_HAS_TEAMS when the draft has registered teams', async () => {
    const user = userEvent.setup();
    api.deleteTournament.mockRejectedValueOnce(new ApiError({ status: 409, code: 'TOURNAMENT_HAS_TEAMS' }));
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await screen.findByRole('list', { name: 'Torneos' });

    await user.click(within(actionsOf('Fake Draft Cup')).getByRole('button', { name: 'Eliminar' }));
    await user.click(screen.getByRole('button', { name: 'Sí, eliminar' }));

    expect(await within(itemOf('Fake Draft Cup')).findByRole('alert')).toHaveTextContent(
      'El torneo tiene equipos inscritos y no se puede eliminar. Puedes cancelarlo.',
    );
  });

  it('shows the translated TOURNAMENT_NOT_DRAFT when the deletion is refused', async () => {
    const user = userEvent.setup();
    api.deleteTournament.mockRejectedValueOnce(new ApiError({ status: 409, code: 'TOURNAMENT_NOT_DRAFT' }));
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await screen.findByRole('list', { name: 'Torneos' });

    await user.click(within(actionsOf('Fake Draft Cup')).getByRole('button', { name: 'Eliminar' }));
    await user.click(screen.getByRole('button', { name: 'Sí, eliminar' }));

    expect(await within(itemOf('Fake Draft Cup')).findByRole('alert')).toHaveTextContent(
      'Este cambio solo se permite mientras el torneo es un borrador.',
    );
  });

  it('offers only open seasons and active categories on create, with the allowed dates', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));

    await user.click(await screen.findByRole('button', { name: 'Nuevo torneo' }));

    expect(screen.getByRole('heading', { level: 2, name: 'Nuevo torneo' })).toHaveFocus();
    const season = screen.getByLabelText('Temporada');
    expect(optionTexts(season)).toEqual(['Elige una temporada', 'Temporada 2028', 'Temporada 2027']);
    expect(season).toHaveDisplayValue('Temporada 2027');
    expect(optionTexts(screen.getByLabelText('Categoría'))).toEqual(['Elige una categoría', 'Fake Aluminum']);
    const startsOn = screen.getByLabelText('Fecha de inicio');
    expect(startsOn).toHaveAccessibleDescription(
      'Entre el 1 de enero de 2027 y el 31 de diciembre de 2027 (el año de la temporada).',
    );
    expect(startsOn).toHaveAttribute('min', '2027-01-01');
    expect(startsOn).toHaveAttribute('max', '2027-12-31');
    const endsOn = screen.getByLabelText('Fecha de fin');
    expect(endsOn).toHaveAccessibleDescription(/a más tardar el 31 de diciembre de 2028\. Puede pasar de fin de año/);
    expect(endsOn).toHaveAttribute('max', '2028-12-31');
  });

  it('moves the allowed dates with the chosen season', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await user.click(await screen.findByRole('button', { name: 'Nuevo torneo' }));

    await user.selectOptions(screen.getByLabelText('Temporada'), 'Temporada 2028');
    expect(screen.getByLabelText('Fecha de fin')).toHaveAccessibleDescription(/31 de diciembre de 2029/);
    await user.selectOptions(screen.getByLabelText('Temporada'), 'Elige una temporada');

    expect(screen.getByLabelText('Fecha de inicio')).toHaveAccessibleDescription(
      'Elige una temporada para ver las fechas permitidas.',
    );
  });

  it('creates a draft tournament that ends in the next year', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));

    await fillNewTournament(user);
    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(await screen.findByText('Se creó el torneo «Fake Summer Cup» como borrador.')).toBeInTheDocument();
    expect(api.createTournament).toHaveBeenCalledWith(expect.anything(), FAKE_ORGANIZATION_ID, {
      seasonId: S2027.id,
      categoryId: ALUMINUM.id,
      name: 'Fake Summer Cup',
      slug: 'fake-summer-cup',
      startsOn: '2027-11-01',
      endsOn: '2028-01-31',
    });
    await waitFor(() => {
      expect(screen.getByRole('list', { name: 'Torneos' })).toHaveTextContent('Fake Summer Cup');
    });
  });

  it('shows the season a tournament was created in', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await user.click(await screen.findByRole('button', { name: 'Nuevo torneo' }));

    await user.selectOptions(screen.getByLabelText('Temporada'), 'Temporada 2028');
    await user.selectOptions(screen.getByLabelText('Categoría'), 'Fake Aluminum');
    await user.type(screen.getByLabelText('Nombre'), 'Fake Future Cup');
    await user.type(screen.getByLabelText('Identificador'), 'fake-future-cup');
    await user.type(screen.getByLabelText('Fecha de inicio'), '2028-03-01');
    await user.type(screen.getByLabelText('Fecha de fin'), '2028-06-30');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(await screen.findByText('Se creó el torneo «Fake Future Cup» como borrador.')).toBeInTheDocument();
    expect(screen.getByLabelText('Temporada')).toHaveDisplayValue('Temporada 2028');
    await waitFor(() => {
      expect(screen.getByRole('list', { name: 'Torneos' })).toHaveTextContent('Fake Future Cup');
    });
  });

  it('checks the start against the season year before sending', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await fillNewTournament(user);

    await user.clear(screen.getByLabelText('Fecha de inicio'));
    await user.type(screen.getByLabelText('Fecha de inicio'), '2026-12-31');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    const startsOn = screen.getByLabelText('Fecha de inicio');
    expect(startsOn).toHaveFocus();
    expect(startsOn).toHaveAttribute('aria-invalid', 'true');
    expect(startsOn).toHaveAccessibleDescription(
      /El torneo debe empezar entre el 1 de enero de 2027 y el 31 de diciembre de 2027, el año de su temporada\./,
    );
    expect(api.createTournament).not.toHaveBeenCalled();
  });

  it('checks a late end before sending', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await fillNewTournament(user);

    await user.clear(screen.getByLabelText('Fecha de fin'));
    await user.type(screen.getByLabelText('Fecha de fin'), '2029-01-01');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(screen.getByLabelText('Fecha de fin')).toHaveAccessibleDescription(
      /El torneo debe terminar a más tardar el 31 de diciembre de 2028\./,
    );
    expect(api.createTournament).not.toHaveBeenCalled();
  });

  it('asks for the required fields before sending', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await user.click(await screen.findByRole('button', { name: 'Nuevo torneo' }));

    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(screen.getByLabelText('Categoría')).toHaveFocus();
    expect(screen.getByLabelText('Categoría')).toHaveAccessibleDescription(/Elige la categoría del torneo\./);
    expect(screen.getByLabelText('Nombre')).toHaveAccessibleDescription(/Escribe el nombre del torneo\./);
    expect(screen.getByLabelText('Fecha de fin')).toHaveAccessibleDescription(/Elige la fecha de fin\./);
    expect(api.createTournament).not.toHaveBeenCalled();
  });

  it.each([
    ['TOURNAMENT_NAME_TAKEN', 409, 'Ya existe un torneo con ese nombre. Elige otro.'],
    ['TOURNAMENT_SLUG_TAKEN', 409, 'Ya existe un torneo con ese identificador. Elige otro.'],
    ['SEASON_FINISHED', 409, 'La temporada ya terminó y no acepta torneos nuevos.'],
    ['CATEGORY_INACTIVE', 409, 'La categoría está desactivada. Actívala o elige otra.'],
    ['TOURNAMENT_START_OUTSIDE_SEASON_YEAR', 400, 'El torneo debe empezar en el año de su temporada.'],
    ['TOURNAMENT_END_TOO_LATE', 400, 'El torneo debe terminar a más tardar el 31 de diciembre del año siguiente'],
    ['TOURNAMENT_DATES_INVALID', 400, 'La fecha de fin no puede ser anterior a la de inicio.'],
  ])('shows the translated %s and keeps the form', async (code, status, text) => {
    const user = userEvent.setup();
    api.createTournament.mockRejectedValueOnce(new ApiError({ status, code }));
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await fillNewTournament(user);

    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(text);
    expect(screen.getByLabelText('Nombre')).toHaveValue('Fake Summer Cup');
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeEnabled();
  });

  it('puts a rule the API reports next to its field', async () => {
    const user = userEvent.setup();
    api.createTournament.mockRejectedValueOnce(
      new ApiError({
        status: 400,
        code: 'VALIDATION_FAILED',
        details: { fields: [{ field: 'slug', constraints: ['matches'] }] },
      }),
    );
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await fillNewTournament(user);

    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    const slug = screen.getByLabelText('Identificador');
    await waitFor(() => {
      expect(slug).toHaveFocus();
    });
    expect(slug).toHaveAccessibleDescription(/Usa de 2 a 60 minúsculas/);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('edits a tournament without its season, keeping an inactive category on offer', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await screen.findByRole('list', { name: 'Torneos' });

    await user.click(within(actionsOf('Fake Night Cup')).getByRole('button', { name: 'Editar' }));

    expect(screen.getByText('Temporada: Temporada 2027 (no se puede cambiar).')).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Temporada' })).not.toBeInTheDocument();
    const category = screen.getByLabelText('Categoría');
    expect(optionTexts(category)).toEqual(['Elige una categoría', 'Fake Aluminum', 'Fake Wood (inactiva)']);
    expect(category).toHaveDisplayValue('Fake Wood (inactiva)');
    await user.clear(screen.getByLabelText('Nombre'));
    await user.type(screen.getByLabelText('Nombre'), 'Fake Late Cup');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(await screen.findByText('Se guardó el torneo «Fake Late Cup».')).toBeInTheDocument();
    expect(api.updateTournament).toHaveBeenCalledWith(expect.anything(), FAKE_ORGANIZATION_ID, ACTIVE.id, {
      name: 'Fake Late Cup',
    });
  });

  it('edits a tournament of a finished season', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await screen.findByRole('list', { name: 'Torneos' });
    await user.selectOptions(screen.getByLabelText('Temporada'), 'Fake Old Cup');

    const actions = await screen.findByRole('group', { name: 'Fake Old Final' });
    await user.click(within(actions).getByRole('button', { name: 'Editar' }));
    await user.clear(screen.getByLabelText('Fecha de fin'));
    await user.type(screen.getByLabelText('Fecha de fin'), '2027-01-15');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(await screen.findByText('Se guardó el torneo «Fake Old Final».')).toBeInTheDocument();
    expect(api.updateTournament).toHaveBeenCalledWith(expect.anything(), FAKE_ORGANIZATION_ID, OLD.id, {
      endsOn: '2027-01-15',
    });
  });

  it('closes the edit form without a request when nothing changed', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await screen.findByRole('list', { name: 'Torneos' });

    await user.click(within(actionsOf('Fake Draft Cup')).getByRole('button', { name: 'Editar' }));
    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(await screen.findByRole('list', { name: 'Torneos' })).toBeInTheDocument();
    expect(api.updateTournament).not.toHaveBeenCalled();
  });

  it('cancels the create form and goes back to the list', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await user.click(await screen.findByRole('button', { name: 'Nuevo torneo' }));

    await user.click(screen.getByRole('button', { name: 'Cancelar' }));

    expect(screen.getByRole('list', { name: 'Torneos' })).toBeInTheDocument();
  });

  it('links each tournament to its rules screen', async () => {
    const user = userEvent.setup();
    const { router } = renderAppRoute(PATH, 'es', signedInAs('scorer'));
    await screen.findByRole('list', { name: 'Torneos' });

    await user.click(screen.getByRole('link', { name: 'Reglas de Fake Draft Cup' }));

    expect(router.state.location.pathname).toBe(`${PATH}/${DRAFT.id}/settings`);
    expect(await screen.findByRole('heading', { level: 1, name: 'Reglas de Fake Draft Cup' })).toBeInTheDocument();
  });

  it('links each tournament to its registered teams screen', async () => {
    renderAppRoute(PATH, 'es', signedInAs('scorer'));
    await screen.findByRole('list', { name: 'Torneos' });

    const link = screen.getByRole('link', { name: 'Equipos de Fake Draft Cup' });

    expect(link).toHaveAttribute('href', `${PATH}/${DRAFT.id}/teams`);
  });

  it('links each tournament to its games screen', async () => {
    renderAppRoute(PATH, 'es', signedInAs('scorer'));
    await screen.findByRole('list', { name: 'Torneos' });

    const link = screen.getByRole('link', { name: 'Partidos de Fake Draft Cup' });

    expect(link).toHaveAttribute('href', `${PATH}/${DRAFT.id}/games`);
  });

  it('shows a scorer the tournaments read-only', async () => {
    renderAppRoute(PATH, 'es', signedInAs('scorer'));

    const list = await screen.findByRole('list', { name: 'Torneos' });

    expect(screen.getByText('Puedes consultar los torneos; solo la directiva puede cambiarlos.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Nuevo torneo' })).not.toBeInTheDocument();
    expect(within(list).queryAllByRole('button')).toHaveLength(0);
    expect(screen.getByLabelText('Temporada')).toBeInTheDocument();
  });

  it('asks for a season first when the league has none', async () => {
    seasons = [];
    renderAppRoute(PATH, 'es', signedInAs('board'));

    expect(
      await screen.findByText('Todavía no hay temporadas. Crea una temporada antes de crear torneos.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ir a temporadas' })).toHaveAttribute(
      'href',
      `/admin/leagues/${FAKE_ORGANIZATION_ID}/seasons`,
    );
    expect(api.fetchTournamentPage).not.toHaveBeenCalled();
  });

  it('offers no create when every season is closed or no category is active', async () => {
    seasons = [S2026];
    categories = [WOOD];
    renderAppRoute(PATH, 'es', signedInAs('board'));

    expect(await screen.findByRole('list', { name: 'Torneos' })).toBeInTheDocument();
    expect(screen.getByLabelText('Temporada')).toHaveDisplayValue('Fake Old Cup');
    expect(screen.queryByRole('button', { name: 'Nuevo torneo' })).not.toBeInTheDocument();
    expect(screen.getByText(/Todas las temporadas están cerradas\./)).toBeInTheDocument();
    expect(screen.getByText(/No hay categorías activas\./)).toBeInTheDocument();
  });

  it('shows the error of the seasons and categories and loads them again on retry', async () => {
    const user = userEvent.setup();
    seasonsApi.fetchAllSeasons.mockRejectedValueOnce(new ApiError({ status: 0, code: 'NETWORK_ERROR' }));
    renderAppRoute(PATH, 'es', signedInAs('board'));

    expect(await screen.findByRole('alert')).toHaveTextContent('No hay conexión con el servidor.');
    await user.click(screen.getByRole('button', { name: 'Intentar de nuevo' }));

    expect(await screen.findByRole('list', { name: 'Torneos' })).toBeInTheDocument();
  });

  it('shows the error of the list and loads it again on retry', async () => {
    const user = userEvent.setup();
    api.fetchTournamentPage.mockRejectedValueOnce(new ApiError({ status: 0, code: 'NETWORK_ERROR' }));
    renderAppRoute(PATH, 'es', signedInAs('board'));

    expect(await screen.findByRole('alert')).toHaveTextContent('No hay conexión con el servidor.');
    await user.click(screen.getByRole('button', { name: 'Intentar de nuevo' }));

    expect(await screen.findByRole('list', { name: 'Torneos' })).toBeInTheDocument();
  });

  it('pages through the tournaments and steps back when the last one of a page is deleted', async () => {
    const user = userEvent.setup();
    tournaments = Array.from({ length: 21 }, (_, index) =>
      buildTournament({
        id: `665f1c2a9b1e8a00cccc${String(index).padStart(4, '0')}`,
        seasonId: S2027.id,
        name: `Fake ${String(index + 1)}`,
        slug: `fake-${String(index + 1)}`,
      }),
    );
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await user.click(await screen.findByRole('button', { name: 'Siguiente' }));
    await screen.findByText('Página 2 de 2');

    await user.click(within(actionsOf('Fake 21')).getByRole('button', { name: 'Eliminar' }));
    await user.click(screen.getByRole('button', { name: 'Sí, eliminar' }));

    expect(await screen.findByText('Se eliminó el torneo «Fake 21».')).toBeInTheDocument();
    await waitFor(() => {
      expect(within(screen.getByRole('list', { name: 'Torneos' })).getAllByRole('listitem')).toHaveLength(20);
    });
    expect(screen.queryByRole('navigation', { name: 'Páginas de torneos' })).not.toBeInTheDocument();
  });

  it('shows the screen in english', async () => {
    renderAppRoute(PATH, 'en', signedInAs('board'));

    expect(await screen.findByRole('heading', { level: 1, name: 'Tournaments' })).toBeInTheDocument();
    expect(await screen.findByRole('list', { name: 'Tournaments' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New tournament' })).toBeInTheDocument();
    expect(screen.getByLabelText('Season')).toHaveDisplayValue('Season 2027');
    expect(itemOf('Fake Draft Cup')).toHaveTextContent('Draft');
    expect(itemOf('Fake Draft Cup')).toHaveTextContent('From March 1, 2027 to August 30, 2027');
    expect(within(actionsOf('Fake Night Cup')).getByRole('button', { name: 'Finish' })).toBeInTheDocument();
  });
});
