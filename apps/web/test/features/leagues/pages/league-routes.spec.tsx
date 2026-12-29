import type { OrganizationResponse } from '@baseball-tournaments/contracts/core';
import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../../../src/core/http/api-error';
import {
  buildMe,
  buildMembership,
  buildMeWithTwoLeagues,
  FAKE_ORGANIZATION_ID,
  SECOND_FAKE_ORGANIZATION_ID,
} from '../../../builders/me-response';
import { createFakeSession } from '../../../helpers/fake-session';
import { renderAppRoute } from '../../../app/render-app-route';

const api = vi.hoisted(() => ({
  fetchAllOrganizations: vi.fn<() => Promise<OrganizationResponse[]>>(),
  findOrganization: vi.fn<(client: unknown, organizationId: string) => Promise<OrganizationResponse>>(),
  checkLeagueAccess: vi.fn<(client: unknown, leagueId: string) => Promise<void>>(),
}));

const emptyPage = { items: [], total: 0, page: 1, limit: 20 };

// The real routes and pages, with the league API calls replaced: no network.
vi.mock('../../../../src/features/leagues/services/leagues-api', () => api);
// The organization list of a super admin's picker lives in core.
vi.mock('../../../../src/core/organizations/services/organizations-api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchAllOrganizations: api.fetchAllOrganizations,
}));
// The section screens opened here only need an empty list.
vi.mock('../../../../src/features/teams/services/teams-api', () => ({
  fetchTeamPage: vi.fn(() => Promise.resolve(emptyPage)),
}));
vi.mock('../../../../src/features/venues/services/venues-api', () => ({
  fetchVenuePage: vi.fn(() => Promise.resolve(emptyPage)),
}));

const UNKNOWN_ID = '665f1c2a9b1e8a00ffffffff';

