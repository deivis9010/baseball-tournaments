import type {
  CreateUserRequest,
  CreateUserResponse,
  PaginatedResponse,
  UserResponse,
} from '@baseball-tournaments/contracts/core';
import { act, fireEvent, screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { formatInstant } from '../../../../src/core/dates/instant';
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
}));

// The real routes and page, with the API calls replaced: no network.
vi.mock('../../../../src/core/users/services/users-api', () => usersApi);

const PATH = '/admin/accounts';
/** A token with characters that must be encoded in the link. */
const TOKEN = 'fake+token/Setup=1';
const ENCODED_TOKEN = encodeURIComponent(TOKEN);
const EXPIRES_AT = '2026-12-26T15:00:00.000Z';
const ANA = buildUserResponse();
const PERSONA = buildUserResponse({
  id: '665f1c2a9b1e8a00dddd0009',
  email: 'persona1@example.test',
  displayName: undefined,
});
const CREATED: CreateUserResponse = { user: PERSONA, setupLink: { token: TOKEN, expiresAt: EXPIRES_AT } };
const LINK_TITLE = 'Enlace de invitación para persona1@example.test';

function pageOf(items: UserResponse[]): PaginatedResponse<UserResponse> {
  return { items, total: items.length, page: 1, limit: 20 };
}

function signedInAsSuperAdmin() {
  return createFakeSession({ me: buildMe({ memberships: [], platformRoles: ['superAdmin'] }) }).controller;
}

/** Every key and value of a storage, as one text. */
function storedText(storage: Storage): string {
  return Array.from({ length: storage.length }, (_, index) => {
    const key = storage.key(index) ?? '';
    return `${key}=${storage.getItem(key) ?? ''}`;
  }).join('\n');
}

/** Opens the page and the form, types the email and sends it. */
async function createAccount(user: ReturnType<typeof userEvent.setup>, email = 'persona1@example.test') {
  await screen.findByRole('list', { name: 'Cuentas' });
  await user.click(screen.getByRole('button', { name: 'Nueva cuenta' }));
  await user.type(screen.getByLabelText('Correo'), email);
  await user.click(screen.getByRole('button', { name: 'Crear cuenta' }));
}

