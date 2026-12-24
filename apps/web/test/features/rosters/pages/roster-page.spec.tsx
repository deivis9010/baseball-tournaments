import type {
  ChangeRosterEntryStatusRequest,
  PlayerResponse,
  ProposedRosterEntryResponse,
  ProposeRosterEntryRequest,
  RosterEntryResponse,
  SetPlayerIdentityRequest,
  TeamEntryResponse,
  TournamentResponse,
} from '@baseball-tournaments/contracts/baseball';
import type { PaginatedResponse } from '@baseball-tournaments/contracts/core';
import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../../../src/core/http/api-error';
import type { PlayerPageQuery } from '../../../../src/features/players/services/players-api';
import { renderAppRoute } from '../../../app/render-app-route';
import { buildSyntheticCurp } from '../../../builders/curp';
import { buildMe, buildMembership, FAKE_ORGANIZATION_ID } from '../../../builders/me-response';
import { buildPlayer, FAKE_PLAYER_ID } from '../../../builders/player-response';
import { buildProposedRosterEntry, buildRosterEntry } from '../../../builders/roster-entry-response';
import { buildTeamEntry, FAKE_TEAM_ENTRY_ID } from '../../../builders/team-entry-response';
import { FAKE_TEAM_ID } from '../../../builders/team-response';
import { buildTournament, FAKE_TOURNAMENT_ID } from '../../../builders/tournament-response';
import { createFakeSession } from '../../../helpers/fake-session';

const rostersApi = vi.hoisted(() => ({
  fetchAllRosterEntries:
    vi.fn<(client: unknown, leagueId: string, tournamentId: string, id: string) => Promise<RosterEntryResponse[]>>(),
  proposeRosterEntry:
    vi.fn<
      (
        client: unknown,
        leagueId: string,
        tournamentId: string,
        id: string,
        body: ProposeRosterEntryRequest,
      ) => Promise<ProposedRosterEntryResponse>
    >(),
  changeRosterEntryStatus:
    vi.fn<
      (
        client: unknown,
        leagueId: string,
        tournamentId: string,
        teamEntryId: string,
        id: string,
        body: ChangeRosterEntryStatusRequest,
      ) => Promise<RosterEntryResponse>
    >(),
}));
const entriesApi = vi.hoisted(() => ({
  fetchTeamEntry:
    vi.fn<(client: unknown, leagueId: string, tournamentId: string, id: string) => Promise<TeamEntryResponse>>(),
}));
const tournamentsApi = vi.hoisted(() => ({
  fetchTournament: vi.fn<(client: unknown, leagueId: string, id: string) => Promise<TournamentResponse>>(),
}));
const playersApi = vi.hoisted(() => ({
  fetchPlayerPage:
    vi.fn<(client: unknown, leagueId: string, query: PlayerPageQuery) => Promise<PaginatedResponse<PlayerResponse>>>(),
}));
const identityApi = vi.hoisted(() => ({
  savePlayerIdentity:
    vi.fn<(client: unknown, leagueId: string, playerId: string, body: SetPlayerIdentityRequest) => Promise<unknown>>(),
}));

// The real routes and page, with the API calls replaced: no network.
vi.mock('../../../../src/features/rosters/services/rosters-api', () => rostersApi);
vi.mock('../../../../src/features/team-entries/services/team-entries-api', () => entriesApi);
vi.mock('../../../../src/features/tournaments/services/tournaments-api', () => tournamentsApi);
vi.mock('../../../../src/features/players/services/players-api', () => playersApi);
vi.mock('../../../../src/features/players/services/player-identity-api', () => identityApi);

const PATH = `/admin/leagues/${FAKE_ORGANIZATION_ID}/tournaments/${FAKE_TOURNAMENT_ID}/teams/${FAKE_TEAM_ENTRY_ID}/roster`;
const TITLE = 'Nómina de Fake Lions';
const CURP = buildSyntheticCurp();

let tournament: TournamentResponse;
let roster: RosterEntryResponse[];

