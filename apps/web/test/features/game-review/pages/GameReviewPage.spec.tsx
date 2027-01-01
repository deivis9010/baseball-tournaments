import type {
  ApproveGameReportRequest,
  GameReportResponse,
  GameReportReviewResponse,
  GameReportRosterResponse,
  GameResponse,
  ReturnGameReportRequest,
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
} from '../../../builders/game-report-response';
import { buildGame, FAKE_GAME_ID } from '../../../builders/game-response';
import { buildMe, buildMembership, FAKE_ORGANIZATION_ID } from '../../../builders/me-response';
import { buildOrganizationResponse } from '../../../builders/organization-response';
import { FAKE_TOURNAMENT_ID } from '../../../builders/tournament-response';
import { createFakeSession } from '../../../helpers/fake-session';

const captureApi = vi.hoisted(() => ({
  fetchCaptureGame: vi.fn<(...args: unknown[]) => Promise<GameResponse>>(),
  fetchGameReportRoster: vi.fn<(...args: unknown[]) => Promise<GameReportRosterResponse>>(),
  fetchGameReport: vi.fn<(...args: unknown[]) => Promise<GameReportResponse | null>>(),
}));

const reviewApi = vi.hoisted(() => ({
  approveGameReport:
    vi.fn<
      (
        client: unknown,
        leagueId: string,
        tournamentId: string,
        gameId: string,
        body: ApproveGameReportRequest,
      ) => Promise<GameReportReviewResponse>
    >(),
  returnGameReport:
    vi.fn<
      (
        client: unknown,
        leagueId: string,
        tournamentId: string,
        gameId: string,
        body: ReturnGameReportRequest,
      ) => Promise<GameReportReviewResponse>
    >(),
  fetchGameParticipants: vi.fn<(...args: unknown[]) => Promise<never>>(),
}));

const leaguesApi = vi.hoisted(() => ({
  findOrganization: vi.fn<(client: unknown, organizationId: string) => Promise<OrganizationResponse>>(),
  checkLeagueAccess: vi.fn<(client: unknown, leagueId: string) => Promise<void>>(),
}));

// The real routes and pages, with the API calls replaced: no network.
vi.mock('../../../../src/features/game-capture/services/game-reports-api', () => captureApi);
vi.mock('../../../../src/features/game-review/services/game-review-api', () => reviewApi);
vi.mock('../../../../src/features/leagues/services/leagues-api', () => leaguesApi);

/** 12:00 in Mérida on March 10, 2027. */
const SUBMITTED_AT = '2027-03-10T18:00:00.000Z';

const GAMES_PATH = `/admin/leagues/${FAKE_ORGANIZATION_ID}/tournaments/${FAKE_TOURNAMENT_ID}/games`;
const PAGE_PATH = `${GAMES_PATH}/${FAKE_GAME_ID}/review`;

function asRole(role: 'board' | 'scorer' | 'manager') {
  return createFakeSession({ me: buildMe({ memberships: [buildMembership({ role })] }) }).controller;
}

/** The game waiting for review, at revision 4. */
function submittedGame(overrides: Partial<GameResponse> = {}): GameResponse {
  return buildGame({ startDate: '2027-03-07', status: 'submitted', revision: 4, ...overrides });
}

/** The submitted version 1, at revision 2. */
function submittedReport(overrides: Partial<GameReportResponse> = {}): GameReportResponse {
  return buildGameReport({ status: 'submitted', version: 1, revision: 2, submittedAt: SUBMITTED_AT, ...overrides });
}

function reviewAnswer(status: 'returned' | 'published'): GameReportReviewResponse {
  return {
    report: submittedReport({ status: status === 'published' ? 'approved' : 'returned', revision: 3 }),
    game: { status, revision: 5 },
  };
}

beforeEach(() => {
  leaguesApi.findOrganization.mockResolvedValue(buildOrganizationResponse({ id: FAKE_ORGANIZATION_ID }));
  leaguesApi.checkLeagueAccess.mockResolvedValue(undefined);
  captureApi.fetchCaptureGame.mockResolvedValue(submittedGame());
  captureApi.fetchGameReport.mockResolvedValue(submittedReport());
  captureApi.fetchGameReportRoster.mockResolvedValue(buildGameReportRoster());
  reviewApi.approveGameReport.mockResolvedValue(reviewAnswer('published'));
  reviewApi.returnGameReport.mockResolvedValue(reviewAnswer('returned'));
});

afterEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  document.documentElement.lang = '';
  document.title = '';
});

