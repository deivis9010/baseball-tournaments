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
  createPasswordSetupLink: vi.fn<(client: unknown, userId: string) => Promise<PasswordSetupLinkResponse>>(),
}));

// The real routes and page, with the API calls replaced: no network.
vi.mock('../../../../src/core/users/services/users-api', () => usersApi);

const PATH = '/admin/accounts';
/** A token with characters that must be encoded in the link. */
const TOKEN = 'fake+reset/Token=1';
const ENCODED_TOKEN = encodeURIComponent(TOKEN);
const SECOND_TOKEN = 'fake-second-reset-token';
const EXPIRES_AT = '2026-12-26T15:00:00.000Z';
const ANA = buildUserResponse();
const GONE = buildUserResponse({
  id: '665f1c2a9b1e8a00dddd0003',
  email: 'gone@example.test',
  displayName: undefined,
  status: 'inactive',
});
const PERSONA = buildUserResponse({
  id: '665f1c2a9b1e8a00dddd0009',
  email: 'persona1@example.test',
  displayName: undefined,
});
const NEW_LINK_TITLE = 'Nuevo enlace para Fake Ana';
const QUESTION =
  '¿Crear un nuevo enlace de contraseña para Fake Ana? Los enlaces creados antes para esta cuenta dejarán de funcionar.';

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

function itemOf(text: string): HTMLElement {
  const list = screen.getByRole('list', { name: 'Cuentas' });
  const item = within(list)
    .getAllByRole('listitem')
    .find((element) => element.textContent.includes(text));
  if (item === undefined) {
    throw new Error(`expected an item with ${text}`);
  }
  return item;
}

/** Opens the confirmation of "New link" for Ana and confirms it. */
async function issueNewLink(user: ReturnType<typeof userEvent.setup>) {
  await screen.findByRole('list', { name: 'Cuentas' });
  await user.click(screen.getByRole('button', { name: 'Nuevo enlace para Fake Ana' }));
  await user.click(screen.getByRole('button', { name: 'Crear enlace' }));
}

