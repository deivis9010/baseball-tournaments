import type {
  CorrectGameReportRequest,
  GameReportResponse,
  GameReportReviewResponse,
  GameReportRosterResponse,
  GameResponse,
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
  FAKE_AWAY_ENTRY_ID,
  FAKE_HOME_ENTRY_ID,
  HOME_ROSTER_IDS,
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
  approveGameReport: vi.fn<(...args: unknown[]) => Promise<never>>(),
  returnGameReport: vi.fn<(...args: unknown[]) => Promise<never>>(),
  correctGameReport:
    vi.fn<
      (
        client: unknown,
        leagueId: string,
        tournamentId: string,
        gameId: string,
        body: CorrectGameReportRequest,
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

const GAMES_PATH = `/admin/leagues/${FAKE_ORGANIZATION_ID}/tournaments/${FAKE_TOURNAMENT_ID}/games`;
const PAGE_PATH = `${GAMES_PATH}/${FAKE_GAME_ID}/correction`;
const REASON = 'Fake: faltó una carrera en la 5a';

function asRole(role: 'board' | 'scorer' | 'manager') {
  return createFakeSession({ me: buildMe({ memberships: [buildMembership({ role })] }) }).controller;
}

/** The published game, at revision 3. */
function publishedGame(overrides: Partial<GameResponse> = {}): GameResponse {
  return buildGame({
    startDate: '2027-03-07',
    status: 'published',
    revision: 3,
    result: { homeRuns: 5, awayRuns: 3, inningsPlayed: 7, type: 'regular', winnerEntryId: FAKE_HOME_ENTRY_ID },
    ...overrides,
  });
}

/** The approved version 1: 5–3, the first player of each side (the home one with "23/7" on the sheet). */
function approvedReport(overrides: Partial<GameReportResponse> = {}): GameReportResponse {
  return buildGameReport({ status: 'approved', version: 1, revision: 3, ...overrides });
}

beforeEach(() => {
  leaguesApi.findOrganization.mockResolvedValue(buildOrganizationResponse({ id: FAKE_ORGANIZATION_ID }));
  leaguesApi.checkLeagueAccess.mockResolvedValue(undefined);
  captureApi.fetchCaptureGame.mockResolvedValue(publishedGame());
  captureApi.fetchGameReport.mockResolvedValue(approvedReport());
  captureApi.fetchGameReportRoster.mockResolvedValue(buildGameReportRoster());
  reviewApi.correctGameReport.mockResolvedValue({
    report: approvedReport({ version: 2, revision: 1, correctionReason: REASON }),
    game: { status: 'published', revision: 4 },
  });
});

afterEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  document.documentElement.lang = '';
  document.title = '';
});

async function openPage(role: 'board' | 'scorer' | 'manager' = 'board') {
  renderAppRoute(PAGE_PATH, 'es', asRole(role));
  await screen.findByRole('heading', { level: 1, name: 'Corregir resultado' });
}