function serve() {
  tournamentsApi.fetchTournament.mockImplementation(() => Promise.resolve(tournament));
  entriesApi.fetchTeamEntry.mockResolvedValue(
    buildTeamEntry({
      teamId: FAKE_TEAM_ID,
      team: { id: FAKE_TEAM_ID, name: 'Fake Lions', slug: 'fake-lions', colors: { primary: '#aa0000' } },
    }),
  );
  rostersApi.fetchAllRosterEntries.mockImplementation(() => Promise.resolve([...roster]));
  playersApi.fetchPlayerPage.mockResolvedValue({
    items: [buildPlayer({ firstName: 'Jugador', lastName: 'Prueba Dos' })],
    total: 1,
    page: 1,
    limit: 10,
  });
  identityApi.savePlayerIdentity.mockResolvedValue({});
}

function signedInAs(role: 'board' | 'scorer' | 'manager', teamId = FAKE_TEAM_ID) {
  const membership =
    role === 'manager' ? buildMembership({ role, scope: { type: 'team', id: teamId } }) : buildMembership({ role });
  return createFakeSession({ me: buildMe({ memberships: [membership] }) }).controller;
}

async function openForm(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: 'Proponer jugador' }));
  return screen.findByRole('region', { name: 'Proponer jugador' });
}

