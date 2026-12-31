import type {
  GameReportResponse,
  GameReportRosterResponse,
  GameResponse,
  SaveGameReportDraftRequest,
  SubmitGameReportRequest,
  SubmitGameReportResponse,
} from '@baseball-tournaments/contracts/baseball';
import type { OrganizationResponse } from '@baseball-tournaments/contracts/core';
import { screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../../../src/core/http/api-error';
import { renderAppRoute } from '../../../app/render-app-route';
import {
  AWAY_ROSTER_IDS,
  buildGameReport,
  buildGameReportRoster,
  buildRosterPlayer,
  FAKE_AWAY_ENTRY_ID,
  FAKE_HOME_ENTRY_ID,
  HOME_ROSTER_IDS,
} from '../../../builders/game-report-response';
import { buildGame, FAKE_GAME_ID } from '../../../builders/game-response';
import { buildMe, buildMembership, FAKE_ORGANIZATION_ID } from '../../../builders/me-response';
import { buildOrganizationResponse } from '../../../builders/organization-response';
import { FAKE_TOURNAMENT_ID } from '../../../builders/tournament-response';
import { createFakeSession } from '../../../helpers/fake-session';

const api = vi.hoisted(() => ({
  fetchCaptureGame: vi.fn<(...args: unknown[]) => Promise<GameResponse>>(),
  fetchGameReportRoster: vi.fn<(...args: unknown[]) => Promise<GameReportRosterResponse>>(),
  fetchGameReport: vi.fn<(...args: unknown[]) => Promise<GameReportResponse | null>>(),
  saveGameReportDraft:
    vi.fn<
      (
        client: unknown,
        leagueId: string,
        tournamentId: string,
        gameId: string,
        body: SaveGameReportDraftRequest,
      ) => Promise<GameReportResponse>
    >(),
  submitGameReport:
    vi.fn<
      (
        client: unknown,
        leagueId: string,
        tournamentId: string,
        gameId: string,
        body: SubmitGameReportRequest,
      ) => Promise<SubmitGameReportResponse>
    >(),
}));

const leaguesApi = vi.hoisted(() => ({
  findOrganization: vi.fn<(client: unknown, organizationId: string) => Promise<OrganizationResponse>>(),
  checkLeagueAccess: vi.fn<(client: unknown, leagueId: string) => Promise<void>>(),
}));

// The real routes and pages, with the API calls replaced: no network.
vi.mock('../../../../src/features/game-capture/services/game-reports-api', () => api);
vi.mock('../../../../src/features/leagues/services/leagues-api', () => leaguesApi);

/** A game already played (the day before the real today), so the form is shown. */
function playedGame(overrides: Partial<GameResponse> = {}): GameResponse {
  return buildGame({ startDate: '2026-03-07', ...overrides });
}

/** 12:00 in Mérida on March 10, 2027. */
const SUBMITTED_AT = '2027-03-10T18:00:00.000Z';

const PAGE_PATH = `/admin/leagues/${FAKE_ORGANIZATION_ID}/tournaments/${FAKE_TOURNAMENT_ID}/games/${FAKE_GAME_ID}/capture`;

function asScorer() {
  return createFakeSession({ me: buildMe({ memberships: [buildMembership({ role: 'scorer' })] }) }).controller;
}

/** The body of the last save. */
function lastBody(): SaveGameReportDraftRequest {
  const call = api.saveGameReportDraft.mock.calls.at(-1);
  if (call === undefined) throw new Error('expected a save');
  return call[4];
}

beforeEach(() => {
  leaguesApi.findOrganization.mockResolvedValue(buildOrganizationResponse({ id: FAKE_ORGANIZATION_ID }));
  leaguesApi.checkLeagueAccess.mockResolvedValue(undefined);
  api.fetchCaptureGame.mockResolvedValue(playedGame());
  api.fetchGameReportRoster.mockResolvedValue(buildGameReportRoster());
  api.fetchGameReport.mockResolvedValue(null);
  api.submitGameReport.mockImplementation((_client, _league, _tournament, _game, body) =>
    Promise.resolve({
      report: buildGameReport({
        status: 'submitted',
        version: 1,
        revision: body.reportRevision + 1,
        submittedAt: SUBMITTED_AT,
      }),
      game: { status: 'submitted', revision: body.gameRevision + 1 },
    }),
  );
  api.saveGameReportDraft.mockImplementation((_client, _league, _tournament, _game, body) =>
    Promise.resolve(buildGameReport({ revision: (body.revision ?? 0) + 1 })),
  );
});

afterEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  document.documentElement.lang = '';
  document.title = '';
});

