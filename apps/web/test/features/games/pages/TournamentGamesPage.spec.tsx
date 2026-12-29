import type {
  CreateGameRequest,
  GameResponse,
  TeamEntryResponse,
  TournamentResponse,
  VenueResponse,
} from '@baseball-tournaments/contracts/baseball';
import type { PaginatedResponse } from '@baseball-tournaments/contracts/core';
import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../../../src/core/http/api-error';
import type { VenuePageQuery } from '../../../../src/features/venues/services/venues-api';
import { renderAppRoute } from '../../../app/render-app-route';
import { buildGame } from '../../../builders/game-response';
import { buildMe, buildMembership, FAKE_ORGANIZATION_ID } from '../../../builders/me-response';
import { buildTeamEntry } from '../../../builders/team-entry-response';
import { buildTournament, FAKE_TOURNAMENT_ID } from '../../../builders/tournament-response';
import { buildVenue } from '../../../builders/venue-response';
import { createFakeSession } from '../../../helpers/fake-session';

const gamesApi = vi.hoisted(() => ({
  fetchAllGames: vi.fn<(client: unknown, leagueId: string, tournamentId: string) => Promise<GameResponse[]>>(),
  createGame:
    vi.fn<
      (client: unknown, leagueId: string, tournamentId: string, body: CreateGameRequest) => Promise<GameResponse>
    >(),
}));
const tournamentsApi = vi.hoisted(() => ({
  fetchTournament: vi.fn<(client: unknown, leagueId: string, id: string) => Promise<TournamentResponse>>(),
}));
const entriesApi = vi.hoisted(() => ({
  fetchAllTeamEntries:
    vi.fn<(client: unknown, leagueId: string, tournamentId: string) => Promise<TeamEntryResponse[]>>(),
}));
const venuesApi = vi.hoisted(() => ({
  fetchVenuePage:
    vi.fn<(client: unknown, leagueId: string, query: VenuePageQuery) => Promise<PaginatedResponse<VenueResponse>>>(),
}));

// The real routes and page, with the API calls replaced: no network.
vi.mock('../../../../src/features/games/services/games-api', () => gamesApi);
vi.mock('../../../../src/features/tournaments/services/tournaments-api', () => tournamentsApi);
vi.mock('../../../../src/features/team-entries/services/team-entries-api', () => entriesApi);
vi.mock('../../../../src/features/venues/services/venues-api', () => venuesApi);

const PATH = `/admin/leagues/${FAKE_ORGANIZATION_ID}/tournaments/${FAKE_TOURNAMENT_ID}/games`;

const LIONS = buildTeamEntry({
  id: 'entry-lions',
  team: { id: 'team-lions', name: 'Fake Lions', slug: 'fake-lions', colors: { primary: '#aa0000' } },
});
const BEARS = buildTeamEntry({
  id: 'entry-bears',
  team: { id: 'team-bears', name: 'Fake Bears', slug: 'fake-bears', colors: { primary: '#0000aa' } },
});
const BALLPARK = buildVenue({ id: 'venue-1', name: 'Fake Ballpark' });

let tournament: TournamentResponse;
let games: GameResponse[];

function serve() {
  tournamentsApi.fetchTournament.mockImplementation(() => Promise.resolve(tournament));
  gamesApi.fetchAllGames.mockImplementation(() => Promise.resolve([...games]));
  entriesApi.fetchAllTeamEntries.mockResolvedValue([LIONS, BEARS]);
  venuesApi.fetchVenuePage.mockImplementation((_client, _leagueId, { page }) =>
    Promise.resolve({ items: page === 1 ? [BALLPARK] : [], total: 1, page, limit: 100 }),
  );
  gamesApi.createGame.mockImplementation((_client, _leagueId, _tournamentId, body) =>
    Promise.resolve(
      buildGame({
        id: 'game-new',
        startDate: body.startDate,
        startTime: body.startTime,
        home: { entryId: LIONS.id, team: LIONS.team },
        away: { entryId: BEARS.id, team: BEARS.team },
      }),
    ),
  );
}