function buildOrganization(overrides: Partial<OrganizationResponse> = {}): OrganizationResponse {
  return {
    id: FAKE_ORGANIZATION_ID,
    name: 'Fake League',
    slug: 'fake-league',
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

const superAdmin = () => buildMe({ memberships: [], platformRoles: ['superAdmin'] });

function signedInAs(me = buildMe()) {
  return createFakeSession({ me }).controller;
}

describe('league context routes', () => {
  beforeEach(() => {
    api.fetchAllOrganizations.mockResolvedValue([]);
    api.findOrganization.mockRejectedValue(new ApiError({ status: 404, code: 'ORGANIZATION_NOT_FOUND' }));
    api.checkLeagueAccess.mockRejectedValue(new ApiError({ status: 403, code: 'FORBIDDEN' }));
  });

  afterEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    document.documentElement.lang = '';
    document.title = '';
  });

  it('sends an account with one league from /admin to that league home', async () => {
    const { router } = renderAppRoute('/admin', 'es', signedInAs());

    const heading = await screen.findByRole('heading', { level: 1, name: 'Fake League' });

    expect(heading).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(`/admin/leagues/${FAKE_ORGANIZATION_ID}`);
    await waitFor(() => {
      expect(document.title).toBe('Fake League — Pokbol');
    });
    expect(api.checkLeagueAccess).not.toHaveBeenCalled();
  });

  it('counts a league once when the account holds several roles in it', async () => {
    const me = buildMe({ memberships: [buildMembership({ role: 'board' }), buildMembership({ role: 'scorer' })] });
    const { router } = renderAppRoute('/admin', 'es', signedInAs(me));

    await screen.findByRole('heading', { level: 1, name: 'Fake League' });

    expect(router.state.location.pathname).toBe(`/admin/leagues/${FAKE_ORGANIZATION_ID}`);
  });

  it('shows the picker with the leagues of an account with two leagues', async () => {
    renderAppRoute('/admin', 'es', signedInAs(buildMeWithTwoLeagues()));

    await screen.findByRole('heading', { level: 1, name: 'Elige una liga' });

    const list = within(screen.getByRole('main')).getByRole('list');
    expect(within(list).getByRole('link', { name: 'Fake League' })).toHaveAttribute(
      'href',
      `/admin/leagues/${FAKE_ORGANIZATION_ID}`,
    );
    expect(within(list).getByRole('link', { name: 'Second Fake League' })).toHaveAttribute(
      'href',
      `/admin/leagues/${SECOND_FAKE_ORGANIZATION_ID}`,
    );
    expect(api.fetchAllOrganizations).not.toHaveBeenCalled();
  });

  it('opens the league picked from the picker', async () => {
    const user = userEvent.setup();
    renderAppRoute('/admin', 'es', signedInAs(buildMeWithTwoLeagues()));

    await user.click(await screen.findByRole('link', { name: 'Second Fake League' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Second Fake League' })).toHaveFocus();
  });

  it('shows a super admin every organization, inactive ones marked in text', async () => {
    api.fetchAllOrganizations.mockResolvedValue([
      buildOrganization(),
      buildOrganization({ id: SECOND_FAKE_ORGANIZATION_ID, name: 'Closed League', status: 'inactive' }),
    ]);
    renderAppRoute('/admin', 'es', signedInAs(superAdmin()));

    const closed = await screen.findByRole('link', { name: 'Closed League Inactiva' });

    expect(closed).toHaveAttribute('href', `/admin/leagues/${SECOND_FAKE_ORGANIZATION_ID}`);
    expect(screen.getByRole('link', { name: 'Fake League' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Elige una liga' })).toBeInTheDocument();
  });

  it('shows a super admin the accounts card above the league list', async () => {
    api.fetchAllOrganizations.mockResolvedValue([buildOrganization()]);
    renderAppRoute('/admin', 'es', signedInAs(superAdmin()));

    const accounts = await screen.findByRole('link', { name: /^Cuentas/ });
    const league = await screen.findByRole('link', { name: 'Fake League' });

    expect(accounts).toHaveAttribute('href', '/admin/accounts');
    expect(accounts.compareDocumentPosition(league) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('shows no accounts card to an account that is not a super admin', async () => {
    renderAppRoute('/admin', 'es', signedInAs(buildMeWithTwoLeagues()));

    await screen.findByRole('link', { name: 'Fake League' });

    expect(screen.queryByRole('link', { name: /^Cuentas/ })).not.toBeInTheDocument();
  });

  it('shows the picker to a super admin who is also a member of one league', async () => {
    api.fetchAllOrganizations.mockResolvedValue([buildOrganization()]);
    const { router } = renderAppRoute('/admin', 'es', signedInAs(buildMe({ platformRoles: ['superAdmin'] })));

    await screen.findByRole('link', { name: 'Fake League' });

    expect(router.state.location.pathname).toBe('/admin');
  });

  it('says so when there are no organizations yet', async () => {
    renderAppRoute('/admin', 'es', signedInAs(superAdmin()));

    expect(await screen.findByText('Todavía no hay ligas registradas.')).toBeInTheDocument();
  });

  it('shows the error of the organization list and loads it again on retry', async () => {
    const user = userEvent.setup();
    api.fetchAllOrganizations.mockRejectedValueOnce(new ApiError({ status: 0, code: 'NETWORK_ERROR' }));
    api.fetchAllOrganizations.mockResolvedValueOnce([buildOrganization()]);
    renderAppRoute('/admin', 'es', signedInAs(superAdmin()));

    expect(await screen.findByRole('alert')).toHaveTextContent('No hay conexión con el servidor.');
    await user.click(screen.getByRole('button', { name: 'Intentar de nuevo' }));

    expect(await screen.findByRole('link', { name: 'Fake League' })).toBeInTheDocument();
  });

  it('names the league from the organization list for a super admin', async () => {
    api.findOrganization.mockResolvedValue(buildOrganization({ name: 'Listed League' }));
    renderAppRoute(`/admin/leagues/${FAKE_ORGANIZATION_ID}`, 'es', signedInAs(superAdmin()));

    expect(await screen.findByRole('heading', { level: 1, name: 'Listed League' })).toBeInTheDocument();
    expect(api.findOrganization).toHaveBeenCalledWith(expect.anything(), FAKE_ORGANIZATION_ID, expect.anything());
  });

  it('announces the league while it is checked', async () => {
    api.findOrganization.mockReturnValue(new Promise<OrganizationResponse>(() => undefined));
    renderAppRoute(`/admin/leagues/${FAKE_ORGANIZATION_ID}`, 'es', signedInAs(superAdmin()));

    expect(await screen.findByText('Cargando la liga…')).toBeInTheDocument();
  });

  it('shows the 404 for a league id a super admin does not find', async () => {
    renderAppRoute(`/admin/leagues/${UNKNOWN_ID}`, 'es', signedInAs(superAdmin()));

    const heading = await screen.findByRole('heading', { level: 1, name: 'No pudimos abrir la liga' });

    expect(heading).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('No encontramos la liga.');
    expect(screen.queryByRole('button', { name: 'Intentar de nuevo' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Elegir otra liga' })).toHaveAttribute('href', '/admin');
  });

  it('shows the 403 of the API for a league the account is not a member of', async () => {
    renderAppRoute(`/admin/leagues/${UNKNOWN_ID}/teams`, 'es', signedInAs());

    await screen.findByRole('heading', { level: 1, name: 'No pudimos abrir la liga' });

    expect(screen.getByRole('alert')).toHaveTextContent('No tienes permiso para hacer esto.');
    expect(api.checkLeagueAccess).toHaveBeenCalledWith(expect.anything(), UNKNOWN_ID, expect.anything());
    expect(screen.queryByRole('heading', { level: 1, name: 'Equipos' })).not.toBeInTheDocument();
  });

  it('offers a retry when the league check fails without an answer', async () => {
    const user = userEvent.setup();
    api.checkLeagueAccess.mockRejectedValueOnce(new ApiError({ status: 0, code: 'NETWORK_ERROR' }));
    api.checkLeagueAccess.mockRejectedValueOnce(new ApiError({ status: 403, code: 'FORBIDDEN' }));
    renderAppRoute(`/admin/leagues/${UNKNOWN_ID}`, 'es', signedInAs());

    await user.click(await screen.findByRole('button', { name: 'Intentar de nuevo' }));

    expect(await screen.findByText('No tienes permiso para hacer esto.')).toBeInTheDocument();
    expect(api.checkLeagueAccess).toHaveBeenCalledTimes(2);
  });

  it('offers a retry when the league check fails with a server error', async () => {
    api.checkLeagueAccess.mockRejectedValue(new ApiError({ status: 500, code: 'INTERNAL_ERROR' }));
    renderAppRoute(`/admin/leagues/${UNKNOWN_ID}`, 'es', signedInAs());

    const alert = await screen.findByRole('alert');

    expect(alert).toHaveTextContent('Algo salió mal.');
    expect(screen.getByRole('button', { name: 'Intentar de nuevo' })).toBeInTheDocument();
  });

  it('shows the validation error of the API for a malformed league id, without a retry', async () => {
    api.checkLeagueAccess.mockRejectedValue(new ApiError({ status: 400, code: 'VALIDATION_FAILED' }));
    renderAppRoute('/admin/leagues/not-an-id', 'es', signedInAs());

    const alert = await screen.findByRole('alert');

    expect(alert).toHaveTextContent('Algunos datos no son válidos.');
    expect(screen.queryByRole('button', { name: 'Intentar de nuevo' })).not.toBeInTheDocument();
    expect(api.checkLeagueAccess).toHaveBeenCalledWith(expect.anything(), 'not-an-id', expect.anything());
  });

  it('shows no league screen while the league is still being checked', async () => {
    api.checkLeagueAccess.mockReturnValue(new Promise<void>(() => undefined));
    renderAppRoute(`/admin/leagues/${UNKNOWN_ID}/teams`, 'es', signedInAs());

    await screen.findByText('Cargando la liga…');

    expect(screen.queryByRole('heading', { level: 1 })).not.toBeInTheDocument();
  });

  it('opens a league the API lets in under a generic name when the session does not list it', async () => {
    api.checkLeagueAccess.mockResolvedValue(undefined);
    renderAppRoute(`/admin/leagues/${UNKNOWN_ID}`, 'es', signedInAs());

    expect(await screen.findByRole('heading', { level: 1, name: 'Liga' })).toBeInTheDocument();
  });

  it('links the league home to each section of the league', async () => {
    renderAppRoute(`/admin/leagues/${FAKE_ORGANIZATION_ID}`, 'es', signedInAs());

    const sections = await screen.findByRole('navigation', { name: 'Secciones de la liga' });

    const links = within(sections).getAllByRole('link');
    expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual(
      ['categories', 'seasons', 'tournaments', 'venues', 'umpires', 'teams', 'players'].map((section, index) => [
        ['Categorías', 'Temporadas', 'Torneos', 'Estadios', 'Árbitros', 'Equipos', 'Jugadores'][index],
        `/admin/leagues/${FAKE_ORGANIZATION_ID}/${section}`,
      ]),
    );
  });

  it('puts the league sections in the administration navigation', async () => {
    renderAppRoute(`/admin/leagues/${FAKE_ORGANIZATION_ID}`, 'es', signedInAs());
    await screen.findByRole('heading', { level: 1, name: 'Fake League' });

    const nav = screen.getByRole('navigation', { name: 'Navegación de administración' });

    const links = within(nav).getAllByRole('link');
    expect(links.map((link) => link.textContent)).toEqual(['Liga', 'Torneos', 'Equipos', 'Mi cuenta']);
    expect(within(nav).getByRole('link', { name: 'Liga' })).toHaveAttribute('aria-current', 'page');
    expect(within(nav).getByRole('link', { name: 'Equipos' })).toHaveAttribute(
      'href',
      `/admin/leagues/${FAKE_ORGANIZATION_ID}/teams`,
    );
    const bottomNav = screen.getByRole('navigation', { name: 'Accesos rápidos de administración' });
    expect(within(bottomNav).getAllByRole('link')).toHaveLength(4);
  });

  it('keeps the general administration navigation outside a league', async () => {
    renderAppRoute('/admin', 'es', signedInAs(buildMeWithTwoLeagues()));
    await screen.findByRole('heading', { level: 1, name: 'Elige una liga' });

    const nav = screen.getByRole('navigation', { name: 'Navegación de administración' });

    expect(
      within(nav)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual(['Administración', 'Mi cuenta', 'Sitio público']);
  });

  it('opens the teams screen inside the league, marked in the navigation', async () => {
    renderAppRoute(`/admin/leagues/${FAKE_ORGANIZATION_ID}/teams`, 'es', signedInAs());

    await screen.findByRole('heading', { level: 1, name: 'Equipos' });

    const nav = screen.getByRole('navigation', { name: 'Navegación de administración' });
    expect(within(nav).getByRole('link', { name: 'Equipos' })).toHaveAttribute('aria-current', 'page');
    await waitFor(() => {
      expect(document.title).toBe('Equipos — Pokbol');
    });
  });

  it('shows the administration not found page for an unknown league address', async () => {
    renderAppRoute(`/admin/leagues/${FAKE_ORGANIZATION_ID}/no-such-page`, 'es', signedInAs());

    expect(await screen.findByRole('heading', { level: 1, name: 'Página no encontrada' })).toBeInTheDocument();
  });

  it('sends a league address without a session to sign in', async () => {
    const { router } = renderAppRoute(`/admin/leagues/${FAKE_ORGANIZATION_ID}`, 'es', createFakeSession().controller);

    await screen.findByRole('heading', { level: 1, name: 'Iniciar sesión' });

    expect(router.state.location.pathname).toBe('/sign-in');
  });

  it('shows the league screens in english', async () => {
    renderAppRoute(`/admin/leagues/${FAKE_ORGANIZATION_ID}/venues`, 'en', signedInAs());

    expect(await screen.findByRole('heading', { level: 1, name: 'Venues' })).toBeInTheDocument();
  });
});
