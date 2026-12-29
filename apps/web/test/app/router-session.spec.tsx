import { act, screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../src/core/http/api-error';
import { buildMe, buildMeWithTwoLeagues } from '../builders/me-response';
import { createFakeSession } from '../helpers/fake-session';
import { renderAppRoute } from './render-app-route';

// A super admin's picker lists the organizations from the API; here there are none.
vi.mock('../../src/core/organizations/services/organizations-api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchAllOrganizations: () => Promise.resolve([]),
}));

type Router = ReturnType<typeof renderAppRoute>['router'];

function currentAddress(router: Router): string {
  const { pathname, search } = router.state.location;
  return `${pathname}${search}`;
}

async function signInWithForm(): Promise<void> {
  const user = userEvent.setup();
  await user.type(await screen.findByLabelText('Correo electrónico'), 'scorer@example.test');
  await user.type(screen.getByLabelText('Contraseña'), 'not-a-real-password');
  await user.click(screen.getByRole('button', { name: 'Iniciar sesión' }));
}

describe('session routes', () => {
  afterEach(() => {
    window.localStorage.clear();
    document.documentElement.lang = '';
    document.title = '';
  });

  it('sends /admin without a session to sign in with the address as next', async () => {
    const { router } = renderAppRoute('/admin', 'es', createFakeSession().controller);

    await screen.findByRole('heading', { level: 1, name: 'Iniciar sesión' });

    expect(currentAddress(router)).toBe('/sign-in?next=%2Fadmin');
  });

  it('keeps the query string of the protected address in next', async () => {
    const { router } = renderAppRoute('/admin/teams?page=2', 'es', createFakeSession().controller);

    await screen.findByRole('heading', { level: 1, name: 'Iniciar sesión' });

    expect(new URL(currentAddress(router), 'http://test.invalid').searchParams.get('next')).toBe('/admin/teams?page=2');
  });

  it('goes back to /admin after signing in', async () => {
    const session = createFakeSession({ signInAs: buildMeWithTwoLeagues() });
    const { router } = renderAppRoute('/admin', 'es', session.controller);

    await signInWithForm();

    expect(await screen.findByRole('heading', { level: 1, name: 'Elige una liga' })).toBeInTheDocument();
    expect(currentAddress(router)).toBe('/admin');
  });

  it.each(['//evil.example', '/\\evil.example', 'https://evil.example', 'javascript:alert(1)', '/%2F%2Fevil.example'])(
    'ends at /admin, never outside, with next=%s',
    async (next) => {
      const session = createFakeSession({ signInAs: buildMeWithTwoLeagues() });
      const { router } = renderAppRoute(`/sign-in?next=${encodeURIComponent(next)}`, 'es', session.controller);

      await signInWithForm();

      await screen.findByRole('heading', { level: 1, name: 'Elige una liga' });
      expect(currentAddress(router)).toBe('/admin');
    },
  );

  it('shows the 403 page to an account without memberships that is not a super admin', async () => {
    renderAppRoute('/admin', 'es', createFakeSession({ me: buildMe({ memberships: [] }) }).controller);

    const heading = await screen.findByRole('heading', { level: 1, name: 'Sin acceso' });

    expect(heading).toBeInTheDocument();
    expect(screen.queryByText(/Selecciona la liga/)).not.toBeInTheDocument();
  });

  it('lets a super admin without memberships into the administration area', async () => {
    const me = buildMe({ memberships: [], platformRoles: ['superAdmin'] });
    renderAppRoute('/admin', 'es', createFakeSession({ me }).controller);

    const heading = await screen.findByRole('heading', { level: 1, name: 'Elige una liga' });

    expect(heading).toBeInTheDocument();
  });

  it('sends an account that must change its password to the password page, without a loop', async () => {
    const { router } = renderAppRoute(
      '/admin',
      'es',
      createFakeSession({ me: buildMe({ mustChangePassword: true }) }).controller,
    );

    const heading = await screen.findByRole('heading', { level: 1, name: 'Cambiar contraseña' });

    expect(heading).toBeInTheDocument();
    expect(currentAddress(router)).toBe('/account/password');
  });

  it('sends the password page without a session to sign in', async () => {
    const { router } = renderAppRoute('/account/password', 'es', createFakeSession().controller);

    await screen.findByRole('heading', { level: 1, name: 'Iniciar sesión' });

    expect(currentAddress(router)).toBe('/sign-in?next=%2Faccount%2Fpassword');
  });

  it('sends the user to sign in with the expired notice when the session expires', async () => {
    const session = createFakeSession({ me: buildMeWithTwoLeagues() });
    const { router } = renderAppRoute('/admin', 'es', session.controller);
    await screen.findByRole('heading', { level: 1, name: 'Elige una liga' });

    act(() => {
      session.controller.handleExpired();
    });

    expect(await screen.findByText('Tu sesión expiró. Inicia sesión de nuevo para continuar.')).toBeInTheDocument();
    expect(currentAddress(router)).toBe('/sign-in?next=%2Fadmin&expired=1');
  });

  it('signs out from the administration header and goes to sign in', async () => {
    const user = userEvent.setup();
    const session = createFakeSession({ me: buildMeWithTwoLeagues() });
    const { router } = renderAppRoute('/admin', 'es', session.controller);
    const banner = await screen.findByRole('banner');

    await user.click(await within(banner).findByRole('button', { name: 'Cerrar sesión' }));

    await screen.findByRole('heading', { level: 1, name: 'Iniciar sesión' });
    expect(session.logout).toHaveBeenCalledOnce();
    expect(session.tokenStore.get()).toBeNull();
    expect(router.state.location.pathname).toBe('/sign-in');
  });

  it('signs out on this device and says so when the server does not confirm the logout', async () => {
    const user = userEvent.setup();
    const session = createFakeSession({
      me: buildMeWithTwoLeagues(),
      logout: () => Promise.reject(new ApiError({ status: 0, code: 'NETWORK_ERROR' })),
    });
    const { router } = renderAppRoute('/admin', 'es', session.controller);

    await user.click(await screen.findByRole('button', { name: 'Cerrar sesión' }));

    const heading = await screen.findByRole('heading', { level: 1, name: 'Iniciar sesión' });
    expect(router.state.location.pathname).toBe('/sign-in');
    // The logout fails after the page arrived: the notice is announced by the live region.
    expect(await screen.findByRole('status')).toHaveTextContent(/Cerramos tu sesión en este dispositivo/);
    expect(heading).not.toHaveAccessibleDescription();
    expect(session.tokenStore.get()).toBeNull();
    expect(session.pendingLogout.isSet()).toBe(true);
  });

  it('shows the error and a retry button when the API cannot be reached at boot', async () => {
    const user = userEvent.setup();
    let reachable = false;
    const failing = createFakeSession({
      refresh: () =>
        reachable ? Promise.resolve(null) : Promise.reject(new ApiError({ status: 0, code: 'NETWORK_ERROR' })),
    });
    renderAppRoute('/admin', 'es', failing.controller);

    const retry = await screen.findByRole('button', { name: 'Intentar de nuevo' });
    expect(screen.getByRole('alert')).toHaveTextContent('No hay conexión con el servidor.');
    reachable = true;
    await user.click(retry);

    expect(await screen.findByRole('heading', { level: 1, name: 'Iniciar sesión' })).toBeInTheDocument();
  });

  it('announces the session restore while it is pending', async () => {
    renderAppRoute(
      '/admin',
      'es',
      createFakeSession({ refresh: () => new Promise<string | null>(() => undefined) }).controller,
    );

    const status = await screen.findByRole('status');

    expect(status).toHaveTextContent('Cargando tu sesión…');
  });
});
