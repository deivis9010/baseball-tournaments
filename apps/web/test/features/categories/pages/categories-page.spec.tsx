import type {
  CategoryResponse,
  CreateCategoryRequest,
  UpdateCategoryRequest,
} from '@baseball-tournaments/contracts/baseball';
import type { OrganizationResponse, PaginatedResponse } from '@baseball-tournaments/contracts/core';
import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../../../src/core/http/api-error';
import type { CategoryPageQuery } from '../../../../src/features/categories/services/categories-api';
import type * as LeaguesApi from '../../../../src/features/leagues/services/leagues-api';
import { renderAppRoute } from '../../../app/render-app-route';
import { buildCategory } from '../../../builders/category-response';
import { buildMe, buildMembership, FAKE_ORGANIZATION_ID } from '../../../builders/me-response';
import { createFakeSession } from '../../../helpers/fake-session';

const api = vi.hoisted(() => ({
  fetchCategoryPage:
    vi.fn<
      (client: unknown, leagueId: string, query: CategoryPageQuery) => Promise<PaginatedResponse<CategoryResponse>>
    >(),
  createCategory:
    vi.fn<(client: unknown, leagueId: string, body: CreateCategoryRequest) => Promise<CategoryResponse>>(),
  updateCategory:
    vi.fn<(client: unknown, leagueId: string, id: string, body: UpdateCategoryRequest) => Promise<CategoryResponse>>(),
  deleteCategory: vi.fn<(client: unknown, leagueId: string, id: string) => Promise<void>>(),
}));

const leaguesApi = vi.hoisted(() => ({
  findOrganization: vi.fn<(client: unknown, organizationId: string) => Promise<OrganizationResponse>>(),
}));

// The real routes and page, with the category API calls replaced: no network.
vi.mock('../../../../src/features/categories/services/categories-api', () => api);
// Only the organization lookup a super admin without membership needs; the rest stays real.
vi.mock('../../../../src/features/leagues/services/leagues-api', async (importOriginal) => ({
  ...(await importOriginal<typeof LeaguesApi>()),
  findOrganization: leaguesApi.findOrganization,
}));

const PATH = `/admin/leagues/${FAKE_ORGANIZATION_ID}/categories`;

const ALUMINUM = buildCategory({ id: '665f1c2a9b1e8a00aaaa0001', name: 'Fake Aluminum', slug: 'fake-aluminum' });
const WOOD = buildCategory({ id: '665f1c2a9b1e8a00aaaa0002', name: 'Fake Wood', active: false });

/** An in-memory catalog behind the mocked API, so a change shows up on the next list read. */
let catalog: CategoryResponse[] = [];

function serveCatalog() {
  api.fetchCategoryPage.mockImplementation((_client, _leagueId, { page, limit, filter }) => {
    const matching = catalog.filter(({ active }) => filter === 'all' || active === (filter === 'active'));
    return Promise.resolve({
      items: matching.slice((page - 1) * limit, page * limit),
      total: matching.length,
      page,
      limit,
    });
  });
  api.createCategory.mockImplementation((_client, _leagueId, body) => {
    const created = buildCategory({ id: '665f1c2a9b1e8a00aaaa0099', ...body });
    catalog = [...catalog, created];
    return Promise.resolve(created);
  });
  api.updateCategory.mockImplementation((_client, _leagueId, id, body) => {
    const current = catalog.find((category) => category.id === id) ?? buildCategory({ id });
    const updated = { ...current, ...body };
    catalog = catalog.map((category) => (category.id === id ? updated : category));
    return Promise.resolve(updated);
  });
  api.deleteCategory.mockImplementation((_client, _leagueId, id) => {
    catalog = catalog.filter((category) => category.id !== id);
    return Promise.resolve();
  });
}

function signedInAs(role: 'board' | 'scorer') {
  return createFakeSession({ me: buildMe({ memberships: [buildMembership({ role })] }) }).controller;
}

/** A super admin who is also a scorer of the league: the platform role wins over the league role. */
const superAdminScorer = () => createFakeSession({ me: buildMe({ platformRoles: ['superAdmin'] }) }).controller;

function itemOf(name: string): HTMLElement {
  const item = screen.getByText(name).closest('li');
  if (item === null) {
    throw new Error(`No list item for ${name}.`);
  }
  return item;
}

