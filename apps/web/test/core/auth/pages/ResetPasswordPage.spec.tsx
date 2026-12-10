import { screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { createBrowserRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, describe, expect, it } from 'vitest';

import { routes } from '../../../../src/app/router';
import { readResetToken } from '../../../../src/core/auth/pages/ResetPasswordPage';
import { ApiError } from '../../../../src/core/http/api-error';
import type { Locale } from '../../../../src/core/i18n/types';
import type { SessionController } from '../../../../src/core/session/session-controller';
import { buildMe } from '../../../builders/me-response';
import { createFakeSession } from '../../../helpers/fake-session';
import { renderWithProviders } from '../../../helpers/render-with-providers';

/** Invented setup link token, base64url of a readable phrase; built at runtime so secret scanners do not flag a literal. */
const TOKEN = btoa('fake-setup-token-for-tests-only').replace(/=+$/, '');
const NEW_PASSWORD = 'a new long pass phrase';

let disposeRouter: (() => void) | undefined;

/**
 * Opens `address` in a browser router over the real (jsdom) history, as a user following the link
 * would, so the test sees what stays in the address bar.
 */
function openLink(address: string, session: SessionController, locale: Locale = 'es') {
  window.history.replaceState(null, '', address);
  const router = createBrowserRouter(routes);
  disposeRouter = () => {
    router.dispose();
  };
  renderWithProviders(<RouterProvider router={router} />, { session, locale });
  return router;
}

async function submitNewPassword(password = NEW_PASSWORD, confirmation = password): Promise<void> {
  const user = userEvent.setup();
  await user.type(await screen.findByLabelText('Contraseña nueva'), password);
  await user.type(screen.getByLabelText('Confirma la contraseña nueva'), confirmation);
  await user.click(screen.getByRole('button', { name: 'Guardar contraseña' }));
}

describe('readResetToken', () => {
  it.each([
    ['#token=abc', 'abc'],
    ['token=abc', 'abc'],
    ['#other=1&token=abc', 'abc'],
    ['#token=', null],
    ['#', null],
    ['', null],
  ])('reads %j as %j', (hash, expected) => {
    expect(readResetToken(hash)).toBe(expected);
  });
});

describe('ResetPasswordPage', () => {
  afterEach(() => {
    disposeRouter?.();
    disposeRouter = undefined;
    window.history.replaceState(null, '', '/');
    window.localStorage.clear();
    document.documentElement.lang = '';
    document.title = '';
  });

  it('removes the token from the address on load, before any request', async () => {
    const session = createFakeSession();

    const router = openLink(`/reset-password#token=${TOKEN}`, session.controller);
    await screen.findByLabelText('Contraseña nueva');

    expect(window.location.hash).toBe('');
    expect(window.location.href).not.toContain(TOKEN);
    expect(router.state.location.hash).toBe('');
    expect(router.state.location.pathname).toBe('/reset-password');
    expect(session.resetPassword).not.toHaveBeenCalled();
  });

  it('sends the token kept in memory and goes to sign in with an announced notice', async () => {
    const session = createFakeSession();
    const router = openLink(`/reset-password#token=${TOKEN}`, session.controller);

    await submitNewPassword();

    const heading = await screen.findByRole('heading', { level: 1, name: 'Iniciar sesión' });
    expect(session.resetPassword).toHaveBeenCalledWith({ token: TOKEN, newPassword: NEW_PASSWORD });
    expect(router.state.location.pathname).toBe('/sign-in');
    expect(heading).toHaveAccessibleDescription('Tu contraseña se guardó. Inicia sesión con la contraseña nueva.');
  });

  it('says the link is not valid when the API rejects the token, and offers no form', async () => {
    const session = createFakeSession({
      resetPassword: () => Promise.reject(new ApiError({ status: 400, code: 'PASSWORD_SETUP_TOKEN_INVALID' })),
    });
    openLink(`/reset-password#token=${TOKEN}`, session.controller);

    await submitNewPassword();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'El enlace para crear la contraseña no es válido, ya se usó o expiró.',
    );
    expect(screen.queryByLabelText('Contraseña nueva')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ir a iniciar sesión' })).toHaveAttribute('href', '/sign-in');
  });

  it('keeps the form and shows any other error translated', async () => {
    const session = createFakeSession({
      resetPassword: () => Promise.reject(new ApiError({ status: 429, code: 'RATE_LIMIT_EXCEEDED' })),
    });
    openLink(`/reset-password#token=${TOKEN}`, session.controller);

    await submitNewPassword();

    expect(await screen.findByRole('alert')).toHaveTextContent('Demasiadas solicitudes.');
    expect(screen.getByLabelText('Contraseña nueva')).toBeInTheDocument();
  });

  it('shows the differsFromEmail rule of the API next to the new password', async () => {
    const session = createFakeSession({
      resetPassword: () =>
        Promise.reject(
          new ApiError({
            status: 400,
            code: 'VALIDATION_FAILED',
            details: { fields: [{ field: 'newPassword', constraints: ['differsFromEmail'] }] },
          }),
        ),
    });
    openLink(`/reset-password#token=${TOKEN}`, session.controller);

    await submitNewPassword();

    const field = await screen.findByLabelText('Contraseña nueva');
    expect(field).toHaveAccessibleDescription(/^La contraseña no puede ser tu correo electrónico\./);
    expect(field).toHaveFocus();
  });

  it('checks the confirmation before sending', async () => {
    const session = createFakeSession();
    openLink(`/reset-password#token=${TOKEN}`, session.controller);

    await submitNewPassword(NEW_PASSWORD, 'something else entirely');

    expect(screen.getByLabelText('Confirma la contraseña nueva')).toHaveAccessibleDescription(
      'Las contraseñas no coinciden.',
    );
    expect(session.resetPassword).not.toHaveBeenCalled();
  });

  it('explains a link without a token and offers sign in', async () => {
    openLink('/reset-password', createFakeSession().controller, 'en');

    const heading = await screen.findByRole('heading', { level: 1, name: 'Create a password' });

    expect(heading).toHaveAccessibleDescription(/This link is incomplete/);
    expect(screen.queryByLabelText('New password')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to sign in' })).toBeInTheDocument();
  });

  it('lets a signed-in user reset and then ends that session, so the sign in page stays', async () => {
    const session = createFakeSession({ me: buildMe() });
    const router = openLink(`/reset-password#token=${TOKEN}`, session.controller);

    await submitNewPassword();

    await screen.findByRole('heading', { level: 1, name: 'Iniciar sesión' });
    expect(router.state.location.pathname).toBe('/sign-in');
    expect(session.logout).toHaveBeenCalledOnce();
    expect(session.tokenStore.get()).toBeNull();
  });
});
