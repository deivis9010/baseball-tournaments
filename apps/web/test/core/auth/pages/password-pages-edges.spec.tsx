import { PASSWORD_MAX_LENGTH } from '@baseball-tournaments/contracts/core';
import { screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { createBrowserRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, describe, expect, it } from 'vitest';

import { routes } from '../../../../src/app/router';
import { ApiError } from '../../../../src/core/http/api-error';
import type { SessionController } from '../../../../src/core/session/session-controller';
import { renderAppRoute } from '../../../app/render-app-route';
import { buildMe } from '../../../builders/me-response';
import { createFakeSession } from '../../../helpers/fake-session';
import { renderWithProviders } from '../../../helpers/render-with-providers';

/** Invented setup link token, base64url of a readable phrase; built at runtime so secret scanners do not flag a literal. */
const TOKEN = btoa('invented-token-for-edge-tests').replace(/=+$/, '');
const CURRENT = 'old pass phrase';
const NEW_PASSWORD = 'a new long pass phrase';

let disposeRouter: (() => void) | undefined;

function openLink(address: string, session: SessionController) {
  window.history.replaceState(null, '', address);
  const router = createBrowserRouter(routes);
  disposeRouter = () => {
    router.dispose();
  };
  renderWithProviders(<RouterProvider router={router} />, { session, locale: 'es' });
  return router;
}

/** A promise the test settles by hand. */
function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

afterEach(() => {
  disposeRouter?.();
  disposeRouter = undefined;
  window.history.replaceState(null, '', '/');
  window.localStorage.clear();
  document.documentElement.lang = '';
  document.title = '';
});

describe('ChangePasswordPage edges', () => {
  it('rejects a new password longer than the maximum of the contracts without calling the API', async () => {
    const session = createFakeSession({ me: buildMe() });
    renderAppRoute('/account/password', 'es', session.controller);
    const user = userEvent.setup();
    const tooLong = 'a'.repeat(PASSWORD_MAX_LENGTH + 1);
    await user.type(await screen.findByLabelText('Contraseña actual'), CURRENT);
    await user.click(screen.getByLabelText('Contraseña nueva'));
    await user.paste(tooLong);
    await user.click(screen.getByLabelText('Confirma la contraseña nueva'));
    await user.paste(tooLong);

    await user.click(screen.getByRole('button', { name: 'Guardar contraseña' }));

    const next = screen.getByLabelText('Contraseña nueva');
    expect(next).toHaveFocus();
    expect(next).toHaveAccessibleDescription(/^La contraseña debe tener como máximo 128 caracteres\./);
    expect(session.changePassword).not.toHaveBeenCalled();
  });

  it('shows the maxLength rule of the API next to the new password', async () => {
    const session = createFakeSession({
      me: buildMe(),
      changePassword: () =>
        Promise.reject(
          new ApiError({
            status: 400,
            code: 'VALIDATION_FAILED',
            details: { fields: [{ field: 'newPassword', constraints: ['maxLength'] }] },
          }),
        ),
    });
    renderAppRoute('/account/password', 'es', session.controller);
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Contraseña actual'), CURRENT);
    await user.type(screen.getByLabelText('Contraseña nueva'), NEW_PASSWORD);
    await user.type(screen.getByLabelText('Confirma la contraseña nueva'), NEW_PASSWORD);

    await user.click(screen.getByRole('button', { name: 'Guardar contraseña' }));

    const next = await screen.findByLabelText('Contraseña nueva');
    await waitFor(() => {
      expect(next).toHaveAccessibleDescription(/^La contraseña debe tener como máximo 128 caracteres\./);
    });
  });

  it('sends the change once when the form is submitted again while it is saving', async () => {
    const pending = deferred<{ accessToken: string; expiresIn: number }>();
    const session = createFakeSession({ me: buildMe(), changePassword: () => pending.promise });
    renderAppRoute('/account/password', 'es', session.controller);
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Contraseña actual'), CURRENT);
    await user.type(screen.getByLabelText('Contraseña nueva'), NEW_PASSWORD);
    await user.type(screen.getByLabelText('Confirma la contraseña nueva'), NEW_PASSWORD);

    await user.type(screen.getByLabelText('Confirma la contraseña nueva'), '{Enter}');
    await user.type(screen.getByLabelText('Confirma la contraseña nueva'), '{Enter}');

    expect(session.changePassword).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: 'Guardando…' })).toBeDisabled();
  });

  it('keeps an account that must change its password on the password page when it opens another protected page', async () => {
    const session = createFakeSession({ me: buildMe({ mustChangePassword: true }) });

    const { router } = renderAppRoute('/account', 'es', session.controller);

    await screen.findByText('Debes cambiar tu contraseña antes de continuar.');
    expect(router.state.location.pathname).toBe('/account/password');
    expect(screen.queryByRole('link', { name: 'Volver a mi cuenta' })).not.toBeInTheDocument();
  });
});

describe('ResetPasswordPage edges', () => {
  it('replaces the history entry of the link, so going back never returns to the token address', async () => {
    const session = createFakeSession();
    const lengthBefore = window.history.length;

    openLink(`/reset-password#token=${TOKEN}`, session.controller);
    await screen.findByLabelText('Contraseña nueva');

    expect(window.history.length).toBe(lengthBefore);
    expect(window.location.href).not.toContain(TOKEN);
    expect(JSON.stringify(window.history.state)).not.toContain(TOKEN);
  });

  it('sends the token once when the form is submitted again while it is saving', async () => {
    const pending = deferred<undefined>();
    const session = createFakeSession({ resetPassword: () => pending.promise });
    openLink(`/reset-password#token=${TOKEN}`, session.controller);
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Contraseña nueva'), NEW_PASSWORD);
    await user.type(screen.getByLabelText('Confirma la contraseña nueva'), NEW_PASSWORD);

    await user.type(screen.getByLabelText('Confirma la contraseña nueva'), '{Enter}');
    await user.type(screen.getByLabelText('Confirma la contraseña nueva'), '{Enter}');

    expect(session.resetPassword).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: 'Guardando…' })).toBeDisabled();
  });

  it('moves the focus to the message when the link is rejected', async () => {
    const session = createFakeSession({
      resetPassword: () => Promise.reject(new ApiError({ status: 400, code: 'PASSWORD_SETUP_TOKEN_INVALID' })),
    });
    openLink(`/reset-password#token=${TOKEN}`, session.controller);
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Contraseña nueva'), NEW_PASSWORD);
    await user.type(screen.getByLabelText('Confirma la contraseña nueva'), NEW_PASSWORD);

    await user.click(screen.getByRole('button', { name: 'Guardar contraseña' }));

    const alert = await screen.findByRole('alert');
    await waitFor(() => {
      expect(alert.parentElement).toHaveFocus();
    });
  });

  it('ends a session of another account than the one of the link after the reset', async () => {
    const session = createFakeSession({ me: buildMe({ id: '665f1c2a9b1e8a00eeeeeeee', email: 'other@example.test' }) });
    const router = openLink(`/reset-password#token=${TOKEN}`, session.controller);
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Contraseña nueva'), NEW_PASSWORD);
    await user.type(screen.getByLabelText('Confirma la contraseña nueva'), NEW_PASSWORD);

    await user.click(screen.getByRole('button', { name: 'Guardar contraseña' }));

    await screen.findByRole('heading', { level: 1, name: 'Iniciar sesión' });
    expect(router.state.location.search).toBe('?passwordReset=1');
    expect(session.controller.getState().status).toBe('anonymous');
  });
});