describe('game review page', () => {
  it('shows the submitted result, its players and the two decisions', async () => {
    renderAppRoute(PAGE_PATH, 'es', asRole('board'));

    expect(await screen.findByRole('heading', { level: 1, name: 'Revisar resultado' })).toBeInTheDocument();
    expect(screen.getByText('Fake Bears en Fake Lions')).toBeInTheDocument();
    expect(screen.getByText(/^El anotador lo envió el .*, 12:00\.$/)).toBeInTheDocument();
    const home = screen.getByRole('region', { name: 'Local: Fake Lions' });
    expect(within(home).getByText('#1 Fake Player 1')).toBeInTheDocument();
    expect(within(home).getByText('En la hoja: 23/7')).toBeInTheDocument();
    expect(within(home).getByText('Jugaron 1.')).toBeInTheDocument();
    const away = screen.getByRole('region', { name: 'Visitante: Fake Bears' });
    expect(within(away).getByText('#1 Fake Player 1')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Aprobar y publicar' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Devolver al anotador' })).toBeInTheDocument();
    expect(document.title).toBe('Revisar resultado — Pokbol');
  });

  it('warns about a proposed player, a different sheet number and a player off the roster', async () => {
    captureApi.fetchGameReportRoster.mockResolvedValue(
      buildGameReportRoster({
        away: {
          entryId: FAKE_AWAY_ENTRY_ID,
          players: [buildRosterPlayer(AWAY_ROSTER_IDS[0], 1, { status: 'proposed' })],
        },
      }),
    );
    const [home, away] = submittedReport().participants;
    if (home === undefined || away === undefined) throw new Error('expected two participants');
    captureApi.fetchGameReport.mockResolvedValue(
      submittedReport({
        participants: [
          home,
          away,
          { teamEntryId: FAKE_AWAY_ENTRY_ID, rosterEntryId: '665f1c2a9b1e8a00aaaa0099', number: 9, player: null },
        ],
      }),
    );
    renderAppRoute(PAGE_PATH, 'es', asRole('board'));

    const warnings = (await screen.findByRole('heading', { level: 2, name: 'Avisos' })).parentElement;
    if (warnings === null) throw new Error('expected the warnings');

    const items = within(warnings)
      .getAllByRole('listitem')
      .map(({ textContent }) => textContent);
    expect(items).toEqual([
      '#1 Fake Player 1: en la hoja aparece con el número 23/7.',
      '#1 Fake Player 1: todavía no está aprobado en la nómina.',
      '#9 Jugador de la liga (pendiente de aprobación): ya no puede jugar este partido según la nómina; al aprobar se rechazará.',
    ]);
    expect(screen.getByRole('button', { name: 'Aprobar y publicar' })).toBeEnabled();
  });

  it('shows no warnings when every player is approved with the team number', async () => {
    const [home, away] = submittedReport().participants;
    if (home === undefined || away === undefined) throw new Error('expected two participants');
    captureApi.fetchGameReport.mockResolvedValue(
      submittedReport({ participants: [{ ...home, sheetNumber: '1' }, away] }),
    );
    renderAppRoute(PAGE_PATH, 'es', asRole('board'));

    await screen.findByRole('button', { name: 'Aprobar y publicar' });

    expect(screen.queryByRole('heading', { name: 'Avisos' })).not.toBeInTheDocument();
  });

  it('approves and publishes after the confirmation, announcing it', async () => {
    const user = userEvent.setup();
    renderAppRoute(PAGE_PATH, 'es', asRole('board'));

    await user.click(await screen.findByRole('button', { name: 'Aprobar y publicar' }));
    const dialog = screen.getByRole('dialog', { name: '¿Aprobar y publicar el resultado?' });
    expect(
      within(dialog).getByText('Al publicarlo lo verá toda la liga y cada jugador sumará una aparición.'),
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Sí, aprobar y publicar' }));

    const status = await screen.findByRole('status');
    expect(status).toHaveTextContent('Publicaste el resultado: Marcador: Fake Bears 3, Fake Lions 5.');
    expect(status).toHaveFocus();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver los partidos del torneo' })).toHaveAttribute('href', GAMES_PATH);
    expect(reviewApi.approveGameReport).toHaveBeenCalledWith(
      expect.anything(),
      FAKE_ORGANIZATION_ID,
      FAKE_TOURNAMENT_ID,
      FAKE_GAME_ID,
      { gameRevision: 4, reportRevision: 2 },
    );
  });

  it('closes the approval with Escape without sending, giving the focus back', async () => {
    const user = userEvent.setup();
    renderAppRoute(PAGE_PATH, 'es', asRole('board'));

    const approve = await screen.findByRole('button', { name: 'Aprobar y publicar' });
    await user.click(approve);
    await user.keyboard('{Escape}');

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(approve).toHaveFocus();
    expect(reviewApi.approveGameReport).not.toHaveBeenCalled();
  });

  it('asks for the return comment, giving the field the focus, and sends it trimmed', async () => {
    const user = userEvent.setup();
    renderAppRoute(PAGE_PATH, 'es', asRole('board'));

    await user.click(await screen.findByRole('button', { name: 'Devolver al anotador' }));
    const dialog = screen.getByRole('dialog', { name: 'Devolver al anotador' });
    const comment = within(dialog).getByLabelText('Comentario para el anotador');
    await user.type(comment, '   ');
    await user.click(within(dialog).getByRole('button', { name: 'Devolver' }));

    expect(within(dialog).getByText('Escribe qué debe corregir el anotador.')).toBeInTheDocument();
    expect(comment).toHaveAttribute('aria-invalid', 'true');
    expect(comment).toHaveFocus();
    expect(reviewApi.returnGameReport).not.toHaveBeenCalled();

    await user.type(comment, ' Fake: faltan las carreras de la 5a ');
    await user.click(within(dialog).getByRole('button', { name: 'Devolver' }));

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Devolviste el resultado al anotador. Lo verá en Mis partidos.',
    );
    expect(reviewApi.returnGameReport).toHaveBeenCalledWith(
      expect.anything(),
      FAKE_ORGANIZATION_ID,
      FAKE_TOURNAMENT_ID,
      FAKE_GAME_ID,
      { gameRevision: 4, reportRevision: 2, comment: 'Fake: faltan las carreras de la 5a' },
    );
  });

  it('gives the comment field the focus when the return dialog opens', async () => {
    const user = userEvent.setup();
    renderAppRoute(PAGE_PATH, 'es', asRole('board'));

    await user.click(await screen.findByRole('button', { name: 'Devolver al anotador' }));

    const dialog = screen.getByRole('dialog', { name: 'Devolver al anotador' });
    expect(within(dialog).getByLabelText('Comentario para el anotador')).toHaveFocus();
  });

  it('closes the return dialog with Escape without sending, giving the focus back', async () => {
    const user = userEvent.setup();
    renderAppRoute(PAGE_PATH, 'es', asRole('board'));

    const open = await screen.findByRole('button', { name: 'Devolver al anotador' });
    await user.click(open);
    await user.keyboard('{Escape}');

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(open).toHaveFocus();
    expect(reviewApi.returnGameReport).not.toHaveBeenCalled();
  });

  it('refuses a return comment over the limit before sending', async () => {
    const user = userEvent.setup();
    renderAppRoute(PAGE_PATH, 'es', asRole('board'));

    await user.click(await screen.findByRole('button', { name: 'Devolver al anotador' }));
    const dialog = screen.getByRole('dialog', { name: 'Devolver al anotador' });
    const comment = within(dialog).getByLabelText('Comentario para el anotador');
    await user.click(comment);
    await user.paste('x'.repeat(501));
    await user.click(within(dialog).getByRole('button', { name: 'Devolver' }));

    expect(within(dialog).getByText('El comentario puede tener hasta 500 caracteres.')).toBeInTheDocument();
    expect(reviewApi.returnGameReport).not.toHaveBeenCalled();
  });

  it.each([
    ['GAME_REVISION_CONFLICT', 'Alguien más cambió este partido mientras lo editabas.'],
    [
      'GAME_REPORT_REVISION_CONFLICT',
      'Este resultado cambió mientras lo revisabas. Recarga para ver la versión actual.',
    ],
    ['TOURNAMENT_CLOSED', 'El torneo está terminado o cancelado y ya no acepta cambios.'],
  ])('offers to reload after %s, reading the game again', async (code, text) => {
    const user = userEvent.setup();
    reviewApi.approveGameReport.mockRejectedValueOnce(new ApiError({ status: 409, code }));
    renderAppRoute(PAGE_PATH, 'es', asRole('board'));

    await user.click(await screen.findByRole('button', { name: 'Aprobar y publicar' }));
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Sí, aprobar y publicar' }));

    const alert = await within(dialog).findByRole('alert');
    expect(alert).toHaveTextContent(text);
    expect(alert.parentElement).toHaveFocus();
    expect(within(dialog).queryByRole('button', { name: 'Sí, aprobar y publicar' })).not.toBeInTheDocument();
    captureApi.fetchCaptureGame.mockResolvedValue(submittedGame({ status: 'published', revision: 5 }));
    await user.click(within(dialog).getByRole('button', { name: 'Recargar' }));

    expect(await screen.findByText('Este resultado ya está publicado.')).toBeInTheDocument();
    expect(captureApi.fetchCaptureGame).toHaveBeenCalledTimes(2);
  });

  it.each(['GAME_PARTICIPANTS_INVALID', 'GAME_PARTICIPANT_INVALID'])(
    'points the board to "Devolver al anotador" after an approval refused with %s',
    async (code) => {
      const user = userEvent.setup();
      reviewApi.approveGameReport.mockRejectedValueOnce(new ApiError({ status: 409, code }));
      renderAppRoute(PAGE_PATH, 'es', asRole('board'));

      await user.click(await screen.findByRole('button', { name: 'Aprobar y publicar' }));
      const dialog = screen.getByRole('dialog');
      await user.click(within(dialog).getByRole('button', { name: 'Sí, aprobar y publicar' }));

      await within(dialog).findByRole('alert');
      expect(
        within(dialog).getByText(
          'Volver a aprobar no lo arregla: usa «Devolver al anotador» para que corrija a los jugadores.',
        ),
      ).toBeInTheDocument();
    },
  );

  it('gives no hint to an approval refused for another reason', async () => {
    const user = userEvent.setup();
    reviewApi.approveGameReport.mockRejectedValueOnce(new ApiError({ status: 409, code: 'TOURNAMENT_CLOSED' }));
    renderAppRoute(PAGE_PATH, 'es', asRole('board'));

    await user.click(await screen.findByRole('button', { name: 'Aprobar y publicar' }));
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Sí, aprobar y publicar' }));

    await within(dialog).findByRole('alert');
    expect(within(dialog).queryByText(/Devolver al anotador/)).not.toBeInTheDocument();
  });

  it('shows a refusal the board can retry in the same dialog', async () => {
    const user = userEvent.setup();
    reviewApi.returnGameReport.mockRejectedValueOnce(new ApiError({ status: 0, code: 'NETWORK_ERROR' }));
    renderAppRoute(PAGE_PATH, 'es', asRole('board'));

    await user.click(await screen.findByRole('button', { name: 'Devolver al anotador' }));
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByLabelText('Comentario para el anotador'), 'Fake comentario');
    await user.click(within(dialog).getByRole('button', { name: 'Devolver' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('No hay conexión con el servidor.');
    await user.click(within(dialog).getByRole('button', { name: 'Devolver' }));

    expect(await screen.findByRole('status')).toHaveTextContent('Devolviste el resultado al anotador.');
    expect(reviewApi.returnGameReport).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['published', 'approved', 'Este resultado ya está publicado.'],
    ['returned', 'returned', 'Este resultado ya se devolvió al anotador: lo revisarás cuando lo envíe de nuevo.'],
    ['scheduled', 'draft', 'Este partido no tiene un resultado esperando revisión.'],
  ] as const)('shows no decisions for a %s game', async (status, reportStatus, text) => {
    captureApi.fetchCaptureGame.mockResolvedValue(submittedGame({ status }));
    captureApi.fetchGameReport.mockResolvedValue(submittedReport({ status: reportStatus }));
    renderAppRoute(PAGE_PATH, 'es', asRole('board'));

    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Aprobar y publicar' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver los partidos del torneo' })).toHaveAttribute('href', GAMES_PATH);
  });

  it('shows no decisions for a game without a report', async () => {
    captureApi.fetchGameReport.mockResolvedValue(null);
    renderAppRoute(PAGE_PATH, 'es', asRole('board'));

    expect(await screen.findByText('Este partido no tiene un resultado esperando revisión.')).toBeInTheDocument();
  });

  it('shows a failed load with a retry', async () => {
    const user = userEvent.setup();
    captureApi.fetchCaptureGame.mockRejectedValueOnce(new ApiError({ status: 404, code: 'GAME_NOT_FOUND' }));
    renderAppRoute(PAGE_PATH, 'es', asRole('board'));

    await screen.findByRole('alert');
    await user.click(screen.getByRole('button', { name: 'Intentar de nuevo' }));

    expect(await screen.findByRole('button', { name: 'Aprobar y publicar' })).toBeInTheDocument();
  });

  it.each(['scorer', 'manager'] as const)('shows the 403 page to a %s, requesting nothing', async (role) => {
    renderAppRoute(PAGE_PATH, 'es', asRole(role));

    expect(await screen.findByRole('heading', { level: 1, name: 'Sin acceso' })).toBeInTheDocument();
    expect(captureApi.fetchCaptureGame).not.toHaveBeenCalled();
    expect(reviewApi.approveGameReport).not.toHaveBeenCalled();
  });

  it('speaks English', async () => {
    renderAppRoute(PAGE_PATH, 'en', asRole('board'));

    expect(await screen.findByRole('heading', { level: 1, name: 'Review result' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Approve and publish' })).toBeInTheDocument();
  });
});
