import { act, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, describe, expect, it } from 'vitest';

import { SignInPage } from '../../../../src/core/auth/pages/SignInPage';
import { ApiError } from '../../../../src/core/http/api-error';
import type { Locale } from '../../../../src/core/i18n/types';
import type { SessionController } from '../../../../src/core/session/session-controller';
import { buildMe } from '../../../builders/me-response';
import { createFakeSession } from '../../../helpers/fake-session';
import { renderWithProviders } from '../../../helpers/render-with-providers';

function renderSignIn(path: string, session: SessionController, locale: Locale = 'es') {
  const router = createMemoryRouter(
    [
      { path: '/sign-in', element: <SignInPage appNameKey="app.name" defaultRedirect="/admin" /> },
      { path: '/admin', element: <h1>Admin home</h1> },
      { path: '/admin/teams', element: <h1>Teams</h1> },
    ],
    { initialEntries: [path] },
  );
  renderWithProviders(<RouterProvider router={router} />, { session, locale });
  return router;
}

describe('SignInPage', () => {
  afterEach(() => {
    document.title = '';
  });

  it('labels the fields and sets their autocomplete', async () => {
    renderSignIn('/sign-in', createFakeSession().controller);

    const email = await screen.findByLabelText('Correo electrónico');
    const password = screen.getByLabelText('Contraseña');

    expect(email).toHaveAttribute('autocomplete', 'username');
    expect(email).toHaveAttribute('type', 'email');
    expect(password).toHaveAttribute('autocomplete', 'current-password');
    expect(password).toHaveAttribute('type', 'password');
  });

  it('sets the tab title', async () => {
    renderSignIn('/sign-in', createFakeSession().controller, 'en');

    await screen.findByLabelText('Email');

    expect(document.title).toBe('Sign in — Pokbol');
  });

  it('announces the session check before showing the form', async () => {
    renderSignIn('/sign-in', createFakeSession({ refresh: () => new Promise(() => undefined) }).controller);

    const status = await screen.findByRole('status');

    expect(status).toHaveTextContent('Cargando tu sesión…');
    expect(screen.queryByLabelText('Correo electrónico')).not.toBeInTheDocument();
  });

  it('reports empty fields next to them and focuses the first one', async () => {
    const user = userEvent.setup();
    const session = createFakeSession();
    renderSignIn('/sign-in', session.controller);

    await user.click(await screen.findByRole('button', { name: 'Iniciar sesión' }));

    const email = screen.getByLabelText('Correo electrónico');
    expect(email).toHaveFocus();
    expect(email).toHaveAttribute('aria-invalid', 'true');
    expect(email).toHaveAccessibleDescription('Escribe tu correo electrónico.');
    expect(screen.getByLabelText('Contraseña')).toHaveAccessibleDescription('Escribe tu contraseña.');
    expect(session.login).not.toHaveBeenCalled();
  });

  it('focuses the password when only the password is missing', async () => {
    const user = userEvent.setup();
    renderSignIn('/sign-in', createFakeSession().controller);

    await user.type(await screen.findByLabelText('Correo electrónico'), 'scorer@example.test');
    await user.click(screen.getByRole('button', { name: 'Iniciar sesión' }));

    expect(screen.getByLabelText('Contraseña')).toHaveFocus();
  });

  it('shows the API error and moves the focus to it', async () => {
    const user = userEvent.setup();
    const session = createFakeSession({
      login: () => Promise.reject(new ApiError({ status: 401, code: 'INVALID_CREDENTIALS' })),
    });
    renderSignIn('/sign-in', session.controller);

    await user.type(await screen.findByLabelText('Correo electrónico'), 'scorer@example.test');
    await user.type(screen.getByLabelText('Contraseña'), 'wrong-password');
    await user.click(screen.getByRole('button', { name: 'Iniciar sesión' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('o la cuenta está bloqueada temporalmente');
    expect(alert.parentElement).toHaveFocus();
  });

  it('disables the submit button while signing in', async () => {
    const user = userEvent.setup();
    const session = createFakeSession({ login: () => new Promise(() => undefined) });
    renderSignIn('/sign-in', session.controller);

    await user.type(await screen.findByLabelText('Correo electrónico'), 'scorer@example.test');
    await user.type(screen.getByLabelText('Contraseña'), 'not-a-real-password');
    await user.click(screen.getByRole('button', { name: 'Iniciar sesión' }));

    expect(screen.getByRole('button', { name: 'Iniciando sesión…' })).toBeDisabled();
  });

  it('sends the trimmed email to the login', async () => {
    const user = userEvent.setup();
    const session = createFakeSession({ signInAs: buildMe() });
    renderSignIn('/sign-in', session.controller);

    await user.type(await screen.findByLabelText('Correo electrónico'), '  scorer@example.test ');
    await user.type(screen.getByLabelText('Contraseña'), 'not-a-real-password');
    await user.click(screen.getByRole('button', { name: 'Iniciar sesión' }));

    expect(session.login).toHaveBeenCalledWith({ email: 'scorer@example.test', password: 'not-a-real-password' });
  });

  it('goes to the safe next path after signing in', async () => {
    const user = userEvent.setup();
    const router = renderSignIn(
      '/sign-in?next=%2Fadmin%2Fteams',
      createFakeSession({ signInAs: buildMe() }).controller,
    );

    await user.type(await screen.findByLabelText('Correo electrónico'), 'scorer@example.test');
    await user.type(screen.getByLabelText('Contraseña'), 'not-a-real-password');
    await user.click(screen.getByRole('button', { name: 'Iniciar sesión' }));

    expect(await screen.findByRole('heading', { name: 'Teams' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/admin/teams');
  });

  it('leaves at once when the session already exists', async () => {
    const router = renderSignIn('/sign-in?next=%2F%2Fevil.example', createFakeSession({ me: buildMe() }).controller);

    await screen.findByRole('heading', { name: 'Admin home' });

    expect(router.state.location.pathname).toBe('/admin');
  });

  it('shows the expired notice without a live region, so it is announced only with the heading', async () => {
    renderSignIn('/sign-in?expired=1', createFakeSession().controller, 'en');
    await screen.findByLabelText('Email');

    const notice = screen.getByText('Your session has expired. Sign in again to continue.');

    expect(notice.closest('[role="status"], [role="alert"], [aria-live]')).toBeNull();
  });

  it('describes the heading with the expired notice, so it is announced with the heading', async () => {
    renderSignIn('/sign-in?expired=1', createFakeSession().controller);
    await screen.findByLabelText('Correo electrónico');

    const heading = screen.getByRole('heading', { level: 1 });

    expect(heading).toHaveAccessibleDescription('Tu sesión expiró. Inicia sesión de nuevo para continuar.');
    expect(heading.getAttribute('aria-describedby')).toBe(
      screen.getByText('Tu sesión expiró. Inicia sesión de nuevo para continuar.').id,
    );
  });

  it('does not describe the heading when there is no notice', async () => {
    renderSignIn('/sign-in', createFakeSession().controller);
    await screen.findByLabelText('Correo electrónico');

    const heading = screen.getByRole('heading', { level: 1 });

    expect(heading).not.toHaveAttribute('aria-describedby');
  });

  it('shows no notice without the expired flag', async () => {
    renderSignIn('/sign-in', createFakeSession().controller);

    await screen.findByLabelText('Correo electrónico');

    expect(screen.queryByText('Tu sesión expiró. Inicia sesión de nuevo para continuar.')).not.toBeInTheDocument();
  });

  it('keeps an error after submitting as a live region', async () => {
    const user = userEvent.setup();
    const session = createFakeSession({
      login: () => Promise.reject(new ApiError({ status: 401, code: 'INVALID_CREDENTIALS' })),
    });
    renderSignIn('/sign-in', session.controller);
    await user.type(await screen.findByLabelText('Correo electrónico'), 'scorer@example.test');
    await user.type(screen.getByLabelText('Contraseña'), 'not-a-real-password');

    await user.click(screen.getByRole('button', { name: 'Iniciar sesión' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('El correo o la contraseña no son correctos');
  });

  it('announces an unconfirmed logout that arrives after the page in a live region, not on the heading', async () => {
    let failLogout: () => void = () => undefined;
    const session = createFakeSession({
      me: buildMe(),
      logout: () =>
        new Promise<void>((_resolve, reject) => {
          failLogout = () => {
            reject(new ApiError({ status: 0, code: 'NETWORK_ERROR' }));
          };
        }),
    });
    await session.controller.restore();
    const signOut = session.controller.signOut();
    renderSignIn('/sign-in', session.controller);
    const heading = await screen.findByRole('heading', { level: 1, name: 'Iniciar sesión' });
    await screen.findByLabelText('Correo electrónico');
    expect(screen.getByRole('status')).toBeEmptyDOMElement();

    await act(async () => {
      failLogout();
      await signOut;
    });

    expect(screen.getByRole('status')).toHaveTextContent(/Cerramos tu sesión en este dispositivo/);
    expect(heading).not.toHaveAccessibleDescription();
  });

  it('describes the heading, without a live region, when the unconfirmed logout is known on arrival', async () => {
    const session = createFakeSession({
      me: buildMe(),
      logout: () => Promise.reject(new ApiError({ status: 0, code: 'NETWORK_ERROR' })),
    });
    await session.controller.restore();
    await session.controller.signOut();
    renderSignIn('/sign-in', session.controller);

    const heading = await screen.findByRole('heading', { level: 1, name: 'Iniciar sesión' });

    expect(heading).toHaveAccessibleDescription(/Cerramos tu sesión en este dispositivo/);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });
});
