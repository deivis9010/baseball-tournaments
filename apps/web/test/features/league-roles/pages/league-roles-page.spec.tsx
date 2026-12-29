import type {
  CreateMembershipRequest,
  MembershipResponse,
  MembershipWithAccountResponse,
  OrganizationResponse,
  PaginatedResponse,
  UserResponse,
} from '@baseball-tournaments/contracts/core';
import { act, screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../../../src/core/http/api-error';
import { renderAppRoute } from '../../../app/render-app-route';
import { buildMe, buildMembership, FAKE_ORGANIZATION_ID } from '../../../builders/me-response';
import { buildMemberWithAccount } from '../../../builders/membership-with-account-response';
import { buildUserResponse } from '../../../builders/user-response';
import { createFakeSession } from '../../../helpers/fake-session';

const rolesApi = vi.hoisted(() => ({
  fetchAllLeagueMembers: vi.fn<(client: unknown, leagueId: string) => Promise<MembershipWithAccountResponse[]>>(),
  addLeagueRole:
    vi.fn<(client: unknown, leagueId: string, body: CreateMembershipRequest) => Promise<MembershipResponse>>(),
  removeLeagueRole: vi.fn<(client: unknown, leagueId: string, membershipId: string) => Promise<void>>(),
}));
const usersApi = vi.hoisted(() => ({
  fetchUsersPage:
    vi.fn<
      (
        client: unknown,
        query: { page: number; limit: number; email: string },
      ) => Promise<PaginatedResponse<UserResponse>>
    >(),
}));
const leaguesApi = vi.hoisted(() => ({
  fetchAllOrganizations: vi.fn<() => Promise<OrganizationResponse[]>>(),
  findOrganization: vi.fn<(client: unknown, organizationId: string) => Promise<OrganizationResponse>>(),
  checkLeagueAccess: vi.fn<(client: unknown, leagueId: string) => Promise<void>>(),
}));

// The real routes and page, with the API calls replaced: no network.
vi.mock('../../../../src/features/league-roles/services/league-roles-api', () => rolesApi);
vi.mock('../../../../src/features/leagues/services/leagues-api', () => leaguesApi);
vi.mock('../../../../src/core/organizations/services/organizations-api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchAllOrganizations: leaguesApi.fetchAllOrganizations,
}));
vi.mock('../../../../src/core/users/services/users-api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  ...usersApi,
}));

const HOME = `/admin/leagues/${FAKE_ORGANIZATION_ID}`;
const PATH = `${HOME}/roles`;

