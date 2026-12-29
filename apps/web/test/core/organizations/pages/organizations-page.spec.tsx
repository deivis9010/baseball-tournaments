import type {
  CreateOrganizationRequest,
  OrganizationResponse,
  UpdateOrganizationRequest,
} from '@baseball-tournaments/contracts/core';
import { fireEvent, screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../../../src/core/http/api-error';
import { renderAppRoute } from '../../../app/render-app-route';
import { buildMe } from '../../../builders/me-response';
import { buildOrganizationResponse } from '../../../builders/organization-response';
import { createFakeSession } from '../../../helpers/fake-session';

const api = vi.hoisted(() => ({
  fetchAllOrganizations: vi.fn<(client: unknown, signal?: AbortSignal) => Promise<OrganizationResponse[]>>(),
  createOrganization: vi.fn<(client: unknown, body: CreateOrganizationRequest) => Promise<OrganizationResponse>>(),
  updateOrganization:
    vi.fn<
      (client: unknown, organizationId: string, body: UpdateOrganizationRequest) => Promise<OrganizationResponse>
    >(),
}));

// The real routes and page, with the API calls replaced: no network.
vi.mock('../../../../src/core/organizations/services/organizations-api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  ...api,
}));

const PATH = '/admin/leagues';
const NORTE = buildOrganizationResponse();
const SUR = buildOrganizationResponse({
  id: '665f1c2a9b1e8a00aaaa0002',
  name: 'Fake Liga Sur',
  slug: 'fake-liga-sur',
  status: 'inactive',
});

/** An in-memory list behind the mocked API, so a change shows up on the next read. */
let catalog: OrganizationResponse[] = [];

function signedInAsSuperAdmin() {
  return createFakeSession({ me: buildMe({ memberships: [], platformRoles: ['superAdmin'] }) }).controller;
}

async function openList() {
  return screen.findByRole('list', { name: 'Ligas' });
}

