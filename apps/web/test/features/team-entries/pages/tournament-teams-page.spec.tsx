import type {
  CreateTeamEntryRequest,
  TeamEntryResponse,
  TeamResponse,
  TournamentResponse,
} from '@baseball-tournaments/contracts/baseball';
import type { PaginatedResponse } from '@baseball-tournaments/contracts/core';
import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../../../src/core/http/api-error';
import type { TeamPageQuery } from '../../../../src/features/teams/services/teams-api';
import { renderAppRoute } from '../../../app/render-app-route';
import { buildMe, buildMembership, FAKE_ORGANIZATION_ID } from '../../../builders/me-response';
import { buildTeamEntry } from '../../../builders/team-entry-response';
import { buildTeam } from '../../../builders/team-response';
import { buildTournament, FAKE_TOURNAMENT_ID } from '../../../builders/tournament-response';
import { createFakeSession } from '../../../helpers/fake-session';

const entriesApi = vi.hoisted(() => ({
  fetchAllTeamEntries:
    vi.fn<(client: unknown, leagueId: string, tournamentId: string) => Promise<TeamEntryResponse[]>>(),
  createTeamEntry:
    vi.fn<
      (
        client: unknown,
        leagueId: string,
        tournamentId: string,
        body: CreateTeamEntryRequest,
      ) => Promise<TeamEntryResponse>
    >(),
}));
const tournamentsApi = vi.hoisted(() => ({
  fetchTournament: vi.fn<(client: unknown, leagueId: string, id: string) => Promise<TournamentResponse>>(),
}));
const teamsApi = vi.hoisted(() => ({
  fetchTeamPage:
    vi.fn<(client: unknown, leagueId: string, query: TeamPageQuery) => Promise<PaginatedResponse<TeamResponse>>>(),
}));

// The real routes and page, with the API calls replaced: no network.
vi.mock('../../../../src/features/team-entries/services/team-entries-api', () => entriesApi);
vi.mock('../../../../src/features/tournaments/services/tournaments-api', () => tournamentsApi);
vi.mock('../../../../src/features/teams/services/teams-api', () => teamsApi);

const PATH = `/admin/leagues/${FAKE_ORGANIZATION_ID}/tournaments/${FAKE_TOURNAMENT_ID}/teams`;

const LIONS = buildTeam({ id: '665f1c2a9b1e8a00dddd0001', name: 'Fake Lions', slug: 'fake-lions' });
const BEARS = buildTeam({ id: '665f1c2a9b1e8a00dddd0002', name: 'Fake Bears', slug: 'fake-bears' });
const OWLS = buildTeam({ id: '665f1c2a9b1e8a00dddd0003', name: 'Fake Owls', slug: 'fake-owls' });

function entryOf(team: TeamResponse): TeamEntryResponse {
  return buildTeamEntry({
    id: `entry-${team.id}`,
    teamId: team.id,
    team: { id: team.id, name: team.name, slug: team.slug, colors: team.colors },
  });
}

let tournament: TournamentResponse;
let entries: TeamEntryResponse[];
let activeTeams: TeamResponse[];

/** The mocked API keeps the entries and registers a team once. */
function serve() {
  tournamentsApi.fetchTournament.mockImplementation(() => Promise.resolve(tournament));
  entriesApi.fetchAllTeamEntries.mockImplementation(() => Promise.resolve([...entries]));
  teamsApi.fetchTeamPage.mockImplementation((_client, _leagueId, { page }) =>
    Promise.resolve({ items: page === 1 ? activeTeams : [], total: activeTeams.length, page, limit: 100 }),
  );
  entriesApi.createTeamEntry.mockImplementation((_client, _leagueId, _tournamentId, { teamId }) => {
    const team = activeTeams.find(({ id }) => id === teamId);
    if (team === undefined) return Promise.reject(new ApiError({ status: 404, code: 'TEAM_NOT_FOUND' }));
    const created = entryOf(team);
    entries = [...entries, created];
    return Promise.resolve(created);
  });
}

function signedInAs(role: 'board' | 'scorer') {
  return createFakeSession({ me: buildMe({ memberships: [buildMembership({ role })] }) }).controller;
}

function listItems() {
  const list = screen.getByRole('list', { name: 'Equipos de Fake Aluminum Cup' });
  return within(list)
    .getAllByRole('listitem')
    .map((item) => item.textContent);
}

async function openForm(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: 'Inscribir equipo' }));
  return screen.findByLabelText('Equipo');
}

function optionsOf(select: HTMLElement): string[] {
  return within(select)
    .getAllByRole('option')
    .map((option) => option.textContent);
}