describe('categories page', () => {
  beforeEach(() => {
    catalog = [ALUMINUM, WOOD];
    serveCatalog();
  });

  afterEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    document.documentElement.lang = '';
    document.title = '';
  });

  it('lists the categories of the league, the inactive ones marked in text', async () => {
    renderAppRoute(PATH, 'es', signedInAs('board'));

    const list = await screen.findByRole('list', { name: 'Categorías' });

    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('Fake Aluminum');
    expect(items[0]).toHaveTextContent('fake-aluminum');
    expect(items[0]).not.toHaveTextContent('Inactiva');
    expect(items[1]).toHaveTextContent('Fake Wood Inactiva');
    await waitFor(() => {
      expect(document.title).toBe('Categorías — Pokbol');
    });
  });

  it('asks only for the active or the inactive ones with the filter', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await screen.findByRole('list', { name: 'Categorías' });

    await user.selectOptions(screen.getByLabelText('Mostrar'), 'Inactivas');

    await waitFor(() => {
      expect(within(screen.getByRole('list', { name: 'Categorías' })).getAllByRole('listitem')).toHaveLength(1);
    });
    expect(screen.getByRole('list', { name: 'Categorías' })).toHaveTextContent('Fake Wood');
    expect(api.fetchCategoryPage).toHaveBeenLastCalledWith(
      expect.anything(),
      FAKE_ORGANIZATION_ID,
      { page: 1, limit: 20, filter: 'inactive' },
      expect.anything(),
    );
  });

  it('says so when there are no categories', async () => {
    catalog = [];
    renderAppRoute(PATH, 'es', signedInAs('board'));

    expect(await screen.findByText('No hay categorías que mostrar.')).toBeInTheDocument();
  });

  it('shows the error of the list and loads it again on retry', async () => {
    const user = userEvent.setup();
    api.fetchCategoryPage.mockRejectedValueOnce(new ApiError({ status: 0, code: 'NETWORK_ERROR' }));
    renderAppRoute(PATH, 'es', signedInAs('board'));

    expect(await screen.findByRole('alert')).toHaveTextContent('No hay conexión con el servidor.');
    await user.click(screen.getByRole('button', { name: 'Intentar de nuevo' }));

    expect(await screen.findByRole('list', { name: 'Categorías' })).toBeInTheDocument();
  });

  it('pages through the list with previous and next', async () => {
    const user = userEvent.setup();
    catalog = Array.from({ length: 25 }, (_, index) =>
      buildCategory({ id: `665f1c2a9b1e8a00aaaa${String(index).padStart(4, '0')}`, name: `Fake ${String(index + 1)}` }),
    );
    renderAppRoute(PATH, 'es', signedInAs('scorer'));
    const pagination = await screen.findByRole('navigation', { name: 'Páginas de categorías' });
    expect(within(pagination).getByText('Página 1 de 2')).toBeInTheDocument();
    expect(within(pagination).getByRole('button', { name: 'Anterior' })).toBeDisabled();

    await user.click(within(pagination).getByRole('button', { name: 'Siguiente' }));

    expect(await screen.findByText('Página 2 de 2')).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Categorías' })).getAllByRole('listitem')).toHaveLength(5);
    expect(screen.getByRole('button', { name: 'Siguiente' })).toBeDisabled();
  });

  it('creates a category and shows it in the list', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await user.click(await screen.findByRole('button', { name: 'Nueva categoría' }));
    expect(screen.getByRole('heading', { level: 2, name: 'Nueva categoría' })).toHaveFocus();

    await user.type(screen.getByLabelText('Nombre'), '  Fake Softball ');
    await user.type(screen.getByLabelText('Identificador (opcional)'), 'fake-softball');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(await screen.findByText('Se creó la categoría «Fake Softball».')).toBeInTheDocument();
    expect(await screen.findByRole('list', { name: 'Categorías' })).toHaveTextContent('Fake Softball');
    expect(api.createCategory).toHaveBeenCalledWith(expect.anything(), FAKE_ORGANIZATION_ID, {
      name: 'Fake Softball',
      slug: 'fake-softball',
    });
  });

  it('writes the identifier in lowercase with hyphens instead of spaces', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await user.click(await screen.findByRole('button', { name: 'Nueva categoría' }));

    await user.type(screen.getByLabelText('Identificador (opcional)'), 'Fake Softball');

    expect(screen.getByLabelText('Identificador (opcional)')).toHaveValue('fake-softball');
  });

  it('checks the identifier length before sending and puts the problem next to its field', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await user.click(await screen.findByRole('button', { name: 'Nueva categoría' }));

    await user.type(screen.getByLabelText('Nombre'), 'Fake Softball');
    await user.type(screen.getByLabelText('Identificador (opcional)'), 'a');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    const slug = screen.getByLabelText('Identificador (opcional)');
    expect(slug).toHaveFocus();
    expect(slug).toHaveAttribute('aria-invalid', 'true');
    expect(slug).toHaveAccessibleDescription(/Usa de 2 a 60 minúsculas/);
    expect(api.createCategory).not.toHaveBeenCalled();
  });

  it('asks for a name before sending', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await user.click(await screen.findByRole('button', { name: 'Nueva categoría' }));

    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(screen.getByLabelText('Nombre')).toHaveAccessibleDescription(/Escribe el nombre de la categoría\./);
    expect(api.createCategory).not.toHaveBeenCalled();
  });

  it('shows the translated CATEGORY_NAME_TAKEN for a duplicate name and keeps the form', async () => {
    const user = userEvent.setup();
    api.createCategory.mockRejectedValueOnce(new ApiError({ status: 409, code: 'CATEGORY_NAME_TAKEN' }));
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await user.click(await screen.findByRole('button', { name: 'Nueva categoría' }));

    await user.type(screen.getByLabelText('Nombre'), 'FAKE ALUMINUM');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Ya existe una categoría con ese nombre. Elige otro.');
    expect(screen.getByLabelText('Nombre')).toHaveValue('FAKE ALUMINUM');
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeEnabled();
  });

  it('puts a rule the API reports next to its field', async () => {
    const user = userEvent.setup();
    api.createCategory.mockRejectedValueOnce(
      new ApiError({
        status: 400,
        code: 'VALIDATION_FAILED',
        details: { fields: [{ field: 'description', constraints: ['maxLength'] }] },
      }),
    );
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await user.click(await screen.findByRole('button', { name: 'Nueva categoría' }));

    await user.type(screen.getByLabelText('Nombre'), 'Fake Softball');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    const description = await screen.findByLabelText('Descripción (opcional)');
    await waitFor(() => {
      expect(description).toHaveFocus();
    });
    expect(description).toHaveAccessibleDescription(/La descripción puede tener hasta 300 caracteres\./);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('edits a category, sending a cleared slug as an empty string', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await screen.findByRole('list', { name: 'Categorías' });

    await user.click(
      within(screen.getByRole('group', { name: 'Fake Aluminum' })).getByRole('button', { name: 'Editar' }),
    );
    expect(screen.getByLabelText('Identificador (opcional)')).toHaveValue('fake-aluminum');
    await user.clear(screen.getByLabelText('Identificador (opcional)'));
    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(await screen.findByText('Se guardó la categoría «Fake Aluminum».')).toBeInTheDocument();
    expect(api.updateCategory).toHaveBeenCalledWith(expect.anything(), FAKE_ORGANIZATION_ID, ALUMINUM.id, {
      slug: '',
    });
  });

  it('closes the edit form without a request when nothing changed', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await screen.findByRole('list', { name: 'Categorías' });

    await user.click(
      within(screen.getByRole('group', { name: 'Fake Aluminum' })).getByRole('button', { name: 'Editar' }),
    );
    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(await screen.findByRole('list', { name: 'Categorías' })).toBeInTheDocument();
    expect(api.updateCategory).not.toHaveBeenCalled();
  });

  it('cancels the create form and goes back to the list', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await user.click(await screen.findByRole('button', { name: 'Nueva categoría' }));

    await user.click(screen.getByRole('button', { name: 'Cancelar' }));

    expect(screen.getByRole('list', { name: 'Categorías' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 2 })).not.toBeInTheDocument();
  });

  it('deactivates and reactivates a category', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await screen.findByRole('list', { name: 'Categorías' });

    await user.click(
      within(screen.getByRole('group', { name: 'Fake Aluminum' })).getByRole('button', { name: 'Desactivar' }),
    );
    expect(await screen.findByText('Se desactivó la categoría «Fake Aluminum».')).toBeInTheDocument();
    await user.click(
      within(await screen.findByRole('group', { name: 'Fake Aluminum' })).getByRole('button', { name: 'Reactivar' }),
    );

    expect(await screen.findByText('Se reactivó la categoría «Fake Aluminum».')).toBeInTheDocument();
    expect(api.updateCategory).toHaveBeenNthCalledWith(1, expect.anything(), FAKE_ORGANIZATION_ID, ALUMINUM.id, {
      active: false,
    });
    expect(api.updateCategory).toHaveBeenNthCalledWith(2, expect.anything(), FAKE_ORGANIZATION_ID, ALUMINUM.id, {
      active: true,
    });
  });

  it('shows the error of a failed deactivation in the item', async () => {
    const user = userEvent.setup();
    api.updateCategory.mockRejectedValueOnce(new ApiError({ status: 404, code: 'CATEGORY_NOT_FOUND' }));
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await screen.findByRole('list', { name: 'Categorías' });

    await user.click(
      within(screen.getByRole('group', { name: 'Fake Aluminum' })).getByRole('button', { name: 'Desactivar' }),
    );

    expect(await within(itemOf('Fake Aluminum')).findByRole('alert')).toHaveTextContent('No encontramos la categoría.');
  });

  it('deletes a category after confirming', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await screen.findByRole('list', { name: 'Categorías' });

    await user.click(
      within(screen.getByRole('group', { name: 'Fake Wood' })).getByRole('button', { name: 'Eliminar' }),
    );
    expect(
      within(itemOf('Fake Wood')).getByText('¿Eliminar la categoría «Fake Wood»? No se puede deshacer.'),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Sí, eliminar' }));

    expect(await screen.findByText('Se eliminó la categoría «Fake Wood».')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByRole('list', { name: 'Categorías' })).not.toHaveTextContent('Fake Wood');
    });
    expect(api.deleteCategory).toHaveBeenCalledWith(expect.anything(), FAKE_ORGANIZATION_ID, WOOD.id);
  });

  it('keeps the category when the deletion is cancelled', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await screen.findByRole('list', { name: 'Categorías' });

    await user.click(
      within(screen.getByRole('group', { name: 'Fake Wood' })).getByRole('button', { name: 'Eliminar' }),
    );
    await user.click(screen.getByRole('button', { name: 'Cancelar' }));

    expect(screen.getByRole('group', { name: 'Fake Wood' })).toBeInTheDocument();
    expect(api.deleteCategory).not.toHaveBeenCalled();
  });

  it('offers to deactivate a category in use instead of deleting it', async () => {
    const user = userEvent.setup();
    api.deleteCategory.mockRejectedValueOnce(new ApiError({ status: 409, code: 'CATEGORY_IN_USE' }));
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await screen.findByRole('list', { name: 'Categorías' });

    await user.click(
      within(screen.getByRole('group', { name: 'Fake Aluminum' })).getByRole('button', { name: 'Eliminar' }),
    );
    await user.click(screen.getByRole('button', { name: 'Sí, eliminar' }));
    const item = itemOf('Fake Aluminum');
    expect(await within(item).findByRole('alert')).toHaveTextContent(
      'La categoría se usa en un torneo y no se puede eliminar. Puedes desactivarla.',
    );
    expect(within(item).queryByRole('button', { name: 'Sí, eliminar' })).not.toBeInTheDocument();
    await user.click(within(item).getByRole('button', { name: 'Desactivarla' }));

    expect(await screen.findByText('Se desactivó la categoría «Fake Aluminum».')).toBeInTheDocument();
    await waitFor(() => {
      expect(itemOf('Fake Aluminum')).toHaveTextContent('Fake Aluminum Inactiva');
    });
    expect(api.updateCategory).toHaveBeenCalledWith(expect.anything(), FAKE_ORGANIZATION_ID, ALUMINUM.id, {
      active: false,
    });
  });

  it('only says the category is in use when it is already inactive', async () => {
    const user = userEvent.setup();
    api.deleteCategory.mockRejectedValueOnce(new ApiError({ status: 409, code: 'CATEGORY_IN_USE' }));
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await screen.findByRole('list', { name: 'Categorías' });

    await user.click(
      within(screen.getByRole('group', { name: 'Fake Wood' })).getByRole('button', { name: 'Eliminar' }),
    );
    await user.click(screen.getByRole('button', { name: 'Sí, eliminar' }));

    const item = itemOf('Fake Wood');
    expect(await within(item).findByRole('alert')).toHaveTextContent('La categoría se usa en un torneo');
    expect(within(item).queryByRole('button', { name: 'Desactivarla' })).not.toBeInTheDocument();
    expect(within(item).getByRole('button', { name: 'Cancelar' })).toBeInTheDocument();
  });

  it('keeps the confirmation with the error when the deletion fails otherwise', async () => {
    const user = userEvent.setup();
    api.deleteCategory.mockRejectedValueOnce(new ApiError({ status: 500, code: 'INTERNAL_ERROR' }));
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await screen.findByRole('list', { name: 'Categorías' });

    await user.click(
      within(screen.getByRole('group', { name: 'Fake Wood' })).getByRole('button', { name: 'Eliminar' }),
    );
    await user.click(screen.getByRole('button', { name: 'Sí, eliminar' }));

    const item = itemOf('Fake Wood');
    expect(await within(item).findByRole('alert')).toHaveTextContent('Algo salió mal.');
    expect(within(item).getByRole('button', { name: 'Sí, eliminar' })).toBeEnabled();
  });

  it('goes back a page when the only category of the last page is deleted', async () => {
    const user = userEvent.setup();
    catalog = Array.from({ length: 21 }, (_, index) =>
      buildCategory({ id: `665f1c2a9b1e8a00aaaa${String(index).padStart(4, '0')}`, name: `Fake ${String(index + 1)}` }),
    );
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await user.click(await screen.findByRole('button', { name: 'Siguiente' }));
    await screen.findByText('Página 2 de 2');

    await user.click(within(screen.getByRole('group', { name: 'Fake 21' })).getByRole('button', { name: 'Eliminar' }));
    await user.click(screen.getByRole('button', { name: 'Sí, eliminar' }));

    expect(await screen.findByText('Se eliminó la categoría «Fake 21».')).toBeInTheDocument();
    await waitFor(() => {
      expect(within(screen.getByRole('list', { name: 'Categorías' })).getAllByRole('listitem')).toHaveLength(20);
    });
    expect(screen.queryByRole('navigation', { name: 'Páginas de categorías' })).not.toBeInTheDocument();
  });

  it('shows a scorer the list read-only', async () => {
    renderAppRoute(PATH, 'es', signedInAs('scorer'));

    const list = await screen.findByRole('list', { name: 'Categorías' });

    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    expect(
      screen.getByText('Puedes consultar las categorías; solo la directiva puede cambiarlas.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Nueva categoría' })).not.toBeInTheDocument();
    expect(within(list).queryAllByRole('button')).toHaveLength(0);
    expect(screen.getByLabelText('Mostrar')).toBeInTheDocument();
  });

  it('lets a super admin manage the categories, whatever the league role', async () => {
    renderAppRoute(PATH, 'es', superAdminScorer());

    expect(await screen.findByRole('button', { name: 'Nueva categoría' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Fake Aluminum' })).toBeInTheDocument();
  });

  it('lets a super admin without a membership in the league manage the categories', async () => {
    leaguesApi.findOrganization.mockResolvedValue({
      id: FAKE_ORGANIZATION_ID,
      name: 'Fake League',
      slug: 'fake-league',
      status: 'active',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    });
    const session = createFakeSession({ me: buildMe({ memberships: [], platformRoles: ['superAdmin'] }) }).controller;

    renderAppRoute(PATH, 'es', session);

    expect(await screen.findByRole('group', { name: 'Fake Aluminum' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Fake Aluminum' })).toBeInTheDocument();
    expect(
      screen.queryByText('Puedes consultar las categorías; solo la directiva puede cambiarlas.'),
    ).not.toBeInTheDocument();
    expect(leaguesApi.findOrganization).toHaveBeenCalledWith(
      expect.anything(),
      FAKE_ORGANIZATION_ID,
      expect.anything(),
    );
  });

  it('shows the translated CATEGORY_SLUG_TAKEN and keeps the form', async () => {
    const user = userEvent.setup();
    api.createCategory.mockRejectedValueOnce(new ApiError({ status: 409, code: 'CATEGORY_SLUG_TAKEN' }));
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await user.click(await screen.findByRole('button', { name: 'Nueva categoría' }));

    await user.type(screen.getByLabelText('Nombre'), 'Fake Softball');
    await user.type(screen.getByLabelText('Identificador (opcional)'), 'fake-aluminum');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Ya existe una categoría con ese identificador. Elige otro.',
    );
    expect(screen.getByLabelText('Identificador (opcional)')).toHaveValue('fake-aluminum');
  });

  it('puts a slug rule the API reports next to the slug field', async () => {
    const user = userEvent.setup();
    api.updateCategory.mockRejectedValueOnce(
      new ApiError({
        status: 400,
        code: 'VALIDATION_FAILED',
        details: { fields: [{ field: 'slug', constraints: ['matches'] }] },
      }),
    );
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await screen.findByRole('list', { name: 'Categorías' });
    await user.click(
      within(screen.getByRole('group', { name: 'Fake Aluminum' })).getByRole('button', { name: 'Editar' }),
    );

    await user.clear(screen.getByLabelText('Identificador (opcional)'));
    await user.type(screen.getByLabelText('Identificador (opcional)'), 'fake-softball');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    const slug = screen.getByLabelText('Identificador (opcional)');
    await waitFor(() => {
      expect(slug).toHaveFocus();
    });
    expect(slug).toHaveAttribute('aria-invalid', 'true');
    expect(slug).toHaveAccessibleDescription(/Usa de 2 a 60 minúsculas/);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('edits only the description, sending a cleared description as an empty string', async () => {
    const user = userEvent.setup();
    catalog = [buildCategory({ ...ALUMINUM, description: 'Fake description' }), WOOD];
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await screen.findByRole('list', { name: 'Categorías' });
    await user.click(
      within(screen.getByRole('group', { name: 'Fake Aluminum' })).getByRole('button', { name: 'Editar' }),
    );

    await user.clear(screen.getByLabelText('Descripción (opcional)'));
    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(await screen.findByText('Se guardó la categoría «Fake Aluminum».')).toBeInTheDocument();
    expect(api.updateCategory).toHaveBeenCalledTimes(1);
    expect(api.updateCategory).toHaveBeenCalledWith(expect.anything(), FAKE_ORGANIZATION_ID, ALUMINUM.id, {
      description: '',
    });
  });

  it('goes back a page when deactivating hides the only category of the last page', async () => {
    const user = userEvent.setup();
    catalog = Array.from({ length: 21 }, (_, index) =>
      buildCategory({ id: `665f1c2a9b1e8a00aaaa${String(index).padStart(4, '0')}`, name: `Fake ${String(index + 1)}` }),
    );
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await screen.findByRole('list', { name: 'Categorías' });
    await user.selectOptions(screen.getByLabelText('Mostrar'), 'Activas');
    await user.click(await screen.findByRole('button', { name: 'Siguiente' }));
    await screen.findByText('Página 2 de 2');

    await user.click(
      within(screen.getByRole('group', { name: 'Fake 21' })).getByRole('button', { name: 'Desactivar' }),
    );

    expect(await screen.findByText('Se desactivó la categoría «Fake 21».')).toBeInTheDocument();
    await waitFor(() => {
      expect(within(screen.getByRole('list', { name: 'Categorías' })).getAllByRole('listitem')).toHaveLength(20);
    });
    expect(api.fetchCategoryPage).toHaveBeenLastCalledWith(
      expect.anything(),
      FAKE_ORGANIZATION_ID,
      { page: 1, limit: 20, filter: 'active' },
      expect.anything(),
    );
  });

  it('shows the screen in english', async () => {
    renderAppRoute(PATH, 'en', signedInAs('board'));

    expect(await screen.findByRole('heading', { level: 1, name: 'Categories' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New category' })).toBeInTheDocument();
    expect(screen.getByText('Fake Wood').closest('li')).toHaveTextContent('Inactive');
    expect(screen.getByLabelText('Show')).toBeInTheDocument();
  });
});