function signedInAs(role: 'board' | 'scorer' | 'manager') {
  const membership =
    role === 'manager'
      ? buildMembership({ role, scope: { type: 'team', id: 'team-lions' } })
      : buildMembership({ role });
  return createFakeSession({ me: buildMe({ memberships: [membership] }) }).controller;
}

async function openForm(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: 'Nuevo partido' }));
  return screen.findByRole('heading', { level: 2, name: 'Nuevo partido' });
}

async function fillForm(user: ReturnType<typeof userEvent.setup>, date = '2027-03-07') {
  await user.selectOptions(screen.getByLabelText('Equipo local'), 'Fake Lions');
  await user.selectOptions(screen.getByLabelText('Equipo visitante'), 'Fake Bears');
  await user.type(screen.getByLabelText('Fecha'), date);
  await user.type(screen.getByLabelText('Hora'), '10:00');
  await user.selectOptions(screen.getByLabelText('Estadio'), 'Fake Ballpark');
}

describe('tournament games page', () => {
  beforeEach(() => {
    tournament = buildTournament({ startsOn: '2027-03-01', endsOn: '2027-07-31' });
    games = [];
    serve();
  });

  afterEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    document.documentElement.lang = '';
    document.title = '';
  });

  it('groups the games by league date, each with its time, teams, venue and status in text', async () => {
    games = [
      buildGame({ id: 'late', startDate: '2027-03-14', startTime: '09:00', status: 'postponed' }),
      buildGame({ id: 'early', startTime: '08:30' }),
    ];
    renderAppRoute(PATH, 'es', signedInAs('scorer'));

    expect(await screen.findByRole('heading', { level: 1, name: 'Partidos de Fake Aluminum Cup' })).toBeInTheDocument();
    const days = screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent);
    expect(days).toEqual(['7 de marzo de 2027', '14 de marzo de 2027']);
    const firstDay = screen.getByRole('list', { name: '7 de marzo de 2027' });
    const item = within(firstDay).getByRole('listitem');
    expect(item).toHaveTextContent('08:30');
    expect(item).toHaveTextContent('Programado');
    expect(item).toHaveTextContent('LocalFake Lions');
    expect(item).toHaveTextContent('VisitanteFake Bears');
    expect(item).toHaveTextContent('Estadio: Fake Ballpark');
    expect(
      within(screen.getByRole('list', { name: '14 de marzo de 2027' })).getByText('Pospuesto'),
    ).toBeInTheDocument();
  });

  it.each(['scorer', 'manager'] as const)('shows a %s the list without "Nuevo partido"', async (role) => {
    games = [buildGame()];
    renderAppRoute(PATH, 'es', signedInAs(role));

    expect(await screen.findByText(/solo la directiva puede programarlos/)).toBeInTheDocument();
    expect(screen.getByRole('list', { name: '7 de marzo de 2027' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Nuevo partido' })).not.toBeInTheDocument();
    expect(entriesApi.fetchAllTeamEntries).not.toHaveBeenCalled();
    expect(venuesApi.fetchVenuePage).not.toHaveBeenCalled();
  });

  it('shows the empty state, and invites the board to schedule the first game', async () => {
    renderAppRoute(PATH, 'es', signedInAs('board'));

    expect(
      await screen.findByText('Aún no hay partidos programados en este torneo. Programa el primero.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Nuevo partido' })).toBeInTheDocument();
  });

  it('offers the board the registered teams, disabling the other side, and only active venues', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await openForm(user);

    await user.selectOptions(screen.getByLabelText('Equipo local'), 'Fake Lions');

    const away = screen.getByLabelText('Equipo visitante');
    expect(within(away).getByRole('option', { name: 'Fake Lions' })).toBeDisabled();
    expect(within(away).getByRole('option', { name: 'Fake Bears' })).toBeEnabled();
    expect(screen.getByLabelText('Fecha')).toHaveAttribute('type', 'date');
    expect(screen.getByLabelText('Fecha')).toHaveAttribute('min', '2027-03-01');
    expect(screen.getByLabelText('Hora')).toHaveAttribute('type', 'time');
    expect(venuesApi.fetchVenuePage).toHaveBeenCalledWith(
      expect.anything(),
      FAKE_ORGANIZATION_ID,
      expect.objectContaining({ filter: 'active' }),
      expect.anything(),
    );
  });

  it('schedules a game, shows it in its day and announces it', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await openForm(user);
    await fillForm(user);

    await user.click(screen.getByRole('button', { name: 'Programar partido' }));

    expect(await screen.findByText('Se programó el partido Fake Lions vs. Fake Bears.')).toBeInTheDocument();
    expect(gamesApi.createGame).toHaveBeenCalledWith(expect.anything(), FAKE_ORGANIZATION_ID, FAKE_TOURNAMENT_ID, {
      homeEntryId: LIONS.id,
      awayEntryId: BEARS.id,
      startDate: '2027-03-07',
      startTime: '10:00',
      venueId: BALLPARK.id,
    });
    const item = within(screen.getByRole('list', { name: '7 de marzo de 2027' })).getByRole('listitem');
    expect(item).toHaveTextContent('10:00');
    expect(item).toHaveTextContent('Programado');
  });

  it('checks the date against the tournament before sending', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await openForm(user);
    await fillForm(user, '2027-08-01');

    await user.click(screen.getByRole('button', { name: 'Programar partido' }));

    expect(
      await screen.findByText(/La fecha debe estar entre el 1 de marzo de 2027 y el 31 de julio de 2027/),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Fecha')).toHaveFocus();
    expect(gamesApi.createGame).not.toHaveBeenCalled();
  });

  it.each([
    ['VENUE_INACTIVE', 409, /El estadio está desactivado/],
    ['GAME_DATE_OUTSIDE_TOURNAMENT', 400, /fuera de las fechas del torneo/],
    ['TOURNAMENT_CLOSED', 409, /ya no acepta cambios/],
  ])('shows the text of %s and keeps the form open', async (code, status, text) => {
    gamesApi.createGame.mockRejectedValue(new ApiError({ status, code }));
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await openForm(user);
    await fillForm(user);

    await user.click(screen.getByRole('button', { name: 'Programar partido' }));

    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Programar partido' })).toBeEnabled();
  });

  describe('double booking', () => {
    const CLASH_ID = '665f1c2a9b1e8a00dddd0001';
    const OTHER_TOURNAMENT_ID = '665f1c2a9b1e8a00cccc0002';

    async function submitRejectedWith(error: ApiError) {
      gamesApi.createGame.mockRejectedValue(error);
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', signedInAs('board'));
      await openForm(user);
      await fillForm(user);
      await user.click(screen.getByRole('button', { name: 'Programar partido' }));
      return user;
    }

    it('says the team is busy, links to the clashing game and moves the focus to it', async () => {
      games = [buildGame({ id: CLASH_ID, startTime: '09:00' })];
      const user = await submitRejectedWith(
        new ApiError({
          status: 409,
          code: 'GAME_TEAM_BUSY',
          details: { gameId: CLASH_ID, tournamentId: FAKE_TOURNAMENT_ID },
        }),
      );

      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent('Uno de los equipos ya tiene un partido a menos de 2 horas de esta hora.');
      const link = within(alert).getByRole('link', { name: 'Ver partido' });
      expect(link).toHaveAttribute('href', `${PATH}#game-${CLASH_ID}`);
      await user.click(link);

      await waitFor(() => {
        expect(document.getElementById(`game-${CLASH_ID}`)).toHaveFocus();
      });
      expect(screen.getByRole('button', { name: 'Programar partido' })).toBeEnabled();
    });

    it('moves the focus to the clashing game again each time the link is followed', async () => {
      games = [buildGame({ id: CLASH_ID, startTime: '09:00' })];
      const user = await submitRejectedWith(
        new ApiError({
          status: 409,
          code: 'GAME_TEAM_BUSY',
          details: { gameId: CLASH_ID, tournamentId: FAKE_TOURNAMENT_ID },
        }),
      );
      const link = within(await screen.findByRole('alert')).getByRole('link', { name: 'Ver partido' });
      await user.click(link);
      await waitFor(() => {
        expect(document.getElementById(`game-${CLASH_ID}`)).toHaveFocus();
      });
      screen.getByLabelText('Hora').focus();

      await user.click(link);

      await waitFor(() => {
        expect(document.getElementById(`game-${CLASH_ID}`)).toHaveFocus();
      });
    });

    it('links a venue clash to the games of the other tournament', async () => {
      await submitRejectedWith(
        new ApiError({
          status: 409,
          code: 'GAME_VENUE_BUSY',
          details: { gameId: CLASH_ID, tournamentId: OTHER_TOURNAMENT_ID },
        }),
      );

      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent('El estadio ya tiene un partido a menos de 2 horas de esta hora');
      expect(within(alert).getByRole('link', { name: 'Ver partido' })).toHaveAttribute(
        'href',
        `/admin/leagues/${FAKE_ORGANIZATION_ID}/tournaments/${OTHER_TOURNAMENT_ID}/games#game-${CLASH_ID}`,
      );
    });

    it('shows the busy text without a link when the API names no clashing game', async () => {
      await submitRejectedWith(new ApiError({ status: 409, code: 'GAME_VENUE_BUSY' }));

      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent(/El estadio ya tiene un partido/);
      expect(within(alert).queryByRole('link')).not.toBeInTheDocument();
    });

    it('does not move the focus for an address hash that is not a game anchor', async () => {
      games = [buildGame({ id: CLASH_ID })];
      renderAppRoute(`${PATH}#${CLASH_ID}`, 'es', signedInAs('scorer'));

      const item = await waitFor(() => {
        const found = document.getElementById(`game-${CLASH_ID}`);
        expect(found).not.toBeNull();
        return found;
      });

      expect(item).not.toHaveFocus();
    });

    it('moves the focus to the game named by the address', async () => {
      games = [buildGame({ id: CLASH_ID })];
      renderAppRoute(`${PATH}#game-${CLASH_ID}`, 'es', signedInAs('scorer'));

      await waitFor(() => {
        expect(document.getElementById(`game-${CLASH_ID}`)).toHaveFocus();
      });
    });
  });

  it('shows a finished tournament with a notice and without "Nuevo partido"', async () => {
    tournament = buildTournament({ status: 'finished' });
    renderAppRoute(PATH, 'es', signedInAs('board'));

    expect(
      await screen.findByText('El torneo está terminado: ya no se pueden programar partidos.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Nuevo partido' })).not.toBeInTheDocument();
  });

  it('says why a game cannot be scheduled without two registered teams', async () => {
    entriesApi.fetchAllTeamEntries.mockResolvedValue([LIONS]);
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));

    await openForm(user);

    expect(screen.getByText(/Hacen falta al menos dos equipos inscritos/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Equipo local')).not.toBeInTheDocument();
  });

  it('shows the error of the load with a retry', async () => {
    gamesApi.fetchAllGames.mockRejectedValueOnce(new ApiError({ status: 404, code: 'TOURNAMENT_NOT_FOUND' }));
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('scorer'));

    expect(await screen.findByText(/No encontramos el torneo/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Intentar de nuevo' }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1, name: 'Partidos de Fake Aluminum Cup' })).toBeInTheDocument();
    });
  });
});