describe('game correction page', () => {
  it('prefills the form with the published result and its players', async () => {
    await openPage();

    expect(screen.getByText('Resultado publicado: Fake Lions 5 – 3 Fake Bears')).toBeInTheDocument();
    expect(screen.getByLabelText(/Carreras de Fake Lions/)).toHaveValue(5);
    expect(screen.getByLabelText(/Carreras de Fake Bears/)).toHaveValue(3);
    expect(screen.getByLabelText('Entradas jugadas')).toHaveValue(7);
    const home = screen.getByRole('group', { name: 'Local: Fake Lions' });
    expect(within(home).getByRole('checkbox', { name: /#1 Fake Player 1/ })).toBeChecked();
    expect(within(home).getByRole('checkbox', { name: /#2 Fake Player 2/ })).not.toBeChecked();
    expect(within(home).getByDisplayValue('23/7')).toBeInTheDocument();
    expect(screen.getByText('0 de 300 caracteres')).toBeInTheDocument();
    expect(document.title).toBe('Corregir resultado — Pokbol');
  });

  it('asks for the reason before reviewing, giving the field the focus', async () => {
    const user = userEvent.setup();
    await openPage();

    await user.click(screen.getByRole('button', { name: /Sumar una carrera a Fake Lions/ }));
    await user.click(screen.getByRole('button', { name: 'Revisar corrección' }));

    const reason = screen.getByLabelText('Motivo de la corrección');
    expect(screen.getByText('Escribe por qué corriges el resultado.')).toBeInTheDocument();
    expect(reason).toHaveAttribute('aria-invalid', 'true');
    expect(reason.getAttribute('aria-describedby')).toContain(
      screen.getByText('Escribe por qué corriges el resultado.').id,
    );
    expect(reason).toHaveFocus();
    expect(screen.getByRole('status')).toHaveTextContent('Revisa los campos marcados.');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('refuses a reason over 300 characters', async () => {
    const user = userEvent.setup();
    await openPage();

    await user.click(screen.getByRole('button', { name: /Sumar una carrera a Fake Lions/ }));
    await user.click(screen.getByLabelText('Motivo de la corrección'));
    await user.paste('x'.repeat(301));
    await user.click(screen.getByRole('button', { name: 'Revisar corrección' }));

    expect(screen.getByText('El motivo puede tener hasta 300 caracteres.')).toBeInTheDocument();
    expect(screen.getByText('301 de 300 caracteres')).toBeInTheDocument();
  });

  it('treats a reason of only spaces as missing', async () => {
    const user = userEvent.setup();
    await openPage();

    await user.click(screen.getByRole('button', { name: /Sumar una carrera a Fake Lions/ }));
    await user.type(screen.getByLabelText('Motivo de la corrección'), '     ');
    await user.click(screen.getByRole('button', { name: 'Revisar corrección' }));

    expect(screen.getByText('Escribe por qué corriges el resultado.')).toBeInTheDocument();
    expect(screen.getByText('0 de 300 caracteres')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('accepts a reason of exactly 300 characters', async () => {
    const user = userEvent.setup();
    await openPage();

    await user.click(screen.getByRole('button', { name: /Sumar una carrera a Fake Lions/ }));
    await user.click(screen.getByLabelText('Motivo de la corrección'));
    await user.paste('x'.repeat(300));
    await user.click(screen.getByRole('button', { name: 'Revisar corrección' }));

    expect(screen.getByRole('dialog', { name: '¿Corregir el resultado publicado?' })).toBeInTheDocument();
    expect(screen.getByLabelText('Motivo de la corrección')).toHaveAttribute('aria-invalid', 'false');
  });

  it('describes the reason field by its help and its counter while it has no problem', async () => {
    await openPage();

    const reason = screen.getByLabelText('Motivo de la corrección');

    const describedBy = reason.getAttribute('aria-describedby') ?? '';
    expect(describedBy).toContain(screen.getByText('0 de 300 caracteres').id);
    expect(describedBy).toContain(
      screen.getByText('Obligatorio, hasta 300 caracteres. Lo leen la directiva y el anotador del partido.').id,
    );
  });

  it('says nothing changed when the form is the published result', async () => {
    const user = userEvent.setup();
    await openPage();

    await user.type(screen.getByLabelText('Motivo de la corrección'), REASON);
    await user.click(screen.getByRole('button', { name: 'Revisar corrección' }));

    expect(screen.getByRole('status')).toHaveTextContent(
      'No cambiaste nada: modifica el marcador, las entradas, el volado o los jugadores.',
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('asks for the coin-toss winner of a tie, moving the focus to it', async () => {
    const user = userEvent.setup();
    await openPage();

    await user.click(screen.getByRole('button', { name: /Restar una carrera a Fake Lions/ }));
    await user.click(screen.getByRole('button', { name: /Restar una carrera a Fake Lions/ }));
    await user.type(screen.getByLabelText('Motivo de la corrección'), REASON);
    await user.click(screen.getByRole('button', { name: 'Revisar corrección' }));

    expect(screen.getByText('Elige qué equipo ganó el volado.')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Ganó Fake Lions' })).toHaveFocus();
  });

  it('confirms the score before and after, sends the correction and announces it', async () => {
    const user = userEvent.setup();
    await openPage();

    await user.click(screen.getByRole('button', { name: /Sumar una carrera a Fake Lions/ }));
    const home = screen.getByRole('group', { name: 'Local: Fake Lions' });
    await user.click(within(home).getByRole('checkbox', { name: /#1 Fake Player 1/ }));
    await user.click(within(home).getByRole('checkbox', { name: /#2 Fake Player 2/ }));
    await user.type(screen.getByLabelText('Motivo de la corrección'), `  ${REASON}  `);
    await user.click(screen.getByRole('button', { name: 'Revisar corrección' }));

    const dialog = screen.getByRole('dialog', { name: '¿Corregir el resultado publicado?' });
    expect(within(dialog).getByText('Marcador (Fake Lions-Fake Bears): 5-3 → 6-3')).toBeInTheDocument();
    expect(within(dialog).getByText(`Motivo: ${REASON}`)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Sí, corregir' }));

    const status = await screen.findByRole('status');
    expect(status).toHaveTextContent('Corregiste el resultado: 5-3 → 6-3.');
    expect(status).toHaveFocus();
    expect(screen.getByRole('link', { name: 'Ver los partidos del torneo' })).toHaveAttribute('href', GAMES_PATH);
    expect(reviewApi.correctGameReport).toHaveBeenCalledWith(
      expect.anything(),
      FAKE_ORGANIZATION_ID,
      FAKE_TOURNAMENT_ID,
      FAKE_GAME_ID,
      {
        gameRevision: 3,
        result: { homeRuns: 6, awayRuns: 3, inningsPlayed: 7, type: 'regular' },
        participants: [
          { teamEntryId: FAKE_HOME_ENTRY_ID, rosterEntryId: HOME_ROSTER_IDS[1] },
          { teamEntryId: FAKE_AWAY_ENTRY_ID, rosterEntryId: AWAY_ROSTER_IDS[0] },
        ],
        reason: REASON,
      },
    );
  });

  it.each(['GAME_REVISION_CONFLICT', 'GAME_REPORT_REVISION_CONFLICT'])(
    'says someone else changed the game after %s and reloads it',
    async (code) => {
      const user = userEvent.setup();
      reviewApi.correctGameReport.mockRejectedValueOnce(new ApiError({ status: 409, code }));
      await openPage();

      await user.click(screen.getByRole('button', { name: /Sumar una carrera a Fake Lions/ }));
      await user.type(screen.getByLabelText('Motivo de la corrección'), REASON);
      await user.click(screen.getByRole('button', { name: 'Revisar corrección' }));
      const dialog = screen.getByRole('dialog');
      await user.click(within(dialog).getByRole('button', { name: 'Sí, corregir' }));

      const alert = await within(dialog).findByRole('alert');
      expect(alert).toHaveTextContent(
        'Alguien más cambió este partido mientras lo corregías. Recarga para ver cómo quedó.',
      );
      expect(alert).not.toHaveTextContent('borrador');
      await user.click(within(dialog).getByRole('button', { name: 'Recargar' }));

      expect(captureApi.fetchCaptureGame).toHaveBeenCalledTimes(2);
    },
  );

  it('shows the text of a refusal it cannot reload away', async () => {
    const user = userEvent.setup();
    reviewApi.correctGameReport.mockRejectedValueOnce(new ApiError({ status: 400, code: 'GAME_CORRECTION_UNCHANGED' }));
    await openPage();

    await user.click(screen.getByRole('button', { name: /Sumar una carrera a Fake Lions/ }));
    await user.type(screen.getByLabelText('Motivo de la corrección'), REASON);
    await user.click(screen.getByRole('button', { name: 'Revisar corrección' }));
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Sí, corregir' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('La corrección es igual al resultado publicado');
    expect(within(dialog).getByRole('button', { name: 'Sí, corregir' })).toBeEnabled();
  });

  it.each([
    ['a submitted game', publishedGame({ status: 'submitted' }), approvedReport({ status: 'submitted' })],
    ['a game without a report', publishedGame({ status: 'scheduled' }), null],
  ])('offers no correction for %s', async (_case, game, report) => {
    captureApi.fetchCaptureGame.mockResolvedValue(game);
    captureApi.fetchGameReport.mockResolvedValue(report);
    await openPage();

    expect(
      await screen.findByText('Solo se corrige un resultado publicado. Este partido no tiene uno.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Revisar corrección' })).not.toBeInTheDocument();
  });

  it('shows a failed load with a retry', async () => {
    const user = userEvent.setup();
    captureApi.fetchCaptureGame.mockRejectedValueOnce(new ApiError({ status: 404, code: 'GAME_NOT_FOUND' }));
    renderAppRoute(PAGE_PATH, 'es', asRole('board'));

    await screen.findByRole('alert');
    await user.click(screen.getByRole('button', { name: 'Intentar de nuevo' }));

    expect(await screen.findByRole('button', { name: 'Revisar corrección' })).toBeInTheDocument();
  });

  it.each(['scorer', 'manager'] as const)('shows the 403 page to a %s, requesting nothing', async (role) => {
    renderAppRoute(PAGE_PATH, 'es', asRole(role));

    expect(await screen.findByRole('heading', { level: 1, name: 'Sin acceso' })).toBeInTheDocument();
    expect(captureApi.fetchCaptureGame).not.toHaveBeenCalled();
  });

  it('speaks English', async () => {
    renderAppRoute(PAGE_PATH, 'en', asRole('board'));

    expect(await screen.findByRole('heading', { level: 1, name: 'Correct result' })).toBeInTheDocument();
    expect(screen.getByLabelText('Reason for the correction')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Review correction' })).toBeInTheDocument();
  });
});
