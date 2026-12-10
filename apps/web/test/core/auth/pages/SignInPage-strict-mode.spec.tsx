import { act, cleanup, screen } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, describe, expect, it } from 'vitest';

import { SignInPage } from '../../../../src/core/auth/pages/SignInPage';
import { ApiError } from '../../../../src/core/http/api-error';
import type { SessionController } from '../../../../src/core/session/session-controller';
import { buildMe } from '../../../builders/me-response';
import { createFakeSession } from '../../../helpers/fake-session';
import { renderWithProviders } from '../../../helpers/render-with-providers';

const LOGOUT_UNCONFIRMED_TEXT = /Cerramos tu sesión en este dispositivo/;

/** Renders the sign in page as the app does in development: inside `StrictMode` (double render). */
function renderStrictSignIn(path: string, session: SessionController) {
  const router = createMemoryRouter(
    [
      { path: '/sign-in', element: <SignInPage appNameKey="app.name" defaultRedirect="/admin" /> },
      { path: '/admin', element: <h1>Admin home</h1> },
    ],
    { initialEntries: [path] },
  );
  renderWithProviders(<RouterProvider router={router} />, { session, reactStrictMode: true });
  return router;
}

/** A session that is signed out at once, whose logout the test fails later. */
async function signedOutWithLateLogoutFailure() {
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
  return {
    session,
    signOut,
    failLogout: () => {
      failLogout();
    },
  };
}

describe('SignInPage notices under StrictMode', () => {
  afterEach(() => {
    document.title = '';
  });

  it('announces a late unconfirmed logout once, in the live region, without describing the heading', async () => {
    const { session, signOut, failLogout } = await signedOutWithLateLogoutFailure();
    renderStrictSignIn('/sign-in', session.controller);
    const heading = await screen.findByRole('heading', { level: 1, name: 'Iniciar sesión' });
    await screen.findByLabelText('Correo electrónico');

    await act(async () => {
      failLogout();
      await signOut;
    });

    expect(screen.getAllByText(LOGOUT_UNCONFIRMED_TEXT)).toHaveLength(1);
    expect(screen.getByRole('status')).toHaveTextContent(LOGOUT_UNCONFIRMED_TEXT);
    expect(heading).not.toHaveAccessibleDescription();
  });

  it('describes the heading once and leaves the live region empty when the notice is known on arrival', async () => {
    const session = createFakeSession();
    renderStrictSignIn('/sign-in?expired=1', session.controller);

    await screen.findByLabelText('Correo electrónico');
    const heading = screen.getByRole('heading', { level: 1, name: 'Iniciar sesión' });

    expect(heading).toHaveAccessibleDescription('Tu sesión expiró. Inicia sesión de nuevo para continuar.');
    expect(screen.getAllByText('Tu sesión expiró. Inicia sesión de nuevo para continuar.')).toHaveLength(1);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('describes the heading again when the page is opened anew after a late notice', async () => {
    const { session, signOut, failLogout } = await signedOutWithLateLogoutFailure();
    const first = renderStrictSignIn('/sign-in', session.controller);
    await screen.findByLabelText('Correo electrónico');
    await act(async () => {
      failLogout();
      await signOut;
    });
    cleanup();
    first.dispose();

    renderStrictSignIn('/sign-in', session.controller);

    await screen.findByLabelText('Correo electrónico');
    const heading = screen.getByRole('heading', { level: 1, name: 'Iniciar sesión' });
    expect(heading).toHaveAccessibleDescription(LOGOUT_UNCONFIRMED_TEXT);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });
});
