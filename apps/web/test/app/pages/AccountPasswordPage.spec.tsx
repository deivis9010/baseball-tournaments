import { screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';

import { ApiError } from '../../../src/core/http/api-error';
import { buildMe } from '../../builders/me-response';
import { createFakeSession } from '../../helpers/fake-session';
import { renderAppRoute } from '../render-app-route';

describe('AccountPasswordPage', () => {
  afterEach(() => {
    window.localStorage.clear();
    document.documentElement.lang = '';
    document.title = '';
  });

  it('signs out to the sign in page even when the server does not confirm the logout', async () => {
    const user = userEvent.setup();
    const session = createFakeSession({
      me: buildMe({ mustChangePassword: true }),
      logout: () => Promise.reject(new ApiError({ status: 500, code: 'INTERNAL_ERROR' })),
    });
    const { router } = renderAppRoute('/account/password', 'es', session.controller);

    await user.click(await screen.findByRole('button', { name: 'Cerrar sesión' }));

    const heading = await screen.findByRole('heading', { level: 1, name: 'Iniciar sesión' });
    expect(router.state.location.pathname).toBe('/sign-in');
    expect(heading).toHaveAccessibleDescription(/Cerramos tu sesión en este dispositivo/);
    expect(session.pendingLogout.isSet()).toBe(true);
  });
});