describe('tournament teams page', () => {
  beforeEach(() => {
    tournament = buildTournament();
    entries = [entryOf(LIONS)];
    activeTeams = [BEARS, LIONS, OWLS];
    serve();
  });

  afterEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    document.documentElement.lang = '';
    document.title = '';
  });

  it('lists the registered teams with their colors, sorted by name, and links back to the tournaments', async () => {
    entries = [entryOf(OWLS), entryOf(BEARS)];
    const user = userEvent.setup();
    const { router } = renderAppRoute(PATH, 'es', signedInAs('scorer'));

    expect(await screen.findByRole('heading', { level: 1, name: 'Equipos de Fake Aluminum Cup' })).toBeInTheDocument();
    expect(entriesApi.fetchAllTeamEntries).toHaveBeenCalledWith(
      expect.anything(),
      FAKE_ORGANIZATION_ID,
      FAKE_TOURNAMENT_ID,
      expect.anything(),
    );
    expect(listItems().map((text) => text.split('fake-')[0])).toEqual(['Fake Bears', 'Fake Owls']);
    expect(screen.getAllByRole('img', { name: 'Color principal: #aa0000' })).toHaveLength(2);
    expect(screen.getAllByText(/Inscrito el/)).toHaveLength(2);

    await user.click(screen.getByRole('link', { name: 'Volver a los torneos' }));
    expect(router.state.location.pathname).toBe(`/admin/leagues/${FAKE_ORGANIZATION_ID}/tournaments`);
  });

  it('shows a scorer the list only, without the action and without reading the teams', async () => {
    renderAppRoute(PATH, 'es', signedInAs('scorer'));

    expect(await screen.findByText(/solo la directiva puede inscribir equipos/)).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Equipos de Fake Aluminum Cup' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Inscribir equipo' })).not.toBeInTheDocument();
    expect(teamsApi.fetchTeamPage).not.toHaveBeenCalled();
  });

  it('links a scorer to the roster of every team, named by the team', async () => {
    entries = [entryOf(OWLS), entryOf(BEARS)];
    renderAppRoute(PATH, 'es', signedInAs('scorer'));

    const link = await screen.findByRole('link', { name: /^Ver nómina\s*Fake Owls$/ });

    expect(link).toHaveAttribute('href', `${PATH}/entry-${OWLS.id}/roster`);
    expect(screen.getByRole('link', { name: /^Ver nómina\s*Fake Bears$/ })).toBeInTheDocument();
  });

  it('links a manager only to the roster of its own team', async () => {
    entries = [entryOf(OWLS), entryOf(BEARS)];
    const manager = buildMembership({ role: 'manager', scope: { type: 'team', id: BEARS.id } });
    renderAppRoute(PATH, 'es', createFakeSession({ me: buildMe({ memberships: [manager] }) }).controller);

    expect(await screen.findByRole('link', { name: /^Ver nómina\s*Fake Bears$/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /^Ver nómina\s*Fake Owls$/ })).not.toBeInTheDocument();
  });

  it('shows the empty state', async () => {
    entries = [];
    renderAppRoute(PATH, 'es', signedInAs('scorer'));

    expect(await screen.findByText('Aún no hay equipos inscritos en este torneo.')).toBeInTheDocument();
  });

  it('invites the board to register the first team when there is none', async () => {
    entries = [];
    renderAppRoute(PATH, 'es', signedInAs('board'));

    expect(
      await screen.findByText('Aún no hay equipos inscritos en este torneo. Inscribe el primero.'),
    ).toBeInTheDocument();
  });

  it('offers only the active teams not yet registered, reading the active ones', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));

    const select = await openForm(user);

    expect(optionsOf(select)).toEqual(['Elige un equipo', 'Fake Bears', 'Fake Owls']);
    expect(teamsApi.fetchTeamPage).toHaveBeenCalledWith(
      expect.anything(),
      FAKE_ORGANIZATION_ID,
      expect.objectContaining({ filter: 'active' }),
      expect.anything(),
    );
  });

  it('offers the active teams of every page, not only the first one', async () => {
    teamsApi.fetchTeamPage.mockImplementation((_client, _leagueId, { page }) =>
      Promise.resolve({ items: page === 1 ? [BEARS, LIONS] : page === 2 ? [OWLS] : [], total: 3, page, limit: 2 }),
    );
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));

    const select = await openForm(user);

    expect(optionsOf(select)).toEqual(['Elige un equipo', 'Fake Bears', 'Fake Owls']);
    expect(teamsApi.fetchTeamPage).toHaveBeenCalledWith(
      expect.anything(),
      FAKE_ORGANIZATION_ID,
      expect.objectContaining({ page: 2, filter: 'active' }),
      expect.anything(),
    );
  });

  it('shows a manager the list only, without the action', async () => {
    const manager = createFakeSession({
      me: buildMe({ memberships: [buildMembership({ role: 'manager' })] }),
    }).controller;
    renderAppRoute(PATH, 'es', manager);

    expect(await screen.findByText(/solo la directiva puede inscribir equipos/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Inscribir equipo' })).not.toBeInTheDocument();
    expect(teamsApi.fetchTeamPage).not.toHaveBeenCalled();
  });

  it('registers the chosen team: it appears in the list, is announced and leaves the selector', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));

    await user.selectOptions(await openForm(user), 'Fake Owls');
    await user.click(screen.getByRole('button', { name: 'Inscribir' }));

    expect(await screen.findByText('Se inscribió el equipo «Fake Owls».')).toBeInTheDocument();
    expect(entriesApi.createTeamEntry).toHaveBeenCalledWith(
      expect.anything(),
      FAKE_ORGANIZATION_ID,
      FAKE_TOURNAMENT_ID,
      {
        teamId: OWLS.id,
      },
    );
    expect(listItems().map((text) => text.split('fake-')[0])).toEqual(['Fake Lions', 'Fake Owls']);
    expect(optionsOf(await openForm(user))).toEqual(['Elige un equipo', 'Fake Bears']);
  });

  it('asks to choose a team before sending', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    const select = await openForm(user);

    await user.click(screen.getByRole('button', { name: 'Inscribir' }));

    expect(screen.getByText('Elige el equipo que quieres inscribir.')).toBeInTheDocument();
    expect(select).toHaveFocus();
    expect(entriesApi.createTeamEntry).not.toHaveBeenCalled();
  });

  it('says so when every active team is already registered', async () => {
    activeTeams = [LIONS];
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));

    await user.click(await screen.findByRole('button', { name: 'Inscribir equipo' }));

    expect(screen.getByText(/Todos los equipos activos ya están inscritos/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Equipo')).not.toBeInTheDocument();
  });

  it.each([
    ['TEAM_ENTRY_EXISTS', 'Ese equipo ya está inscrito en el torneo.'],
    ['TEAM_INACTIVE', 'El equipo está desactivado. Reactívalo en Equipos para inscribirlo.'],
    ['TOURNAMENT_CLOSED', 'El torneo está terminado o cancelado y ya no acepta cambios.'],
  ])('shows the translated %s and keeps the form', async (code, text) => {
    entriesApi.createTeamEntry.mockRejectedValue(new ApiError({ status: 409, code }));
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));

    await user.selectOptions(await openForm(user), 'Fake Bears');
    await user.click(screen.getByRole('button', { name: 'Inscribir' }));

    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Inscribir' })).toBeEnabled();
  });

  it('reloads the list and the selector when the team was registered elsewhere, and still says why', async () => {
    entriesApi.createTeamEntry.mockImplementation(() => {
      // Another tab registered the team meanwhile: the API now has it.
      entries = [...entries, entryOf(BEARS)];
      return Promise.reject(new ApiError({ status: 409, code: 'TEAM_ENTRY_EXISTS' }));
    });
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    const select = await openForm(user);
    expect(entriesApi.fetchAllTeamEntries).toHaveBeenCalledTimes(1);

    await user.selectOptions(select, 'Fake Bears');
    await user.click(screen.getByRole('button', { name: 'Inscribir' }));

    expect(await screen.findByText('Ese equipo ya está inscrito en el torneo.')).toBeInTheDocument();
    await waitFor(() => {
      expect(listItems().map((text) => text.split('fake-')[0])).toEqual(['Fake Bears', 'Fake Lions']);
    });
    expect(entriesApi.fetchAllTeamEntries).toHaveBeenCalledTimes(2);
    expect(optionsOf(screen.getByLabelText('Equipo'))).toEqual(['Elige un equipo', 'Fake Owls']);
    expect(screen.getByLabelText('Equipo')).toHaveValue('');
  });

  it('sends once when the button is clicked twice quickly', async () => {
    let finish: (entry: TeamEntryResponse) => void = () => undefined;
    entriesApi.createTeamEntry.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await user.selectOptions(await openForm(user), 'Fake Bears');
    const submit = screen.getByRole('button', { name: 'Inscribir' });

    await user.dblClick(submit);

    expect(entriesApi.createTeamEntry).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Inscribiendo…' })).toBeDisabled();
    finish(entryOf(BEARS));
    expect(await screen.findByText('Se inscribió el equipo «Fake Bears».')).toBeInTheDocument();
  });

  it.each([
    ['finished', 'El torneo está terminado: ya no se pueden inscribir equipos.'],
    ['cancelled', 'El torneo está cancelado: ya no se pueden inscribir equipos.'],
  ] as const)('shows a %s tournament to the board without the action and says why', async (status, text) => {
    tournament = buildTournament({ status });
    renderAppRoute(PATH, 'es', signedInAs('board'));

    const heading = await screen.findByRole('heading', { level: 1, name: 'Equipos de Fake Aluminum Cup' });

    expect(heading).toHaveAccessibleDescription(text);
    expect(screen.getByRole('list', { name: 'Equipos de Fake Aluminum Cup' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Inscribir equipo' })).not.toBeInTheDocument();
  });

  it('shows a load error with a way to try again', async () => {
    tournamentsApi.fetchTournament.mockRejectedValueOnce(new ApiError({ status: 404, code: 'TOURNAMENT_NOT_FOUND' }));
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));

    expect(await screen.findByText('No encontramos el torneo. Es posible que se haya eliminado.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Intentar de nuevo' }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1, name: 'Equipos de Fake Aluminum Cup' })).toBeInTheDocument();
    });
  });

  it('shows the texts in English', async () => {
    renderAppRoute(PATH, 'en', signedInAs('board'));

    expect(await screen.findByRole('heading', { level: 1, name: 'Teams of Fake Aluminum Cup' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Register team' })).toBeInTheDocument();
  });
});
