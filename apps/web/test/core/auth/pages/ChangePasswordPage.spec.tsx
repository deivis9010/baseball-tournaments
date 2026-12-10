import { screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';

import { ApiError } from '../../../../src/core/http/api-error';
import { renderAppRoute } from '../../../app/render-app-route';
import { buildMe } from '../../../builders/me-response';
import { createFakeSession } from '../../../helpers/fake-session';

const CURRENT = 'old pass phrase';
const NEW_PASSWORD = 'a new long pass phrase';

async function fillForm(current: string, next: string, confirmation: string): Promise<void> {
  const user = userEvent.setup();
  const currentField = await screen.findByLabelText('Contraseña actual');
  if (current !== '') {
    await user.type(currentField, current);
  }
  if (next !== '') {
    await user.type(screen.getByLabelText('Contraseña nueva'), next);
  }
  if (confirmation !== '') {
    await user.type(screen.getByLabelText('Confirma la contraseña nueva'), confirmation);
  }
  await user.click(screen.getByRole('button', { name: 'Guardar contraseña' }));
}

describe('ChangePasswordPage', () => {
  afterEach(() => {
    window.localStorage.clear();
    document.documentElement.lang = '';
    document.title = '';
  });

  it('labels the fields, sets their autocomplete and shows the minimum of the contracts', async () => {
    renderAppRoute('/account/password', 'es', createFakeSession({ me: buildMe() }).controller);

    const current = await screen.findByLabelText('Contraseña actual');
    const next = screen.getByLabelText('Contraseña nueva');
    const confirmation = screen.getByLabelText('Confirma la contraseña nueva');

    expect(current).toHaveAttribute('autocomplete', 'current-password');
    expect(next).toHaveAttribute('autocomplete', 'new-password');
    expect(confirmation).toHaveAttribute('autocomplete', 'new-password');
    expect(next).toHaveAccessibleDescription(/Usa entre 12 y 128 caracteres/);
    expect(document.title).toBe('Cambiar contraseña — Pokbol');
  });

  it('reports a confirmation that does not match next to it without calling the API', async () => {
    const session = createFakeSession({ me: buildMe() });
    renderAppRoute('/account/password', 'es', session.controller);

    await fillForm(CURRENT, NEW_PASSWORD, `${NEW_PASSWORD}!`);

    const confirmation = screen.getByLabelText('Confirma la contraseña nueva');
    expect(confirmation).toHaveFocus();
    expect(confirmation).toHaveAccessibleDescription('Las contraseñas no coinciden.');
    expect(session.changePassword).not.toHaveBeenCalled();
  });

  it('reports a new password shorter than the minimum without calling the API', async () => {
    const session = createFakeSession({ me: buildMe() });
    renderAppRoute('/account/password', 'es', session.controller);

    await fillForm(CURRENT, 'short', 'short');

    const next = screen.getByLabelText('Contraseña nueva');
    expect(next).toHaveFocus();
    expect(next).toHaveAttribute('aria-invalid', 'true');
    expect(next).toHaveAccessibleDescription(/La contraseña debe tener al menos 12 caracteres\./);
    expect(session.changePassword).not.toHaveBeenCalled();
  });

  it('asks for the current password first when it is empty', async () => {
    renderAppRoute('/account/password', 'es', createFakeSession({ me: buildMe() }).controller);

    await fillForm('', NEW_PASSWORD, NEW_PASSWORD);

    const current = screen.getByLabelText('Contraseña actual');
    expect(current).toHaveFocus();
    expect(current).toHaveAccessibleDescription('Escribe tu contraseña actual.');
  });

  it('changes the password and goes to my account with an announced notice', async () => {
    const session = createFakeSession({ me: buildMe() });
    const { router } = renderAppRoute('/account/password', 'es', session.controller);

    await fillForm(CURRENT, NEW_PASSWORD, NEW_PASSWORD);

    const heading = await screen.findByRole('heading', { level: 1, name: 'Mi cuenta' });
    expect(router.state.location.pathname).toBe('/account');
    expect(heading).toHaveAccessibleDescription(/Tu contraseña se cambió/);
    expect(session.changePassword).toHaveBeenCalledWith({ currentPassword: CURRENT, newPassword: NEW_PASSWORD });
  });

  it('releases an account that had to change its password', async () => {
    const session = createFakeSession({ me: buildMe({ mustChangePassword: true }) });
    const { router } = renderAppRoute('/admin', 'es', session.controller);
    await screen.findByText('Debes cambiar tu contraseña antes de continuar.');

    await fillForm(CURRENT, NEW_PASSWORD, NEW_PASSWORD);

    await screen.findByRole('heading', { level: 1, name: 'Mi cuenta' });
    expect(router.state.location.pathname).toBe('/account');
    const state = session.controller.getState();
    expect(state.status === 'authenticated' && state.me.mustChangePassword).toBe(false);
  });

  it('shows CURRENT_PASSWORD_INCORRECT translated and focuses it', async () => {
    const session = createFakeSession({
      me: buildMe(),
      changePassword: () => Promise.reject(new ApiError({ status: 400, code: 'CURRENT_PASSWORD_INCORRECT' })),
    });
    renderAppRoute('/account/password', 'es', session.controller);

    await fillForm(CURRENT, NEW_PASSWORD, NEW_PASSWORD);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('La contraseña actual no es correcta.');
    expect(alert.parentElement).toHaveFocus();
  });

  it('shows a change that timed out as a translated connection error', async () => {
    const session = createFakeSession({
      me: buildMe(),
      changePassword: () => Promise.reject(new ApiError({ status: 0, code: 'NETWORK_ERROR' })),
    });
    renderAppRoute('/account/password', 'es', session.controller);

    await fillForm(CURRENT, NEW_PASSWORD, NEW_PASSWORD);

    expect(await screen.findByRole('alert')).toHaveTextContent('No hay conexión con el servidor.');
    expect(screen.getByRole('button', { name: 'Guardar contraseña' })).toBeEnabled();
  });

  it('shows PASSWORD_CHANGE_CONFLICT translated', async () => {
    const session = createFakeSession({
      me: buildMe(),
      changePassword: () => Promise.reject(new ApiError({ status: 409, code: 'PASSWORD_CHANGE_CONFLICT' })),
    });
    renderAppRoute('/account/password', 'es', session.controller);

    await fillForm(CURRENT, NEW_PASSWORD, NEW_PASSWORD);

    expect(await screen.findByRole('alert')).toHaveTextContent(/Tu contraseña se cambió al mismo tiempo/);
  });

  it.each([
    ['differsFromEmail', 'La contraseña no puede ser tu correo electrónico.'],
    ['differsFromCurrent', 'La contraseña nueva debe ser distinta de la actual.'],
  ])('shows the %s rule of the API next to the new password', async (constraint, text) => {
    const session = createFakeSession({
      me: buildMe(),
      changePassword: () =>
        Promise.reject(
          new ApiError({
            status: 400,
            code: 'VALIDATION_FAILED',
            details: { fields: [{ field: 'newPassword', constraints: [constraint] }] },
          }),
        ),
    });
    renderAppRoute('/account/password', 'es', session.controller);

    await fillForm(CURRENT, NEW_PASSWORD, NEW_PASSWORD);

    const next = await screen.findByLabelText('Contraseña nueva');
    expect(next).toHaveAccessibleDescription(new RegExp(`^${text}`));
    expect(next).toHaveFocus();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('describes the heading with the reason and offers sign out when the change is required', async () => {
    renderAppRoute(
      '/account/password',
      'es',
      createFakeSession({ me: buildMe({ mustChangePassword: true }) }).controller,
    );

    const heading = await screen.findByRole('heading', { level: 1, name: 'Cambiar contraseña' });

    expect(heading).toHaveAccessibleDescription('Debes cambiar tu contraseña antes de continuar.');
    expect(within(screen.getByRole('main')).getByRole('button', { name: 'Cerrar sesión' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Volver a mi cuenta' })).not.toBeInTheDocument();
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
    // The logout fails after the page arrived: the notice is announced by the live region.
    expect(await screen.findByRole('status')).toHaveTextContent(/Cerramos tu sesión en este dispositivo/);
    expect(heading).not.toHaveAccessibleDescription();
    expect(session.pendingLogout.isSet()).toBe(true);
  });

  it('offers the way back to my account when the change is voluntary', async () => {
    renderAppRoute('/account/password', 'en', createFakeSession({ me: buildMe() }).controller);

    const back = await screen.findByRole('link', { name: 'Back to my account' });

    expect(back).toHaveAttribute('href', '/account');
  });
});
