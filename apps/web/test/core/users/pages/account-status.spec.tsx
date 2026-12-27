import type {
  CreateUserRequest,
  CreateUserResponse,
  PaginatedResponse,
  PasswordSetupLinkResponse,
  UserResponse,
  UserStatus,
} from '@baseball-tournaments/contracts/core';
import { act, screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../../../src/core/http/api-error';
import type { UserPageQuery } from '../../../../src/core/users/services/users-api';
import { renderAppRoute } from '../../../app/render-app-route';
import { buildMe, FAKE_USER_ID } from '../../../builders/me-response';
import { buildUserResponse } from '../../../builders/user-response';
import { createFakeSession } from '../../../helpers/fake-session';

const usersApi = vi.hoisted(() => ({
  fetchUsersPage:
    vi.fn<(client: unknown, query: UserPageQuery, signal?: AbortSignal) => Promise<PaginatedResponse<UserResponse>>>(),
  createUser: vi.fn<(client: unknown, body: CreateUserRequest) => Promise<CreateUserResponse>>(),
  createPasswordSetupLink: vi.fn<(client: unknown, userId: string) => Promise<PasswordSetupLinkResponse>>(),
  setUserStatus: vi.fn<(client: unknown, userId: string, status: UserStatus) => Promise<UserResponse>>(),
}));

// The real routes and page, with the API calls replaced: no network.
vi.mock('../../../../src/core/users/services/users-api', () => usersApi);

const PATH = '/admin/accounts';
const TOKEN = 'fake-reset-token-for-status';
const EXPIRES_AT = '2026-12-26T15:00:00.000Z';
/** Later than the `updatedAt` of the builder, like the answer of a real change. */
const CHANGED_AT = '2026-12-26T10:00:00.000Z';
const ANA = buildUserResponse();
const BETO = buildUserResponse({
  id: '665f1c2a9b1e8a00dddd0002',
  email: 'beto@example.test',
  displayName: 'Fake Beto',
});
const ME = buildUserResponse({
  id: FAKE_USER_ID,
  email: 'admin@example.test',
  displayName: 'Fake Admin',
  platformRoles: ['superAdmin'],
});
const DEACTIVATE_QUESTION =
  '¿Desactivar a Fake Ana? Se cerrarán todas sus sesiones y sus enlaces de contraseña dejarán de funcionar.';
const DEACTIVATED = 'Cuenta de Fake Ana desactivada. Se cerraron sus sesiones y sus enlaces ya no funcionan.';
const REACTIVATED =
  'La cuenta de Fake Ana está activa de nuevo. Sus sesiones y enlaces anteriores no vuelven: si la persona aún no ha puesto una contraseña, envíale un enlace nuevo.';

function pageOf(items: UserResponse[]): PaginatedResponse<UserResponse> {
  return { items, total: items.length, page: 1, limit: 20 };
}

function superAdminSession() {
  return createFakeSession({ me: buildMe({ memberships: [], platformRoles: ['superAdmin'] }) });
}

/** The account as the API answers a status change: the new status and a newer `updatedAt`. */
function answerFor(account: UserResponse, status: UserStatus): UserResponse {
  return { ...account, status, updatedAt: CHANGED_AT };
}

/** A response the test resolves by hand, to order the answers. */
function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function itemOf(name: string): HTMLElement {
  const item = screen.getByText(name).closest('li');
  if (item === null) {
    throw new Error(`expected the item of ${name}`);
  }
  return item;
}

async function openDeactivation(user: ReturnType<typeof userEvent.setup>, name: string) {
  await screen.findByRole('list', { name: 'Cuentas' });
  await user.click(screen.getByRole('button', { name: `Desactivar a ${name}` }));
}

async function deactivate(user: ReturnType<typeof userEvent.setup>, name: string) {
  await openDeactivation(user, name);
  await user.click(within(itemOf(name)).getByRole('button', { name: 'Desactivar' }));
}

describe('account status', () => {
  beforeEach(() => {
    usersApi.fetchUsersPage.mockResolvedValue(pageOf([ANA, BETO]));
    usersApi.setUserStatus.mockImplementation((_client, id, status) => {
      const account = [ANA, BETO, ME].find((candidate) => candidate.id === id) ?? ANA;
      return Promise.resolve(answerFor(account, status));
    });
    usersApi.createPasswordSetupLink.mockResolvedValue({ token: TOKEN, expiresAt: EXPIRES_AT });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    window.localStorage.clear();
    window.sessionStorage.clear();
    document.documentElement.lang = '';
    document.title = '';
  });

  it('asks for confirmation before deactivating, saying it closes the sessions and voids the links', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', superAdminSession().controller);

    await openDeactivation(user, 'Fake Ana');

    expect(screen.getByText(DEACTIVATE_QUESTION).parentElement).toHaveFocus();
    expect(within(itemOf('Fake Ana')).getByRole('button', { name: 'Desactivar' })).toBeEnabled();
    expect(usersApi.setUserStatus).not.toHaveBeenCalled();
  });

  it('closes the confirmation on cancel and gives the focus back to "Deactivate"', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', superAdminSession().controller);
    await openDeactivation(user, 'Fake Ana');

    await user.click(within(itemOf('Fake Ana')).getByRole('button', { name: 'Cancelar' }));

    expect(screen.queryByText(DEACTIVATE_QUESTION)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Desactivar a Fake Ana' })).toHaveFocus();
    expect(usersApi.setUserStatus).not.toHaveBeenCalled();
  });

  it('deactivates the account in place, announces it and moves the focus to "Reactivate"', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', superAdminSession().controller);

    await deactivate(user, 'Fake Ana');

    const message = await screen.findByText(DEACTIVATED);
    expect(message.closest('[role="status"]')).toBeInTheDocument();
    expect(usersApi.setUserStatus).toHaveBeenCalledWith(expect.anything(), ANA.id, 'inactive');
    const item = itemOf('Fake Ana');
    expect(within(item).getByText('Desactivada')).toBeInTheDocument();
    expect(within(item).queryByRole('button', { name: 'Nuevo enlace para Fake Ana' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reactivar a Fake Ana' })).toHaveFocus();
    expect(usersApi.fetchUsersPage).toHaveBeenCalledTimes(1);
  });

  it('reactivates without confirmation, says to send a new link and offers "New link" again', async () => {
    const user = userEvent.setup();
    usersApi.fetchUsersPage.mockResolvedValue(pageOf([{ ...ANA, status: 'inactive' }, BETO]));
    renderAppRoute(PATH, 'es', superAdminSession().controller);
    await screen.findByRole('list', { name: 'Cuentas' });

    await user.click(screen.getByRole('button', { name: 'Reactivar a Fake Ana' }));

    expect(await screen.findByText(REACTIVATED)).toBeInTheDocument();
    expect(usersApi.setUserStatus).toHaveBeenCalledWith(expect.anything(), ANA.id, 'active');
    expect(within(itemOf('Fake Ana')).getByText('Activa')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Nuevo enlace para Fake Ana' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Desactivar a Fake Ana' })).toHaveFocus();
  });

  it('shows the LAST_SUPER_ADMIN text in the confirmation and enables its buttons again', async () => {
    const user = userEvent.setup();
    usersApi.setUserStatus.mockRejectedValue(new ApiError({ status: 409, code: 'LAST_SUPER_ADMIN' }));
    renderAppRoute(PATH, 'es', superAdminSession().controller);

    await deactivate(user, 'Fake Ana');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No puedes desactivar al último superadministrador activo. Activa o nombra otro primero.',
    );
    const item = itemOf('Fake Ana');
    expect(within(item).getByRole('button', { name: 'Desactivar' })).toBeEnabled();
    expect(within(item).getByRole('button', { name: 'Cancelar' })).toBeEnabled();
    expect(within(item).getByText('Activa')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Nueva cuenta' })).toBeEnabled();
  });

  it('shows another error of a reactivation in the item and enables "Reactivate" again', async () => {
    const user = userEvent.setup();
    usersApi.fetchUsersPage.mockResolvedValue(pageOf([{ ...ANA, status: 'inactive' }]));
    usersApi.setUserStatus.mockRejectedValue(new ApiError({ status: 0, code: 'NETWORK_ERROR' }));
    renderAppRoute(PATH, 'es', superAdminSession().controller);
    await screen.findByRole('list', { name: 'Cuentas' });

    await user.click(screen.getByRole('button', { name: 'Reactivar a Fake Ana' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('No hay conexión con el servidor.');
    expect(alert.parentElement).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Reactivar a Fake Ana' })).toBeEnabled();
  });

  it('announces an account that no longer exists and reads the list again', async () => {
    const user = userEvent.setup();
    usersApi.setUserStatus.mockRejectedValue(new ApiError({ status: 404, code: 'USER_NOT_FOUND' }));
    renderAppRoute(PATH, 'es', superAdminSession().controller);
    await screen.findByRole('list', { name: 'Cuentas' });
    usersApi.fetchUsersPage.mockResolvedValue(pageOf([BETO]));

    await deactivate(user, 'Fake Ana');

    const message = await screen.findByText(
      'Esa cuenta ya no existe, así que no se cambió nada. La lista se cargó de nuevo.',
    );
    expect(message.closest('[role="status"]')).toHaveFocus();
    await vi.waitFor(() => {
      expect(screen.queryByText('Fake Ana')).not.toBeInTheDocument();
    });
    expect(usersApi.fetchUsersPage).toHaveBeenCalledTimes(2);
  });

  it('sends once on a fast double click and disables the button meanwhile', async () => {
    const user = userEvent.setup();
    usersApi.setUserStatus.mockReturnValue(new Promise<UserResponse>(() => undefined));
    renderAppRoute(PATH, 'es', superAdminSession().controller);
    await openDeactivation(user, 'Fake Ana');
    const confirm = within(itemOf('Fake Ana')).getByRole('button', { name: 'Desactivar' });

    act(() => {
      confirm.click();
      confirm.click();
    });

    expect(usersApi.setUserStatus).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole('button', { name: 'Desactivando…' })).toBeDisabled();
  });

  it('warns that deactivating the own account signs out, and ends the session after it', async () => {
    const user = userEvent.setup();
    usersApi.fetchUsersPage.mockResolvedValue(pageOf([ME, ANA]));
    const session = superAdminSession();
    const { router } = renderAppRoute(PATH, 'es', session.controller);
    await openDeactivation(user, 'Fake Admin');

    expect(
      screen.getByText(
        '¿Desactivar tu propia cuenta? Se cerrarán todas tus sesiones, también esta: saldrás de la plataforma ahora. Tus enlaces de contraseña dejarán de funcionar.',
      ),
    ).toBeInTheDocument();
    await user.click(within(itemOf('Fake Admin')).getByRole('button', { name: 'Desactivar' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Iniciar sesión' })).toBeInTheDocument();
    expect(usersApi.setUserStatus).toHaveBeenCalledWith(expect.anything(), ME.id, 'inactive');
    expect(session.logout).toHaveBeenCalledTimes(1);
    expect(session.tokenStore.get()).toBeNull();
    expect(router.state.location.pathname).toBe('/sign-in');
  });

  it('keeps the session when another account is deactivated', async () => {
    const user = userEvent.setup();
    const session = superAdminSession();
    renderAppRoute(PATH, 'es', session.controller);

    await deactivate(user, 'Fake Ana');

    await screen.findByText(DEACTIVATED);
    expect(session.logout).not.toHaveBeenCalled();
    expect(screen.getByRole('heading', { level: 1, name: 'Cuentas' })).toBeInTheDocument();
  });

  it('closes the link panel of an account when it is deactivated, since the link no longer works', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', superAdminSession().controller);
    await screen.findByRole('list', { name: 'Cuentas' });
    await user.click(screen.getByRole('button', { name: 'Nuevo enlace para Fake Ana' }));
    await user.click(within(itemOf('Fake Ana')).getByRole('button', { name: 'Crear enlace' }));
    await screen.findByRole('heading', { level: 2, name: 'Nuevo enlace para Fake Ana' });

    await deactivate(user, 'Fake Ana');

    await screen.findByText(DEACTIVATED);
    expect(screen.queryByRole('heading', { level: 2, name: 'Nuevo enlace para Fake Ana' })).not.toBeInTheDocument();
    expect(document.body.innerHTML).not.toContain(TOKEN);
  });

  it('keeps the link panel of another account open when one is deactivated', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', superAdminSession().controller);
    await screen.findByRole('list', { name: 'Cuentas' });
    await user.click(screen.getByRole('button', { name: 'Nuevo enlace para Fake Beto' }));
    await user.click(within(itemOf('Fake Beto')).getByRole('button', { name: 'Crear enlace' }));
    await screen.findByRole('heading', { level: 2, name: 'Nuevo enlace para Fake Beto' });

    await deactivate(user, 'Fake Ana');

    await screen.findByText(DEACTIVATED);
    expect(screen.getByRole('heading', { level: 2, name: 'Nuevo enlace para Fake Beto' })).toBeInTheDocument();
  });

  it('disables the other actions and "New account" while a status change is on its way', async () => {
    const user = userEvent.setup();
    const slow = deferred<UserResponse>();
    usersApi.setUserStatus.mockReturnValue(slow.promise);
    renderAppRoute(PATH, 'es', superAdminSession().controller);

    await deactivate(user, 'Fake Ana');

    expect(screen.getByRole('button', { name: 'Nuevo enlace para Fake Beto' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Desactivar a Fake Beto' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Nueva cuenta' })).toBeDisabled();
    await act(async () => {
      slow.resolve(answerFor(ANA, 'inactive'));
      await slow.promise;
    });
    expect(screen.getByRole('button', { name: 'Nuevo enlace para Fake Beto' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Desactivar a Fake Beto' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Nueva cuenta' })).toBeEnabled();
  });

  it('never crosses a new link and a status change: the link in flight locks every status action', async () => {
    const user = userEvent.setup();
    const slow = deferred<PasswordSetupLinkResponse>();
    usersApi.createPasswordSetupLink.mockReturnValue(slow.promise);
    renderAppRoute(PATH, 'es', superAdminSession().controller);
    await screen.findByRole('list', { name: 'Cuentas' });
    await user.click(screen.getByRole('button', { name: 'Nuevo enlace para Fake Ana' }));
    await user.click(within(itemOf('Fake Ana')).getByRole('button', { name: 'Crear enlace' }));

    // The account of the link shows only its busy confirmation; the others are locked.
    expect(within(itemOf('Fake Ana')).queryByRole('button', { name: /Desactivar/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Desactivar a Fake Beto' })).toBeDisabled();
    await act(async () => {
      slow.resolve({ token: TOKEN, expiresAt: EXPIRES_AT });
      await slow.promise;
    });
    await screen.findByRole('heading', { level: 2, name: 'Nuevo enlace para Fake Ana' });
    expect(screen.getByRole('button', { name: 'Desactivar a Fake Ana' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Desactivar a Fake Beto' })).toBeEnabled();
    expect(usersApi.setUserStatus).not.toHaveBeenCalled();
  });

  it('closes the panel when the deactivation answers after the link of the same account was shown', async () => {
    const user = userEvent.setup();
    const slow = deferred<UserResponse>();
    renderAppRoute(PATH, 'es', superAdminSession().controller);
    await screen.findByRole('list', { name: 'Cuentas' });
    await user.click(screen.getByRole('button', { name: 'Nuevo enlace para Fake Ana' }));
    await user.click(within(itemOf('Fake Ana')).getByRole('button', { name: 'Crear enlace' }));
    await screen.findByRole('heading', { level: 2, name: 'Nuevo enlace para Fake Ana' });
    usersApi.setUserStatus.mockReturnValue(slow.promise);

    await deactivate(user, 'Fake Ana');
    expect(screen.getByRole('heading', { level: 2, name: 'Nuevo enlace para Fake Ana' })).toBeInTheDocument();
    await act(async () => {
      slow.resolve(answerFor(ANA, 'inactive'));
      await slow.promise;
    });

    expect(screen.queryByRole('heading', { level: 2, name: 'Nuevo enlace para Fake Ana' })).not.toBeInTheDocument();
    expect(document.body.innerHTML).not.toContain(TOKEN);
  });

  it('announces a new link refused for a deactivated account and reads the list again', async () => {
    const user = userEvent.setup();
    usersApi.createPasswordSetupLink.mockRejectedValue(new ApiError({ status: 409, code: 'USER_INACTIVE' }));
    renderAppRoute(PATH, 'es', superAdminSession().controller);
    await screen.findByRole('list', { name: 'Cuentas' });
    usersApi.fetchUsersPage.mockResolvedValue(pageOf([{ ...ANA, status: 'inactive', updatedAt: CHANGED_AT }, BETO]));

    await user.click(screen.getByRole('button', { name: 'Nuevo enlace para Fake Ana' }));
    await user.click(within(itemOf('Fake Ana')).getByRole('button', { name: 'Crear enlace' }));

    const message = await screen.findByText(
      'Esa cuenta está desactivada, así que no se creó ningún enlace. La lista se cargó de nuevo.',
    );
    expect(message.closest('[role="status"]')).toHaveFocus();
    expect(await screen.findByRole('button', { name: 'Reactivar a Fake Ana' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Nuevo enlace para Fake Ana' })).not.toBeInTheDocument();
    expect(usersApi.fetchUsersPage).toHaveBeenCalledTimes(2);
  });

  it('meets the touch target and names each status action with the account', async () => {
    renderAppRoute(PATH, 'es', superAdminSession().controller);
    await screen.findByRole('list', { name: 'Cuentas' });

    const button = screen.getByRole('button', { name: 'Desactivar a Fake Ana' });

    expect(button).toHaveTextContent('Desactivar');
    expect(button).toHaveClass('action-button', 'btn-lg', 'btn-outline-danger');
  });

  it('signs out after deactivating the own account without showing an error', async () => {
    const user = userEvent.setup();
    usersApi.fetchUsersPage.mockResolvedValue(pageOf([ME, ANA]));
    const session = superAdminSession();
    renderAppRoute(PATH, 'es', session.controller);

    await deactivate(user, 'Fake Admin');

    await screen.findByRole('heading', { level: 1, name: 'Iniciar sesión' });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(session.logout).toHaveBeenCalledTimes(1);
    expect(usersApi.setUserStatus).toHaveBeenCalledTimes(1);
  });

  it('moves the focus to the LAST_SUPER_ADMIN error inside the confirmation', async () => {
    const user = userEvent.setup();
    usersApi.setUserStatus.mockRejectedValue(new ApiError({ status: 409, code: 'LAST_SUPER_ADMIN' }));
    renderAppRoute(PATH, 'es', superAdminSession().controller);

    await deactivate(user, 'Fake Ana');

    await screen.findByRole('alert');
    expect(screen.getByText(DEACTIVATE_QUESTION).parentElement).toHaveFocus();
  });

  it('hides the status actions while the new account form is open', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', superAdminSession().controller);
    await screen.findByRole('list', { name: 'Cuentas' });

    await user.click(screen.getByRole('button', { name: 'Nueva cuenta' }));

    expect(screen.queryByRole('button', { name: 'Desactivar a Fake Ana' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Desactivar a Fake Beto' })).not.toBeInTheDocument();
  });

  it('ignores a deactivation answered after leaving the page, keeping the session', async () => {
    const user = userEvent.setup();
    const slow = deferred<UserResponse>();
    usersApi.setUserStatus.mockReturnValue(slow.promise);
    usersApi.fetchUsersPage.mockResolvedValue(pageOf([ME, ANA]));
    const session = superAdminSession();
    const { router } = renderAppRoute(PATH, 'es', session.controller);
    await deactivate(user, 'Fake Ana');

    await act(async () => {
      await router.navigate('/');
    });
    await act(async () => {
      slow.resolve(answerFor(ANA, 'inactive'));
      await slow.promise;
    });

    expect(screen.queryByText(DEACTIVATED)).not.toBeInTheDocument();
    expect(session.logout).not.toHaveBeenCalled();
    expect(router.state.location.pathname).toBe('/');
  });

  it('sends only the first request when a deactivation and a new link of another account are confirmed at once', async () => {
    const user = userEvent.setup();
    usersApi.setUserStatus.mockReturnValue(new Promise<UserResponse>(() => undefined));
    renderAppRoute(PATH, 'es', superAdminSession().controller);
    await openDeactivation(user, 'Fake Ana');
    await user.click(screen.getByRole('button', { name: 'Nuevo enlace para Fake Beto' }));
    const confirmDeactivation = within(itemOf('Fake Ana')).getByRole('button', { name: 'Desactivar' });
    const confirmLink = within(itemOf('Fake Beto')).getByRole('button', { name: 'Crear enlace' });

    act(() => {
      confirmDeactivation.click();
      confirmLink.click();
    });

    expect(usersApi.setUserStatus).toHaveBeenCalledTimes(1);
    expect(usersApi.createPasswordSetupLink).not.toHaveBeenCalled();
  });

  it('sends only the first request when a new link and a deactivation of another account are confirmed at once', async () => {
    const user = userEvent.setup();
    usersApi.createPasswordSetupLink.mockReturnValue(new Promise<PasswordSetupLinkResponse>(() => undefined));
    renderAppRoute(PATH, 'es', superAdminSession().controller);
    await openDeactivation(user, 'Fake Ana');
    await user.click(screen.getByRole('button', { name: 'Nuevo enlace para Fake Beto' }));
    const confirmDeactivation = within(itemOf('Fake Ana')).getByRole('button', { name: 'Desactivar' });
    const confirmLink = within(itemOf('Fake Beto')).getByRole('button', { name: 'Crear enlace' });

    act(() => {
      confirmLink.click();
      confirmDeactivation.click();
    });

    expect(usersApi.createPasswordSetupLink).toHaveBeenCalledTimes(1);
    expect(usersApi.setUserStatus).not.toHaveBeenCalled();
  });

  it('lets the admin try again after a refused deactivation', async () => {
    const user = userEvent.setup();
    usersApi.setUserStatus.mockRejectedValueOnce(new ApiError({ status: 0, code: 'NETWORK_ERROR' }));
    renderAppRoute(PATH, 'es', superAdminSession().controller);
    await deactivate(user, 'Fake Ana');
    await screen.findByRole('alert');

    await user.click(within(itemOf('Fake Ana')).getByRole('button', { name: 'Desactivar' }));

    expect(await screen.findByText(DEACTIVATED)).toBeInTheDocument();
    expect(usersApi.setUserStatus).toHaveBeenCalledTimes(2);
  });

  it('changes the status in english', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'en', superAdminSession().controller);
    await screen.findByRole('list', { name: 'Accounts' });

    await user.click(screen.getByRole('button', { name: 'Deactivate Fake Ana' }));
    expect(
      screen.getByText(
        'Deactivate Fake Ana? All their sessions will be closed and their password links will stop working.',
      ),
    ).toBeInTheDocument();
    await user.click(within(itemOf('Fake Ana')).getByRole('button', { name: 'Deactivate' }));
    expect(
      await screen.findByText('Account Fake Ana deactivated. Its sessions were closed and its links no longer work.'),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Reactivate Fake Ana' }));

    expect(
      await screen.findByText(
        'Account Fake Ana is active again. Its earlier sessions and links do not come back: if the person has not set a password, send them a new link.',
      ),
    ).toBeInTheDocument();
  });
});
