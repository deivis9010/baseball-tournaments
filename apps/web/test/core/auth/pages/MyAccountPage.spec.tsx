import { act, screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, describe, expect, it } from 'vitest';

import { MyAccountPage } from '../../../../src/core/auth/pages/MyAccountPage';
import type { RoleLabelResolver } from '../../../../src/core/auth/role-labels';
import { renderAppRoute } from '../../../app/render-app-route';
import { buildMe } from '../../../builders/me-response';
import { createFakeSession } from '../../../helpers/fake-session';
import { renderWithProviders } from '../../../helpers/render-with-providers';

const ORGANIZATION_ID = '665f1c2a9b1e8a0087654321';

describe('MyAccountPage', () => {
  afterEach(() => {
    window.localStorage.clear();
    document.documentElement.lang = '';
    document.title = '';
  });

  it('shows the email, the name and the league roles named by the app', async () => {
    const me = buildMe({
      displayName: 'Test Scorer',
      memberships: [
        { organizationId: ORGANIZATION_ID, role: 'scorer' },
        { organizationId: ORGANIZATION_ID, role: 'manager', scope: { type: 'team', id: 'team-1' } },
      ],
    });
    renderAppRoute('/account', 'es', createFakeSession({ me }).controller);

    await screen.findByRole('heading', { level: 1, name: 'Mi cuenta' });

    expect(screen.getByText('scorer@example.test')).toBeInTheDocument();
    expect(screen.getByText('Test Scorer')).toBeInTheDocument();
    const organization = screen.getByRole('heading', { level: 3, name: `Organización ${ORGANIZATION_ID}` });
    const roles = within(organization.parentElement ?? document.body).getAllByRole('listitem');
    expect(roles.map((item) => item.textContent)).toEqual(['Anotador', 'Manager']);
    expect(document.title).toBe('Mi cuenta — Pokbol');
  });

  it('translates the platform roles in English', async () => {
    renderAppRoute(
      '/account',
      'en',
      createFakeSession({ me: buildMe({ platformRoles: ['superAdmin'], memberships: [] }) }).controller,
    );

    await screen.findByRole('heading', { level: 1, name: 'My account' });

    expect(screen.getByRole('heading', { level: 2, name: 'Platform roles' })).toBeInTheDocument();
    expect(screen.getByText('Super admin')).toBeInTheDocument();
    expect(screen.getByText('Your account has no roles in any organization.')).toBeInTheDocument();
    expect(screen.getByText('No name')).toBeInTheDocument();
  });

  it('uses the resolver it receives and a generic text for a role it does not name', async () => {
    const resolver: RoleLabelResolver = (role) => (role === 'scorer' ? 'roles.board' : undefined);
    const me = buildMe({
      memberships: [
        { organizationId: ORGANIZATION_ID, role: 'scorer' },
        { organizationId: 'org-2', role: 'umpire' },
      ],
    });
    const router = createMemoryRouter(
      [
        {
          path: '/account',
          element: <MyAccountPage appNameKey="app.name" changePasswordPath="/account/password" roleLabel={resolver} />,
        },
      ],
      { initialEntries: ['/account'] },
    );
    const session = createFakeSession({ me });
    await session.controller.restore();
    renderWithProviders(<RouterProvider router={router} />, { session: session.controller });

    await screen.findByRole('heading', { level: 1, name: 'Mi cuenta' });

    expect(screen.getByText('Directivo')).toBeInTheDocument();
    expect(screen.getByText('Rol no reconocido (umpire)')).toBeInTheDocument();
  });

  it('removes the password changed notice from the history entry once shown', async () => {
    const session = createFakeSession({ me: buildMe() });
    const { router } = renderAppRoute('/', 'es', session.controller);
    await screen.findByRole('heading', { level: 1, name: 'Pokbol' });
    await act(() => router.navigate('/account', { state: { passwordChanged: true } }));

    const heading = await screen.findByRole('heading', { level: 1, name: 'Mi cuenta' });

    expect(heading).toHaveAccessibleDescription(/Tu contraseña se cambió/);
    expect(router.state.location.pathname).toBe('/account');
    expect(router.state.location.state).toBeNull();
  });

  it('does not show the notice again when the user comes back to the entry', async () => {
    const session = createFakeSession({ me: buildMe() });
    const { router } = renderAppRoute('/', 'es', session.controller);
    await screen.findByRole('heading', { level: 1, name: 'Pokbol' });
    await act(() => router.navigate('/account', { state: { passwordChanged: true } }));
    await screen.findByText(/Tu contraseña se cambió/);
    await act(() => router.navigate('/'));
    await screen.findByRole('heading', { level: 1, name: 'Pokbol' });

    await act(() => router.navigate(-1));

    const heading = await screen.findByRole('heading', { level: 1, name: 'Mi cuenta' });
    expect(heading).not.toHaveAccessibleDescription();
    expect(screen.queryByText(/Tu contraseña se cambió/)).not.toBeInTheDocument();
  });

  it('announces the notice only through the heading, not also as a live region', async () => {
    const session = createFakeSession({ me: buildMe() });
    const { router } = renderAppRoute('/', 'es', session.controller);
    await screen.findByRole('heading', { level: 1, name: 'Pokbol' });
    await act(() => router.navigate('/account', { state: { passwordChanged: true } }));

    const notice = await screen.findByText(/Tu contraseña se cambió/);

    expect(notice.closest('[role="status"], [role="alert"], [aria-live]')).toBeNull();
  });

  it('links to the password change', async () => {
    renderAppRoute('/account', 'es', createFakeSession({ me: buildMe() }).controller);

    const link = await screen.findByRole('link', { name: 'Cambiar contraseña' });

    expect(link).toHaveAttribute('href', '/account/password');
  });

  it('shows no notice when the password was not just changed', async () => {
    renderAppRoute('/account', 'es', createFakeSession({ me: buildMe() }).controller);

    const heading = await screen.findByRole('heading', { level: 1, name: 'Mi cuenta' });

    expect(heading).not.toHaveAccessibleDescription();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('sends an account that must change its password to the password page', async () => {
    const { router } = renderAppRoute(
      '/account',
      'es',
      createFakeSession({ me: buildMe({ mustChangePassword: true }) }).controller,
    );

    await screen.findByRole('heading', { level: 1, name: 'Cambiar contraseña' });

    expect(router.state.location.pathname).toBe('/account/password');
  });

  it('signs out from the page', async () => {
    const user = userEvent.setup();
    const session = createFakeSession({ me: buildMe() });
    const { router } = renderAppRoute('/account', 'es', session.controller);

    await user.click(await screen.findByRole('button', { name: 'Cerrar sesión' }));

    await screen.findByRole('heading', { level: 1, name: 'Iniciar sesión' });
    expect(router.state.location.pathname).toBe('/sign-in');
    expect(session.logout).toHaveBeenCalledOnce();
  });
});
