import type {
  AssignTeamManagerRequest,
  TeamManagerCandidateResponse,
  TeamManagerResponse,
  TeamResponse,
} from '@baseball-tournaments/contracts/baseball';
import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../../../src/core/http/api-error';
import { renderAppRoute } from '../../../app/render-app-route';
import { buildMe, buildMembership, FAKE_ORGANIZATION_ID } from '../../../builders/me-response';
import { buildTeamManager } from '../../../builders/team-manager-response';
import { buildTeam, FAKE_TEAM_ID } from '../../../builders/team-response';
import { createFakeSession } from '../../../helpers/fake-session';

const managersApi = vi.hoisted(() => ({
  fetchAllTeamManagers: vi.fn<(client: unknown, leagueId: string, teamId: string) => Promise<TeamManagerResponse[]>>(),
  findTeamManagerCandidate:
    vi.fn<
      (client: unknown, leagueId: string, teamId: string, email: string) => Promise<TeamManagerCandidateResponse>
    >(),
  assignTeamManager:
    vi.fn<
      (
        client: unknown,
        leagueId: string,
        teamId: string,
        body: AssignTeamManagerRequest,
      ) => Promise<TeamManagerResponse>
    >(),
  removeTeamManager:
    vi.fn<(client: unknown, leagueId: string, teamId: string, membershipId: string) => Promise<void>>(),
}));
const teamsApi = vi.hoisted(() => ({
  fetchTeam: vi.fn<(client: unknown, leagueId: string, teamId: string) => Promise<TeamResponse>>(),
  fetchTeamPage: vi.fn(),
}));

// The real routes and page, with the API calls replaced: no network.
vi.mock('../../../../src/features/team-managers/services/team-managers-api', () => managersApi);
vi.mock('../../../../src/features/teams/services/teams-api', () => teamsApi);

const PATH = `/admin/leagues/${FAKE_ORGANIZATION_ID}/teams/${FAKE_TEAM_ID}/managers`;
const ANA = buildTeamManager();
const NEW_MANAGER = buildTeamManager({
  id: '665f1c2a9b1e8a00eeee0002',
  userId: '665f1c2a9b1e8a00ffff0002',
  email: 'manager2@example.test',
  displayName: 'Fake Second',
});

let team: TeamResponse;
let managers: TeamManagerResponse[];

function signedInAs(role: 'board' | 'scorer' | 'manager') {
  return createFakeSession({ me: buildMe({ memberships: [buildMembership({ role })] }) }).controller;
}

function listItems() {
  const list = screen.getByRole('list', { name: 'Managers de Fake Lions' });
  return within(list)
    .getAllByRole('listitem')
    .map((item) => item.textContent);
}

async function openForm(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: 'Asignar manager' }));
  return screen.findByLabelText('Correo de la cuenta');
}