/** A promise with its resolve, to hold an answer until the test lets it go. */
function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('organizations page', () => {
  beforeEach(() => {
    catalog = [NORTE, SUR];
    api.fetchAllOrganizations.mockImplementation(() => Promise.resolve([...catalog]));
    api.createOrganization.mockImplementation((_client, body) => {
      const created = buildOrganizationResponse({ id: '665f1c2a9b1e8a00aaaa0003', ...body });
      catalog = [...catalog, created];
      return Promise.resolve(created);
    });
    api.updateOrganization.mockImplementation((_client, organizationId, body) => {
      const current = catalog.find(({ id }) => id === organizationId) ?? NORTE;
      const updated = { ...current, ...body };
      catalog = catalog.map((item) => (item.id === organizationId ? updated : item));
      return Promise.resolve(updated);
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    document.documentElement.lang = '';
    document.title = '';
  });

  it('lists every league with its identifier, the inactive one marked in text', async () => {
    renderAppRoute(PATH, 'es', signedInAsSuperAdmin());

    const list = await openList();

    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('Fake Liga Norte');
    expect(items[0]).toHaveTextContent('fake-liga-norte');
    expect(items[0]).not.toHaveTextContent('Inactiva');
    expect(items[1]).toHaveTextContent('Inactiva');
    expect(within(list).getByRole('link', { name: 'Ir a la liga Fake Liga Norte' })).toHaveAttribute(
      'href',
      `/admin/leagues/${NORTE.id}`,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Ligas' })).toBeInTheDocument();
  });

  it('shows the screen in english', async () => {
    renderAppRoute(PATH, 'en', signedInAsSuperAdmin());

    const list = await screen.findByRole('list', { name: 'Leagues' });

    expect(within(list).getByRole('button', { name: 'Edit Fake Liga Norte' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New league' })).toBeInTheDocument();
  });

  it('says there are no leagues yet when the list is empty', async () => {
    catalog = [];
    renderAppRoute(PATH, 'es', signedInAsSuperAdmin());

    const empty = await screen.findByText('Aún no hay ligas en la plataforma.');

    expect(empty).toBeInTheDocument();
  });

  it('shows the error of the list and reads it again on retry', async () => {
    const user = userEvent.setup();
    api.fetchAllOrganizations.mockRejectedValueOnce(new ApiError({ status: 0, code: 'NETWORK_ERROR' }));
    renderAppRoute(PATH, 'es', signedInAsSuperAdmin());

    await user.click(await screen.findByRole('button', { name: 'Intentar de nuevo' }));

    expect(await openList()).toBeInTheDocument();
  });

  it('creates a league, reloads the list and announces it in a focused notice', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAsSuperAdmin());
    await openList();

    await user.click(screen.getByRole('button', { name: 'Nueva liga' }));
    expect(screen.getByRole('heading', { level: 2, name: 'Nueva liga' })).toHaveFocus();
    await user.type(screen.getByLabelText('Nombre'), ' Fake Liga Centro ');
    await user.type(screen.getByLabelText('Identificador'), 'fake-liga-centro');
    await user.click(screen.getByRole('button', { name: 'Crear liga' }));

    const notice = await screen.findByText('Se creó la liga Fake Liga Centro.');
    expect(notice.closest('[role="status"]')).toHaveFocus();
    expect(api.createOrganization).toHaveBeenCalledWith(expect.anything(), {
      name: 'Fake Liga Centro',
      slug: 'fake-liga-centro',
    });
    expect(within(await openList()).getByText('fake-liga-centro')).toBeInTheDocument();
    expect(api.fetchAllOrganizations).toHaveBeenCalledTimes(2);
  });

  it('turns capital letters typed in the identifier into lowercase', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAsSuperAdmin());
    await openList();
    await user.click(screen.getByRole('button', { name: 'Nueva liga' }));

    await user.type(screen.getByLabelText('Identificador'), 'Fake LIGA Centro-');

    expect(screen.getByLabelText('Identificador')).toHaveValue('fake-liga-centro-');
  });

  it('sends the identifier without the hyphen typed at the end', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAsSuperAdmin());
    await openList();
    await user.click(screen.getByRole('button', { name: 'Nueva liga' }));
    await user.type(screen.getByLabelText('Nombre'), 'Fake Liga Centro');
    await user.type(screen.getByLabelText('Identificador'), 'Fake Centro-');

    await user.click(screen.getByRole('button', { name: 'Crear liga' }));

    await screen.findByText('Se creó la liga Fake Liga Centro.');
    expect(api.createOrganization).toHaveBeenCalledWith(expect.anything(), {
      name: 'Fake Liga Centro',
      slug: 'fake-centro',
    });
  });

  it('focuses the first invalid field and says what is wrong next to it', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAsSuperAdmin());
    await openList();
    await user.click(screen.getByRole('button', { name: 'Nueva liga' }));
    await user.type(screen.getByLabelText('Identificador'), 'f');

    await user.click(screen.getByRole('button', { name: 'Crear liga' }));

    const name = screen.getByLabelText('Nombre');
    expect(name).toHaveFocus();
    expect(name).toHaveAccessibleDescription(/Escribe el nombre de la liga\./);
    expect(screen.getByLabelText('Identificador')).toHaveAccessibleDescription(
      /El identificador debe tener al menos 2 caracteres\./,
    );
    expect(api.createOrganization).not.toHaveBeenCalled();
  });

  it('shows a taken identifier next to the field and focuses it', async () => {
    const user = userEvent.setup();
    api.createOrganization.mockRejectedValueOnce(new ApiError({ status: 409, code: 'ORGANIZATION_SLUG_TAKEN' }));
    renderAppRoute(PATH, 'es', signedInAsSuperAdmin());
    await openList();
    await user.click(screen.getByRole('button', { name: 'Nueva liga' }));
    await user.type(screen.getByLabelText('Nombre'), 'Fake Liga Norte Dos');
    await user.type(screen.getByLabelText('Identificador'), 'fake-liga-norte');

    await user.click(screen.getByRole('button', { name: 'Crear liga' }));

    const slug = screen.getByLabelText('Identificador');
    await vi.waitFor(() => {
      expect(slug).toHaveFocus();
    });
    expect(slug).toHaveAccessibleDescription(/Ya existe una liga con ese identificador\. Elige otro\./);
    expect(slug).toHaveAttribute('aria-invalid', 'true');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows any other error code in the alert above the form', async () => {
    const user = userEvent.setup();
    api.createOrganization.mockRejectedValueOnce(new ApiError({ status: 403, code: 'FORBIDDEN' }));
    renderAppRoute(PATH, 'es', signedInAsSuperAdmin());
    await openList();
    await user.click(screen.getByRole('button', { name: 'Nueva liga' }));
    await user.type(screen.getByLabelText('Nombre'), 'Fake Liga Centro');
    await user.type(screen.getByLabelText('Identificador'), 'fake-liga-centro');

    await user.click(screen.getByRole('button', { name: 'Crear liga' }));

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByLabelText('Nombre')).toHaveValue('Fake Liga Centro');
  });

  it('sends once on a fast double click', async () => {
    const user = userEvent.setup();
    const answer = deferred<OrganizationResponse>();
    api.createOrganization.mockReturnValueOnce(answer.promise);
    renderAppRoute(PATH, 'es', signedInAsSuperAdmin());
    await openList();
    await user.click(screen.getByRole('button', { name: 'Nueva liga' }));
    await user.type(screen.getByLabelText('Nombre'), 'Fake Liga Centro');
    await user.type(screen.getByLabelText('Identificador'), 'fake-liga-centro');
    const submit = screen.getByRole('button', { name: 'Crear liga' });

    await user.dblClick(submit);
    expect(api.createOrganization).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Creando…' })).toBeDisabled();
    answer.resolve(buildOrganizationResponse({ id: '665f1c2a9b1e8a00aaaa0003', name: 'Fake Liga Centro' }));

    expect(await screen.findByText('Se creó la liga Fake Liga Centro.')).toBeInTheDocument();
    expect(api.createOrganization).toHaveBeenCalledTimes(1);
  });

  it('releases the lock after a rejection so the form can be sent again', async () => {
    const user = userEvent.setup();
    api.createOrganization.mockRejectedValueOnce(new ApiError({ status: 0, code: 'NETWORK_ERROR' }));
    renderAppRoute(PATH, 'es', signedInAsSuperAdmin());
    await openList();
    await user.click(screen.getByRole('button', { name: 'Nueva liga' }));
    await user.type(screen.getByLabelText('Nombre'), 'Fake Liga Centro');
    await user.type(screen.getByLabelText('Identificador'), 'fake-liga-centro');
    await user.click(screen.getByRole('button', { name: 'Crear liga' }));
    await screen.findByRole('alert');

    await user.click(screen.getByRole('button', { name: 'Crear liga' }));

    expect(await screen.findByText('Se creó la liga Fake Liga Centro.')).toBeInTheDocument();
    expect(api.createOrganization).toHaveBeenCalledTimes(2);
  });

  it('gives the focus back to "Nueva liga" on cancel', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAsSuperAdmin());
    await openList();
    await user.click(screen.getByRole('button', { name: 'Nueva liga' }));

    await user.click(screen.getByRole('button', { name: 'Cancelar' }));

    expect(screen.getByRole('button', { name: 'Nueva liga' })).toHaveFocus();
    expect(api.createOrganization).not.toHaveBeenCalled();
  });

  it('edits a league in its row and announces the saved name', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAsSuperAdmin());
    const list = await openList();

    await user.click(within(list).getByRole('button', { name: 'Editar Fake Liga Norte' }));
    const form = within(list).getByRole('region', { name: 'Editar liga' });
    expect(within(form).getByLabelText('Nombre')).toHaveValue('Fake Liga Norte');
    expect(screen.getByRole('button', { name: 'Editar Fake Liga Sur' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Nueva liga' })).not.toBeInTheDocument();
    await user.clear(within(form).getByLabelText('Nombre'));
    await user.type(within(form).getByLabelText('Nombre'), 'Fake Liga Poniente');
    await user.click(within(form).getByRole('button', { name: 'Guardar cambios' }));

    expect(await screen.findByText('Se guardó la liga Fake Liga Poniente.')).toBeInTheDocument();
    expect(api.updateOrganization).toHaveBeenCalledWith(expect.anything(), NORTE.id, { name: 'Fake Liga Poniente' });
    expect(within(await openList()).getByText('Fake Liga Poniente')).toBeInTheDocument();
  });

  it('warns under the identifier when it differs from the current one', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAsSuperAdmin());
    const list = await openList();
    await user.click(within(list).getByRole('button', { name: 'Editar Fake Liga Norte' }));
    const slug = screen.getByLabelText('Identificador');
    expect(slug).not.toHaveAccessibleDescription(/direcciones/);

    await user.type(slug, '-dos');

    expect(slug).toHaveValue('fake-liga-norte-dos');
    expect(slug).toHaveAccessibleDescription(/El identificador forma parte de las direcciones de la liga\./);
  });

  it('closes without a request when nothing changed and gives the focus back to its "Editar"', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAsSuperAdmin());
    const list = await openList();
    await user.click(within(list).getByRole('button', { name: 'Editar Fake Liga Norte' }));

    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

    expect(screen.getByRole('button', { name: 'Editar Fake Liga Norte' })).toHaveFocus();
    expect(api.updateOrganization).not.toHaveBeenCalled();
  });

  it('gives the focus back to the "Editar" that opened the form on cancel', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAsSuperAdmin());
    const list = await openList();
    await user.click(within(list).getByRole('button', { name: 'Editar Fake Liga Sur' }));

    await user.click(screen.getByRole('button', { name: 'Cancelar' }));

    expect(screen.getByRole('button', { name: 'Editar Fake Liga Sur' })).toHaveFocus();
  });

  it('shows the leagues card to a super admin in the picker', async () => {
    renderAppRoute('/admin', 'es', signedInAsSuperAdmin());

    const card = await screen.findByRole('link', { name: /^Ligas/ });

    expect(card).toHaveAttribute('href', PATH);
    expect(screen.getByRole('link', { name: /^Cuentas/ })).toBeInTheDocument();
  });

  it('never shows the page to an account that is not a super admin', async () => {
    renderAppRoute(PATH, 'es', createFakeSession({ me: buildMe({ memberships: [] }) }).controller);

    expect(await screen.findByRole('heading', { level: 1, name: 'Sin acceso' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1, name: 'Ligas' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Nueva liga' })).not.toBeInTheDocument();
    expect(api.fetchAllOrganizations).not.toHaveBeenCalled();
  });

  it('never shows the leagues card to a board member with several leagues', async () => {
    const me = buildMe({
      memberships: [
        { organizationId: NORTE.id, organizationName: NORTE.name, organizationSlug: NORTE.slug, role: 'board' },
        { organizationId: SUR.id, organizationName: SUR.name, organizationSlug: SUR.slug, role: 'board' },
      ],
    });
    renderAppRoute('/admin', 'es', createFakeSession({ me }).controller);

    await screen.findByRole('heading', { level: 1, name: 'Elige una liga' });

    expect(screen.queryByRole('link', { name: /^Ligas/ })).not.toBeInTheDocument();
  });

  it('sends once when the form is submitted twice before it renders again', async () => {
    const user = userEvent.setup();
    const answer = deferred<OrganizationResponse>();
    api.createOrganization.mockReturnValueOnce(answer.promise);
    renderAppRoute(PATH, 'es', signedInAsSuperAdmin());
    await openList();
    await user.click(screen.getByRole('button', { name: 'Nueva liga' }));
    await user.type(screen.getByLabelText('Nombre'), 'Fake Liga Centro');
    await user.type(screen.getByLabelText('Identificador'), 'fake-liga-centro');
    const form = screen.getByRole('button', { name: 'Crear liga' }).closest('form');
    if (form === null) {
      throw new Error('the create form is not rendered');
    }

    fireEvent.submit(form);
    fireEvent.submit(form);

    expect(api.createOrganization).toHaveBeenCalledTimes(1);
    answer.resolve(buildOrganizationResponse({ id: '665f1c2a9b1e8a00aaaa0003', name: 'Fake Liga Centro' }));
    expect(await screen.findByText('Se creó la liga Fake Liga Centro.')).toBeInTheDocument();
  });

  it('shows the rule the API reports on the identifier next to it', async () => {
    const user = userEvent.setup();
    api.createOrganization.mockRejectedValueOnce(
      new ApiError({
        status: 400,
        code: 'VALIDATION_FAILED',
        details: { fields: [{ field: 'slug', constraints: ['matches'] }] },
      }),
    );
    renderAppRoute(PATH, 'es', signedInAsSuperAdmin());
    await openList();
    await user.click(screen.getByRole('button', { name: 'Nueva liga' }));
    await user.type(screen.getByLabelText('Nombre'), 'Fake Liga Centro');
    await user.type(screen.getByLabelText('Identificador'), 'fake-liga-centro');

    await user.click(screen.getByRole('button', { name: 'Crear liga' }));

    const slug = screen.getByLabelText('Identificador');
    await vi.waitFor(() => {
      expect(slug).toHaveFocus();
    });
    expect(slug).toHaveAccessibleDescription(/Usa solo letras minúsculas sin acentos, números y guiones entre ellos\./);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('announces a saved change in a focused notice and hides it when another form opens', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAsSuperAdmin());
    const list = await openList();
    await user.click(within(list).getByRole('button', { name: 'Editar Fake Liga Sur' }));
    const slug = screen.getByLabelText('Identificador');
    await user.clear(slug);
    await user.type(slug, 'fake-liga-oriente');

    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

    const notice = await screen.findByText('Se guardó la liga Fake Liga Sur.');
    const status = notice.closest('[role="status"]');
    expect(status).toHaveFocus();
    expect(api.updateOrganization).toHaveBeenCalledWith(expect.anything(), SUR.id, { slug: 'fake-liga-oriente' });
    expect(within(await openList()).getByText('fake-liga-oriente')).toBeInTheDocument();
    expect(api.fetchAllOrganizations).toHaveBeenCalledTimes(2);
    await user.click(screen.getByRole('button', { name: 'Nueva liga' }));
    expect(status).toBeEmptyDOMElement();
  });

  it('shows a taken identifier next to the field when editing, keeping the warning', async () => {
    const user = userEvent.setup();
    api.updateOrganization.mockRejectedValueOnce(new ApiError({ status: 409, code: 'ORGANIZATION_SLUG_TAKEN' }));
    renderAppRoute(PATH, 'es', signedInAsSuperAdmin());
    const list = await openList();
    await user.click(within(list).getByRole('button', { name: 'Editar Fake Liga Norte' }));
    const slug = screen.getByLabelText('Identificador');
    await user.clear(slug);
    await user.type(slug, SUR.slug);

    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

    await vi.waitFor(() => {
      expect(slug).toHaveFocus();
    });
    expect(slug).toHaveAccessibleDescription(/Ya existe una liga con ese identificador\./);
    expect(slug).toHaveAccessibleDescription(/El identificador forma parte de las direcciones de la liga\./);
    expect(screen.getByRole('button', { name: 'Guardar cambios' })).toBeEnabled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows any other error of an edit, translated by its code, in a focused alert', async () => {
    const user = userEvent.setup();
    api.updateOrganization.mockRejectedValueOnce(new ApiError({ status: 404, code: 'ORGANIZATION_NOT_FOUND' }));
    renderAppRoute(PATH, 'es', signedInAsSuperAdmin());
    const list = await openList();
    await user.click(within(list).getByRole('button', { name: 'Editar Fake Liga Norte' }));
    await user.type(screen.getByLabelText('Nombre'), ' Dos');

    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('No encontramos la liga. Es posible que se haya eliminado.');
    expect(alert.parentElement).toHaveFocus();
    expect(screen.getByLabelText('Nombre')).toHaveValue('Fake Liga Norte Dos');
  });
});
