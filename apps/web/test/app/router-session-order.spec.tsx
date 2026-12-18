import { screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';

import { buildMe, buildMeWithTwoLeagues } from '../builders/me-response';
import { createFakeSession } from '../helpers/fake-session';
import { renderAppRoute } from './render-app-route';

type Router = ReturnType<typeof renderAppRoute>['router'];

function currentAddress(router: Router): string {
  const { pathname, search } = router.state.location;
  return `${pathname}${search}`;
}

describe('session route guard order', () => {
  afterEach(() => {
    window.localStorage.clear();
    document.documentElement.lang = '';
    document.title = '';
  });

  it('sends an account without access that must change its password to the password page first', async () => {
    const me = buildMe({ memberships: [], mustChangePassword: true });
    const { router } = renderAppRoute('/admin', 'es', createFakeSession({ me }).controller);

    await screen.findByRole('heading', { level: 1, name: 'Cambiar contraseña' });

    expect(currentAddress(router)).toBe('/account/password');
    expect(screen.queryByRole('heading', { name: 'Sin acceso' })).not.toBeInTheDocument();
  });

  it('shows the password page to an account without memberships instead of the 403 page', async () => {
    const me = buildMe({ memberships: [], mustChangePassword: true });
    renderAppRoute('/account/password', 'es', createFakeSession({ me }).controller);

    const heading = await screen.findByRole('heading', { level: 1, name: 'Cambiar contraseña' });

    expect(heading).toBeInTheDocument();
  });

  it('does not mark a voluntary sign out as an expired session', async () => {
    const user = userEvent.setup();
    // Two leagues keep /admin on the picker: one league would redirect to it and could detach the button.
    const session = createFakeSession({ me: buildMeWithTwoLeagues() });
    const { router } = renderAppRoute('/admin', 'es', session.controller);
    await screen.findByRole('heading', { level: 1, name: 'Elige una liga' });
    const banner = screen.getByRole('banner');

    await user.click(await within(banner).findByRole('button', { name: 'Cerrar sesión' }));
    await screen.findByRole('heading', { level: 1, name: 'Iniciar sesión' });

    expect(currentAddress(router)).toBe('/sign-in?next=%2Fadmin');
    expect(screen.queryByText('Tu sesión expiró. Inicia sesión de nuevo para continuar.')).not.toBeInTheDocument();
  });

  it('protects the administration 404 too', async () => {
    const { router } = renderAppRoute('/admin/unknown-page', 'es', createFakeSession().controller);

    await screen.findByRole('heading', { level: 1, name: 'Iniciar sesión' });

    expect(currentAddress(router)).toBe('/sign-in?next=%2Fadmin%2Funknown-page');
  });

  it('shows the English sign in page and texts', async () => {
    renderAppRoute('/sign-in?expired=1', 'en', createFakeSession().controller);

    const heading = await screen.findByRole('heading', { level: 1, name: 'Sign in' });

    expect(heading).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toHaveAttribute('autocomplete', 'username');
    expect(screen.getByLabelText('Password')).toHaveAttribute('autocomplete', 'current-password');
    expect(heading).toHaveAccessibleDescription('Your session has expired. Sign in again to continue.');
  });
});