describe('game capture page', () => {
  it('shows the game and saves a first draft, announcing it', async () => {
    const user = userEvent.setup();
    renderAppRoute(PAGE_PATH, 'es', asScorer());

    expect(await screen.findByRole('heading', { level: 1, name: 'Capturar partido' })).toBeInTheDocument();
    expect(screen.getByText('Fake Bears en Fake Lions')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Sumar una carrera a Fake Lions' }));
    await user.click(screen.getByRole('button', { name: 'Sumar una carrera a Fake Lions' }));
    await user.type(screen.getByLabelText('Entradas jugadas'), '7');
    const home = screen.getByRole('group', { name: 'Local: Fake Lions' });
    const away = screen.getByRole('group', { name: 'Visitante: Fake Bears' });
    await user.click(within(home).getByRole('checkbox', { name: /#1 Fake Player 1/ }));
    await user.type(within(home).getByLabelText('Número en la hoja de #1 (opcional)'), '23/7');
    await user.click(within(away).getByRole('checkbox', { name: /#2 Fake Player 2/ }));
    await user.click(screen.getByRole('button', { name: 'Guardar borrador' }));

    expect(await screen.findByRole('status')).toHaveTextContent('Borrador guardado a las 13:30.');
    expect(api.saveGameReportDraft).toHaveBeenCalledWith(
      expect.anything(),
      FAKE_ORGANIZATION_ID,
      FAKE_TOURNAMENT_ID,
      FAKE_GAME_ID,
      {
        result: { homeRuns: 2, awayRuns: 0, inningsPlayed: 7, type: 'regular' },
        participants: [
          { teamEntryId: FAKE_HOME_ENTRY_ID, rosterEntryId: HOME_ROSTER_IDS[0], sheetNumber: '23/7' },
          { teamEntryId: FAKE_AWAY_ENTRY_ID, rosterEntryId: AWAY_ROSTER_IDS[1] },
        ],
      },
    );
  });

  it('opens a saved draft and sends its revision, then the next one', async () => {
    const user = userEvent.setup();
    api.fetchGameReport.mockResolvedValue(buildGameReport({ revision: 4 }));
    renderAppRoute(PAGE_PATH, 'es', asScorer());

    expect(await screen.findByRole('spinbutton', { name: /Carreras de Fake Lions/ })).toHaveValue(5);
    expect(screen.getByText(/Último borrador guardado: 7 de marzo de 2027, 13:30/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Guardar borrador' }));
    await screen.findByText('Borrador guardado a las 13:30.');
    await user.click(screen.getByRole('button', { name: 'Guardar borrador' }));

    await screen.findByText('Borrador guardado a las 13:30.');
    expect(api.saveGameReportDraft.mock.calls.map((call) => call[4].revision)).toEqual([4, 5]);
  });

  it('asks who won the coin toss only while the score is tied', async () => {
    const user = userEvent.setup();
    api.fetchGameReport.mockResolvedValue(
      buildGameReport({ result: { homeRuns: 3, awayRuns: 2, inningsPlayed: 7, type: 'regular' } }),
    );
    renderAppRoute(PAGE_PATH, 'es', asScorer());

    await screen.findByRole('spinbutton', { name: /Carreras de Fake Bears/ });
    expect(screen.queryByRole('group', { name: 'Desempate' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Sumar una carrera a Fake Bears' }));
    const tie = screen.getByRole('group', { name: 'Desempate' });
    await user.click(screen.getByRole('button', { name: 'Guardar borrador' }));

    expect(within(tie).getByText('Elige qué equipo ganó el volado.')).toBeInTheDocument();
    expect(within(tie).getByRole('radio', { name: 'Ganó Fake Lions' })).toHaveFocus();
    expect(api.saveGameReportDraft).not.toHaveBeenCalled();
    await user.click(within(tie).getByRole('radio', { name: 'Ganó Fake Bears' }));
    await user.click(screen.getByRole('button', { name: 'Guardar borrador' }));

    await screen.findByText('Borrador guardado a las 13:30.');
    expect(lastBody().result.tiebreak).toEqual({ method: 'coinToss', winnerEntryId: FAKE_AWAY_ENTRY_ID });
  });

  it('checks the innings and a player of each team before saving, focusing the innings', async () => {
    const user = userEvent.setup();
    renderAppRoute(PAGE_PATH, 'es', asScorer());

    await user.click(await screen.findByRole('button', { name: 'Guardar borrador' }));

    expect(screen.getByLabelText('Entradas jugadas')).toHaveFocus();
    expect(screen.getByText('Escribe un número entero de entradas entre 1 y 20.')).toBeInTheDocument();
    expect(screen.getAllByText('Marca al menos un jugador de este equipo.')).toHaveLength(2);
    expect(screen.getByRole('status')).toHaveTextContent('Revisa los campos marcados antes de guardar.');
    expect(api.saveGameReportDraft).not.toHaveBeenCalled();
  });

  it('offers to reload when someone else saved the draft meanwhile', async () => {
    const user = userEvent.setup();
    api.fetchGameReport.mockResolvedValue(buildGameReport());
    api.saveGameReportDraft.mockRejectedValue(new ApiError({ status: 409, code: 'GAME_REPORT_REVISION_CONFLICT' }));
    renderAppRoute(PAGE_PATH, 'es', asScorer());

    await user.click(await screen.findByRole('button', { name: 'Guardar borrador' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Alguien más guardó este borrador mientras lo editabas.');
    api.fetchGameReport.mockResolvedValue(buildGameReport({ revision: 2 }));
    await user.click(within(alert).getByRole('button', { name: 'Recargar' }));

    expect(await screen.findByRole('spinbutton', { name: /Carreras de Fake Lions/ })).toBeInTheDocument();
    expect(api.fetchGameReport).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows a refused rule as its text, without a reload', async () => {
    const user = userEvent.setup();
    api.fetchGameReport.mockResolvedValue(buildGameReport());
    api.saveGameReportDraft.mockRejectedValue(new ApiError({ status: 409, code: 'GAME_TIEBREAK_NOT_ALLOWED' }));
    renderAppRoute(PAGE_PATH, 'es', asScorer());

    await user.click(await screen.findByRole('button', { name: 'Guardar borrador' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Este torneo no decide empates por volado');
    expect(within(alert).queryByRole('button', { name: 'Recargar' })).not.toBeInTheDocument();
  });

  it('explains the refusal of a player who changed teams, marked on both sides', async () => {
    const user = userEvent.setup();
    const moved = buildRosterPlayer(HOME_ROSTER_IDS[0], 1);
    api.fetchGameReportRoster.mockResolvedValue(
      buildGameReportRoster({
        away: { entryId: FAKE_AWAY_ENTRY_ID, players: [{ ...moved, rosterEntryId: AWAY_ROSTER_IDS[0], number: 8 }] },
      }),
    );
    api.fetchGameReport.mockResolvedValue(buildGameReport());
    api.saveGameReportDraft.mockRejectedValue(
      new ApiError({
        status: 400,
        code: 'GAME_PARTICIPANTS_INVALID',
        details: { rosterEntryIds: [HOME_ROSTER_IDS[0], AWAY_ROSTER_IDS[0]] },
      }),
    );
    renderAppRoute(PAGE_PATH, 'es', asScorer());

    await user.click(await screen.findByRole('button', { name: 'Guardar borrador' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Marca al menos un jugador de cada equipo y no repitas a ninguno: un jugador que cambió de equipo juega solo con uno.',
    );
  });

  it('says when a team has no players who may play', async () => {
    api.fetchGameReportRoster.mockResolvedValue(
      buildGameReportRoster({ away: { entryId: FAKE_AWAY_ENTRY_ID, players: [] } }),
    );
    renderAppRoute(PAGE_PATH, 'es', asScorer());

    const away = await screen.findByRole('group', { name: 'Visitante: Fake Bears' });

    expect(
      within(away).getByText('Este equipo no tiene jugadores en la nómina que puedan jugar este partido.'),
    ).toBeInTheDocument();
    expect(within(away).queryByRole('checkbox')).not.toBeInTheDocument();
  });

  it('names a hidden player by its pending approval and keeps a saved player who may no longer play', async () => {
    const roster = buildGameReportRoster();
    api.fetchGameReportRoster.mockResolvedValue({
      ...roster,
      home: {
        ...roster.home,
        players: [
          { ...roster.home.players[1], rosterEntryId: HOME_ROSTER_IDS[1], number: 2, status: 'proposed', player: null },
        ],
      },
    });
    api.fetchGameReport.mockResolvedValue(buildGameReport());
    renderAppRoute(PAGE_PATH, 'es', asScorer());

    const home = await screen.findByRole('group', { name: 'Local: Fake Lions' });

    expect(
      within(home).getByRole('checkbox', { name: /#2 Jugador existente de la liga \(pendiente de aprobación\)/ }),
    ).not.toBeChecked();
    expect(
      within(home).getByRole('checkbox', { name: /#1 Fake Player 1.*Ya no puede jugar este partido/ }),
    ).toBeChecked();
  });

  it('shows the board’s comment of a returned game', async () => {
    api.fetchCaptureGame.mockResolvedValue(playedGame({ status: 'returned' }));
    api.fetchGameReport.mockResolvedValue(
      buildGameReport({ status: 'returned', version: 1, reviewComment: 'Fake: revisa las carreras' }),
    );
    renderAppRoute(PAGE_PATH, 'es', asScorer());

    expect(await screen.findByText('La directiva devolvió este resultado.')).toBeInTheDocument();
    expect(screen.getByText('Comentario de la directiva: Fake: revisa las carreras')).toBeInTheDocument();
  });

  it('keeps the board’s comment on the draft that corrects a returned game', async () => {
    api.fetchCaptureGame.mockResolvedValue(playedGame({ status: 'returned' }));
    api.fetchGameReport.mockResolvedValue(
      buildGameReport({ status: 'draft', revision: 2, reviewComment: 'Fake: revisa las carreras' }),
    );
    renderAppRoute(PAGE_PATH, 'es', asScorer());

    expect(await screen.findByText('La directiva devolvió este resultado.')).toBeInTheDocument();
    expect(screen.getByText('Comentario de la directiva: Fake: revisa las carreras')).toBeInTheDocument();
  });

  it('starts the draft of a returned version without its revision', async () => {
    const user = userEvent.setup();
    api.fetchCaptureGame.mockResolvedValue(playedGame({ status: 'returned' }));
    api.fetchGameReport.mockResolvedValue(buildGameReport({ status: 'returned', version: 1, revision: 3 }));
    renderAppRoute(PAGE_PATH, 'es', asScorer());

    await user.click(await screen.findByRole('button', { name: 'Guardar borrador' }));

    await screen.findByText('Borrador guardado a las 13:30.');
    expect(lastBody()).not.toHaveProperty('revision');
  });

  it('shows no form for a game that can no longer be captured', async () => {
    api.fetchCaptureGame.mockResolvedValue(playedGame({ status: 'submitted' }));
    renderAppRoute(PAGE_PATH, 'es', asScorer());

    expect(await screen.findByText('Este partido ya no se puede capturar.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Guardar borrador' })).not.toBeInTheDocument();
  });

  it('shows no form before the day of the game', async () => {
    api.fetchCaptureGame.mockResolvedValue(buildGame({ startDate: '2099-03-07' }));
    renderAppRoute(PAGE_PATH, 'es', asScorer());

    expect(
      await screen.findByText('El partido es el 7 de marzo de 2099: podrás capturarlo a partir de ese día.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Guardar borrador' })).not.toBeInTheDocument();
  });

  it('shows a load error with a retry', async () => {
    api.fetchCaptureGame.mockRejectedValue(new ApiError({ status: 403, code: 'FORBIDDEN' }));
    renderAppRoute(PAGE_PATH, 'es', asScorer());

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Intentar de nuevo' })).toBeInTheDocument();
  });

  it('gives the 403 page to the board, without loading anything', async () => {
    renderAppRoute(
      PAGE_PATH,
      'es',
      createFakeSession({ me: buildMe({ memberships: [buildMembership({ role: 'board' })] }) }).controller,
    );

    expect(await screen.findByRole('heading', { level: 1, name: /Sin acceso/ })).toBeInTheDocument();
    expect(api.fetchCaptureGame).not.toHaveBeenCalled();
  });

  it('works in English', async () => {
    renderAppRoute(PAGE_PATH, 'en', asScorer());

    expect(await screen.findByRole('heading', { level: 1, name: 'Capture game' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeInTheDocument();
    expect(screen.getByText('Fake Bears at Fake Lions')).toBeInTheDocument();
  });
});

describe('game capture page, submission', () => {
  it('keeps "Enviar a revisión" disabled until there is a saved draft, saying why', async () => {
    renderAppRoute(PAGE_PATH, 'es', asScorer());

    const send = await screen.findByRole('button', { name: 'Enviar a revisión' });

    expect(send).toBeDisabled();
    expect(send).toHaveAccessibleDescription('Guarda el borrador antes de enviarlo a revisión.');
  });

  it('disables it again while the form has unsaved changes, and enables it after saving', async () => {
    const user = userEvent.setup();
    api.fetchGameReport.mockResolvedValue(buildGameReport());
    renderAppRoute(PAGE_PATH, 'es', asScorer());

    const send = await screen.findByRole('button', { name: 'Enviar a revisión' });
    expect(send).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Sumar una carrera a Fake Lions' }));
    expect(send).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Guardar borrador' }));

    await screen.findByText('Borrador guardado a las 13:30.');
    expect(send).toBeEnabled();
  });

  it('confirms with the summary of the draft, then shows the page read-only and announces it', async () => {
    const user = userEvent.setup();
    api.fetchGameReport.mockResolvedValue(buildGameReport({ revision: 4 }));
    renderAppRoute(PAGE_PATH, 'es', asScorer());

    await user.click(await screen.findByRole('button', { name: 'Enviar a revisión' }));
    const dialog = screen.getByRole('dialog', { name: '¿Enviar a revisión?' });
    expect(within(dialog).getByText('Marcador: Fake Bears 3, Fake Lions 5')).toBeInTheDocument();
    expect(within(dialog).getByText('Entradas jugadas: 7')).toBeInTheDocument();
    expect(within(dialog).getByText('Jugadores: Fake Lions 1, Fake Bears 1')).toBeInTheDocument();
    expect(within(dialog).getByText(/Una vez enviado no podrás cambiarlo/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Sí, enviar' }));

    const status = await screen.findByText('Enviado a revisión el 10 de marzo de 2027, 12:00.');
    expect(api.submitGameReport).toHaveBeenCalledWith(
      expect.anything(),
      FAKE_ORGANIZATION_ID,
      FAKE_TOURNAMENT_ID,
      FAKE_GAME_ID,
      { gameRevision: playedGame().revision, reportRevision: 4 },
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(status.closest('[role="status"]')).toHaveFocus();
    expect(screen.queryByRole('button', { name: 'Guardar borrador' })).not.toBeInTheDocument();
    expect(screen.getByText('Marcador: Fake Bears 3, Fake Lions 5')).toBeInTheDocument();
  });

  it('names the coin-toss winner of a tie in the confirmation', async () => {
    const user = userEvent.setup();
    api.fetchGameReport.mockResolvedValue(
      buildGameReport({
        result: {
          homeRuns: 2,
          awayRuns: 2,
          inningsPlayed: 9,
          type: 'regular',
          tiebreak: { method: 'coinToss', winnerEntryId: FAKE_AWAY_ENTRY_ID },
        },
      }),
    );
    renderAppRoute(PAGE_PATH, 'es', asScorer());

    await user.click(await screen.findByRole('button', { name: 'Enviar a revisión' }));

    expect(within(screen.getByRole('dialog')).getByText('Ganó el volado: Fake Bears')).toBeInTheDocument();
  });

  it('closes the confirmation with "Volver", sending nothing and returning the focus', async () => {
    const user = userEvent.setup();
    api.fetchGameReport.mockResolvedValue(buildGameReport());
    renderAppRoute(PAGE_PATH, 'es', asScorer());

    const send = await screen.findByRole('button', { name: 'Enviar a revisión' });
    await user.click(send);
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Volver' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(send).toHaveFocus();
    expect(api.submitGameReport).not.toHaveBeenCalled();
  });

  it('closes the confirmation with Escape, sending nothing and returning the focus', async () => {
    const user = userEvent.setup();
    api.fetchGameReport.mockResolvedValue(buildGameReport());
    renderAppRoute(PAGE_PATH, 'es', asScorer());

    const send = await screen.findByRole('button', { name: 'Enviar a revisión' });
    await user.click(send);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await user.keyboard('{Escape}');

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(send).toHaveFocus();
    expect(api.submitGameReport).not.toHaveBeenCalled();
  });

  it('moves the focus into the confirmation when it opens', async () => {
    const user = userEvent.setup();
    api.fetchGameReport.mockResolvedValue(buildGameReport());
    renderAppRoute(PAGE_PATH, 'es', asScorer());

    await user.click(await screen.findByRole('button', { name: 'Enviar a revisión' }));

    const dialog = screen.getByRole('dialog', { name: '¿Enviar a revisión?' });
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
  });

  it('offers "Recargar" in the dialog when the game changed meanwhile, and reloads', async () => {
    const user = userEvent.setup();
    api.fetchGameReport.mockResolvedValue(buildGameReport());
    api.submitGameReport.mockRejectedValue(new ApiError({ status: 409, code: 'GAME_REVISION_CONFLICT' }));
    renderAppRoute(PAGE_PATH, 'es', asScorer());

    await user.click(await screen.findByRole('button', { name: 'Enviar a revisión' }));
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Sí, enviar' }));

    const alert = await within(dialog).findByRole('alert');
    expect(alert).toHaveTextContent('Alguien más cambió este partido');
    expect(within(dialog).queryByRole('button', { name: 'Sí, enviar' })).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Recargar' }));

    await screen.findByRole('button', { name: 'Enviar a revisión' });
    expect(api.fetchCaptureGame).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows a refused rule in the dialog and lets the scorer try again', async () => {
    const user = userEvent.setup();
    api.fetchGameReport.mockResolvedValue(buildGameReport());
    api.submitGameReport.mockRejectedValueOnce(new ApiError({ status: 409, code: 'GAME_TIEBREAK_NOT_ALLOWED' }));
    renderAppRoute(PAGE_PATH, 'es', asScorer());

    await user.click(await screen.findByRole('button', { name: 'Enviar a revisión' }));
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Sí, enviar' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Este torneo no decide empates por volado');
    expect(within(dialog).getByRole('button', { name: 'Sí, enviar' })).toBeEnabled();
  });

  it('shows a game already submitted read-only, with when it was sent', async () => {
    api.fetchCaptureGame.mockResolvedValue(playedGame({ status: 'submitted' }));
    api.fetchGameReport.mockResolvedValue(
      buildGameReport({ status: 'submitted', version: 1, submittedAt: SUBMITTED_AT }),
    );
    renderAppRoute(PAGE_PATH, 'es', asScorer());

    expect(await screen.findByText('Enviado a revisión el 10 de marzo de 2027, 12:00.')).toBeInTheDocument();
    expect(screen.getByText(/La directiva lo revisará/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Enviar a revisión' })).not.toBeInTheDocument();
  });

  it('works in English', async () => {
    const user = userEvent.setup();
    api.fetchGameReport.mockResolvedValue(buildGameReport());
    renderAppRoute(PAGE_PATH, 'en', asScorer());

    await user.click(await screen.findByRole('button', { name: 'Submit for review' }));
    await user.click(
      within(screen.getByRole('dialog', { name: 'Submit for review?' })).getByRole('button', { name: 'Yes, submit' }),
    );

    expect(await screen.findByText('Submitted for review on March 10, 2027, 12:00.')).toBeInTheDocument();
  });
});