describe('new password link', () => {
  beforeEach(() => {
    usersApi.fetchUsersPage.mockImplementation((_client, query) =>
      Promise.resolve(pageOf(query.email === PERSONA.email ? [PERSONA] : [ANA, GONE])),
    );
    usersApi.createPasswordSetupLink.mockResolvedValue({ token: TOKEN, expiresAt: EXPIRES_AT });
    usersApi.createUser.mockResolvedValue({
      user: PERSONA,
      setupLink: { token: 'fake-invitation-token', expiresAt: EXPIRES_AT },
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    window.localStorage.clear();
    window.sessionStorage.clear();
    document.documentElement.lang = '';
    document.title = '';
  });

  it('asks for confirmation before creating the link, saying the earlier links stop working', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAsSuperAdmin());
    await screen.findByRole('list', { name: 'Cuentas' });

    await user.click(screen.getByRole('button', { name: 'Nuevo enlace para Fake Ana' }));

    const question = screen.getByText(QUESTION);
    expect(question.parentElement).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Crear enlace' })).toBeInTheDocument();
    expect(usersApi.createPasswordSetupLink).not.toHaveBeenCalled();
  });

  it('closes the confirmation on cancel and gives the focus back to "New link"', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAsSuperAdmin());
    await screen.findByRole('list', { name: 'Cuentas' });
    await user.click(screen.getByRole('button', { name: 'Nuevo enlace para Fake Ana' }));

    await user.click(within(itemOf('Fake Ana')).getByRole('button', { name: 'Cancelar' }));

    expect(screen.queryByText(QUESTION)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Nuevo enlace para Fake Ana' })).toHaveFocus();
    expect(usersApi.createPasswordSetupLink).not.toHaveBeenCalled();
  });

  it('creates the link for the account and shows it once, saying which account it is for', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAsSuperAdmin());

    await issueNewLink(user);

    const heading = await screen.findByRole('heading', { level: 2, name: NEW_LINK_TITLE });
    expect(heading).toHaveFocus();
    expect(heading).toHaveAccessibleDescription(
      'Quien tenga este enlace puede poner la contraseña de la cuenta. Envíalo solo a esa persona, por un canal privado.',
    );
    expect(usersApi.createPasswordSetupLink).toHaveBeenCalledWith(expect.anything(), ANA.id);
    const link = screen.getByLabelText('Enlace de contraseña');
    expect(link).toHaveValue(`${window.location.origin}/reset-password#token=${ENCODED_TOKEN}`);
    expect(link).toHaveAttribute('readonly');
    expect(link).toHaveAccessibleDescription(`Funciona una sola vez, hasta el ${formatInstant(EXPIRES_AT, 'es')}.`);
    expect(screen.queryByText(QUESTION)).not.toBeInTheDocument();
  });

  it('drops the link on "Done" and gives the focus back to the "New link" of the account', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAsSuperAdmin());
    await issueNewLink(user);
    await screen.findByRole('heading', { level: 2, name: NEW_LINK_TITLE });

    await user.click(screen.getByRole('button', { name: 'Listo' }));

    expect(screen.queryByRole('heading', { level: 2, name: NEW_LINK_TITLE })).not.toBeInTheDocument();
    expect(document.body.innerHTML).not.toContain(ENCODED_TOKEN);
    expect(screen.getByRole('button', { name: 'Nuevo enlace para Fake Ana' })).toHaveFocus();
  });

  it('does not offer a new link to a deactivated account', async () => {
    renderAppRoute(PATH, 'es', signedInAsSuperAdmin());
    await screen.findByRole('list', { name: 'Cuentas' });

    expect(within(itemOf('gone@example.test')).queryByRole('button', { name: /Nuevo enlace/ })).not.toBeInTheDocument();
    expect(within(itemOf('Fake Ana')).getByRole('button', { name: 'Nuevo enlace para Fake Ana' })).toBeVisible();
  });

  it('announces an account that no longer exists and reads the list again', async () => {
    const user = userEvent.setup();
    usersApi.createPasswordSetupLink.mockRejectedValue(new ApiError({ status: 404, code: 'USER_NOT_FOUND' }));
    renderAppRoute(PATH, 'es', signedInAsSuperAdmin());
    await screen.findByRole('list', { name: 'Cuentas' });
    usersApi.fetchUsersPage.mockResolvedValue(pageOf([GONE]));

    await issueNewLink(user);

    const message = await screen.findByText(
      'Esa cuenta ya no existe, así que no se creó ningún enlace. La lista se cargó de nuevo.',
    );
    const status = message.closest('[role="status"]');
    expect(status).toHaveFocus();
    await vi.waitFor(() => {
      expect(screen.queryByText('Fake Ana')).not.toBeInTheDocument();
    });
    expect(usersApi.fetchUsersPage).toHaveBeenCalledTimes(2);
    expect(screen.queryByLabelText('Enlace de contraseña')).not.toBeInTheDocument();
  });

  it('shows any other error in the confirmation and keeps it open', async () => {
    const user = userEvent.setup();
    usersApi.createPasswordSetupLink.mockRejectedValue(new ApiError({ status: 0, code: 'NETWORK_ERROR' }));
    renderAppRoute(PATH, 'es', signedInAsSuperAdmin());

    await issueNewLink(user);

    expect(await screen.findByRole('alert')).toHaveTextContent('No hay conexión con el servidor.');
    expect(screen.getByText(QUESTION)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Crear enlace' })).toBeEnabled();
  });

  it('sends once on a fast double click and disables the button meanwhile', async () => {
    const user = userEvent.setup();
    usersApi.createPasswordSetupLink.mockReturnValue(new Promise<PasswordSetupLinkResponse>(() => undefined));
    renderAppRoute(PATH, 'es', signedInAsSuperAdmin());
    await screen.findByRole('list', { name: 'Cuentas' });
    await user.click(screen.getByRole('button', { name: 'Nuevo enlace para Fake Ana' }));
    const confirm = screen.getByRole('button', { name: 'Crear enlace' });

    act(() => {
      confirm.click();
      confirm.click();
    });

    expect(usersApi.createPasswordSetupLink).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole('button', { name: 'Creando…' })).toBeDisabled();
  });

  it('shows only the latest link after two new links in a row', async () => {
    const user = userEvent.setup();
    usersApi.createPasswordSetupLink
      .mockResolvedValueOnce({ token: TOKEN, expiresAt: EXPIRES_AT })
      .mockResolvedValueOnce({ token: SECOND_TOKEN, expiresAt: EXPIRES_AT });
    vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    renderAppRoute(PATH, 'es', signedInAsSuperAdmin());
    await issueNewLink(user);
    await screen.findByRole('heading', { level: 2, name: NEW_LINK_TITLE });
    await user.click(screen.getByRole('button', { name: 'Copiar enlace' }));
    await screen.findByText('Enlace copiado.');

    await issueNewLink(user);

    await vi.waitFor(() => {
      expect(screen.getByLabelText('Enlace de contraseña')).toHaveValue(
        `${window.location.origin}/reset-password#token=${SECOND_TOKEN}`,
      );
    });
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 2, name: NEW_LINK_TITLE })).toHaveFocus();
    expect(document.body.innerHTML).not.toContain(ENCODED_TOKEN);
    expect(screen.queryByText('Enlace copiado.')).not.toBeInTheDocument();
    expect(usersApi.createPasswordSetupLink).toHaveBeenCalledTimes(2);
  });

  it('replaces the new link with the invitation of an account created afterwards', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAsSuperAdmin());
    await issueNewLink(user);
    await screen.findByRole('heading', { level: 2, name: NEW_LINK_TITLE });
    await user.click(screen.getByRole('button', { name: 'Listo' }));

    await user.click(screen.getByRole('button', { name: 'Nueva cuenta' }));
    await user.type(screen.getByLabelText('Correo'), PERSONA.email);
    await user.click(screen.getByRole('button', { name: 'Crear cuenta' }));

    expect(
      await screen.findByRole('heading', { level: 2, name: 'Enlace de invitación para persona1@example.test' }),
    ).toHaveFocus();
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(1);
    expect(screen.queryByLabelText('Enlace de contraseña')).not.toBeInTheDocument();
    expect(document.body.innerHTML).not.toContain(ENCODED_TOKEN);
  });

  it('replaces an invitation still shown with the new link of another account', async () => {
    const user = userEvent.setup();
    usersApi.fetchUsersPage.mockResolvedValue(pageOf([ANA, PERSONA]));
    renderAppRoute(PATH, 'es', signedInAsSuperAdmin());
    await screen.findByRole('list', { name: 'Cuentas' });
    await user.click(screen.getByRole('button', { name: 'Nueva cuenta' }));
    await user.type(screen.getByLabelText('Correo'), PERSONA.email);
    await user.click(screen.getByRole('button', { name: 'Crear cuenta' }));
    await screen.findByRole('heading', { level: 2, name: 'Enlace de invitación para persona1@example.test' });

    await issueNewLink(user);

    expect(await screen.findByRole('heading', { level: 2, name: NEW_LINK_TITLE })).toHaveFocus();
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(1);
    expect(document.body.innerHTML).not.toContain('fake-invitation-token');
  });

  it('does not offer a new link while the account form is open', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAsSuperAdmin());
    await screen.findByRole('list', { name: 'Cuentas' });

    await user.click(screen.getByRole('button', { name: 'Nueva cuenta' }));

    expect(screen.queryByRole('button', { name: 'Nuevo enlace para Fake Ana' })).not.toBeInTheDocument();
  });

  it('keeps the token out of the console, the address, the history and the storage', async () => {
    const user = userEvent.setup();
    const methods = ['log', 'info', 'warn', 'error', 'debug', 'trace'] as const;
    const spies = methods.map((method) => vi.spyOn(console, method));
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'));
    const { router } = renderAppRoute(PATH, 'es', signedInAsSuperAdmin());
    await issueNewLink(user);
    await screen.findByRole('heading', { level: 2, name: NEW_LINK_TITLE });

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

  it('keeps the token out of every attribute but the value of the link box', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAsSuperAdmin());

    await issueNewLink(user);
    await screen.findByRole('heading', { level: 2, name: NEW_LINK_TITLE });

    const box = screen.getByLabelText('Enlace de contraseña');
    const leaks = Array.from(document.querySelectorAll('*')).flatMap((element) =>
      Array.from(element.attributes)
        .filter((attribute) => !(element === box && attribute.name === 'value'))
        .filter((attribute) => attribute.value.includes(TOKEN) || attribute.value.includes(ENCODED_TOKEN))
        .map((attribute) => `${element.tagName}[${attribute.name}]`),
    );
    expect(leaks).toEqual([]);
  });

  it('shows the new link in english', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'en', signedInAsSuperAdmin());
    await screen.findByRole('list', { name: 'Accounts' });

    await user.click(screen.getByRole('button', { name: 'New link for Fake Ana' }));
    expect(
      screen.getByText(
        'Create a new password link for Fake Ana? The links created before for this account will stop working.',
      ),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Create link' }));

    expect(await screen.findByRole('heading', { level: 2, name: 'New link for Fake Ana' })).toHaveFocus();
    expect(screen.getByLabelText('Password link')).toHaveValue(
      `${window.location.origin}/reset-password#token=${ENCODED_TOKEN}`,
    );
  });
});