describe('roster page', () => {
  beforeEach(() => {
    tournament = buildTournament();
    roster = [
      buildRosterEntry({
        id: 'e2',
        number: 12,
        positions: [],
        player: { id: 'p2', firstName: 'B', lastName: 'Dos', hasCurp: true },
      }),
      buildRosterEntry({ id: 'e1', number: 3 }),
    ];
    serve();
  });

  afterEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    document.documentElement.lang = '';
    document.title = '';
  });

  it('lists the roster sorted by number with status and missing CURP, and links back', async () => {
    const user = userEvent.setup();
    const { router } = renderAppRoute(PATH, 'es', signedInAs('scorer'));

    const list = await screen.findByRole('list', { name: TITLE });
    const items = within(list).getAllByRole('listitem');

    expect(screen.getByRole('heading', { level: 1, name: TITLE })).toBeInTheDocument();
    expect(items[0]).toHaveTextContent('Número 3');
    expect(items[0]).toHaveTextContent('Sin CURP');
    expect(items[1]).toHaveTextContent('Sin posición');
    expect(screen.getAllByText('Propuesto')).toHaveLength(2);
    expect(screen.getByText(/Puedes consultar la nómina/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Proponer jugador' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Agregar CURP/ })).not.toBeInTheDocument();

    await user.click(screen.getByRole('link', { name: 'Volver a los equipos del torneo' }));
    expect(router.state.location.pathname).toBe(
      `/admin/leagues/${FAKE_ORGANIZATION_ID}/tournaments/${FAKE_TOURNAMENT_ID}/teams`,
    );
  });

  it('invites the team manager to propose the first player', async () => {
    roster = [];
    renderAppRoute(PATH, 'es', signedInAs('manager'));

    expect(await screen.findByText('Aún no hay jugadores en la nómina. Propón el primero.')).toBeInTheDocument();
  });

  it('shows a manager of another team the read-only view', async () => {
    roster = [];
    renderAppRoute(PATH, 'es', signedInAs('manager', '665f1c2a9b1e8a00dddd9999'));

    expect(await screen.findByText('Aún no hay jugadores en la nómina.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Proponer jugador' })).not.toBeInTheDocument();
  });

  it('closes the roster of a finished tournament', async () => {
    tournament = buildTournament({ status: 'finished' });
    renderAppRoute(PATH, 'es', signedInAs('board'));

    expect(await screen.findByText(/El torneo está terminado o cancelado/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveAccessibleDescription(/terminado o cancelado/);
    expect(screen.queryByRole('button', { name: 'Proponer jugador' })).not.toBeInTheDocument();
  });

  it('shows a failed load and retries it', async () => {
    rostersApi.fetchAllRosterEntries.mockRejectedValueOnce(new ApiError({ status: 403, code: 'FORBIDDEN' }));
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));

    await user.click(await screen.findByRole('button', { name: 'Intentar de nuevo' }));

    expect(await screen.findByRole('list', { name: TITLE })).toBeInTheDocument();
  });

  it('proposes a player found by name and announces it', async () => {
    rostersApi.proposeRosterEntry.mockResolvedValue(
      buildProposedRosterEntry({
        id: 'e3',
        number: 21,
        player: { id: FAKE_PLAYER_ID, firstName: 'Jugador', lastName: 'Prueba Dos', hasCurp: false },
      }),
    );
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('manager'));
    const form = await openForm(user);

    await user.type(within(form).getByLabelText('Buscar por nombre'), 'Prueba{Enter}');
    await user.click(await within(form).findByRole('radio', { name: 'Jugador Prueba Dos' }));
    await user.type(within(form).getByLabelText('Número'), '21');
    await user.click(within(form).getByRole('checkbox', { name: 'Receptor' }));
    await user.click(within(form).getByRole('button', { name: 'Proponer' }));

    expect(await screen.findByText('Se propuso a Jugador Prueba Dos con el número 21.')).toBeInTheDocument();
    expect(playersApi.fetchPlayerPage).toHaveBeenCalledWith(
      expect.anything(),
      FAKE_ORGANIZATION_ID,
      expect.objectContaining({ search: 'Prueba' }),
    );
    expect(rostersApi.proposeRosterEntry).toHaveBeenCalledWith(
      expect.anything(),
      FAKE_ORGANIZATION_ID,
      FAKE_TOURNAMENT_ID,
      FAKE_TEAM_ENTRY_ID,
      { playerId: FAKE_PLAYER_ID, number: 21, positions: ['catcher'] },
    );
    expect(within(screen.getByRole('list', { name: TITLE })).getAllByRole('listitem')).toHaveLength(3);
    expect(screen.queryByRole('region', { name: 'Proponer jugador' })).not.toBeInTheDocument();
  });

  it('asks to choose a player before proposing', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    const form = await openForm(user);

    await user.click(within(form).getByRole('button', { name: 'Proponer' }));

    expect(await within(form).findByText('Busca y elige un jugador de la lista.')).toBeInTheDocument();
    expect(rostersApi.proposeRosterEntry).not.toHaveBeenCalled();
  });

  it('tells a manager that a new player with a CURP matched an existing one, without its name', async () => {
    rostersApi.proposeRosterEntry.mockResolvedValue(
      buildProposedRosterEntry({
        id: 'e3',
        number: 5,
        playerSource: 'matchedByCurp',
        linkedByCurp: true,
        playerId: null,
        player: null,
      }),
    );
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('manager'));
    const form = await openForm(user);

    await user.click(within(form).getByRole('radio', { name: 'Un jugador nuevo' }));
    await user.type(within(form).getByLabelText('Nombre(s)'), 'Jugador');
    await user.type(within(form).getByLabelText('Apellidos'), 'Nuevo');
    await user.type(within(form).getByLabelText('CURP (opcional)'), CURP);
    await user.click(within(form).getByRole('checkbox', { name: /acepta este aviso/ }));
    await user.type(within(form).getByLabelText('Número'), '5');
    await user.click(within(form).getByRole('button', { name: 'Proponer' }));

    expect(
      await screen.findByText(
        'Esa CURP ya estaba registrada en la liga: se propuso a ese jugador con el número 5. Verás su nombre cuando la directiva apruebe la propuesta.',
      ),
    ).toBeInTheDocument();
    const items = within(screen.getByRole('list', { name: TITLE })).getAllByRole('listitem');
    const hidden = items.find((item) => item.textContent.includes('Número 5'));
    expect(hidden).toHaveTextContent('Jugador existente de la liga (pendiente de aprobación)');
    expect(hidden).not.toHaveTextContent('Sin CURP');
    expect(screen.getAllByRole('button', { name: /Agregar CURP de/ })).toHaveLength(1);
  });

  it('tells the board who the player matched by CURP is', async () => {
    rostersApi.proposeRosterEntry.mockResolvedValue(
      buildProposedRosterEntry({
        id: 'e3',
        number: 5,
        playerSource: 'matchedByCurp',
        linkedByCurp: true,
        player: { id: 'p9', firstName: 'Ya', lastName: 'Registrado', hasCurp: true },
      }),
    );
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    const form = await openForm(user);

    await user.click(within(form).getByRole('radio', { name: 'Un jugador nuevo' }));
    await user.type(within(form).getByLabelText('Nombre(s)'), 'Jugador');
    await user.type(within(form).getByLabelText('Apellidos'), 'Nuevo');
    await user.type(within(form).getByLabelText('CURP (opcional)'), CURP);
    await user.click(within(form).getByRole('checkbox', { name: /acepta este aviso/ }));
    await user.type(within(form).getByLabelText('Número'), '5');
    await user.click(within(form).getByRole('button', { name: 'Proponer' }));

    expect(
      await screen.findByText(/Esa CURP ya estaba registrada en la liga: se propuso a Ya Registrado/),
    ).toBeInTheDocument();
    expect(rostersApi.proposeRosterEntry).toHaveBeenCalledWith(
      expect.anything(),
      FAKE_ORGANIZATION_ID,
      FAKE_TOURNAMENT_ID,
      FAKE_TEAM_ENTRY_ID,
      {
        newPlayer: { firstName: 'Jugador', lastName: 'Nuevo', curp: CURP, noticeVersion: 'v1', noticeAccepted: true },
        number: 5,
        positions: [],
      },
    );
  });

  it('moves the focus to the first missing name of a new player and sends nothing', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('manager'));
    const form = await openForm(user);

    await user.click(within(form).getByRole('radio', { name: 'Un jugador nuevo' }));
    await user.type(within(form).getByLabelText('Número'), '5');
    await user.click(within(form).getByRole('button', { name: 'Proponer' }));

    const firstName = within(form).getByLabelText('Nombre(s)');
    expect(firstName).toHaveFocus();
    expect(firstName).toHaveAttribute('aria-invalid', 'true');
    expect(rostersApi.proposeRosterEntry).not.toHaveBeenCalled();
  });

  it('moves the focus to the summary of a refused proposal', async () => {
    rostersApi.proposeRosterEntry.mockRejectedValue(new ApiError({ status: 409, code: 'ROSTER_NUMBER_TAKEN' }));
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('manager'));
    const form = await openForm(user);

    await user.click(within(form).getByRole('radio', { name: 'Un jugador nuevo' }));
    await user.type(within(form).getByLabelText('Nombre(s)'), 'Jugador');
    await user.type(within(form).getByLabelText('Apellidos'), 'Nuevo');
    await user.type(within(form).getByLabelText('Número'), '5');
    await user.click(within(form).getByRole('button', { name: 'Proponer' }));

    const alert = await within(form).findByRole('alert');
    expect(alert.parentElement).toHaveFocus();
  });

  it('shows the translated error of a refused proposal and keeps the form', async () => {
    rostersApi.proposeRosterEntry.mockRejectedValue(
      new ApiError({ status: 409, code: 'ROSTER_PLAYER_ALREADY_REGISTERED' }),
    );
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('manager'));
    const form = await openForm(user);

    await user.click(within(form).getByRole('radio', { name: 'Un jugador nuevo' }));
    await user.type(within(form).getByLabelText('Nombre(s)'), 'Jugador');
    await user.type(within(form).getByLabelText('Apellidos'), 'Nuevo');
    await user.type(within(form).getByLabelText('Número'), '5');
    await user.click(within(form).getByRole('button', { name: 'Proponer' }));

    expect(await within(form).findByText('Ese jugador ya está registrado en este torneo.')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Proponer jugador' })).toBeInTheDocument();
  });

  it('adds the first CURP of a player and drops the missing badge', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('manager'));

    await user.click(await screen.findByRole('button', { name: 'Agregar CURP de Jugador Prueba Uno' }));
    await user.type(screen.getByLabelText('CURP'), CURP);
    await user.click(screen.getByRole('checkbox', { name: /acepta este aviso/ }));
    await user.click(screen.getByRole('button', { name: 'Guardar CURP' }));

    expect(await screen.findByText(/Se guardó la CURP de Jugador Prueba Uno/)).toBeInTheDocument();
    expect(identityApi.savePlayerIdentity).toHaveBeenCalledWith(
      expect.anything(),
      FAKE_ORGANIZATION_ID,
      FAKE_PLAYER_ID,
      expect.objectContaining({ curp: CURP }),
    );
    await waitFor(() => {
      expect(screen.queryByText('Sin CURP')).not.toBeInTheDocument();
    });
  });

  describe('decisions', () => {
    function decidedAs(status: 'approved' | 'rejected' | 'released', extra: Partial<RosterEntryResponse> = {}) {
      rostersApi.changeRosterEntryStatus.mockImplementation((_client, _league, _tournament, _entry, id) => {
        const current = roster.find((item) => item.id === id);
        if (current === undefined) return Promise.reject(new ApiError({ status: 404, code: 'ROSTER_ENTRY_NOT_FOUND' }));
        return Promise.resolve({ ...current, status, active: status === 'approved', revision: 2, ...extra });
      });
    }

    function actionsOf(name: string) {
      return screen.findByRole('group', { name: `Decidir sobre ${name}` });
    }

    it('lets the board approve a player with a CURP after confirming, and announces it', async () => {
      decidedAs('approved');
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', signedInAs('board'));

      await user.click(within(await actionsOf('B Dos')).getByRole('button', { name: 'Aprobar' }));
      const panel = screen.getByRole('form', { name: '¿Aprobar a B Dos con el número 12?' });
      expect(panel).toHaveFocus();
      await user.click(within(panel).getByRole('button', { name: 'Sí, aprobar' }));

      expect(await screen.findByText('Se aprobó a B Dos con el número 12.')).toBeInTheDocument();
      expect(rostersApi.changeRosterEntryStatus).toHaveBeenCalledWith(
        expect.anything(),
        FAKE_ORGANIZATION_ID,
        FAKE_TOURNAMENT_ID,
        FAKE_TEAM_ENTRY_ID,
        'e2',
        { status: 'approved', revision: 1 },
      );
      expect(screen.getByText('Aprobado')).toBeInTheDocument();
      expect(screen.queryByRole('group', { name: 'Decidir sobre B Dos' })).not.toBeInTheDocument();
    });

    it('asks the reason of an exception to approve a player without a CURP', async () => {
      decidedAs('approved', { curpExceptionReason: 'Fake reason: in process' });
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', signedInAs('board'));

      await user.click(within(await actionsOf('Jugador Prueba Uno')).getByRole('button', { name: 'Aprobar' }));
      await user.click(screen.getByRole('button', { name: 'Sí, aprobar' }));
      const field = screen.getByLabelText('Motivo de la excepción (solo lo ve la directiva)');

      expect(field).toHaveFocus();
      expect(field).toHaveAccessibleDescription(/No escribas datos personales.*Escribe el motivo\./);
      expect(rostersApi.changeRosterEntryStatus).not.toHaveBeenCalled();
      await user.type(field, ' Fake reason: in process ');
      await user.click(screen.getByRole('button', { name: 'Sí, aprobar' }));
      expect(await screen.findByText('Aprobado sin CURP por excepción: Fake reason: in process')).toBeInTheDocument();
      expect(rostersApi.changeRosterEntryStatus).toHaveBeenCalledWith(
        expect.anything(),
        FAKE_ORGANIZATION_ID,
        FAKE_TOURNAMENT_ID,
        FAKE_TEAM_ENTRY_ID,
        'e1',
        { status: 'approved', revision: 1, curpExceptionReason: 'Fake reason: in process' },
      );
    });

    it('rejects with the reason for the team and shows it', async () => {
      decidedAs('rejected', { rejectionReason: 'Fake reason: missing form' });
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', signedInAs('board'));

      await user.click(within(await actionsOf('B Dos')).getByRole('button', { name: 'Rechazar' }));
      await user.type(screen.getByLabelText('Motivo del rechazo (lo verá el equipo)'), 'Fake reason: missing form');
      await user.click(screen.getByRole('button', { name: 'Sí, rechazar' }));

      expect(await screen.findByText('Se rechazó a B Dos. El equipo verá el motivo.')).toBeInTheDocument();
      expect(screen.getByText('Motivo del rechazo: Fake reason: missing form')).toBeInTheDocument();
      expect(screen.getByText('Rechazado')).toBeInTheDocument();
    });

    it('offers to reload the roster after someone else changed the proposal', async () => {
      rostersApi.changeRosterEntryStatus.mockRejectedValue(
        new ApiError({ status: 409, code: 'ROSTER_ENTRY_REVISION_CONFLICT' }),
      );
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', signedInAs('board'));

      await user.click(within(await actionsOf('B Dos')).getByRole('button', { name: 'Aprobar' }));
      await user.click(screen.getByRole('button', { name: 'Sí, aprobar' }));
      expect(await screen.findByText(/Alguien más cambió a este jugador/)).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Recargar nómina' }));

      await waitFor(() => {
        expect(rostersApi.fetchAllRosterEntries).toHaveBeenCalledTimes(2);
      });
    });

    it('lets the board cancel a decision and hides the other actions meanwhile', async () => {
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', signedInAs('board'));

      await user.click(within(await actionsOf('B Dos')).getByRole('button', { name: 'Rechazar' }));

      expect(screen.queryByRole('button', { name: 'Proponer jugador' })).not.toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Cancelar' }));
      expect(screen.getByRole('button', { name: 'Proponer jugador' })).toBeInTheDocument();
      expect(rostersApi.changeRosterEntryStatus).not.toHaveBeenCalled();
    });

    it.each(['Aprobar', 'Rechazar'])('returns the focus to "%s" when the decision is cancelled', async (action) => {
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', signedInAs('board'));

      await user.click(within(await actionsOf('B Dos')).getByRole('button', { name: action }));
      await user.click(screen.getByRole('button', { name: 'Cancelar' }));

      expect(
        within(screen.getByRole('group', { name: 'Decidir sobre B Dos' })).getByRole('button', { name: action }),
      ).toHaveFocus();
    });

    it('shows a manager the status and the reason of a rejection, without the board actions', async () => {
      roster = [buildRosterEntry({ status: 'rejected', active: false, rejectionReason: 'Fake reason: duplicated' })];
      renderAppRoute(PATH, 'es', signedInAs('manager'));

      expect(await screen.findByText('Motivo del rechazo: Fake reason: duplicated')).toBeInTheDocument();
      expect(screen.getByText('Rechazado')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Aprobar' })).not.toBeInTheDocument();
    });

    it('offers no decisions in a finished tournament', async () => {
      tournament = buildTournament({ status: 'finished' });
      renderAppRoute(PATH, 'es', signedInAs('board'));

      expect(await screen.findByRole('list', { name: TITLE })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Aprobar' })).not.toBeInTheDocument();
    });
  });

  describe('releases and history', () => {
    const RELEASE_REASON = 'Fake reason: moved away';

    beforeEach(() => {
      roster = [
        buildRosterEntry({
          id: 'e2',
          number: 12,
          status: 'approved',
          revision: 2,
          from: '2027-03-02',
          player: { id: 'p2', firstName: 'B', lastName: 'Dos', hasCurp: true },
        }),
        buildRosterEntry({ id: 'e1', number: 3 }),
      ];
      rostersApi.changeRosterEntryStatus.mockImplementation((_client, _league, _tournament, _entry, id) => {
        const current = roster.find((item) => item.id === id);
        if (current === undefined) return Promise.reject(new ApiError({ status: 404, code: 'ROSTER_ENTRY_NOT_FOUND' }));
        return Promise.resolve({
          ...current,
          status: 'released',
          active: false,
          revision: 3,
          releaseReason: RELEASE_REASON,
          to: '2027-04-01',
        });
      });
    });

    it('lets the team manager release an approved player with a reason, and moves it to the history', async () => {
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', signedInAs('manager'));

      expect(await screen.findByText('Desde el 2 de marzo de 2027')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Dar de baja a B Dos' }));
      const panel = screen.getByRole('form', { name: /^¿Dar de baja a B Dos \(número 12\)\?/ });
      expect(panel).toHaveFocus();
      await user.click(within(panel).getByRole('button', { name: 'Sí, dar de baja' }));
      const field = screen.getByLabelText('Motivo de la baja (lo verá el equipo)');
      expect(field).toHaveFocus();
      expect(rostersApi.changeRosterEntryStatus).not.toHaveBeenCalled();
      await user.type(field, ` ${RELEASE_REASON} `);
      await user.click(within(panel).getByRole('button', { name: 'Sí, dar de baja' }));

      const done = await screen.findByRole('status');
      await waitFor(() => {
        expect(done).toHaveTextContent('Se dio de baja a B Dos. El número 12 quedó libre.');
      });
      expect(done).toHaveFocus();
      expect(rostersApi.changeRosterEntryStatus).toHaveBeenCalledWith(
        expect.anything(),
        FAKE_ORGANIZATION_ID,
        FAKE_TOURNAMENT_ID,
        FAKE_TEAM_ENTRY_ID,
        'e2',
        { status: 'released', revision: 2, reason: RELEASE_REASON },
      );
      const history = screen.getByRole('region', { name: 'Historial' });
      expect(within(history).getByText('B Dos')).toBeInTheDocument();
      expect(within(history).getByText('Dado de baja')).toBeInTheDocument();
      expect(within(history).getByText(`Motivo de la baja: ${RELEASE_REASON}`)).toBeInTheDocument();
      expect(within(history).getByText('Del 2 de marzo de 2027 al 1 de abril de 2027')).toBeInTheDocument();
      expect(within(history).queryByRole('button')).not.toBeInTheDocument();
      expect(within(screen.getByRole('list', { name: TITLE })).queryByText('B Dos')).not.toBeInTheDocument();
    });

    it('returns the focus to "Dar de baja" when the release is cancelled', async () => {
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', signedInAs('board'));

      await user.click(await screen.findByRole('button', { name: 'Dar de baja a B Dos' }));
      expect(screen.queryByRole('button', { name: 'Proponer jugador' })).not.toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Cancelar' }));

      expect(screen.getByRole('button', { name: 'Dar de baja a B Dos' })).toHaveFocus();
      expect(rostersApi.changeRosterEntryStatus).not.toHaveBeenCalled();
    });

    it('shows the translated error of a refused release and offers to reload', async () => {
      rostersApi.changeRosterEntryStatus.mockRejectedValue(
        new ApiError({ status: 409, code: 'ROSTER_STATUS_TRANSITION_INVALID' }),
      );
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', signedInAs('manager'));

      await user.click(await screen.findByRole('button', { name: 'Dar de baja a B Dos' }));
      await user.type(screen.getByLabelText('Motivo de la baja (lo verá el equipo)'), RELEASE_REASON);
      await user.click(screen.getByRole('button', { name: 'Sí, dar de baja' }));

      expect(await screen.findByText(/Este jugador ya cambió de estado/)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Recargar nómina' })).toBeInTheDocument();
    });

    it.each([
      ['a scorer', () => signedInAs('scorer')],
      ['a manager of another team', () => signedInAs('manager', 'another-team')],
    ])('offers no release to %s', async (_who, session) => {
      renderAppRoute(PATH, 'es', session());

      expect(await screen.findByRole('list', { name: TITLE })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Dar de baja/ })).not.toBeInTheDocument();
    });

    it('offers no release in a finished tournament', async () => {
      tournament = buildTournament({ status: 'finished' });
      renderAppRoute(PATH, 'es', signedInAs('board'));

      expect(await screen.findByRole('list', { name: TITLE })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Dar de baja/ })).not.toBeInTheDocument();
    });

    it('lists rejected entries in the history, and no history section when there is none', async () => {
      const { unmount } = renderAppRoute(PATH, 'es', signedInAs('scorer'));
      expect(await screen.findByRole('list', { name: TITLE })).toBeInTheDocument();
      expect(screen.queryByRole('region', { name: 'Historial' })).not.toBeInTheDocument();
      unmount();

      roster = [buildRosterEntry({ id: 'e9', status: 'rejected', active: false, rejectionReason: 'Fake reason' })];
      renderAppRoute(PATH, 'es', signedInAs('scorer'));

      const history = await screen.findByRole('region', { name: 'Historial' });
      expect(within(history).getByText('Rechazado')).toBeInTheDocument();
      expect(screen.getByText('Aún no hay jugadores en la nómina.')).toBeInTheDocument();
    });
  });
});
