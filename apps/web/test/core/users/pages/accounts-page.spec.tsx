import type { PaginatedResponse, UserResponse } from '@baseball-tournaments/contracts/core';
import { screen, within } from '@testing-library/react';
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
}));

// The real routes and page, with the API call replaced: no network.
vi.mock('../../../../src/core/users/services/users-api', () => usersApi);

const PATH = '/admin/accounts';
const ANA = buildUserResponse();
const ADMIN = buildUserResponse({
  id: '665f1c2a9b1e8a00dddd0002',
  email: 'admin@example.test',
  displayName: undefined,
  platformRoles: ['superAdmin'],
});
const GONE = buildUserResponse({
  id: '665f1c2a9b1e8a00dddd0003',
  email: 'gone@example.test',
  displayName: undefined,
  status: 'inactive',
});

function pageOf(items: UserResponse[], total = items.length, page = 1): PaginatedResponse<UserResponse> {
  return { items, total, page, limit: 20 };
}

function signedInAsSuperAdmin() {
  return createFakeSession({ me: buildMe({ memberships: [], platformRoles: ['superAdmin'] }) }).controller;
}

function listItems() {
  const list = screen.getByRole('list', { name: 'Cuentas' });
  return within(list)
    .getAllByRole('listitem')
    .map((item) => item.textContent);
}

describe('accounts page', () => {
  beforeEach(() => {
    usersApi.fetchUsersPage.mockResolvedValue(pageOf([ADMIN, ANA, GONE]));
  });

  afterEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    document.documentElement.lang = '';
    document.title = '';
  });

  it('lists the accounts with their name or email, status and super admin mark in text', async () => {
    renderAppRoute(PATH, 'es', signedInAsSuperAdmin());

    expect(await screen.findByRole('heading', { level: 1, name: 'Cuentas' })).toBeInTheDocument();
    const [admin, ana, gone] = listItems();
    expect(admin).toContain('admin@example.test');
    expect(admin).toContain('Activa');
    expect(admin).toContain('Superadministrador');
    expect(ana).toContain('Fake Ana');
    expect(ana).toContain('ana@example.test');
    expect(ana).not.toContain('Superadministrador');
    expect(gone).toContain('Desactivada');
    expect(usersApi.fetchUsersPage).toHaveBeenCalledWith(
      expect.anything(),
      { page: 1, limit: 20, email: '' },
      expect.anything(),
    );
    expect(document.title).toBe('Cuentas — Pokbol');
  });

  it('searches as the person types from three characters, and shows every account again on clear', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAsSuperAdmin());
    await screen.findByRole('list', { name: 'Cuentas' });
    usersApi.fetchUsersPage.mockResolvedValue(pageOf([ANA]));

    // Two letters (after trimming) are not a search: only the first page was read.
    await user.type(screen.getByLabelText('Buscar por correo'), '  an');
    expect(usersApi.fetchUsersPage).toHaveBeenCalledTimes(1);

    // The third letter starts it, once the person pauses; the spaces around are not part of it.
    await user.type(screen.getByLabelText('Buscar por correo'), 'a ');

    expect(await screen.findByText('Cuentas cuyo correo empieza con «ana»: 1')).toBeInTheDocument();
    expect(usersApi.fetchUsersPage).toHaveBeenCalledTimes(2);
    expect(usersApi.fetchUsersPage).toHaveBeenLastCalledWith(
      expect.anything(),
      { page: 1, limit: 20, email: 'ana' },
      expect.anything(),
    );

    await user.click(screen.getByRole('button', { name: 'Ver todas' }));

    expect(screen.getByLabelText('Buscar por correo')).toHaveFocus();
    expect(screen.getByLabelText('Buscar por correo')).toHaveValue('');
    expect(usersApi.fetchUsersPage).toHaveBeenLastCalledWith(
      expect.anything(),
      { page: 1, limit: 20, email: '' },
      expect.anything(),
    );
  });

  it('says no account matches a search without results', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAsSuperAdmin());
    await screen.findByRole('list', { name: 'Cuentas' });
    usersApi.fetchUsersPage.mockResolvedValue(pageOf([]));

    await user.type(screen.getByLabelText('Buscar por correo'), 'zzz');

    expect(await screen.findByText('Ninguna cuenta tiene un correo que empiece con «zzz».')).toBeInTheDocument();
    expect(screen.queryByText('Aún no hay cuentas en la plataforma.')).not.toBeInTheDocument();
  });

  it('says there are no accounts yet when the list is empty without a search', async () => {
    usersApi.fetchUsersPage.mockResolvedValue(pageOf([]));
    renderAppRoute(PATH, 'es', signedInAsSuperAdmin());

    expect(await screen.findByText('Aún no hay cuentas en la plataforma.')).toBeInTheDocument();
  });

  it('shows the translated error and loads the list again on retry', async () => {
    const user = userEvent.setup();
    usersApi.fetchUsersPage.mockRejectedValueOnce(new ApiError({ status: 0, code: 'NETWORK_ERROR' }));
    renderAppRoute(PATH, 'es', signedInAsSuperAdmin());

    expect(await screen.findByRole('alert')).toHaveTextContent('No hay conexión con el servidor.');
    await user.click(screen.getByRole('button', { name: 'Intentar de nuevo' }));

    expect(await screen.findByRole('list', { name: 'Cuentas' })).toBeInTheDocument();
  });

  it('pages through the accounts', async () => {
    const user = userEvent.setup();
    usersApi.fetchUsersPage.mockResolvedValue(pageOf([ANA], 25));
    renderAppRoute(PATH, 'es', signedInAsSuperAdmin());

    const pagination = await screen.findByRole('navigation', { name: 'Páginas de cuentas' });
    await user.click(within(pagination).getByRole('button', { name: 'Siguiente' }));

    expect(await within(pagination).findByText('Página 2 de 2')).toBeInTheDocument();
    expect(usersApi.fetchUsersPage).toHaveBeenLastCalledWith(
      expect.anything(),
      { page: 2, limit: 20, email: '' },
      expect.anything(),
    );
  });

  it('shows the accounts in english', async () => {
    renderAppRoute(PATH, 'en', signedInAsSuperAdmin());

    expect(await screen.findByRole('heading', { level: 1, name: 'Accounts' })).toBeInTheDocument();
    expect(screen.getByLabelText('Search by email')).toBeInTheDocument();
    expect(screen.getByText('Deactivated')).toBeInTheDocument();
  });
});