describe('team managers page', () => {
  beforeEach(() => {
    team = buildTeam();
    managers = [ANA];
    teamsApi.fetchTeam.mockImplementation(() => Promise.resolve(team));
    managersApi.fetchAllTeamManagers.mockImplementation(() => Promise.resolve([...managers]));
    managersApi.assignTeamManager.mockResolvedValue(NEW_MANAGER);
    managersApi.findTeamManagerCandidate.mockResolvedValue({
      userId: NEW_MANAGER.userId,
      email: NEW_MANAGER.email,
      displayName: 'Fake Second',
    });
    managersApi.removeTeamManager.mockImplementation((_client, _leagueId, _teamId, membershipId) => {
      managers = managers.filter(({ id }) => id !== membershipId);
      return Promise.resolve();
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    document.documentElement.lang = '';
    document.title = '';
  });

  it("lists the team's managers with their email and links back to the teams", async () => {
    managers = [
      ANA,
      buildTeamManager({ id: 'm2', email: 'manager3@example.test', displayName: undefined, accountActive: false }),
    ];
    const user = userEvent.setup();
    const { router } = renderAppRoute(PATH, 'es', signedInAs('board'));

    expect(await screen.findByRole('heading', { level: 1, name: 'Managers de Fake Lions' })).toBeInTheDocument();
    expect(managersApi.fetchAllTeamManagers).toHaveBeenCalledWith(
      expect.anything(),
      FAKE_ORGANIZATION_ID,
      FAKE_TEAM_ID,
      expect.anything(),
    );
    const [first, second] = listItems();
    expect(first).toContain('Fake Manager');
    expect(first).toContain('manager1@example.test');
    expect(second).toContain('manager3@example.test');
    expect(second).toContain('Cuenta desactivada');

    await user.click(screen.getByRole('link', { name: 'Volver a los equipos' }));
    expect(router.state.location.pathname).toBe(`/admin/leagues/${FAKE_ORGANIZATION_ID}/teams`);
  });

  it('shows the empty state with an invitation to assign the first one', async () => {
    managers = [];
    renderAppRoute(PATH, 'es', signedInAs('board'));

    expect(await screen.findByText('Este equipo aún no tiene managers. Asigna el primero.')).toBeInTheDocument();
  });

  it.each(['scorer', 'manager'] as const)('shows a %s the forbidden page without requesting anything', async (role) => {
    renderAppRoute(PATH, 'es', signedInAs(role));

    expect(await screen.findByRole('heading', { level: 1 })).not.toHaveTextContent('Managers de');
    expect(managersApi.fetchAllTeamManagers).not.toHaveBeenCalled();
  });

  it('assigns an account by its email: it joins the list and is announced', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));

    await user.type(await openForm(user), '  manager2@example.test ');
    await user.click(screen.getByRole('button', { name: 'Asignar' }));

    const done = await screen.findByText('Se asignó a Fake Second como manager.');
    expect(done.closest('[role="status"]')).toHaveFocus();
    expect(managersApi.assignTeamManager).toHaveBeenCalledWith(expect.anything(), FAKE_ORGANIZATION_ID, FAKE_TEAM_ID, {
      email: 'manager2@example.test',
    });
    expect(listItems()).toHaveLength(2);
    expect(screen.queryByLabelText('Correo de la cuenta')).not.toBeInTheDocument();
  });

  it('checks the email with Buscar and says it is a valid account, without assigning it', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));

    await user.type(await openForm(user), 'manager2@example.test');
    await user.click(screen.getByRole('button', { name: 'Buscar' }));

    expect(await screen.findByText('Cuenta válida: Fake Second. Puedes asignarla.')).toBeInTheDocument();
    expect(managersApi.findTeamManagerCandidate).toHaveBeenCalledWith(
      expect.anything(),
      FAKE_ORGANIZATION_ID,
      FAKE_TEAM_ID,
      'manager2@example.test',
    );
    expect(managersApi.assignTeamManager).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Correo de la cuenta')).toHaveValue('manager2@example.test');
  });

  it('says there is no active account when Buscar does not find the email', async () => {
    managersApi.findTeamManagerCandidate.mockRejectedValueOnce(new ApiError({ status: 404, code: 'USER_NOT_FOUND' }));
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));

    await user.type(await openForm(user), 'nobody@example.test');
    await user.click(screen.getByRole('button', { name: 'Buscar' }));

    expect(
      await screen.findByText('No hay una cuenta activa con ese correo. No se puede asignar.'),
    ).toBeInTheDocument();
    expect(managersApi.assignTeamManager).not.toHaveBeenCalled();
  });

  it('checks the shape of the email with Buscar before asking the API', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));

    await user.type(await openForm(user), 'not-an-email');
    await user.click(screen.getByRole('button', { name: 'Buscar' }));

    expect(screen.getByLabelText('Correo de la cuenta')).toHaveAccessibleDescription(
      /Escribe un correo válido, por ejemplo nombre@dominio\.mx\./,
    );
    expect(managersApi.findTeamManagerCandidate).not.toHaveBeenCalled();
  });

  it.each([
    ['', 'Escribe el correo de la cuenta.'],
    ['not-an-email', 'Escribe un correo válido, por ejemplo nombre@dominio.mx.'],
  ])('checks the email %j before sending', async (value, text) => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    const input = await openForm(user);

    if (value !== '') await user.type(input, value);
    await user.click(screen.getByRole('button', { name: 'Asignar' }));

    expect(screen.getByText(text)).toBeInTheDocument();
    expect(input).toHaveFocus();
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(managersApi.assignTeamManager).not.toHaveBeenCalled();
  });

  it.each([
    ['USER_NOT_FOUND', 404, 'No hay una cuenta activa con ese correo. Revisa el correo o pide que creen la cuenta.'],
    ['MEMBERSHIP_EXISTS', 409, 'Esa cuenta ya es manager de este equipo.'],
    ['TEAM_INACTIVE', 409, 'El equipo está desactivado. Reactívalo en Equipos para asignarle managers.'],
    ['FORBIDDEN', 403, 'No tienes permiso para hacer esto.'],
  ])('shows the translated %s, focused, and keeps the email', async (code, status, text) => {
    managersApi.assignTeamManager.mockRejectedValue(new ApiError({ status, code }));
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    const input = await openForm(user);

    await user.type(input, 'manager9@example.test');
    await user.click(screen.getByRole('button', { name: 'Asignar' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(text);
    expect(alert.parentElement).toHaveFocus();
    expect(input).toHaveValue('manager9@example.test');
    expect(screen.getByRole('button', { name: 'Asignar' })).toBeEnabled();
  });

  it('reloads the list when the account was already a manager (assigned elsewhere)', async () => {
    managersApi.assignTeamManager.mockImplementation(() => {
      managers = [...managers, NEW_MANAGER];
      return Promise.reject(new ApiError({ status: 409, code: 'MEMBERSHIP_EXISTS' }));
    });
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));

    await user.type(await openForm(user), NEW_MANAGER.email);
    await user.click(screen.getByRole('button', { name: 'Asignar' }));

    expect(await screen.findByText('Esa cuenta ya es manager de este equipo.')).toBeInTheDocument();
    await waitFor(() => {
      expect(listItems()).toHaveLength(2);
    });
  });

  it('removes a manager after confirming: it leaves the list and is announced', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));

    await user.click(await screen.findByRole('button', { name: 'Quitar' }));
    expect(
      screen.getByText(
        '¿Quitar a Fake Manager como manager de Fake Lions? Dejará de ver el equipo en su siguiente acción.',
      ),
    ).toBeInTheDocument();
    expect(managersApi.removeTeamManager).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Sí, quitar' }));

    const done = await screen.findByText('Se quitó a Fake Manager como manager.');
    expect(done.closest('[role="status"]')).toHaveFocus();
    expect(managersApi.removeTeamManager).toHaveBeenCalledWith(
      expect.anything(),
      FAKE_ORGANIZATION_ID,
      FAKE_TEAM_ID,
      ANA.id,
    );
    expect(screen.getByText('Este equipo aún no tiene managers. Asigna el primero.')).toBeInTheDocument();
  });

  it('cancels the removal without sending anything', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));

    await user.click(await screen.findByRole('button', { name: 'Quitar' }));
    await user.click(screen.getByRole('button', { name: 'Cancelar' }));

    expect(screen.getByRole('button', { name: 'Quitar' })).toBeInTheDocument();
    expect(managersApi.removeTeamManager).not.toHaveBeenCalled();
  });

  it('reloads the list and says so when the manager was already removed elsewhere', async () => {
    managersApi.removeTeamManager.mockImplementation(() => {
      managers = [];
      return Promise.reject(new ApiError({ status: 404, code: 'MEMBERSHIP_NOT_FOUND' }));
    });
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));

    await user.click(await screen.findByRole('button', { name: 'Quitar' }));
    await user.click(screen.getByRole('button', { name: 'Sí, quitar' }));

    expect(await screen.findByText('Ese manager ya no estaba asignado. Actualizamos la lista.')).toBeInTheDocument();
    expect(screen.getByText('Este equipo aún no tiene managers. Asigna el primero.')).toBeInTheDocument();
  });

  it('shows another removal error in the item', async () => {
    managersApi.removeTeamManager.mockRejectedValue(new ApiError({ status: 403, code: 'FORBIDDEN' }));
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));

    await user.click(await screen.findByRole('button', { name: 'Quitar' }));
    await user.click(screen.getByRole('button', { name: 'Sí, quitar' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('No tienes permiso para hacer esto.');
    expect(listItems()).toHaveLength(1);
  });

  it('shows an inactive team without the assign action and says why', async () => {
    team = buildTeam({ active: false });
    renderAppRoute(PATH, 'es', signedInAs('board'));

    const heading = await screen.findByRole('heading', { level: 1, name: 'Managers de Fake Lions' });

    expect(heading).toHaveAccessibleDescription(
      'El equipo está desactivado: no se le pueden asignar managers. Puedes quitar los que tiene.',
    );
    expect(screen.queryByRole('button', { name: 'Asignar manager' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Quitar' })).toBeInTheDocument();
  });

  it('shows a load error with a way to try again', async () => {
    teamsApi.fetchTeam.mockRejectedValueOnce(new ApiError({ status: 404, code: 'TEAM_NOT_FOUND' }));
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));

    expect(await screen.findByRole('heading', { level: 1, name: 'Managers del equipo' })).toBeInTheDocument();
    await screen.findByRole('alert');
    await user.click(screen.getByRole('button', { name: 'Intentar de nuevo' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Managers de Fake Lions' })).toBeInTheDocument();
  });

  it('shows the texts in English', async () => {
    renderAppRoute(PATH, 'en', signedInAs('board'));

    expect(await screen.findByRole('heading', { level: 1, name: 'Managers of Fake Lions' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Assign manager' })).toBeInTheDocument();
  });
});