const LEAGUE: OrganizationResponse = {
  id: FAKE_ORGANIZATION_ID,
  name: 'Fake League',
  slug: 'fake-league',
  status: 'active',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const BOARD = buildMemberWithAccount();
const SCORER = buildMemberWithAccount({
  id: '665f1c2a9b1e8a00dddd0002',
  userId: '665f1c2a9b1e8a00ffff0102',
  role: 'scorer',
  account: { email: 'scorer1@example.test', active: false },
});
const MANAGER = buildMemberWithAccount({
  id: '665f1c2a9b1e8a00dddd0003',
  userId: '665f1c2a9b1e8a00ffff0103',
  role: 'manager',
  scope: { type: 'team', id: '665f1c2a9b1e8a00aaaa0001' },
  account: { email: 'manager1@example.test', displayName: 'Fake Manager', active: true },
});

function asSuperAdmin() {
  return createFakeSession({ me: buildMe({ memberships: [], platformRoles: ['superAdmin'] }) }).controller;
}

function asBoard() {
  return createFakeSession({ me: buildMe({ memberships: [buildMembership({ role: 'board' })] }) }).controller;
}

function itemsOf(groupName: string): (string | null)[] {
  const group = screen.getByRole('region', { name: groupName });
  return within(group)
    .getAllByRole('listitem')
    .map((item) => item.textContent);
}

describe('league roles page', () => {
  beforeEach(() => {
    leaguesApi.findOrganization.mockResolvedValue(LEAGUE);
    leaguesApi.checkLeagueAccess.mockResolvedValue(undefined);
    leaguesApi.fetchAllOrganizations.mockResolvedValue([LEAGUE]);
    rolesApi.fetchAllLeagueMembers.mockResolvedValue([BOARD, SCORER, MANAGER]);
  });

  afterEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    document.documentElement.lang = '';
    document.title = '';
  });

  it('groups the board and the scorers under their own headings and leaves the managers out', async () => {
    renderAppRoute(PATH, 'es', asSuperAdmin());

    expect(await screen.findByRole('heading', { level: 1, name: 'Roles de la liga' })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { level: 2, name: 'Directiva' })).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)).toEqual([
      'Directiva',
      'Anotadores',
    ]);
    expect(rolesApi.fetchAllLeagueMembers).toHaveBeenCalledWith(
      expect.anything(),
      FAKE_ORGANIZATION_ID,
      expect.anything(),
    );
    const [board] = itemsOf('Directiva');
    expect(board).toContain('Fake Ana');
    expect(board).toContain('board1@example.test');
    expect(board).toContain('Directivo');
    expect(screen.queryByText('Fake Manager')).not.toBeInTheDocument();
    expect(screen.queryByText('manager1@example.test')).not.toBeInTheDocument();
  });

  it('shows the email of an account without a name and marks a deactivated account in text', async () => {
    renderAppRoute(PATH, 'es', asSuperAdmin());
    await screen.findByRole('heading', { level: 2, name: 'Anotadores' });

    const [scorer] = itemsOf('Anotadores');

    expect(scorer).toContain('scorer1@example.test');
    expect(scorer).toContain('Anotador');
    expect(scorer).toContain('Cuenta desactivada');
    expect(itemsOf('Directiva')[0]).not.toContain('Cuenta desactivada');
  });

  it('says so in each group that has nobody', async () => {
    rolesApi.fetchAllLeagueMembers.mockResolvedValue([MANAGER]);
    renderAppRoute(PATH, 'es', asSuperAdmin());

    expect(await screen.findByText('Esta liga aún no tiene directivos.')).toBeInTheDocument();
    expect(screen.getByText('Esta liga aún no tiene anotadores.')).toBeInTheDocument();
  });

  it('links to the teams for the managers and back to the league', async () => {
    renderAppRoute(PATH, 'es', asSuperAdmin());

    expect(await screen.findByRole('link', { name: 'Ir a Equipos' })).toHaveAttribute('href', `${HOME}/teams`);
    expect(screen.getByRole('link', { name: 'Volver a la liga' })).toHaveAttribute('href', HOME);
  });

  it('shows the error and loads the roles again on retry', async () => {
    rolesApi.fetchAllLeagueMembers.mockRejectedValueOnce(new ApiError({ status: 0, code: 'NETWORK_ERROR' }));
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', asSuperAdmin());

    expect(await screen.findByRole('alert')).toHaveTextContent('No hay conexión con el servidor.');
    await user.click(screen.getByRole('button', { name: 'Intentar de nuevo' }));

    expect(await screen.findByRole('heading', { level: 2, name: 'Directiva' })).toBeInTheDocument();
    expect(rolesApi.fetchAllLeagueMembers).toHaveBeenCalledTimes(2);
  });

  it('shows a board member the forbidden page with a way back to the league, without requesting anything', async () => {
    renderAppRoute(PATH, 'es', asBoard());

    expect(await screen.findByRole('heading', { level: 1, name: 'Sin acceso' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Ir al inicio/ })).toHaveAttribute('href', HOME);
    expect(rolesApi.fetchAllLeagueMembers).not.toHaveBeenCalled();
  });

  it.each([
    ['a scorer', buildMembership({ role: 'scorer' })],
    ['a manager', buildMembership({ role: 'manager', scope: { type: 'team', id: '665f1c2a9b1e8a00aaaa0001' } })],
  ])('shows %s the forbidden page without requesting anything', async (_case, membership) => {
    renderAppRoute(PATH, 'es', createFakeSession({ me: buildMe({ memberships: [membership] }) }).controller);

    expect(await screen.findByRole('heading', { level: 1, name: 'Sin acceso' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1, name: 'Roles de la liga' })).not.toBeInTheDocument();
    expect(rolesApi.fetchAllLeagueMembers).not.toHaveBeenCalled();
  });

  it('shows the roles screen in english', async () => {
    renderAppRoute(PATH, 'en', asSuperAdmin());

    expect(await screen.findByRole('heading', { level: 1, name: 'League roles' })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { level: 2, name: 'Board' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Scorers' })).toBeInTheDocument();
  });

  describe('assigning a role', () => {
    const PERSON = buildUserResponse({
      id: '665f1c2a9b1e8a00ffff0201',
      email: 'persona1@example.test',
      displayName: 'Fake Persona',
    });
    const CREATED: MembershipResponse = {
      id: '665f1c2a9b1e8a00dddd0201',
      userId: PERSON.id,
      organizationId: FAKE_ORGANIZATION_ID,
      role: 'board',
      createdAt: '2026-03-01T15:00:00.000Z',
    };
    const PERSON_MEMBER = buildMemberWithAccount({
      id: CREATED.id,
      userId: PERSON.id,
      account: { email: PERSON.email, displayName: 'Fake Persona', active: true },
    });

    beforeEach(() => {
      usersApi.fetchUsersPage.mockResolvedValue({ items: [PERSON], total: 1, page: 1, limit: 10 });
      rolesApi.addLeagueRole.mockResolvedValue(CREATED);
    });

    async function openAndChoose(user: ReturnType<typeof userEvent.setup>) {
      await user.click(await screen.findByRole('button', { name: 'Asignar rol' }));
      await user.type(screen.getByLabelText('Correo de la cuenta'), 'persona1{Enter}');
      await user.click(await screen.findByRole('radio', { name: /Fake Persona/ }));
      await user.click(screen.getByRole('radio', { name: 'Directivo' }));
    }

    it('searches ten accounts at most by the typed start of the email', async () => {
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', asSuperAdmin());

      await user.click(await screen.findByRole('button', { name: 'Asignar rol' }));
      await user.type(screen.getByLabelText('Correo de la cuenta'), 'persona1{Enter}');

      expect(await screen.findByRole('radio', { name: /Fake Persona/ })).toBeInTheDocument();
      expect(usersApi.fetchUsersPage).toHaveBeenCalledWith(
        expect.anything(),
        { page: 1, limit: 10, email: 'persona1' },
        expect.any(AbortSignal),
      );
    });

    it('gives the role, reads the list again and announces it in a focused status', async () => {
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', asSuperAdmin());
      await openAndChoose(user);
      rolesApi.fetchAllLeagueMembers.mockResolvedValue([BOARD, PERSON_MEMBER, SCORER]);

      await user.click(screen.getByRole('button', { name: 'Asignar' }));

      const status = await screen.findByText(
        'Fake Persona ahora tiene el rol Directivo en la liga. Lo verá la próxima vez que inicie sesión.',
      );
      expect(status.closest('[role="status"]')).toHaveFocus();
      expect(rolesApi.addLeagueRole).toHaveBeenCalledWith(expect.anything(), FAKE_ORGANIZATION_ID, {
        userId: PERSON.id,
        role: 'board',
      });
      expect(rolesApi.fetchAllLeagueMembers).toHaveBeenCalledTimes(2);
      expect(itemsOf('Directiva')).toHaveLength(2);
      expect(itemsOf('Directiva')[1]).toContain('Fake Persona');
      expect(screen.queryByRole('heading', { level: 2, name: 'Asignar un rol' })).not.toBeInTheDocument();
    });

    it('shows the new role with the chosen account when reading the list again fails', async () => {
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', asSuperAdmin());
      await openAndChoose(user);
      rolesApi.fetchAllLeagueMembers.mockRejectedValue(new ApiError({ status: 0, code: 'NETWORK_ERROR' }));

      await user.click(screen.getByRole('button', { name: 'Asignar' }));

      await screen.findByText(/Fake Persona ahora tiene el rol Directivo/);
      expect(itemsOf('Directiva')[1]).toContain('persona1@example.test');
    });

    it('shows the duplicate text and reads the list again', async () => {
      rolesApi.addLeagueRole.mockRejectedValue(new ApiError({ status: 409, code: 'MEMBERSHIP_EXISTS' }));
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', asSuperAdmin());
      await openAndChoose(user);
      rolesApi.fetchAllLeagueMembers.mockResolvedValue([BOARD, PERSON_MEMBER, SCORER]);

      await user.click(screen.getByRole('button', { name: 'Asignar' }));

      expect(await screen.findByRole('alert')).toHaveTextContent('Esa cuenta ya tiene ese rol en la liga.');
      expect(rolesApi.fetchAllLeagueMembers).toHaveBeenCalledTimes(2);
      expect(itemsOf('Directiva')[1]).toContain('Fake Persona');
      expect(screen.getByRole('heading', { level: 2, name: 'Asignar un rol' })).toBeInTheDocument();
    });

    it.each([
      ['USER_NOT_FOUND', 404, 'No encontramos esa cuenta. Búscala de nuevo.'],
      ['USER_INACTIVE', 409, 'Esa cuenta está desactivada. Reactívala en Cuentas antes de darle un rol.'],
      ['ORGANIZATION_NOT_FOUND', 404, 'No encontramos la liga. Es posible que se haya eliminado.'],
    ])('shows the text of %s and keeps the list', async (code, status, text) => {
      rolesApi.addLeagueRole.mockRejectedValue(new ApiError({ status, code }));
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', asSuperAdmin());
      await openAndChoose(user);

      await user.click(screen.getByRole('button', { name: 'Asignar' }));

      expect(await screen.findByRole('alert')).toHaveTextContent(text);
      expect(rolesApi.fetchAllLeagueMembers).toHaveBeenCalledTimes(1);
      expect(itemsOf('Directiva')).toHaveLength(1);
    });

    it('returns the focus to the button that opened the form on cancel', async () => {
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', asSuperAdmin());
      await user.click(await screen.findByRole('button', { name: 'Asignar rol' }));

      await user.click(screen.getByRole('button', { name: 'Cancelar' }));

      expect(screen.queryByRole('heading', { level: 2, name: 'Asignar un rol' })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Asignar rol' })).toHaveFocus();
    });
  });

  describe('removing a role', () => {
    const PERSONA = buildMemberWithAccount({
      id: '665f1c2a9b1e8a00dddd0004',
      userId: '665f1c2a9b1e8a00ffff0104',
      role: 'scorer',
      account: { email: 'persona1@example.test', displayName: 'Fake Persona', active: true },
    });
    const SECOND_BOARD = buildMemberWithAccount({
      id: '665f1c2a9b1e8a00dddd0005',
      userId: '665f1c2a9b1e8a00ffff0105',
      account: { email: 'board2@example.test', displayName: 'Fake Beto', active: true },
    });
    const LAST_BOARD_TEXT = /Es el último directivo de la liga/;

    beforeEach(() => {
      rolesApi.fetchAllLeagueMembers.mockResolvedValue([BOARD, SCORER, PERSONA]);
      rolesApi.removeLeagueRole.mockResolvedValue(undefined);
    });

    /** A promise the test settles when it wants, to keep a request on its way. */
    function deferred() {
      let resolve: () => void = () => undefined;
      const promise = new Promise<void>((settle) => {
        resolve = settle;
      });
      return { promise, resolve };
    }

    async function openConfirmation(user: ReturnType<typeof userEvent.setup>, name: string) {
      await user.click(await screen.findByRole('button', { name }));
    }

    it('asks to confirm in place, naming the person and the role, with the focus on the question', async () => {
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', asSuperAdmin());

      await openConfirmation(user, 'Quitar Anotador a Fake Persona');

      const question = screen.getByText('¿Quitar el rol Anotador a Fake Persona? Dejará de poder usarlo de inmediato.');
      expect(question.parentElement).toHaveFocus();
      expect(screen.getByRole('button', { name: 'Confirmar' })).toBeEnabled();
      expect(rolesApi.removeLeagueRole).not.toHaveBeenCalled();
    });

    it('removes the role, reads the list again and announces it in a focused status', async () => {
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', asSuperAdmin());
      await openConfirmation(user, 'Quitar Anotador a Fake Persona');
      rolesApi.fetchAllLeagueMembers.mockResolvedValue([BOARD, SCORER]);

      await user.click(screen.getByRole('button', { name: 'Confirmar' }));

      const status = await screen.findByText(/^Se quitó el rol Anotador a Fake Persona\. Ya no puede usarlo/);
      expect(status.closest('[role="status"]')).toHaveFocus();
      expect(rolesApi.removeLeagueRole).toHaveBeenCalledWith(expect.anything(), FAKE_ORGANIZATION_ID, PERSONA.id);
      expect(rolesApi.fetchAllLeagueMembers).toHaveBeenCalledTimes(2);
      expect(itemsOf('Anotadores')).toHaveLength(1);
      expect(screen.queryByText('Fake Persona')).not.toBeInTheDocument();
    });

    it('drops the row when reading the list again fails after the removal', async () => {
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', asSuperAdmin());
      await openConfirmation(user, 'Quitar Anotador a Fake Persona');
      rolesApi.fetchAllLeagueMembers.mockRejectedValue(new ApiError({ status: 0, code: 'NETWORK_ERROR' }));

      await user.click(screen.getByRole('button', { name: 'Confirmar' }));

      await screen.findByText(/^Se quitó el rol Anotador a Fake Persona/);
      expect(itemsOf('Anotadores')).toHaveLength(1);
    });

    it('changes nothing on cancel and gives the focus back to "Quitar"', async () => {
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', asSuperAdmin());
      await openConfirmation(user, 'Quitar Anotador a Fake Persona');

      await user.click(screen.getByRole('button', { name: 'Cancelar' }));

      expect(screen.queryByText(/¿Quitar el rol/)).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Quitar Anotador a Fake Persona' })).toHaveFocus();
      expect(rolesApi.removeLeagueRole).not.toHaveBeenCalled();
      expect(itemsOf('Anotadores')).toHaveLength(2);
    });

    it('warns when the board member is the last one of the league', async () => {
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', asSuperAdmin());

      await openConfirmation(user, 'Quitar Directivo a Fake Ana');

      const warning = screen.getByText(LAST_BOARD_TEXT);
      expect(screen.getByRole('button', { name: 'Confirmar' })).toHaveAttribute('aria-describedby', warning.id);
    });

    it('does not warn for a board member who is not the last one', async () => {
      rolesApi.fetchAllLeagueMembers.mockResolvedValue([BOARD, SECOND_BOARD, SCORER]);
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', asSuperAdmin());

      await openConfirmation(user, 'Quitar Directivo a Fake Ana');

      expect(screen.getByText(/¿Quitar el rol Directivo a Fake Ana\?/)).toBeInTheDocument();
      expect(screen.queryByText(LAST_BOARD_TEXT)).not.toBeInTheDocument();
    });

    it('does not warn for a scorer, even with a single board member', async () => {
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', asSuperAdmin());

      await openConfirmation(user, 'Quitar Anotador a Fake Persona');

      expect(screen.queryByText(LAST_BOARD_TEXT)).not.toBeInTheDocument();
    });

    it('says the role was removed already and reads the list again on MEMBERSHIP_NOT_FOUND', async () => {
      rolesApi.removeLeagueRole.mockRejectedValue(new ApiError({ status: 404, code: 'MEMBERSHIP_NOT_FOUND' }));
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', asSuperAdmin());
      await openConfirmation(user, 'Quitar Anotador a Fake Persona');
      rolesApi.fetchAllLeagueMembers.mockResolvedValue([BOARD, SCORER]);

      await user.click(screen.getByRole('button', { name: 'Confirmar' }));

      const status = await screen.findByText('Fake Persona ya no tenía el rol Anotador. Actualizamos la lista.');
      expect(status.closest('[role="status"]')).toHaveFocus();
      expect(rolesApi.fetchAllLeagueMembers).toHaveBeenCalledTimes(2);
      expect(screen.queryByText('Fake Persona')).not.toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('shows any other error in the row, keeps it and enables its buttons again', async () => {
      rolesApi.removeLeagueRole.mockRejectedValue(new ApiError({ status: 0, code: 'NETWORK_ERROR' }));
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', asSuperAdmin());
      await openConfirmation(user, 'Quitar Anotador a Fake Persona');

      await user.click(screen.getByRole('button', { name: 'Confirmar' }));

      expect(await screen.findByRole('alert')).toHaveTextContent('No hay conexión con el servidor.');
      expect(screen.getByRole('button', { name: 'Confirmar' })).toBeEnabled();
      expect(screen.getByRole('button', { name: 'Cancelar' })).toBeEnabled();
      expect(screen.getByRole('button', { name: 'Quitar Directivo a Fake Ana' })).toBeEnabled();
      expect(screen.getByRole('button', { name: 'Asignar rol' })).toBeEnabled();
      expect(rolesApi.fetchAllLeagueMembers).toHaveBeenCalledTimes(1);
      expect(itemsOf('Anotadores')).toHaveLength(2);
    });

    it('sends one request for a double click', async () => {
      const pending = deferred();
      rolesApi.removeLeagueRole.mockReturnValue(pending.promise);
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', asSuperAdmin());
      await openConfirmation(user, 'Quitar Anotador a Fake Persona');

      await user.dblClick(screen.getByRole('button', { name: 'Confirmar' }));

      expect(rolesApi.removeLeagueRole).toHaveBeenCalledTimes(1);
      expect(screen.getByRole('button', { name: 'Quitando…' })).toBeDisabled();
      pending.resolve();
      await screen.findByText(/^Se quitó el rol/);
    });

    it('sends one request for two clicks in the same render cycle', async () => {
      const pending = deferred();
      rolesApi.removeLeagueRole.mockReturnValue(pending.promise);
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', asSuperAdmin());
      await openConfirmation(user, 'Quitar Anotador a Fake Persona');
      const confirm = screen.getByRole('button', { name: 'Confirmar' });

      act(() => {
        confirm.click();
        confirm.click();
      });

      expect(rolesApi.removeLeagueRole).toHaveBeenCalledTimes(1);
      pending.resolve();
      await screen.findByText(/^Se quitó el rol/);
    });

    it('keeps the confirmation busy after two clicks in the same render cycle until the request ends', async () => {
      const pending = deferred();
      rolesApi.removeLeagueRole.mockReturnValue(pending.promise);
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', asSuperAdmin());
      await openConfirmation(user, 'Quitar Anotador a Fake Persona');
      const confirm = screen.getByRole('button', { name: 'Confirmar' });

      await act(async () => {
        confirm.click();
        confirm.click();
        await Promise.resolve();
      });

      expect(screen.getByRole('button', { name: 'Quitando…' })).toBeDisabled();
      expect(screen.queryByRole('button', { name: 'Confirmar' })).not.toBeInTheDocument();
      pending.resolve();
      await screen.findByText(/^Se quitó el rol/);
    });

    it('disables the other rows and the assignment while a removal is on its way', async () => {
      const pending = deferred();
      rolesApi.removeLeagueRole.mockReturnValue(pending.promise);
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', asSuperAdmin());
      await user.click(await screen.findByRole('button', { name: 'Asignar rol' }));
      await openConfirmation(user, 'Quitar Anotador a Fake Persona');

      await user.click(screen.getByRole('button', { name: 'Confirmar' }));

      expect(screen.getByRole('button', { name: 'Quitar Directivo a Fake Ana' })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Asignar' })).toBeDisabled();
      pending.resolve();
      await screen.findByText(/^Se quitó el rol/);
      expect(screen.getByRole('button', { name: 'Quitar Directivo a Fake Ana' })).toBeEnabled();
      expect(screen.getByRole('button', { name: 'Asignar' })).toBeEnabled();
    });

    it('disables "Asignar rol" while a removal is on its way', async () => {
      const pending = deferred();
      rolesApi.removeLeagueRole.mockReturnValue(pending.promise);
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', asSuperAdmin());
      await openConfirmation(user, 'Quitar Anotador a Fake Persona');

      await user.click(screen.getByRole('button', { name: 'Confirmar' }));

      expect(screen.getByRole('button', { name: 'Asignar rol' })).toBeDisabled();
      pending.resolve();
      await screen.findByText(/^Se quitó el rol/);
      expect(screen.getByRole('button', { name: 'Asignar rol' })).toBeEnabled();
    });

    it('disables every "Quitar" while an assignment is on its way', async () => {
      const PERSON = buildUserResponse({ id: '665f1c2a9b1e8a00ffff0201', email: 'persona2@example.test' });
      usersApi.fetchUsersPage.mockResolvedValue({ items: [PERSON], total: 1, page: 1, limit: 10 });
      const pending = new Promise<MembershipResponse>(() => undefined);
      rolesApi.addLeagueRole.mockReturnValue(pending);
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', asSuperAdmin());
      await user.click(await screen.findByRole('button', { name: 'Asignar rol' }));
      await user.type(screen.getByLabelText('Correo de la cuenta'), 'persona2{Enter}');
      await user.click(await screen.findByRole('radio', { name: /persona2/ }));
      await user.click(screen.getByRole('radio', { name: 'Directivo' }));

      await user.click(screen.getByRole('button', { name: 'Asignar' }));

      expect(screen.getByRole('button', { name: 'Quitar Directivo a Fake Ana' })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Quitar Anotador a Fake Persona' })).toBeDisabled();
    });

    it.each([
      ['the removal', 'remove'],
      ['the assignment', 'assign'],
    ] as const)('sends only %s when both are clicked in the same render cycle', async (_case, first) => {
      const PERSON = buildUserResponse({ id: '665f1c2a9b1e8a00ffff0201', email: 'persona2@example.test' });
      usersApi.fetchUsersPage.mockResolvedValue({ items: [PERSON], total: 1, page: 1, limit: 10 });
      rolesApi.addLeagueRole.mockReturnValue(new Promise<MembershipResponse>(() => undefined));
      rolesApi.removeLeagueRole.mockReturnValue(new Promise<void>(() => undefined));
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', asSuperAdmin());
      await user.click(await screen.findByRole('button', { name: 'Asignar rol' }));
      await user.type(screen.getByLabelText('Correo de la cuenta'), 'persona2{Enter}');
      await user.click(await screen.findByRole('radio', { name: /persona2/ }));
      await user.click(screen.getByRole('radio', { name: 'Directivo' }));
      await openConfirmation(user, 'Quitar Anotador a Fake Persona');
      const confirm = screen.getByRole('button', { name: 'Confirmar' });
      const submit = screen.getByRole('button', { name: 'Asignar' });

      act(() => {
        (first === 'remove' ? confirm : submit).click();
        (first === 'remove' ? submit : confirm).click();
      });

      expect(rolesApi.removeLeagueRole).toHaveBeenCalledTimes(first === 'remove' ? 1 : 0);
      expect(rolesApi.addLeagueRole).toHaveBeenCalledTimes(first === 'assign' ? 1 : 0);
    });

    it('names an account without a display name by its email in the button, the question and the status', async () => {
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', asSuperAdmin());
      await openConfirmation(user, 'Quitar Anotador a scorer1@example.test');
      expect(
        screen.getByText('¿Quitar el rol Anotador a scorer1@example.test? Dejará de poder usarlo de inmediato.'),
      ).toBeInTheDocument();
      rolesApi.fetchAllLeagueMembers.mockResolvedValue([BOARD, PERSONA]);

      await user.click(screen.getByRole('button', { name: 'Confirmar' }));

      expect(await screen.findByText(/^Se quitó el rol Anotador a scorer1@example\.test\./)).toBeInTheDocument();
      expect(rolesApi.removeLeagueRole).toHaveBeenCalledWith(expect.anything(), FAKE_ORGANIZATION_ID, SCORER.id);
    });

    it('keeps the focus in the confirmation, not on the page body, after an error', async () => {
      rolesApi.removeLeagueRole.mockRejectedValue(new ApiError({ status: 0, code: 'NETWORK_ERROR' }));
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', asSuperAdmin());
      await openConfirmation(user, 'Quitar Anotador a Fake Persona');

      await user.click(screen.getByRole('button', { name: 'Confirmar' }));

      await screen.findByRole('alert');
      const question = screen.getByText(/^¿Quitar el rol Anotador a Fake Persona\?/);
      expect(question.parentElement).toHaveFocus();
      expect(document.body).not.toHaveFocus();
    });

    it('removes the last board member after the warning', async () => {
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', asSuperAdmin());
      await openConfirmation(user, 'Quitar Directivo a Fake Ana');
      rolesApi.fetchAllLeagueMembers.mockResolvedValue([SCORER, PERSONA]);

      await user.click(screen.getByRole('button', { name: 'Confirmar' }));

      expect(await screen.findByText(/^Se quitó el rol Directivo a Fake Ana\./)).toBeInTheDocument();
      expect(rolesApi.removeLeagueRole).toHaveBeenCalledWith(expect.anything(), FAKE_ORGANIZATION_ID, BOARD.id);
      expect(screen.getByText('Esta liga aún no tiene directivos.')).toBeInTheDocument();
    });

    it('removes a role in english', async () => {
      const user = userEvent.setup();
      renderAppRoute(PATH, 'en', asSuperAdmin());
      await openConfirmation(user, 'Remove Board member from Fake Ana');
      expect(screen.getByText(/This is the last board member of the league/)).toBeInTheDocument();
      rolesApi.fetchAllLeagueMembers.mockResolvedValue([SCORER, PERSONA]);

      await user.click(screen.getByRole('button', { name: 'Confirm' }));

      const status = await screen.findByText(/^The Board member role was removed from Fake Ana\./);
      expect(status.closest('[role="status"]')).toHaveFocus();
    });
  });

  describe('league home card', () => {
    it('links a super admin from the league home to the roles', async () => {
      renderAppRoute(HOME, 'es', asSuperAdmin());

      const card = await screen.findByRole('link', { name: /^Roles de la liga/ });

      expect(card).toHaveAttribute('href', PATH);
    });

    it.each(['board', 'scorer'] as const)('shows no roles card to a %s', async (role) => {
      renderAppRoute(
        HOME,
        'es',
        createFakeSession({ me: buildMe({ memberships: [buildMembership({ role })] }) }).controller,
      );

      await screen.findByRole('heading', { level: 1, name: 'Fake League' });

      expect(screen.queryByRole('link', { name: /^Roles de la liga/ })).not.toBeInTheDocument();
    });
  });
});
