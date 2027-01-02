import type {
  GameParticipantsResponse,
  ChangeGameStatusRequest,
  CreateGameRequest,
  GameResponse,
  ScorerResponse,
  UpdateGameRequest,
  TeamEntryResponse,
  TournamentResponse,
  UmpireResponse,
  VenueResponse,
} from '@baseball-tournaments/contracts/baseball';
import type { PaginatedResponse } from '@baseball-tournaments/contracts/core';
import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../../../src/core/http/api-error';
import type { UmpirePageQuery } from '../../../../src/features/umpires/services/umpires-api';
import type { VenuePageQuery } from '../../../../src/features/venues/services/venues-api';
import { renderAppRoute } from '../../../app/render-app-route';
import { buildGame } from '../../../builders/game-response';
import { buildMe, buildMembership, FAKE_ORGANIZATION_ID } from '../../../builders/me-response';
import { buildTeamEntry } from '../../../builders/team-entry-response';
import { buildTournament, FAKE_TOURNAMENT_ID } from '../../../builders/tournament-response';
import { buildUmpire } from '../../../builders/umpire-response';
import { buildVenue } from '../../../builders/venue-response';
import { createFakeSession } from '../../../helpers/fake-session';

const gamesApi = vi.hoisted(() => ({
  fetchAllGames: vi.fn<(client: unknown, leagueId: string, tournamentId: string) => Promise<GameResponse[]>>(),
  createGame:
    vi.fn<
      (client: unknown, leagueId: string, tournamentId: string, body: CreateGameRequest) => Promise<GameResponse>
    >(),
  updateGame:
    vi.fn<
      (
        client: unknown,
        leagueId: string,
        tournamentId: string,
        gameId: string,
        body: UpdateGameRequest,
      ) => Promise<GameResponse>
    >(),
  changeGameStatus:
    vi.fn<
      (
        client: unknown,
        leagueId: string,
        tournamentId: string,
        gameId: string,
        body: ChangeGameStatusRequest,
      ) => Promise<GameResponse>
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

const umpiresApi = vi.hoisted(() => ({
  fetchUmpirePage:
    vi.fn<(client: unknown, leagueId: string, query: UmpirePageQuery) => Promise<PaginatedResponse<UmpireResponse>>>(),
}));

const scorersApi = vi.hoisted(() => ({
  fetchScorers: vi.fn<(client: unknown, leagueId: string, signal?: AbortSignal) => Promise<ScorerResponse[]>>(),
}));

// The real routes and page, with the API calls replaced: no network.
vi.mock('../../../../src/features/games/services/games-api', () => gamesApi);
vi.mock('../../../../src/features/tournaments/services/tournaments-api', () => tournamentsApi);
vi.mock('../../../../src/features/team-entries/services/team-entries-api', () => entriesApi);
vi.mock('../../../../src/features/venues/services/venues-api', () => venuesApi);
vi.mock('../../../../src/features/umpires/services/umpires-api', () => umpiresApi);
vi.mock('../../../../src/features/scorers/services/scorers-api', () => scorersApi);

const reviewApi = vi.hoisted(() => ({
  fetchGameParticipants: vi.fn<(...args: unknown[]) => Promise<GameParticipantsResponse>>(),
}));
vi.mock('../../../../src/features/game-review/services/game-review-api', () => reviewApi);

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
const UMPIRE_UNO = buildUmpire({ id: 'umpire-1', name: 'Fake Umpire Uno' });
const UMPIRE_DOS = buildUmpire({ id: 'umpire-2', name: 'Fake Umpire Dos' });
const SCORER_UNO: ScorerResponse = {
  userId: '665f1c2a9b1e8a00cccc0001',
  displayName: 'Fake Scorer Uno',
  email: 'scorer.uno@example.test',
};
/** A scorer without a display name: the select shows the email. */
const SCORER_DOS: ScorerResponse = { userId: '665f1c2a9b1e8a00cccc0002', email: 'scorer.dos@example.test' };

/** The active umpires the API lists (only active ones: the page asks for `filter: 'active'`). */
let activeUmpires: UmpireResponse[];

let tournament: TournamentResponse;
let games: GameResponse[];

function serve() {
  tournamentsApi.fetchTournament.mockImplementation(() => Promise.resolve(tournament));
  gamesApi.fetchAllGames.mockImplementation(() => Promise.resolve([...games]));
  entriesApi.fetchAllTeamEntries.mockResolvedValue([LIONS, BEARS]);
  venuesApi.fetchVenuePage.mockImplementation((_client, _leagueId, { page }) =>
    Promise.resolve({ items: page === 1 ? [BALLPARK] : [], total: 1, page, limit: 100 }),
  );
  umpiresApi.fetchUmpirePage.mockImplementation((_client, _leagueId, { page }) =>
    Promise.resolve({ items: page === 1 ? [...activeUmpires] : [], total: activeUmpires.length, page, limit: 100 }),
  );
  scorersApi.fetchScorers.mockResolvedValue([SCORER_UNO, SCORER_DOS]);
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
    activeUmpires = [UMPIRE_UNO, UMPIRE_DOS];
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
      within(screen.getByRole('list', { name: '14 de marzo de 2027' })).getByText('Pospuesto (fecha por definir)'),
    ).toBeInTheDocument();
  });

  it.each([
    ['submitted', 'es', 'Enviado'],
    ['returned', 'es', 'Devuelto'],
    ['published', 'es', 'Publicado'],
    ['submitted', 'en', 'Submitted'],
    ['returned', 'en', 'Returned'],
    ['published', 'en', 'Published'],
  ] as const)('shows a %s game with its badge in text (%s)', async (status, locale, text) => {
    games = [buildGame({ status })];
    renderAppRoute(PATH, locale, signedInAs('board'));

    const badge = await screen.findByText(text);

    expect(badge.closest('li')).toHaveTextContent('Fake Lions');
  });

  it.each([
    ['submitted', 'Enviado', 'bg-info', true],
    ['returned', 'Devuelto', 'bg-warning', true],
    ['published', 'Publicado', 'bg-primary', false],
  ] as const)('gives the %s badge a color with readable text', async (status, text, color, darkText) => {
    games = [buildGame({ status })];
    renderAppRoute(PATH, 'es', signedInAs('board'));

    const badge = await screen.findByText(text);

    expect(badge).toHaveClass(color);
    if (darkText) {
      expect(badge).toHaveClass('text-dark');
    } else {
      expect(badge).not.toHaveClass('text-dark');
    }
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

  describe('umpires', () => {
    const FOUR = ['Uno', 'Dos', 'Tres', 'Cuatro', 'Cinco'].map((name, index) =>
      buildUmpire({ id: `umpire-${String(index + 1)}`, name: `Fake Umpire ${name}` }),
    );

    function boardGame(overrides: Partial<GameResponse> = {}): GameResponse {
      return buildGame({
        id: 'game-1',
        home: { entryId: LIONS.id, team: LIONS.team },
        away: { entryId: BEARS.id, team: BEARS.team },
        venue: { id: BALLPARK.id, name: BALLPARK.name },
        ...overrides,
      });
    }

    async function openEdit(user: ReturnType<typeof userEvent.setup>) {
      await user.click(await screen.findByRole('button', { name: 'Editar Fake Lions vs. Fake Bears' }));
      return screen.findByRole('heading', { level: 2, name: 'Editar partido' });
    }

    it('shows every member the names of the umpires of a game', async () => {
      games = [
        boardGame({
          umpires: [
            { id: 'umpire-1', name: 'Fake Umpire Uno' },
            { id: 'umpire-2', name: 'Fake Umpire Dos' },
          ],
        }),
      ];
      renderAppRoute(PATH, 'es', signedInAs('scorer'));

      const item = within(await screen.findByRole('list', { name: '7 de marzo de 2027' })).getByRole('listitem');

      expect(item).toHaveTextContent('Árbitros: Fake Umpire Uno, Fake Umpire Dos');
      expect(umpiresApi.fetchUmpirePage).not.toHaveBeenCalled();
    });

    it('offers only the active umpires of the league and sends the chosen ones with the new game', async () => {
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', signedInAs('board'));
      await openForm(user);
      await fillForm(user);

      const picker = screen.getByRole('group', { name: 'Árbitros' });
      await user.click(within(picker).getByRole('checkbox', { name: 'Fake Umpire Dos' }));
      await user.click(within(picker).getByRole('checkbox', { name: 'Fake Umpire Uno' }));
      await user.click(screen.getByRole('button', { name: 'Programar partido' }));

      await screen.findByText('Se programó el partido Fake Lions vs. Fake Bears.');
      expect(umpiresApi.fetchUmpirePage).toHaveBeenCalledWith(
        expect.anything(),
        FAKE_ORGANIZATION_ID,
        expect.objectContaining({ filter: 'active' }),
        expect.anything(),
      );
      expect(within(picker).getAllByRole('checkbox')).toHaveLength(2);
      expect(gamesApi.createGame).toHaveBeenCalledWith(
        expect.anything(),
        FAKE_ORGANIZATION_ID,
        FAKE_TOURNAMENT_ID,
        expect.objectContaining({ umpireIds: ['umpire-2', 'umpire-1'] }),
      );
    });

    it('lets an umpire be chosen only once and at most four, disabling the rest', async () => {
      activeUmpires = FOUR;
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', signedInAs('board'));
      await openForm(user);
      const picker = screen.getByRole('group', { name: 'Árbitros' });

      for (const name of ['Uno', 'Dos', 'Tres', 'Cuatro']) {
        await user.click(within(picker).getByRole('checkbox', { name: `Fake Umpire ${name}` }));
      }

      expect(within(picker).getByRole('checkbox', { name: 'Fake Umpire Cinco' })).toBeDisabled();
      expect(within(picker).getByRole('checkbox', { name: 'Fake Umpire Uno' })).toBeChecked();
      expect(picker).toHaveAccessibleDescription(/Elegidos: 4 de 4/);
    });

    it('says how to get umpires when the league has no active one, without blocking the game', async () => {
      activeUmpires = [];
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', signedInAs('board'));
      await openForm(user);

      expect(
        within(screen.getByRole('group', { name: 'Árbitros' })).getByText(/No hay árbitros activos/),
      ).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Programar partido' })).toBeEnabled();
    });

    it('keeps a deactivated umpire of the game, marked, and lets it be removed without a reason', async () => {
      games = [boardGame({ umpires: [{ id: 'umpire-old', name: 'Fake Umpire Viejo' }] })];
      gamesApi.updateGame.mockImplementation(() => Promise.resolve(boardGame({ revision: 2 })));
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', signedInAs('board'));
      await openEdit(user);

      const kept = screen.getByRole('checkbox', { name: /Fake Umpire Viejo/ });
      expect(kept).toBeChecked();
      expect(kept).toHaveAccessibleName(/Desactivado: puede quedarse en este partido/);
      await user.click(kept);
      await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

      await screen.findByText('Se guardaron los cambios del partido Fake Lions vs. Fake Bears.');
      expect(gamesApi.updateGame).toHaveBeenCalledWith(
        expect.anything(),
        FAKE_ORGANIZATION_ID,
        FAKE_TOURNAMENT_ID,
        'game-1',
        { revision: 1, umpireIds: [] },
      );
    });

    it('counts a kept deactivated umpire toward the limit of four', async () => {
      activeUmpires = FOUR;
      games = [boardGame({ umpires: [{ id: 'umpire-old', name: 'Fake Umpire Viejo' }] })];
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', signedInAs('board'));
      await openEdit(user);
      const picker = screen.getByRole('group', { name: 'Árbitros' });

      for (const name of ['Uno', 'Dos', 'Tres']) {
        await user.click(within(picker).getByRole('checkbox', { name: `Fake Umpire ${name}` }));
      }

      expect(within(picker).getByRole('checkbox', { name: 'Fake Umpire Cuatro' })).toBeDisabled();
      expect(within(picker).getByRole('checkbox', { name: /Fake Umpire Viejo/ })).toBeEnabled();
      expect(picker).toHaveAccessibleDescription(/Elegidos: 4 de 4/);
    });

    it('moves the focus to the error when an edit of the umpires is refused', async () => {
      games = [boardGame()];
      gamesApi.updateGame.mockRejectedValue(new ApiError({ status: 409, code: 'UMPIRE_INACTIVE' }));
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', signedInAs('board'));
      await openEdit(user);
      await user.click(screen.getByRole('checkbox', { name: 'Fake Umpire Uno' }));

      await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent(/El árbitro está desactivado/);
      expect(alert.parentElement).toHaveFocus();
    });

    it.each([
      ['GAME_UMPIRE_BUSY', 409, /Uno de los árbitros ya tiene un partido a menos de 2 horas/],
      ['GAME_UMPIRES_INVALID', 400, /elige hasta 4 y no repitas a ninguno/],
      ['UMPIRE_INACTIVE', 409, /El árbitro está desactivado/],
      ['UMPIRE_NOT_FOUND', 404, /No encontramos al árbitro en esta liga/],
    ])('shows the text of %s and keeps the form open', async (code, status, text) => {
      gamesApi.createGame.mockRejectedValue(new ApiError({ status, code }));
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', signedInAs('board'));
      await openForm(user);
      await fillForm(user);
      await user.click(screen.getByRole('checkbox', { name: 'Fake Umpire Uno' }));

      await user.click(screen.getByRole('button', { name: 'Programar partido' }));

      expect(await screen.findByRole('alert')).toHaveTextContent(text);
      expect(screen.getByRole('button', { name: 'Programar partido' })).toBeEnabled();
    });

    it('links an umpire clash to the other game', async () => {
      const clashId = '665f1c2a9b1e8a00dddd0009';
      const otherTournamentId = '665f1c2a9b1e8a00cccc0009';
      gamesApi.createGame.mockRejectedValue(
        new ApiError({
          status: 409,
          code: 'GAME_UMPIRE_BUSY',
          details: { gameId: clashId, tournamentId: otherTournamentId, umpireId: 'umpire-1' },
        }),
      );
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', signedInAs('board'));
      await openForm(user);
      await fillForm(user);
      await user.click(screen.getByRole('checkbox', { name: 'Fake Umpire Uno' }));

      await user.click(screen.getByRole('button', { name: 'Programar partido' }));

      const alert = await screen.findByRole('alert');
      expect(alert.parentElement).toHaveFocus();
      expect(within(alert).getByRole('link', { name: 'Ver partido' })).toHaveAttribute(
        'href',
        `/admin/leagues/${FAKE_ORGANIZATION_ID}/tournaments/${otherTournamentId}/games#game-${clashId}`,
      );
    });

    it('shows the umpires in English', async () => {
      games = [boardGame({ umpires: [{ id: 'umpire-1', name: 'Fake Umpire Uno' }] })];
      renderAppRoute(PATH, 'en', signedInAs('board'));

      expect(await screen.findByText('Umpires: Fake Umpire Uno')).toBeInTheDocument();
    });
  });

  describe('scorers', () => {
    function boardGame(overrides: Partial<GameResponse> = {}): GameResponse {
      return buildGame({
        id: 'game-1',
        home: { entryId: LIONS.id, team: LIONS.team },
        away: { entryId: BEARS.id, team: BEARS.team },
        venue: { id: BALLPARK.id, name: BALLPARK.name },
        ...overrides,
      });
    }

    async function openEdit(user: ReturnType<typeof userEvent.setup>) {
      await user.click(await screen.findByRole('button', { name: 'Editar Fake Lions vs. Fake Bears' }));
      return screen.findByRole('heading', { level: 2, name: 'Editar partido' });
    }

    it.each(['scorer', 'manager'] as const)('never asks for the scorers as a %s', async (role) => {
      games = [boardGame()];
      renderAppRoute(PATH, 'es', signedInAs(role));

      await screen.findByRole('list', { name: '7 de marzo de 2027' });

      expect(scorersApi.fetchScorers).not.toHaveBeenCalled();
      expect(screen.queryByText(/Anotador/)).not.toBeInTheDocument();
    });

    it('offers the board the league scorers by name and email, with "Sin anotador" chosen', async () => {
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', signedInAs('board'));
      await openForm(user);

      const select = screen.getByRole('combobox', { name: 'Anotador' });

      expect(scorersApi.fetchScorers).toHaveBeenCalledWith(expect.anything(), FAKE_ORGANIZATION_ID, expect.anything());
      expect(select).toHaveValue('');
      expect(
        within(select)
          .getAllByRole('option')
          .map((option) => option.textContent),
      ).toEqual(['Sin anotador', 'Fake Scorer Uno (scorer.uno@example.test)', 'scorer.dos@example.test']);
      expect(select).toHaveAccessibleDescription(/Solo aparecen los anotadores activos de la liga/);
    });

    it('sends the chosen scorer with the new game and shows it in the list', async () => {
      gamesApi.createGame.mockImplementation(() => Promise.resolve(boardGame({ id: 'game-new', scorer: SCORER_UNO })));
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', signedInAs('board'));
      await openForm(user);
      await fillForm(user);

      await user.selectOptions(screen.getByRole('combobox', { name: 'Anotador' }), SCORER_UNO.userId);
      await user.click(screen.getByRole('button', { name: 'Programar partido' }));

      await screen.findByText('Se programó el partido Fake Lions vs. Fake Bears.');
      expect(gamesApi.createGame).toHaveBeenCalledWith(
        expect.anything(),
        FAKE_ORGANIZATION_ID,
        FAKE_TOURNAMENT_ID,
        expect.objectContaining({ scorerId: SCORER_UNO.userId }),
      );
      expect(screen.getByText('Anotador: Fake Scorer Uno')).toBeInTheDocument();
    });

    it('sends no scorer with a new game left without one', async () => {
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', signedInAs('board'));
      await openForm(user);
      await fillForm(user);

      await user.click(screen.getByRole('button', { name: 'Programar partido' }));

      await screen.findByText('Se programó el partido Fake Lions vs. Fake Bears.');
      expect(gamesApi.createGame.mock.calls[0]?.[3]).not.toHaveProperty('scorerId');
    });

    it('removes the scorer of a game with a null and no reason', async () => {
      games = [boardGame({ scorer: SCORER_UNO })];
      gamesApi.updateGame.mockImplementation(() => Promise.resolve(boardGame({ revision: 2 })));
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', signedInAs('board'));
      await openEdit(user);

      await user.selectOptions(screen.getByRole('combobox', { name: 'Anotador' }), 'Sin anotador');
      await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

      await screen.findByText('Se guardaron los cambios del partido Fake Lions vs. Fake Bears.');
      expect(gamesApi.updateGame).toHaveBeenCalledWith(
        expect.anything(),
        FAKE_ORGANIZATION_ID,
        FAKE_TOURNAMENT_ID,
        'game-1',
        { revision: 1, scorerId: null },
      );
      expect(screen.queryByText(/Anotador: /)).not.toBeInTheDocument();
    });

    it('keeps a game scorer who is no longer a scorer, marked, among the options', async () => {
      const former = {
        userId: '665f1c2a9b1e8a00cccc0009',
        displayName: 'Fake Scorer Viejo',
        email: 'viejo@example.test',
      };
      games = [boardGame({ scorer: former })];
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', signedInAs('board'));
      await openEdit(user);

      const select = screen.getByRole('combobox', { name: 'Anotador' });

      expect(select).toHaveValue(former.userId);
      expect(
        within(select).getByRole('option', {
          name: 'Fake Scorer Viejo (viejo@example.test), ya no es anotador de la liga',
        }),
      ).toBeInTheDocument();
    });

    it('shows a scorer only when the API sends it, as it does for the board', async () => {
      games = [boardGame({ scorer: SCORER_UNO })];
      renderAppRoute(PATH, 'es', signedInAs('board'));

      const item = within(await screen.findByRole('list', { name: '7 de marzo de 2027' })).getByRole('listitem');

      expect(item).toHaveTextContent('Anotador: Fake Scorer Uno');
    });

    it('shows the text of GAME_SCORER_INVALID and keeps the form open', async () => {
      gamesApi.createGame.mockRejectedValue(new ApiError({ status: 409, code: 'GAME_SCORER_INVALID' }));
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', signedInAs('board'));
      await openForm(user);
      await fillForm(user);
      await user.selectOptions(screen.getByRole('combobox', { name: 'Anotador' }), SCORER_UNO.userId);

      await user.click(screen.getByRole('button', { name: 'Programar partido' }));

      expect(await screen.findByRole('alert')).toHaveTextContent(/no es anotadora activa de la liga/);
      expect(screen.getByRole('button', { name: 'Programar partido' })).toBeEnabled();
    });

    it('shows the scorer field in English', async () => {
      const user = userEvent.setup();
      renderAppRoute(PATH, 'en', signedInAs('board'));
      await user.click(await screen.findByRole('button', { name: 'New game' }));

      const select = screen.getByRole('combobox', { name: 'Scorer' });

      expect(within(select).getByRole('option', { name: 'No scorer' })).toBeInTheDocument();
    });
  });

  describe('scorer of a returned game', () => {
    const FORMER: ScorerResponse = {
      userId: '665f1c2a9b1e8a00cccc0009',
      displayName: 'Fake Scorer Viejo',
      email: 'viejo@example.test',
    };

    function returnedGame(overrides: Partial<GameResponse> = {}): GameResponse {
      return buildGame({
        id: 'game-1',
        status: 'returned',
        revision: 3,
        home: { entryId: LIONS.id, team: LIONS.team },
        away: { entryId: BEARS.id, team: BEARS.team },
        venue: { id: BALLPARK.id, name: BALLPARK.name },
        scorer: FORMER,
        ...overrides,
      });
    }

    async function openDialog(user: ReturnType<typeof userEvent.setup>) {
      await user.click(await screen.findByRole('button', { name: 'Cambiar el anotador de Fake Lions vs. Fake Bears' }));
      return screen.findByRole('dialog', { name: 'Cambiar anotador' });
    }

    beforeEach(() => {
      games = [returnedGame()];
    });

    it('offers the board only "Cambiar anotador" on a returned game', async () => {
      renderAppRoute(PATH, 'es', signedInAs('board'));

      const item = within(await screen.findByRole('list', { name: '7 de marzo de 2027' })).getByRole('listitem');

      expect(
        within(item)
          .queryAllByRole('button')
          .map((button) => button.textContent),
      ).toEqual(['Cambiar anotador']);
    });

    it.each(['submitted', 'published', 'scheduled'] as const)(
      'offers no "Cambiar anotador" on a %s game',
      async (status) => {
        games = [returnedGame({ status })];
        renderAppRoute(PATH, 'es', signedInAs('board'));

        await screen.findByRole('list', { name: '7 de marzo de 2027' });

        expect(screen.queryByRole('button', { name: /Cambiar el anotador/ })).not.toBeInTheDocument();
      },
    );

    it.each(['scorer', 'manager'] as const)('offers no "Cambiar anotador" to a %s', async (role) => {
      renderAppRoute(PATH, 'es', signedInAs(role));

      await screen.findByRole('list', { name: '7 de marzo de 2027' });

      expect(screen.queryByRole('button', { name: /Cambiar el anotador/ })).not.toBeInTheDocument();
    });

    it('offers no "Cambiar anotador" in a finished tournament', async () => {
      tournament = buildTournament({ startsOn: '2027-03-01', endsOn: '2027-07-31', status: 'finished' });
      renderAppRoute(PATH, 'es', signedInAs('board'));

      await screen.findByRole('list', { name: '7 de marzo de 2027' });

      expect(screen.queryByRole('button', { name: /Cambiar el anotador/ })).not.toBeInTheDocument();
    });

    it('offers the active scorers and the current one, marked, without "Sin anotador"', async () => {
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', signedInAs('board'));
      const dialog = await openDialog(user);

      const select = within(dialog).getByRole('combobox', { name: 'Anotador' });

      expect(select).toHaveValue(FORMER.userId);
      expect(
        within(select)
          .getAllByRole('option')
          .map((option) => option.textContent),
      ).toEqual([
        'Fake Scorer Uno (scorer.uno@example.test)',
        'scorer.dos@example.test',
        'Fake Scorer Viejo (viejo@example.test), ya no es anotador de la liga',
      ]);
      expect(select).toHaveAccessibleDescription(/No hace falta motivo/);
    });

    it('sends only the revision and the new scorer, shows it and announces it', async () => {
      gamesApi.updateGame.mockImplementation(() => Promise.resolve(returnedGame({ revision: 4, scorer: SCORER_UNO })));
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', signedInAs('board'));
      const dialog = await openDialog(user);

      await user.selectOptions(within(dialog).getByRole('combobox', { name: 'Anotador' }), SCORER_UNO.userId);
      await user.click(within(dialog).getByRole('button', { name: 'Cambiar anotador' }));

      expect(
        await screen.findByText('Se cambió el anotador del partido Fake Lions vs. Fake Bears.'),
      ).toBeInTheDocument();
      expect(gamesApi.updateGame).toHaveBeenCalledWith(
        expect.anything(),
        FAKE_ORGANIZATION_ID,
        FAKE_TOURNAMENT_ID,
        'game-1',
        { revision: 3, scorerId: SCORER_UNO.userId },
      );
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(screen.getByText('Anotador: Fake Scorer Uno')).toBeInTheDocument();
    });

    it('closes without sending when the same scorer stays', async () => {
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', signedInAs('board'));
      const dialog = await openDialog(user);

      await user.click(within(dialog).getByRole('button', { name: 'Cambiar anotador' }));

      await waitFor(() => {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      });
      expect(gamesApi.updateGame).not.toHaveBeenCalled();
    });

    it('shows GAME_SCORER_INVALID in the dialog and keeps it open', async () => {
      gamesApi.updateGame.mockRejectedValue(new ApiError({ status: 409, code: 'GAME_SCORER_INVALID' }));
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', signedInAs('board'));
      const dialog = await openDialog(user);

      await user.selectOptions(within(dialog).getByRole('combobox', { name: 'Anotador' }), SCORER_UNO.userId);
      await user.click(within(dialog).getByRole('button', { name: 'Cambiar anotador' }));

      expect(await within(dialog).findByRole('alert')).toHaveTextContent(/no es anotadora activa de la liga/);
      expect(within(dialog).getByRole('button', { name: 'Cambiar anotador' })).toBeEnabled();
    });

    it('offers "Recargar" when someone else changed the game meanwhile', async () => {
      gamesApi.updateGame.mockRejectedValue(new ApiError({ status: 409, code: 'GAME_REVISION_CONFLICT' }));
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', signedInAs('board'));
      const dialog = await openDialog(user);

      await user.selectOptions(within(dialog).getByRole('combobox', { name: 'Anotador' }), SCORER_UNO.userId);
      await user.click(within(dialog).getByRole('button', { name: 'Cambiar anotador' }));

      expect(await within(dialog).findByRole('button', { name: 'Recargar' })).toBeInTheDocument();
      expect(within(dialog).queryByRole('button', { name: 'Cambiar anotador' })).not.toBeInTheDocument();
    });

    it('closes with "Volver" and returns the focus to the button that opened it', async () => {
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', signedInAs('board'));
      const dialog = await openDialog(user);

      await user.click(within(dialog).getByRole('button', { name: 'Volver' }));

      await waitFor(() => {
        expect(screen.getByRole('button', { name: 'Cambiar el anotador de Fake Lions vs. Fake Bears' })).toHaveFocus();
      });
      expect(gamesApi.updateGame).not.toHaveBeenCalled();
    });

    it('shows the change of the scorer in English', async () => {
      const user = userEvent.setup();
      renderAppRoute(PATH, 'en', signedInAs('board'));

      await user.click(await screen.findByRole('button', { name: 'Change the scorer of Fake Lions vs. Fake Bears' }));

      expect(await screen.findByRole('dialog', { name: 'Change scorer' })).toHaveTextContent(
        /continues the saved draft/,
      );
    });

    it('offers no "Cambiar anotador" in a cancelled tournament', async () => {
      tournament = buildTournament({ startsOn: '2027-03-01', endsOn: '2027-07-31', status: 'cancelled' });
      renderAppRoute(PATH, 'es', signedInAs('board'));

      await screen.findByRole('list', { name: '7 de marzo de 2027' });

      expect(screen.queryByRole('button', { name: /Cambiar el anotador/ })).not.toBeInTheDocument();
    });

    it('closes with Escape and returns the focus to the button that opened it', async () => {
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', signedInAs('board'));
      await openDialog(user);

      await user.keyboard('{Escape}');

      await waitFor(() => {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      });
      expect(screen.getByRole('button', { name: 'Cambiar el anotador de Fake Lions vs. Fake Bears' })).toHaveFocus();
      expect(gamesApi.updateGame).not.toHaveBeenCalled();
    });

    it('asks to choose a scorer when the game has none, without sending', async () => {
      const { scorer: _scorer, ...withoutScorer } = returnedGame();
      games = [withoutScorer];
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', signedInAs('board'));
      const dialog = await openDialog(user);
      const select = within(dialog).getByRole('combobox', { name: 'Anotador' });

      await user.click(within(dialog).getByRole('button', { name: 'Cambiar anotador' }));

      expect(select).toHaveValue('');
      expect(select).toHaveAttribute('aria-invalid', 'true');
      expect(select).toHaveFocus();
      expect(select).toHaveAccessibleDescription(/Elige el anotador que enviará el resultado/);
      expect(within(select).queryByRole('option', { name: 'Sin anotador' })).not.toBeInTheDocument();
      expect(gamesApi.updateGame).not.toHaveBeenCalled();
    });

    it('moves the focus to the error and reloads with "Recargar" after GAME_RESULT_LOCKED', async () => {
      gamesApi.updateGame.mockRejectedValue(new ApiError({ status: 409, code: 'GAME_RESULT_LOCKED' }));
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', signedInAs('board'));
      const dialog = await openDialog(user);
      await user.selectOptions(within(dialog).getByRole('combobox', { name: 'Anotador' }), SCORER_UNO.userId);
      await user.click(within(dialog).getByRole('button', { name: 'Cambiar anotador' }));
      const alert = await within(dialog).findByRole('alert');
      await waitFor(() => {
        expect(alert.parentElement).toHaveFocus();
      });

      await user.click(within(dialog).getByRole('button', { name: 'Recargar' }));

      await waitFor(() => {
        expect(gamesApi.fetchAllGames).toHaveBeenCalledTimes(2);
      });
    });

    it('disables its buttons while the change is being sent', async () => {
      gamesApi.updateGame.mockImplementation(() => new Promise(() => undefined));
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', signedInAs('board'));
      const dialog = await openDialog(user);
      await user.selectOptions(within(dialog).getByRole('combobox', { name: 'Anotador' }), SCORER_UNO.userId);

      await user.click(within(dialog).getByRole('button', { name: 'Cambiar anotador' }));

      expect(within(dialog).getByRole('button', { name: 'Volver' })).toBeDisabled();
      expect(within(dialog).queryByRole('button', { name: 'Cerrar' })).not.toBeInTheDocument();
      expect(gamesApi.updateGame).toHaveBeenCalledTimes(1);
    });
  });

  describe('editing', () => {
    const REASON = 'Fake reason: field maintenance';
    const CHANGE_AT = '2027-03-01T18:30:00.000Z';

    /** A game of the teams and venue the board's form knows. */
    function knownGame(overrides: Partial<GameResponse> = {}): GameResponse {
      return buildGame({
        id: 'game-1',
        home: { entryId: LIONS.id, team: LIONS.team },
        away: { entryId: BEARS.id, team: BEARS.team },
        venue: { id: BALLPARK.id, name: BALLPARK.name },
        ...overrides,
      });
    }

    const MOVED: Partial<GameResponse> = {
      revision: 2,
      startsAt: '2027-03-07T18:00:00.000Z',
      startTime: '12:00',
      changeHistory: [
        {
          at: CHANGE_AT,
          field: 'startsAt',
          from: '2027-03-07T16:00:00.000Z',
          to: '2027-03-07T18:00:00.000Z',
          reason: REASON,
        },
      ],
    };

    async function openEdit(user: ReturnType<typeof userEvent.setup>) {
      await user.click(await screen.findByRole('button', { name: 'Editar Fake Lions vs. Fake Bears' }));
      return screen.findByRole('heading', { level: 2, name: 'Editar partido' });
    }

    async function moveToNoon(user: ReturnType<typeof userEvent.setup>) {
      const time = screen.getByLabelText('Hora');
      await user.clear(time);
      await user.type(time, '12:00');
    }

    beforeEach(() => {
      games = [knownGame()];
      gamesApi.updateGame.mockImplementation(() => Promise.resolve(knownGame(MOVED)));
    });

    it('shows every member the history with league times, names and the reason, without "Editar"', async () => {
      games = [
        buildGame({
          changeHistory: [
            ...(MOVED.changeHistory ?? []),
            { at: CHANGE_AT, field: 'venueId', from: 'venue-gone', to: buildGame().venue.id, reason: REASON },
          ],
        }),
      ];
      renderAppRoute(PATH, 'es', signedInAs('scorer'));

      const summary = await screen.findByText('Historial de cambios (1)');
      const history = summary.closest('details');
      expect(history).not.toBeNull();
      const scope = within(history as HTMLElement);
      expect(scope.getByText('1 de marzo de 2027, 12:30')).toBeInTheDocument();
      expect(scope.getByText('Fecha y hora')).toBeInTheDocument();
      expect(scope.getByText('7 de marzo de 2027, 10:00 → 7 de marzo de 2027, 12:00')).toBeInTheDocument();
      expect(scope.getByText('Otro estadio → Fake Ballpark')).toBeInTheDocument();
      expect(scope.getByText(REASON)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Editar/ })).not.toBeInTheDocument();
    });

    it('writes the submission of the result in words, not as its stored code', async () => {
      games = [
        buildGame({
          status: 'submitted',
          changeHistory: [
            { at: CHANGE_AT, field: 'status', from: 'scheduled', to: 'submitted', reason: 'resultSubmitted' },
          ],
        }),
      ];
      renderAppRoute(PATH, 'es', signedInAs('board'));

      const summary = await screen.findByText('Historial de cambios (1)');

      const scope = within(summary.closest('details') as HTMLElement);
      expect(scope.getByText('El anotador envió el resultado a revisión')).toBeInTheDocument();
      expect(scope.queryByText('resultSubmitted')).not.toBeInTheDocument();
    });

    it('opens the form with the values of the game and a reason warned against personal data', async () => {
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', signedInAs('board'));

      await openEdit(user);

      expect(screen.getByLabelText('Equipo local')).toHaveValue(LIONS.id);
      expect(screen.getByLabelText('Equipo visitante')).toHaveValue(BEARS.id);
      expect(screen.getByLabelText('Fecha')).toHaveValue('2027-03-07');
      expect(screen.getByLabelText('Hora')).toHaveValue('10:00');
      expect(screen.getByLabelText('Estadio')).toHaveValue(BALLPARK.id);
      expect(screen.getByLabelText('Motivo del cambio')).toHaveAccessibleDescription(/no escribas datos personales/);
      expect(screen.queryByRole('button', { name: 'Nuevo partido' })).not.toBeInTheDocument();
    });

    it('asks for the reason of a new time before sending, and moves the focus to it', async () => {
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', signedInAs('board'));
      await openEdit(user);
      await moveToNoon(user);

      await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

      expect(await screen.findByText(/Escribe el motivo: cambiaste la fecha/)).toBeInTheDocument();
      expect(screen.getByLabelText('Motivo del cambio')).toHaveFocus();
      expect(gamesApi.updateGame).not.toHaveBeenCalled();
    });

    it('saves the new time with the reason, shows it in the list with its history and announces it', async () => {
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', signedInAs('board'));
      await openEdit(user);
      await moveToNoon(user);
      await user.type(screen.getByLabelText('Motivo del cambio'), REASON);

      await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

      expect(
        await screen.findByText('Se guardaron los cambios del partido Fake Lions vs. Fake Bears.'),
      ).toBeInTheDocument();
      expect(gamesApi.updateGame).toHaveBeenCalledWith(
        expect.anything(),
        FAKE_ORGANIZATION_ID,
        FAKE_TOURNAMENT_ID,
        'game-1',
        { revision: 1, startDate: '2027-03-07', startTime: '12:00', reason: REASON },
      );
      const item = within(screen.getByRole('list', { name: '7 de marzo de 2027' })).getAllByRole('listitem')[0];
      expect(item).toHaveTextContent('12:00');
      expect(item).toHaveTextContent('Historial de cambios (1)');
    });

    it('closes without sending when nothing changed', async () => {
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', signedInAs('board'));
      await openEdit(user);

      await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

      await waitFor(() => {
        expect(screen.queryByRole('heading', { level: 2, name: 'Editar partido' })).not.toBeInTheDocument();
      });
      expect(gamesApi.updateGame).not.toHaveBeenCalled();
    });

    it('says someone else changed the game and reloads it with "Recargar"', async () => {
      gamesApi.updateGame.mockRejectedValue(new ApiError({ status: 409, code: 'GAME_REVISION_CONFLICT' }));
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', signedInAs('board'));
      await openEdit(user);
      await moveToNoon(user);
      await user.type(screen.getByLabelText('Motivo del cambio'), REASON);
      await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

      expect(await screen.findByText(/Alguien más cambió este partido/)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Guardar cambios' })).not.toBeInTheDocument();
      games = [knownGame(MOVED)];
      await user.click(screen.getByRole('button', { name: 'Recargar' }));

      expect(await screen.findByText('Historial de cambios (1)')).toBeInTheDocument();
      expect(gamesApi.fetchAllGames).toHaveBeenCalledTimes(2);
      expect(screen.queryByRole('heading', { level: 2, name: 'Editar partido' })).not.toBeInTheDocument();
    });

    it('shows a GAME_REASON_REQUIRED of the API next to the reason', async () => {
      gamesApi.updateGame.mockRejectedValue(new ApiError({ status: 400, code: 'GAME_REASON_REQUIRED' }));
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', signedInAs('board'));
      await openEdit(user);
      await moveToNoon(user);
      await user.type(screen.getByLabelText('Motivo del cambio'), REASON);

      await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

      expect(await screen.findByText(/Escribe el motivo: cambiaste la fecha/)).toBeInTheDocument();
      expect(screen.getByLabelText('Motivo del cambio')).toHaveFocus();
    });

    it('offers "Recargar" instead of saving when the result of the game was submitted meanwhile', async () => {
      gamesApi.updateGame.mockRejectedValue(new ApiError({ status: 409, code: 'GAME_RESULT_LOCKED' }));
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', signedInAs('board'));
      await openEdit(user);
      await moveToNoon(user);
      await user.type(screen.getByLabelText('Motivo del cambio'), REASON);

      await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

      expect(await screen.findByText(/ya tiene un resultado enviado o publicado/)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Recargar' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Guardar cambios' })).not.toBeInTheDocument();
    });

    it('offers "Recargar" instead of saving when the game was cancelled meanwhile', async () => {
      gamesApi.updateGame.mockRejectedValue(new ApiError({ status: 409, code: 'GAME_CANCELLED' }));
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', signedInAs('board'));
      await openEdit(user);
      await moveToNoon(user);
      await user.type(screen.getByLabelText('Motivo del cambio'), REASON);

      await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

      expect(await screen.findByRole('button', { name: 'Recargar' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Guardar cambios' })).not.toBeInTheDocument();
    });

    it('asks for the reason when only the date changes', async () => {
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', signedInAs('board'));
      await openEdit(user);
      const date = screen.getByLabelText('Fecha');
      await user.clear(date);
      await user.type(date, '2027-03-08');

      await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

      expect(await screen.findByText(/Escribe el motivo: cambiaste la fecha/)).toBeInTheDocument();
      expect(gamesApi.updateGame).not.toHaveBeenCalled();
    });

    it.each(['finished', 'cancelled'] as const)('offers no "Editar" in a %s tournament', async (status) => {
      tournament = buildTournament({ status, startsOn: '2027-03-01', endsOn: '2027-07-31' });
      renderAppRoute(PATH, 'es', signedInAs('board'));

      expect(await screen.findByText('Fake Lions')).toBeInTheDocument();

      expect(screen.queryByRole('button', { name: /^Editar/ })).not.toBeInTheDocument();
    });

    it('lists the edits newest first, each with its own reason', async () => {
      games = [
        knownGame({
          changeHistory: [
            {
              at: '2027-03-01T18:30:00.000Z',
              field: 'venueId',
              from: 'venue-gone',
              to: BALLPARK.id,
              reason: 'Fake first',
            },
            {
              at: '2027-03-02T18:30:00.000Z',
              field: 'startsAt',
              from: '2027-03-07T16:00:00.000Z',
              to: '2027-03-07T18:00:00.000Z',
              reason: 'Fake second',
            },
          ],
        }),
      ];
      renderAppRoute(PATH, 'es', signedInAs('scorer'));

      const summary = await screen.findByText('Historial de cambios (2)');

      const items = within(summary.closest('details') as HTMLElement).getAllByRole('listitem');
      expect(items).toHaveLength(2);
      expect(items[0]).toHaveTextContent('Fake second');
      expect(items[1]).toHaveTextContent('Fake first');
    });

    it('offers no "Editar" for a cancelled game', async () => {
      games = [knownGame({ status: 'cancelled' })];
      renderAppRoute(PATH, 'es', signedInAs('board'));

      expect(await screen.findByText('Cancelado')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Editar/ })).not.toBeInTheDocument();
    });

    it('keeps the venue of the game among the options although it is no longer active', async () => {
      games = [knownGame({ venue: { id: 'venue-old', name: 'Fake Old Field' } })];
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', signedInAs('board'));

      await openEdit(user);

      expect(screen.getByLabelText('Estadio')).toHaveValue('venue-old');
      expect(
        within(screen.getByLabelText('Estadio')).getByRole('option', { name: 'Fake Old Field' }),
      ).toBeInTheDocument();
    });
  });

  describe('status changes', () => {
    const REASON = 'Fake: lluvia';

    function boardGame(overrides: Partial<GameResponse> = {}): GameResponse {
      return buildGame({
        id: 'game-1',
        home: { entryId: LIONS.id, team: LIONS.team },
        away: { entryId: BEARS.id, team: BEARS.team },
        venue: { id: BALLPARK.id, name: BALLPARK.name },
        ...overrides,
      });
    }

    function actionsOf(): string[] {
      const [item] = within(screen.getByRole('list', { name: '7 de marzo de 2027' })).getAllByRole('listitem');
      if (item === undefined) throw new Error('expected a game in the list');
      return within(item)
        .queryAllByRole('button')
        .map((button) => button.textContent);
    }

    beforeEach(() => {
      games = [boardGame()];
      gamesApi.changeGameStatus.mockImplementation((_client, _league, _tournament, _id, body) =>
        Promise.resolve(
          boardGame({
            status: body.status,
            revision: 2,
            changeHistory: [
              {
                at: '2027-03-01T18:30:00.000Z',
                field: 'status',
                from: 'scheduled',
                to: body.status,
                reason: body.reason,
              },
            ],
          }),
        ),
      );
    });

    it.each([
      ['scheduled', ['Editar', 'Posponer', 'Cancelar']],
      ['postponed', ['Editar', 'Reprogramar', 'Cancelar']],
      ['cancelled', []],
      ['submitted', []],
      ['returned', ['Cambiar anotador']],
      // A published game only offers its players; a submitted one offers "Revisar", a link.
      ['published', ['Ver jugadores']],
    ] as const)('offers the board the changes a %s game allows', async (status, actions) => {
      games = [boardGame({ status })];
      renderAppRoute(PATH, 'es', signedInAs('board'));

      await screen.findByRole('list', { name: '7 de marzo de 2027' });

      expect(actionsOf()).toEqual(actions);
    });

    it('offers no status change to a scorer', async () => {
      renderAppRoute(PATH, 'es', signedInAs('scorer'));

      await screen.findByRole('list', { name: '7 de marzo de 2027' });

      expect(actionsOf()).toEqual([]);
    });

    it('postpones after asking for the reason, shows the badge and announces it', async () => {
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', signedInAs('board'));
      await user.click(await screen.findByRole('button', { name: 'Posponer Fake Lions vs. Fake Bears' }));
      const dialog = screen.getByRole('dialog', { name: 'Posponer partido' });

      await user.click(within(dialog).getByRole('button', { name: 'Sí, posponer' }));
      expect(within(dialog).getByText('Escribe el motivo del cambio.')).toBeInTheDocument();
      expect(within(dialog).getByLabelText('Motivo')).toHaveFocus();
      expect(within(dialog).getByLabelText('Motivo')).toHaveAccessibleDescription(/no escribas datos personales/);
      await user.type(within(dialog).getByLabelText('Motivo'), REASON);
      await user.click(within(dialog).getByRole('button', { name: 'Sí, posponer' }));

      expect(await screen.findByText('Se pospuso el partido Fake Lions vs. Fake Bears.')).toBeInTheDocument();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(screen.getByText('Pospuesto (fecha por definir)')).toBeInTheDocument();
      expect(gamesApi.changeGameStatus).toHaveBeenCalledWith(
        expect.anything(),
        FAKE_ORGANIZATION_ID,
        FAKE_TOURNAMENT_ID,
        'game-1',
        { revision: 1, status: 'postponed', reason: REASON },
      );
      expect(screen.getByText('Programado → Pospuesto')).toBeInTheDocument();
    });

    it('closes with "Volver" without sending and returns the focus to the button that opened it', async () => {
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', signedInAs('board'));
      const trigger = await screen.findByRole('button', { name: 'Cancelar Fake Lions vs. Fake Bears' });
      await user.click(trigger);
      const dialog = screen.getByRole('dialog', { name: 'Cancelar partido' });
      expect(within(dialog).getByText(/Cancelar es definitivo/)).toBeInTheDocument();

      await user.click(within(dialog).getByRole('button', { name: 'Volver' }));

      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(trigger).toHaveFocus();
      expect(gamesApi.changeGameStatus).not.toHaveBeenCalled();
    });

    it('closes with Escape', async () => {
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', signedInAs('board'));
      await user.click(await screen.findByRole('button', { name: 'Posponer Fake Lions vs. Fake Bears' }));

      await user.keyboard('{Escape}');

      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('reschedules a postponed game with a new date and time, keeping its venue', async () => {
      games = [boardGame({ status: 'postponed' })];
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', signedInAs('board'));
      await user.click(await screen.findByRole('button', { name: 'Reprogramar Fake Lions vs. Fake Bears' }));
      const dialog = screen.getByRole('dialog', { name: 'Reprogramar partido' });
      expect(within(dialog).getByLabelText('Estadio')).toHaveValue(BALLPARK.id);

      await user.click(within(dialog).getByRole('button', { name: 'Reprogramar' }));
      expect(within(dialog).getByLabelText('Fecha')).toHaveFocus();
      await user.type(within(dialog).getByLabelText('Fecha'), '2027-03-14');
      await user.type(within(dialog).getByLabelText('Hora'), '10:00');
      await user.type(within(dialog).getByLabelText('Motivo'), 'Fake reason: new date agreed');
      await user.click(within(dialog).getByRole('button', { name: 'Reprogramar' }));

      expect(await screen.findByText('Se reprogramó el partido Fake Lions vs. Fake Bears.')).toBeInTheDocument();
      expect(gamesApi.changeGameStatus).toHaveBeenCalledWith(
        expect.anything(),
        FAKE_ORGANIZATION_ID,
        FAKE_TOURNAMENT_ID,
        'game-1',
        {
          revision: 1,
          status: 'scheduled',
          reason: 'Fake reason: new date agreed',
          startDate: '2027-03-14',
          startTime: '10:00',
        },
      );
    });

    it('says someone else changed the game and reloads it with "Recargar"', async () => {
      gamesApi.changeGameStatus.mockRejectedValue(new ApiError({ status: 409, code: 'GAME_REVISION_CONFLICT' }));
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', signedInAs('board'));
      await user.click(await screen.findByRole('button', { name: 'Posponer Fake Lions vs. Fake Bears' }));
      const dialog = screen.getByRole('dialog', { name: 'Posponer partido' });
      await user.type(within(dialog).getByLabelText('Motivo'), REASON);
      await user.click(within(dialog).getByRole('button', { name: 'Sí, posponer' }));

      expect(await within(dialog).findByText(/Alguien más cambió este partido/)).toBeInTheDocument();
      expect(within(dialog).queryByRole('button', { name: 'Sí, posponer' })).not.toBeInTheDocument();
      games = [boardGame({ status: 'cancelled' })];
      await user.click(within(dialog).getByRole('button', { name: 'Recargar' }));

      expect(await screen.findByText('Cancelado')).toBeInTheDocument();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(gamesApi.fetchAllGames).toHaveBeenCalledTimes(2);
    });

    it('says the result is in progress and offers "Recargar" when it was submitted meanwhile', async () => {
      gamesApi.changeGameStatus.mockRejectedValue(new ApiError({ status: 409, code: 'GAME_RESULT_LOCKED' }));
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', signedInAs('board'));
      await user.click(await screen.findByRole('button', { name: 'Cancelar Fake Lions vs. Fake Bears' }));
      const dialog = screen.getByRole('dialog', { name: 'Cancelar partido' });
      await user.type(within(dialog).getByLabelText('Motivo'), REASON);
      await user.click(within(dialog).getByRole('button', { name: 'Sí, cancelar el partido' }));

      expect(await within(dialog).findByText(/ya tiene un resultado enviado o publicado/)).toBeInTheDocument();
      expect(within(dialog).queryByRole('button', { name: 'Sí, cancelar el partido' })).not.toBeInTheDocument();
      games = [boardGame({ status: 'submitted' })];
      await user.click(within(dialog).getByRole('button', { name: 'Recargar' }));

      expect(await screen.findByText('Enviado')).toBeInTheDocument();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(actionsOf()).toEqual([]);
    });

    it('shows a busy reschedule in the dialog and keeps it open', async () => {
      games = [boardGame({ status: 'postponed' })];
      gamesApi.changeGameStatus.mockRejectedValue(new ApiError({ status: 409, code: 'GAME_VENUE_BUSY' }));
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', signedInAs('board'));
      await user.click(await screen.findByRole('button', { name: 'Reprogramar Fake Lions vs. Fake Bears' }));
      const dialog = screen.getByRole('dialog', { name: 'Reprogramar partido' });
      await user.type(within(dialog).getByLabelText('Fecha'), '2027-03-14');
      await user.type(within(dialog).getByLabelText('Hora'), '10:00');
      await user.type(within(dialog).getByLabelText('Motivo'), 'Fake reason');

      await user.click(within(dialog).getByRole('button', { name: 'Reprogramar' }));

      expect(await within(dialog).findByText(/El estadio ya tiene un partido/)).toBeInTheDocument();
      expect(within(dialog).getByRole('button', { name: 'Reprogramar' })).toBeEnabled();
    });

    it.each(['finished', 'cancelled'] as const)('offers no status change in a %s tournament', async (status) => {
      tournament = buildTournament({ status, startsOn: '2027-03-01', endsOn: '2027-07-31' });
      renderAppRoute(PATH, 'es', signedInAs('board'));

      await screen.findByRole('list', { name: '7 de marzo de 2027' });

      expect(actionsOf()).toEqual([]);
    });

    it('returns the focus to the button that opened the dialog after Escape', async () => {
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', signedInAs('board'));
      const trigger = await screen.findByRole('button', { name: 'Posponer Fake Lions vs. Fake Bears' });
      await user.click(trigger);

      await user.keyboard('{Escape}');

      expect(trigger).toHaveFocus();
    });

    it('ties the reason error to its field and marks it invalid', async () => {
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', signedInAs('board'));
      await user.click(await screen.findByRole('button', { name: 'Cancelar Fake Lions vs. Fake Bears' }));
      const dialog = screen.getByRole('dialog', { name: 'Cancelar partido' });

      await user.click(within(dialog).getByRole('button', { name: 'Sí, cancelar el partido' }));

      const reason = within(dialog).getByLabelText('Motivo');
      expect(reason).toHaveAttribute('aria-invalid', 'true');
      expect(reason).toHaveAccessibleDescription(/^Escribe el motivo del cambio\./);
      expect(gamesApi.changeGameStatus).not.toHaveBeenCalled();
    });

    it('shows a GAME_REASON_REQUIRED of the API as the reason of the change, not of an edit', async () => {
      gamesApi.changeGameStatus.mockRejectedValue(new ApiError({ status: 400, code: 'GAME_REASON_REQUIRED' }));
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', signedInAs('board'));
      await user.click(await screen.findByRole('button', { name: 'Posponer Fake Lions vs. Fake Bears' }));
      const dialog = screen.getByRole('dialog', { name: 'Posponer partido' });
      await user.type(within(dialog).getByLabelText('Motivo'), REASON);

      await user.click(within(dialog).getByRole('button', { name: 'Sí, posponer' }));

      expect(await within(dialog).findByText('Escribe el motivo del cambio.')).toBeInTheDocument();
      expect(within(dialog).queryByText(/cambiaste la fecha/)).not.toBeInTheDocument();
      expect(within(dialog).getByLabelText('Motivo')).toHaveFocus();
    });

    it('cancels a game, which then shows no actions', async () => {
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', signedInAs('board'));
      await user.click(await screen.findByRole('button', { name: 'Cancelar Fake Lions vs. Fake Bears' }));
      const dialog = screen.getByRole('dialog', { name: 'Cancelar partido' });
      await user.type(within(dialog).getByLabelText('Motivo'), REASON);

      await user.click(within(dialog).getByRole('button', { name: 'Sí, cancelar el partido' }));

      expect(await screen.findByText('Se canceló el partido Fake Lions vs. Fake Bears.')).toBeInTheDocument();
      expect(gamesApi.changeGameStatus).toHaveBeenCalledWith(
        expect.anything(),
        FAKE_ORGANIZATION_ID,
        FAKE_TOURNAMENT_ID,
        'game-1',
        { revision: 1, status: 'cancelled', reason: REASON },
      );
      expect(actionsOf()).toEqual([]);
    });

    it('preselects the current venue of a rescheduled game even when it is no longer active', async () => {
      games = [boardGame({ status: 'postponed', venue: { id: 'venue-old', name: 'Fake Old Field' } })];
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', signedInAs('board'));

      await user.click(await screen.findByRole('button', { name: 'Reprogramar Fake Lions vs. Fake Bears' }));

      const dialog = screen.getByRole('dialog', { name: 'Reprogramar partido' });
      expect(within(dialog).getByLabelText('Estadio')).toHaveValue('venue-old');
      expect(within(within(dialog).getByLabelText('Estadio')).getAllByRole('option')).toHaveLength(2);
    });

    it('offers to reload after a refused transition', async () => {
      gamesApi.changeGameStatus.mockRejectedValue(
        new ApiError({ status: 409, code: 'GAME_STATUS_TRANSITION_INVALID' }),
      );
      const user = userEvent.setup();
      renderAppRoute(PATH, 'es', signedInAs('board'));
      await user.click(await screen.findByRole('button', { name: 'Posponer Fake Lions vs. Fake Bears' }));
      const dialog = screen.getByRole('dialog', { name: 'Posponer partido' });
      await user.type(within(dialog).getByLabelText('Motivo'), REASON);

      await user.click(within(dialog).getByRole('button', { name: 'Sí, posponer' }));

      expect(await within(dialog).findByRole('button', { name: 'Recargar' })).toBeInTheDocument();
    });

    it('shows the status changes in English', async () => {
      games = [boardGame({ status: 'postponed' })];
      renderAppRoute(PATH, 'en', signedInAs('board'));

      expect(await screen.findByText('Postponed (date to be set)')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Reschedule Fake Lions vs. Fake Bears' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Cancel Fake Lions vs. Fake Bears' })).toBeInTheDocument();
    });
  });

  describe('results in review and published', () => {
    const PUBLISHED = {
      homeRuns: 5,
      awayRuns: 3,
      inningsPlayed: 7,
      type: 'regular' as const,
      winnerEntryId: LIONS.id,
    };

    function lionsBears(overrides: Partial<GameResponse> = {}): GameResponse {
      return buildGame({
        id: 'game-1',
        home: { entryId: LIONS.id, team: LIONS.team },
        away: { entryId: BEARS.id, team: BEARS.team },
        ...overrides,
      });
    }

    beforeEach(() => {
      reviewApi.fetchGameParticipants.mockResolvedValue({
        gameId: 'game-1',
        participants: [
          {
            teamEntryId: LIONS.id,
            rosterEntryId: 'roster-1',
            number: 23,
            sheetNumber: '23/7',
            player: { id: 'player-1', firstName: 'Fake', lastName: 'Player Uno' },
          },
          { teamEntryId: BEARS.id, rosterEntryId: 'roster-2', number: 4, player: null },
        ],
      });
    });

    it('links the board to the review of a submitted game', async () => {
      games = [lionsBears({ status: 'submitted' })];
      renderAppRoute(PATH, 'es', signedInAs('board'));

      const review = await screen.findByRole('link', { name: 'Revisar el resultado de Fake Lions vs. Fake Bears' });

      expect(review).toHaveAttribute(
        'href',
        `/admin/leagues/${FAKE_ORGANIZATION_ID}/tournaments/${FAKE_TOURNAMENT_ID}/games/game-1/review`,
      );
    });

    it.each([
      ['a scorer', 'scorer', 'submitted'],
      ['a manager', 'manager', 'submitted'],
      ['the board, on a returned game', 'board', 'returned'],
    ] as const)('offers no review to %s', async (_case, role, status) => {
      games = [lionsBears({ status })];
      renderAppRoute(PATH, 'es', signedInAs(role));

      await screen.findByRole('list', { name: '7 de marzo de 2027' });

      expect(screen.queryByRole('link', { name: /Revisar/ })).not.toBeInTheDocument();
    });

    it('shows the published result to every member, with the coin-toss winner of a tie', async () => {
      games = [
        lionsBears({
          status: 'published',
          result: {
            ...PUBLISHED,
            homeRuns: 4,
            awayRuns: 4,
            inningsPlayed: 9,
            winnerEntryId: BEARS.id,
            tiebreak: { method: 'coinToss', winnerEntryId: BEARS.id },
          },
        }),
      ];
      renderAppRoute(PATH, 'es', signedInAs('scorer'));

      expect(await screen.findByText('Fake Lions 4 – 4 Fake Bears')).toBeInTheDocument();
      expect(screen.getByText('9 entradas jugadas · Empate: ganó Fake Bears por volado')).toBeInTheDocument();
    });

    it('shows the result of a regular game without a coin toss', async () => {
      games = [lionsBears({ status: 'published', result: PUBLISHED })];
      renderAppRoute(PATH, 'en', signedInAs('board'));

      expect(await screen.findByText('Fake Lions 5 – 3 Fake Bears')).toBeInTheDocument();
      expect(screen.getByText('7 innings played')).toBeInTheDocument();
    });

    it('lets the manager of one of the teams open who played, the hidden player without a name', async () => {
      const user = userEvent.setup();
      games = [lionsBears({ status: 'published', result: PUBLISHED })];
      renderAppRoute(PATH, 'es', signedInAs('manager'));

      const show = await screen.findByRole('button', { name: 'Ver los jugadores de Fake Lions vs. Fake Bears' });
      await user.click(show);

      const lions = await screen.findByRole('region', { name: 'Local: Fake Lions' });
      expect(within(lions).getByText('#23 Fake Player Uno (en la hoja: 23/7)')).toBeInTheDocument();
      const bears = screen.getByRole('region', { name: 'Visitante: Fake Bears' });
      expect(within(bears).getByText('#4 Jugador de la liga (pendiente de aprobación)')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Ocultar jugadores' })).toHaveAttribute('aria-expanded', 'true');
      await user.click(screen.getByRole('button', { name: 'Ocultar jugadores' }));
      await user.click(screen.getByRole('button', { name: /Ver los jugadores/ }));
      expect(reviewApi.fetchGameParticipants).toHaveBeenCalledTimes(1);
    });

    it('shows a refusal of the players with a way to try again', async () => {
      const user = userEvent.setup();
      reviewApi.fetchGameParticipants.mockRejectedValueOnce(new ApiError({ status: 403, code: 'FORBIDDEN' }));
      games = [lionsBears({ status: 'published', result: PUBLISHED })];
      renderAppRoute(PATH, 'es', signedInAs('board'));

      await user.click(await screen.findByRole('button', { name: /Ver los jugadores/ }));
      await screen.findByRole('alert');
      await user.click(screen.getByRole('button', { name: 'Intentar de nuevo' }));

      expect(await screen.findByRole('region', { name: 'Local: Fake Lions' })).toBeInTheDocument();
    });

    it('offers no players to a manager of another team', async () => {
      games = [buildGame({ id: 'game-2', status: 'published', result: { ...PUBLISHED, winnerEntryId: 'entry-x' } })];
      renderAppRoute(PATH, 'es', signedInAs('manager'));

      await screen.findByRole('list', { name: '7 de marzo de 2027' });

      expect(screen.queryByRole('button', { name: /Ver los jugadores/ })).not.toBeInTheDocument();
    });

    it.each([
      ['resultReturned', 'La directiva devolvió el resultado al anotador'],
      ['resultPublished', 'La directiva aprobó y publicó el resultado'],
    ])('writes the history reason %s in words', async (reason, text) => {
      games = [
        lionsBears({
          status: 'returned',
          changeHistory: [
            { at: '2027-03-01T18:30:00.000Z', field: 'status', from: 'submitted', to: 'returned', reason },
          ],
        }),
      ];
      renderAppRoute(PATH, 'es', signedInAs('board'));

      const summary = await screen.findByText('Historial de cambios (1)');

      expect(within(summary.closest('details') as HTMLElement).getByText(text)).toBeInTheDocument();
    });

    it.each(['active', 'finished'] as const)(
      'links the board to the correction of a published game in an %s tournament',
      async (status) => {
        tournament = buildTournament({ status, startsOn: '2027-03-01', endsOn: '2027-07-31' });
        games = [lionsBears({ status: 'published', result: PUBLISHED })];
        renderAppRoute(PATH, 'es', signedInAs('board'));

        const correct = await screen.findByRole('link', {
          name: 'Corregir el resultado de Fake Lions vs. Fake Bears',
        });

        expect(correct).toHaveTextContent('Corregir resultado');
        expect(correct).toHaveAttribute(
          'href',
          `/admin/leagues/${FAKE_ORGANIZATION_ID}/tournaments/${FAKE_TOURNAMENT_ID}/games/game-1/correction`,
        );
      },
    );

    it.each([
      ['a scorer', 'scorer', 'published', 'active'],
      ['a manager', 'manager', 'published', 'active'],
      ['the board, on a submitted game', 'board', 'submitted', 'active'],
      ['the board, in a cancelled tournament', 'board', 'published', 'cancelled'],
    ] as const)('offers no correction to %s', async (_case, role, gameStatus, tournamentStatus) => {
      tournament = buildTournament({ status: tournamentStatus, startsOn: '2027-03-01', endsOn: '2027-07-31' });
      games = [lionsBears({ status: gameStatus, ...(gameStatus === 'published' ? { result: PUBLISHED } : {}) })];
      renderAppRoute(PATH, 'es', signedInAs(role));

      await screen.findByRole('list', { name: '7 de marzo de 2027' });

      expect(screen.queryByRole('link', { name: /Corregir/ })).not.toBeInTheDocument();
    });

    it('writes a correction in the history as the score before and after and its reason in words', async () => {
      games = [
        lionsBears({
          status: 'published',
          result: { ...PUBLISHED, homeRuns: 6 },
          changeHistory: [
            { at: '2027-03-01T18:30:00.000Z', field: 'result', from: '5-3', to: '6-3', reason: 'resultCorrected' },
          ],
        }),
      ];
      renderAppRoute(PATH, 'es', signedInAs('manager'));

      const summary = await screen.findByText('Historial de cambios (1)');

      const scope = within(summary.closest('details') as HTMLElement);
      expect(scope.getByText('Marcador (local-visitante)')).toBeInTheDocument();
      expect(scope.getByText('5-3 → 6-3')).toBeInTheDocument();
      expect(scope.getByText('La directiva corrigió el resultado publicado')).toBeInTheDocument();
      expect(scope.queryByText('resultCorrected')).not.toBeInTheDocument();
    });
  });
});