describe('create account', () => {
  beforeEach(() => {
    usersApi.fetchUsersPage.mockImplementation((_client, query) =>
      Promise.resolve(pageOf(query.email === PERSONA.email ? [PERSONA] : [ANA])),
    );
    usersApi.createUser.mockResolvedValue(CREATED);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    window.localStorage.clear();
    window.sessionStorage.clear();
    document.documentElement.lang = '';
    document.title = '';
  });

  it('creates the account and shows its invitation link once, with the token in the fragment', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAsSuperAdmin());

    await createAccount(user, '  persona1@example.test ');

    const heading = await screen.findByRole('heading', { level: 2, name: LINK_TITLE });
    expect(heading).toHaveFocus();
    expect(heading).toHaveAccessibleDescription(
      'Quien tenga este enlace puede poner la contraseña de la cuenta. Envíalo solo a esa persona, por un canal privado.',
    );
    const link = screen.getByLabelText('Enlace de invitación');
    expect(link).toHaveValue(`${window.location.origin}/reset-password#token=${ENCODED_TOKEN}`);
    expect(link).toHaveAttribute('readonly');
    expect(link).toHaveAccessibleDescription(`Funciona una sola vez, hasta el ${formatInstant(EXPIRES_AT, 'es')}.`);
    expect(usersApi.createUser).toHaveBeenCalledWith(expect.anything(), { email: 'persona1@example.test' });
    expect(screen.queryByRole('button', { name: 'Nueva cuenta' })).not.toBeInTheDocument();
  });

  it('shows the new account in the list by searching its email', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAsSuperAdmin());

    await createAccount(user);

    const list = await screen.findByRole('list', { name: 'Cuentas' });
    expect(await within(list).findByText('persona1@example.test')).toBeInTheDocument();
    expect(screen.getByLabelText('Buscar por correo')).toHaveValue('persona1@example.test');
    expect(usersApi.fetchUsersPage).toHaveBeenLastCalledWith(
      expect.anything(),
      { page: 1, limit: 20, email: 'persona1@example.test' },
      expect.anything(),
    );
  });

  it('reloads the list when it already shows the search of the new email', async () => {
    const user = userEvent.setup();
    let created = false;
    usersApi.fetchUsersPage.mockImplementation((_client, query) =>
      Promise.resolve(pageOf(created && query.email === PERSONA.email ? [PERSONA] : [])),
    );
    usersApi.createUser.mockImplementation(() => {
      created = true;
      return Promise.resolve(CREATED);
    });
    renderAppRoute(PATH, 'es', signedInAsSuperAdmin());
    await screen.findByText('Aún no hay cuentas en la plataforma.');
    await user.type(screen.getByLabelText('Buscar por correo'), PERSONA.email);
    await user.click(screen.getByRole('button', { name: 'Buscar' }));
    await vi.waitFor(() => {
      expect(usersApi.fetchUsersPage).toHaveBeenLastCalledWith(
        expect.anything(),
        { page: 1, limit: 20, email: PERSONA.email },
        expect.anything(),
      );
    });

    await user.click(screen.getByRole('button', { name: 'Nueva cuenta' }));
    await user.type(screen.getByLabelText('Correo'), PERSONA.email);
    await user.click(screen.getByRole('button', { name: 'Crear cuenta' }));

    const list = await screen.findByRole('list', { name: 'Cuentas' });
    expect(within(list).getByText(PERSONA.email)).toBeInTheDocument();
  });

  it('copies the link and announces it', async () => {
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    renderAppRoute(PATH, 'es', signedInAsSuperAdmin());
    await createAccount(user);
    await screen.findByRole('heading', { level: 2, name: LINK_TITLE });

    await user.click(screen.getByRole('button', { name: 'Copiar enlace' }));

    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/reset-password#token=${ENCODED_TOKEN}`);
    expect(await screen.findByText('Enlace copiado.')).toBeInTheDocument();
    expect(screen.getByText('Enlace copiado.').closest('[role="status"]')).not.toBeNull();
  });

  it('selects the link to copy it by hand when the clipboard fails', async () => {
    const user = userEvent.setup();
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'));
    renderAppRoute(PATH, 'es', signedInAsSuperAdmin());
    await createAccount(user);
    await screen.findByRole('heading', { level: 2, name: LINK_TITLE });

    await user.click(screen.getByRole('button', { name: 'Copiar enlace' }));

    const message = await screen.findByText('No se pudo copiar el enlace. Está seleccionado: cópialo a mano.');
    expect(message.closest('[role="status"]')).not.toBeNull();
    const link = screen.getByLabelText<HTMLInputElement>('Enlace de invitación');
    expect(link).toHaveFocus();
    expect(link.selectionStart).toBe(0);
    expect(link.selectionEnd).toBe(link.value.length);
    expect(screen.queryByText('Enlace copiado.')).not.toBeInTheDocument();
  });

  it('drops the link on "Done" and gives the focus back to "New account"', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAsSuperAdmin());
    await createAccount(user);
    await screen.findByRole('heading', { level: 2, name: LINK_TITLE });

    await user.click(screen.getByRole('button', { name: 'Listo' }));

    expect(screen.queryByRole('heading', { level: 2, name: LINK_TITLE })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Enlace de invitación')).not.toBeInTheDocument();
    expect(document.body.innerHTML).not.toContain(ENCODED_TOKEN);
    expect(screen.getByRole('button', { name: 'Nueva cuenta' })).toHaveFocus();
  });

  it('does not show the link again after leaving the page and coming back', async () => {
    const user = userEvent.setup();
    const { router } = renderAppRoute(PATH, 'es', signedInAsSuperAdmin());
    await createAccount(user);
    await screen.findByRole('heading', { level: 2, name: LINK_TITLE });

    await act(() => router.navigate('/'));
    await act(() => router.navigate(PATH));

    expect(await screen.findByRole('button', { name: 'Nueva cuenta' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Enlace de invitación')).not.toBeInTheDocument();
    expect(document.body.innerHTML).not.toContain(ENCODED_TOKEN);
  });

  it('keeps the token out of the console, the address, the history and the storage', async () => {
    const user = userEvent.setup();
    const methods = ['log', 'info', 'warn', 'error', 'debug', 'trace'] as const;
    const spies = methods.map((method) => vi.spyOn(console, method));
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'));
    const { router } = renderAppRoute(PATH, 'es', signedInAsSuperAdmin());
    await createAccount(user);
    await screen.findByRole('heading', { level: 2, name: LINK_TITLE });

    await user.click(screen.getByRole('button', { name: 'Copiar enlace' }));
    await screen.findByText('No se pudo copiar el enlace. Está seleccionado: cópialo a mano.');

    const logged = spies.flatMap((spy) => spy.mock.calls).map((args) => JSON.stringify(args));
    for (const text of logged) {
      expect(text).not.toContain(TOKEN);
      expect(text).not.toContain(ENCODED_TOKEN);
    }
    // Both forms: the raw token as the API sends it and the encoded one of the link.
    for (const form of [TOKEN, ENCODED_TOKEN]) {
      expect(JSON.stringify(window.history.state)).not.toContain(form);
      expect(window.location.href).not.toContain(form);
      expect(JSON.stringify(router.state.location)).not.toContain(form);
      expect(storedText(window.localStorage)).not.toContain(form);
      expect(storedText(window.sessionStorage)).not.toContain(form);
    }
  });

  it('shows a taken email above the form and keeps what was typed', async () => {
    const user = userEvent.setup();
    usersApi.createUser.mockRejectedValue(new ApiError({ status: 409, code: 'USER_EMAIL_TAKEN' }));
    renderAppRoute(PATH, 'es', signedInAsSuperAdmin());

    await createAccount(user);

    expect(await screen.findByRole('alert')).toHaveTextContent('Ya existe un usuario con ese correo. Usa otro.');
    expect(screen.getByLabelText('Correo')).toHaveValue('persona1@example.test');
    expect(screen.queryByLabelText('Enlace de invitación')).not.toBeInTheDocument();
  });

  it('shows the field problems the API reports next to the field and focuses it', async () => {
    const user = userEvent.setup();
    usersApi.createUser.mockRejectedValue(
      new ApiError({
        status: 400,
        code: 'VALIDATION_FAILED',
        details: { fields: [{ field: 'email', constraints: ['isEmail'] }] },
      }),
    );
    renderAppRoute(PATH, 'es', signedInAsSuperAdmin());

    await createAccount(user);

    const email = screen.getByLabelText('Correo');
    await vi.waitFor(() => {
      expect(email).toHaveFocus();
    });
    expect(email).toHaveAttribute('aria-invalid', 'true');
    expect(email).toHaveAccessibleDescription(/Escribe un correo válido/);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('checks the email before sending', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAsSuperAdmin());
    await screen.findByRole('list', { name: 'Cuentas' });
    await user.click(screen.getByRole('button', { name: 'Nueva cuenta' }));

    await user.click(screen.getByRole('button', { name: 'Crear cuenta' }));

    expect(screen.getByLabelText('Correo')).toHaveFocus();
    expect(screen.getByLabelText('Correo')).toHaveAccessibleDescription(/Escribe el correo\./);
    expect(usersApi.createUser).not.toHaveBeenCalled();
  });

  it('sends once on a fast double submit', async () => {
    const user = userEvent.setup();
    usersApi.createUser.mockReturnValue(new Promise<CreateUserResponse>(() => undefined));
    renderAppRoute(PATH, 'es', signedInAsSuperAdmin());
    await screen.findByRole('list', { name: 'Cuentas' });
    await user.click(screen.getByRole('button', { name: 'Nueva cuenta' }));
    await user.type(screen.getByLabelText('Correo'), 'persona1@example.test');
    const form = screen.getByRole('button', { name: 'Crear cuenta' }).closest('form');
    if (form === null) {
      throw new Error('expected the form');
    }

    fireEvent.submit(form);
    fireEvent.submit(form);

    expect(usersApi.createUser).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole('button', { name: 'Creando…' })).toBeDisabled();
  });

  it('closes the form on cancel and gives the focus back to "New account"', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAsSuperAdmin());
    await screen.findByRole('list', { name: 'Cuentas' });
    await user.click(screen.getByRole('button', { name: 'Nueva cuenta' }));
    expect(screen.getByRole('heading', { level: 2, name: 'Nueva cuenta' })).toHaveFocus();

    await user.click(screen.getByRole('button', { name: 'Cancelar' }));

    expect(screen.queryByLabelText('Correo')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Nueva cuenta' })).toHaveFocus();
  });

  it('shows the invitation link in english', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'en', signedInAsSuperAdmin());
    await screen.findByRole('list', { name: 'Accounts' });
    await user.click(screen.getByRole('button', { name: 'New account' }));
    await user.type(screen.getByLabelText('Email'), 'persona1@example.test');

    await user.click(screen.getByRole('button', { name: 'Create account' }));

    expect(
      await screen.findByRole('heading', { level: 2, name: 'Invitation link for persona1@example.test' }),
    ).toHaveFocus();
    expect(screen.getByLabelText('Invitation link')).toHaveValue(
      `${window.location.origin}/reset-password#token=${ENCODED_TOKEN}`,
    );
    expect(screen.getByRole('button', { name: 'Copy link' })).toBeInTheDocument();
  });

  it('selects the link to copy it by hand when the browser has no clipboard', async () => {
    const user = userEvent.setup();
    const original = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
    try {
      renderAppRoute(PATH, 'es', signedInAsSuperAdmin());
      await createAccount(user);
      await screen.findByRole('heading', { level: 2, name: LINK_TITLE });

      await user.click(screen.getByRole('button', { name: 'Copiar enlace' }));

      const message = await screen.findByText('No se pudo copiar el enlace. Está seleccionado: cópialo a mano.');
      expect(message.closest('[role="status"]')).not.toBeNull();
      const link = screen.getByLabelText<HTMLInputElement>('Enlace de invitación');
      expect(link).toHaveFocus();
      expect(link.selectionStart).toBe(0);
      expect(link.selectionEnd).toBe(link.value.length);
    } finally {
      if (original === undefined) {
        Reflect.deleteProperty(navigator, 'clipboard');
      } else {
        Object.defineProperty(navigator, 'clipboard', original);
      }
    }
  });

  it('shows only the link of the last account after two creations in a row', async () => {
    const user = userEvent.setup();
    const second = buildUserResponse({
      id: '665f1c2a9b1e8a00dddd0010',
      email: 'persona2@example.test',
      displayName: undefined,
    });
    usersApi.createUser
      .mockResolvedValueOnce(CREATED)
      .mockResolvedValueOnce({ user: second, setupLink: { token: 'fake-second-token', expiresAt: EXPIRES_AT } });
    renderAppRoute(PATH, 'es', signedInAsSuperAdmin());
    await createAccount(user);
    await screen.findByRole('heading', { level: 2, name: LINK_TITLE });
    await user.click(screen.getByRole('button', { name: 'Listo' }));

    await user.click(screen.getByRole('button', { name: 'Nueva cuenta' }));
    expect(screen.getByLabelText('Correo')).toHaveValue('');
    await user.type(screen.getByLabelText('Correo'), 'persona2@example.test');
    await user.click(screen.getByRole('button', { name: 'Crear cuenta' }));

    expect(
      await screen.findByRole('heading', { level: 2, name: 'Enlace de invitación para persona2@example.test' }),
    ).toHaveFocus();
    expect(screen.getByLabelText('Enlace de invitación')).toHaveValue(
      `${window.location.origin}/reset-password#token=fake-second-token`,
    );
    expect(screen.queryByRole('heading', { level: 2, name: LINK_TITLE })).not.toBeInTheDocument();
    expect(document.body.innerHTML).not.toContain(ENCODED_TOKEN);
    expect(screen.queryByText('Enlace copiado.')).not.toBeInTheDocument();
  });

  it('keeps the token out of every attribute but the value of the link box', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAsSuperAdmin());

    await createAccount(user);
    await screen.findByRole('heading', { level: 2, name: LINK_TITLE });

    const box = screen.getByLabelText('Enlace de invitación');
    const leaks = Array.from(document.querySelectorAll('*')).flatMap((element) =>
      Array.from(element.attributes)
        .filter((attribute) => !(element === box && attribute.name === 'value'))
        .filter((attribute) => attribute.value.includes(TOKEN) || attribute.value.includes(ENCODED_TOKEN))
        .map((attribute) => `${element.tagName}[${attribute.name}]`),
    );
    expect(leaks).toEqual([]);
  });

  it('searches the new email from another page and "Show all" brings back the full first page', async () => {
    const user = userEvent.setup();
    usersApi.fetchUsersPage.mockImplementation((_client, query) =>
      Promise.resolve(
        query.email === PERSONA.email ? pageOf([PERSONA]) : { items: [ANA], total: 30, page: query.page, limit: 20 },
      ),
    );
    renderAppRoute(PATH, 'es', signedInAsSuperAdmin());
    const pagination = await screen.findByRole('navigation', { name: 'Páginas de cuentas' });
    await user.click(within(pagination).getByRole('button', { name: 'Siguiente' }));
    expect(await within(pagination).findByText('Página 2 de 2')).toBeInTheDocument();

    await createAccount(user);
    await screen.findByRole('heading', { level: 2, name: LINK_TITLE });
    await vi.waitFor(() => {
      expect(screen.queryByRole('navigation', { name: 'Páginas de cuentas' })).not.toBeInTheDocument();
    });
    expect(usersApi.fetchUsersPage).toHaveBeenLastCalledWith(
      expect.anything(),
      { page: 1, limit: 20, email: PERSONA.email },
      expect.anything(),
    );
    await user.click(screen.getByRole('button', { name: 'Ver todas' }));

    expect(screen.getByLabelText('Buscar por correo')).toHaveValue('');
    expect(screen.getByLabelText('Buscar por correo')).toHaveFocus();
    const restored = await screen.findByRole('navigation', { name: 'Páginas de cuentas' });
    expect(within(restored).getByText('Página 1 de 2')).toBeInTheDocument();
    expect(usersApi.fetchUsersPage).toHaveBeenLastCalledWith(
      expect.anything(),
      { page: 1, limit: 20, email: '' },
      expect.anything(),
    );
    expect(screen.getByRole('heading', { level: 2, name: LINK_TITLE })).toBeInTheDocument();
  });
});
