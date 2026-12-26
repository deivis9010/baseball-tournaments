import type {
  CreateUserRequest,
  CreateUserResponse,
  PaginatedResponse,
  PasswordSetupLinkResponse,
  UserResponse,
} from '@baseball-tournaments/contracts/core';
import { act, screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../../../src/core/http/api-error';
import type { UserPageQuery } from '../../../../src/core/users/services/users-api';
import { renderAppRoute } from '../../../app/render-app-route';
import { buildMe } from '../../../builders/me-response';
import { buildUserResponse } from '../../../builders/user-response';
import { createFakeSession } from '../../../helpers/fake-session';

const usersApi = vi.hoisted(() => ({
  fetchUsersPage:
    vi.fn<(client: unknown, query: UserPageQuery, signal?: AbortSignal) => Promise<PaginatedResponse<UserResponse>>>(),
  createUser: vi.fn<(client: unknown, body: CreateUserRequest) => Promise<CreateUserResponse>>(),
  createPasswordSetupLink: vi.fn<(client: unknown, userId: string) => Promise<PasswordSetupLinkResponse>>(),
}));

// The real routes and page, with the API calls replaced: no network.
vi.mock('../../../../src/core/users/services/users-api', () => usersApi);

const PATH = '/admin/accounts';
const EXPIRES_AT = '2026-12-26T15:00:00.000Z';
const ANA = buildUserResponse();
const BETO = buildUserResponse({
  id: '665f1c2a9b1e8a00dddd0002',
  email: 'beto@example.test',
  displayName: 'Fake Beto',
});

function pageOf(items: UserResponse[]): PaginatedResponse<UserResponse> {
  return { items, total: items.length, page: 1, limit: 20 };
}

function signedInAsSuperAdmin() {
  return createFakeSession({ me: buildMe({ memberships: [], platformRoles: ['superAdmin'] }) }).controller;
}

/** A link response the test resolves by hand, to order the answers. */
function deferredLink() {
  let resolve: (value: PasswordSetupLinkResponse) => void = () => undefined;
  const promise = new Promise<PasswordSetupLinkResponse>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

async function confirmNewLink(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(screen.getByRole('button', { name: `Nuevo enlace para ${name}` }));
  const item = screen.getByText(name).closest('li');
  if (item === null) {
    throw new Error(`expected the item of ${name}`);
  }
  await user.click(within(item).getByRole('button', { name: 'Crear enlace' }));
}

describe('new password link races', () => {
  beforeEach(() => {
    usersApi.fetchUsersPage.mockResolvedValue(pageOf([ANA, BETO]));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    window.localStorage.clear();
    window.sessionStorage.clear();
    document.documentElement.lang = '';
    document.title = '';
  });

  it('does not open a link panel over the account form when a slow link answers after the form opened', async () => {
    const user = userEvent.setup();
    const slow = deferredLink();
    usersApi.createPasswordSetupLink.mockReturnValue(slow.promise);
    renderAppRoute(PATH, 'es', signedInAsSuperAdmin());
    await screen.findByRole('list', { name: 'Cuentas' });
    await confirmNewLink(user, 'Fake Ana');
    // The form cannot open while the link is on its way.
    expect(screen.getByRole('button', { name: 'Nueva cuenta' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Nueva cuenta' }));
    expect(screen.queryByLabelText('Correo')).not.toBeInTheDocument();

    await act(async () => {
      slow.resolve({ token: 'fake-slow-token', expiresAt: EXPIRES_AT });
      await slow.promise;
    });

    expect(await screen.findByRole('heading', { level: 2, name: 'Nuevo enlace para Fake Ana' })).toHaveFocus();
    expect(screen.queryByLabelText('Correo')).not.toBeInTheDocument();
  });

  it('disables the other accounts\' "New link" and their confirmation while a link is on its way', async () => {
    const user = userEvent.setup();
    const slow = deferredLink();
    usersApi.createPasswordSetupLink.mockReturnValue(slow.promise);
    renderAppRoute(PATH, 'es', signedInAsSuperAdmin());
    await screen.findByRole('list', { name: 'Cuentas' });
    await user.click(screen.getByRole('button', { name: 'Nuevo enlace para Fake Beto' }));

    await confirmNewLink(user, 'Fake Ana');

    const beto = screen.getByText('Fake Beto').closest('li');
    if (beto === null) {
      throw new Error('expected the item of Fake Beto');
    }
    expect(within(beto).getByRole('button', { name: 'Crear enlace' })).toBeDisabled();
    expect(within(beto).getByRole('button', { name: 'Cancelar' })).toBeEnabled();
    await user.click(within(beto).getByRole('button', { name: 'Cancelar' }));
    expect(screen.getByRole('button', { name: 'Nuevo enlace para Fake Beto' })).toBeDisabled();
    expect(usersApi.createPasswordSetupLink).toHaveBeenCalledTimes(1);

    await act(async () => {
      slow.resolve({ token: 'fake-slow-token', expiresAt: EXPIRES_AT });
      await slow.promise;
    });

    expect(await screen.findByRole('heading', { level: 2, name: 'Nuevo enlace para Fake Ana' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Nuevo enlace para Fake Beto' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Nuevo enlace para Fake Ana' })).toBeEnabled();
  });

  it('shows one panel whose account matches its link when an earlier, slower link answers last', async () => {
    const user = userEvent.setup();
    const slow = deferredLink();
    usersApi.createPasswordSetupLink.mockImplementation((_client, userId) =>
      userId === ANA.id ? slow.promise : Promise.resolve({ token: 'fake-fast-token', expiresAt: EXPIRES_AT }),
    );
    renderAppRoute(PATH, 'es', signedInAsSuperAdmin());
    await screen.findByRole('list', { name: 'Cuentas' });
    await confirmNewLink(user, 'Fake Ana');
    // Beto's link waits until Ana's answers, so the answers cannot cross.
    expect(screen.getByRole('button', { name: 'Nuevo enlace para Fake Beto' })).toBeDisabled();
    await act(async () => {
      slow.resolve({ token: 'fake-slow-token', expiresAt: EXPIRES_AT });
      await slow.promise;
    });
    await screen.findByRole('heading', { level: 2, name: 'Nuevo enlace para Fake Ana' });

    await confirmNewLink(user, 'Fake Beto');
    await screen.findByRole('heading', { level: 2, name: 'Nuevo enlace para Fake Beto' });

    const headings = screen.getAllByRole('heading', { level: 2 });
    expect(headings).toHaveLength(1);
    const token = headings[0]?.textContent === 'Nuevo enlace para Fake Ana' ? 'fake-slow-token' : 'fake-fast-token';
    expect(screen.getByLabelText('Enlace de contraseña')).toHaveValue(
      `${window.location.origin}/reset-password#token=${token}`,
    );
  });

  it('gives the focus back to the "New link" of the account after the list is searched while the panel is open', async () => {
    const user = userEvent.setup();
    usersApi.createPasswordSetupLink.mockResolvedValue({ token: 'fake-token', expiresAt: EXPIRES_AT });
    renderAppRoute(PATH, 'es', signedInAsSuperAdmin());
    await screen.findByRole('list', { name: 'Cuentas' });
    await confirmNewLink(user, 'Fake Ana');
    await screen.findByRole('heading', { level: 2, name: 'Nuevo enlace para Fake Ana' });
    usersApi.fetchUsersPage.mockResolvedValue(pageOf([ANA]));
    await user.type(screen.getByRole('searchbox'), 'ana');
    await user.click(screen.getByRole('button', { name: 'Buscar' }));
    await screen.findByText(/ana/u, { selector: '[role="status"] p' });

    await user.click(screen.getByRole('button', { name: 'Listo' }));

    expect(screen.getByRole('button', { name: 'Nuevo enlace para Fake Ana' })).toHaveFocus();
  });

  it('gives the focus to "New account" when the account of the link left the list', async () => {
    const user = userEvent.setup();
    usersApi.createPasswordSetupLink.mockResolvedValue({ token: 'fake-token', expiresAt: EXPIRES_AT });
    renderAppRoute(PATH, 'es', signedInAsSuperAdmin());
    await screen.findByRole('list', { name: 'Cuentas' });
    await confirmNewLink(user, 'Fake Ana');
    await screen.findByRole('heading', { level: 2, name: 'Nuevo enlace para Fake Ana' });
    usersApi.fetchUsersPage.mockResolvedValue(pageOf([BETO]));
    await user.type(screen.getByRole('searchbox'), 'beto');
    await user.click(screen.getByRole('button', { name: 'Buscar' }));
    await vi.waitFor(() => {
      expect(screen.queryByText('Fake Ana', { selector: 'li span' })).not.toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: 'Listo' }));

    expect(screen.getByRole('button', { name: 'Nueva cuenta' })).toHaveFocus();
  });

  it('does not warn when a link answers after the page is gone', async () => {
    const user = userEvent.setup();
    const slow = deferredLink();
    const errors = vi.spyOn(console, 'error');
    usersApi.createPasswordSetupLink.mockReturnValue(slow.promise);
    const { unmount } = renderAppRoute(PATH, 'es', signedInAsSuperAdmin());
    await screen.findByRole('list', { name: 'Cuentas' });
    await confirmNewLink(user, 'Fake Ana');
    unmount();

    await act(async () => {
      slow.resolve({ token: 'fake-late-token', expiresAt: EXPIRES_AT });
      await slow.promise;
    });

    expect(errors).not.toHaveBeenCalled();
    expect(document.body.innerHTML).not.toContain('fake-late-token');
  });

  it('enables the other actions again when the account of the link is gone', async () => {
    const user = userEvent.setup();
    usersApi.createPasswordSetupLink.mockRejectedValue(new ApiError({ status: 404, code: 'USER_NOT_FOUND' }));
    renderAppRoute(PATH, 'es', signedInAsSuperAdmin());
    await screen.findByRole('list', { name: 'Cuentas' });
    usersApi.fetchUsersPage.mockResolvedValue(pageOf([BETO]));

    await confirmNewLink(user, 'Fake Ana');

    await screen.findByText('Esa cuenta ya no existe, así que no se creó ningún enlace. La lista se cargó de nuevo.');
    expect(await screen.findByRole('button', { name: 'Nuevo enlace para Fake Beto' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Nueva cuenta' })).toBeEnabled();
  });

  it('enables the other actions again and focuses the confirmation when the link fails', async () => {
    const user = userEvent.setup();
    usersApi.createPasswordSetupLink.mockRejectedValue(new ApiError({ status: 0, code: 'NETWORK_ERROR' }));
    renderAppRoute(PATH, 'es', signedInAsSuperAdmin());
    await screen.findByRole('list', { name: 'Cuentas' });

    await confirmNewLink(user, 'Fake Ana');

    await screen.findByRole('alert');
    expect(screen.getByRole('button', { name: 'Nuevo enlace para Fake Beto' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Nueva cuenta' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Crear enlace' })).toBeEnabled();
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement).not.toHaveAttribute('disabled');
  });
});
