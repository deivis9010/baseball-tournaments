import type {
  SettingsChange,
  TournamentResponse,
  UpdateTournamentSettingsRequest,
} from '@baseball-tournaments/contracts/baseball';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../../../src/core/http/api-error';
import { renderAppRoute } from '../../../app/render-app-route';
import { buildMe, buildMembership, FAKE_ORGANIZATION_ID } from '../../../builders/me-response';
import { buildTournament, FAKE_TOURNAMENT_ID } from '../../../builders/tournament-response';
import { createFakeSession } from '../../../helpers/fake-session';

const api = vi.hoisted(() => ({
  fetchTournament: vi.fn<(client: unknown, leagueId: string, id: string) => Promise<TournamentResponse>>(),
  updateTournamentSettings:
    vi.fn<
      (
        client: unknown,
        leagueId: string,
        id: string,
        body: UpdateTournamentSettingsRequest,
      ) => Promise<TournamentResponse>
    >(),
}));

// The real routes and page, with the API calls replaced: no network.
vi.mock('../../../../src/features/tournaments/services/tournaments-api', () => api);

const PATH = `/admin/leagues/${FAKE_ORGANIZATION_ID}/tournaments/${FAKE_TOURNAMENT_ID}/settings`;
const ACTOR_ID = '665f1c2a9b1e8a00dddd0001';

let tournament: TournamentResponse;

/** The mocked API keeps the tournament, applies a change and records it in the history. */
function serve() {
  api.fetchTournament.mockImplementation(() => Promise.resolve(tournament));
  api.updateTournamentSettings.mockImplementation((_client, _leagueId, _id, { changes, reason }) => {
    const at = '2027-04-02T12:00:00.000Z';
    const history: SettingsChange[] = Object.entries(changes).map(([field, to]) => ({
      at,
      actorId: ACTOR_ID,
      field: field as SettingsChange['field'],
      from: null,
      to: to as SettingsChange['to'],
      reason,
    }));
    const settings = { ...tournament.settings };
    for (const [field, value] of Object.entries(changes)) {
      Object.assign(settings, { [field]: value ?? undefined });
    }
    tournament = { ...tournament, settings, changeHistory: [...tournament.changeHistory, ...history] };
    return Promise.resolve(tournament);
  });
}

function signedInAs(role: 'board' | 'scorer') {
  return createFakeSession({ me: buildMe({ memberships: [buildMembership({ role })] }) }).controller;
}

async function openForm() {
  return screen.findByRole('button', { name: 'Guardar cambios' });
}

function writeReason(user: ReturnType<typeof userEvent.setup>, reason = 'Fake board meeting') {
  return user.type(screen.getByLabelText('Motivo del cambio'), reason);
}

describe('tournament settings page', () => {
  beforeEach(() => {
    tournament = buildTournament();
    serve();
  });

  afterEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    document.documentElement.lang = '';
    document.title = '';
  });

  it('shows the tournament name, a link back and the current values in groups', async () => {
    const user = userEvent.setup();
    const { router } = renderAppRoute(PATH, 'es', signedInAs('board'));

    expect(await screen.findByRole('heading', { level: 1, name: 'Reglas de Fake Aluminum Cup' })).toBeInTheDocument();
    expect(api.fetchTournament).toHaveBeenCalledWith(
      expect.anything(),
      FAKE_ORGANIZATION_ID,
      FAKE_TOURNAMENT_ID,
      expect.anything(),
    );
    for (const legend of ['Jugadores y rosters', 'Juegos', 'Forfeits', 'Criterios de desempate en la tabla']) {
      expect(screen.getByRole('group', { name: legend })).toBeInTheDocument();
    }
    expect(screen.getByLabelText('Apariciones mínimas para playoffs')).toHaveValue(5);
    expect(screen.getByLabelText('Cierre de rosters: hora')).toHaveValue('23:59');
    expect(screen.getByLabelText('Una sola categoría por temporada')).not.toBeChecked();
    expect(screen.getByLabelText('El forfeit cuenta como aparición')).toBeChecked();
    expect(screen.getByLabelText('Entradas por juego')).toHaveValue(null);
    expect(screen.getByText('Aún no se decide')).toBeInTheDocument();
    expect(screen.getByText(/No escribas datos personales/)).toBeInTheDocument();
    expect(screen.getByText('Las reglas no han cambiado desde que se creó el torneo.')).toBeInTheDocument();

    await user.click(screen.getByRole('link', { name: 'Volver a los torneos' }));
    expect(router.state.location.pathname).toBe(`/admin/leagues/${FAKE_ORGANIZATION_ID}/tournaments`);
  });

  it('takes the number ranges from SETTINGS_LIMITS', async () => {
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await openForm();

    const forfeitRuns = screen.getByLabelText('Carreras por forfeit');
    expect(forfeitRuns).toHaveAttribute('min', '1');
    expect(forfeitRuns).toHaveAttribute('max', '11');
    expect(screen.getByLabelText('Cierre de rosters: días después del juego')).toHaveAttribute('max', '14');
    expect(screen.getByLabelText('Máximo de entradas extra')).toHaveAttribute('max', '10');
  });

  it('shows the cap of extra innings only for a method that plays them', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await openForm();

    await user.selectOptions(screen.getByLabelText('Desempate de un juego'), 'Volado');

    expect(screen.queryByLabelText('Máximo de entradas extra')).not.toBeInTheDocument();
  });

  it('does not send without a reason', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await openForm();

    await user.clear(screen.getByLabelText('Carreras por forfeit'));
    await user.type(screen.getByLabelText('Carreras por forfeit'), '7');
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

    expect(screen.getByText('Escribe el motivo del cambio.')).toBeInTheDocument();
    expect(screen.getByLabelText('Motivo del cambio')).toHaveFocus();
    expect(api.updateTournamentSettings).not.toHaveBeenCalled();
  });

  it('checks a number out of range before sending', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await openForm();

    await user.clear(screen.getByLabelText('Carreras por forfeit'));
    await user.type(screen.getByLabelText('Carreras por forfeit'), '12');
    await writeReason(user);
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

    expect(screen.getByText('Escribe un número entero entre 1 y 11.')).toBeInTheDocument();
    expect(screen.getByLabelText('Carreras por forfeit')).toHaveFocus();
    expect(api.updateTournamentSettings).not.toHaveBeenCalled();
  });

  it('says so and sends nothing when nothing changed', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await openForm();

    await writeReason(user);
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

    expect(screen.getByText('No cambiaste ninguna regla; no se envió nada.')).toBeInTheDocument();
    expect(api.updateTournamentSettings).not.toHaveBeenCalled();
  });

  it('says nothing changed before asking for a reason', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await openForm();

    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

    expect(screen.getByText('No cambiaste ninguna regla; no se envió nada.')).toBeInTheDocument();
    expect(screen.queryByText('Escribe el motivo del cambio.')).not.toBeInTheDocument();
    expect(api.updateTournamentSettings).not.toHaveBeenCalled();
  });

  it('puts the focus on an empty deadline time', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await openForm();

    fireEvent.change(screen.getByLabelText('Cierre de rosters: hora'), { target: { value: '' } });
    await writeReason(user);
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

    expect(screen.getByText('Escribe la hora de cierre.')).toBeInTheDocument();
    expect(screen.getByLabelText('Cierre de rosters: hora')).toHaveFocus();
    expect(api.updateTournamentSettings).not.toHaveBeenCalled();
  });

  it('sends only the changed settings and then shows the new values and the history', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await openForm();

    await user.clear(screen.getByLabelText('Carreras por forfeit'));
    await user.type(screen.getByLabelText('Carreras por forfeit'), '7');
    fireEvent.change(screen.getByLabelText('Cierre de rosters: hora'), { target: { value: '20:00' } });
    await user.click(screen.getByLabelText('Una sola categoría por temporada'));
    await writeReason(user, '  Fake board meeting  ');
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

    expect(await screen.findByText('Se guardaron las reglas del torneo.')).toBeInTheDocument();
    expect(api.updateTournamentSettings).toHaveBeenCalledWith(
      expect.anything(),
      FAKE_ORGANIZATION_ID,
      FAKE_TOURNAMENT_ID,
      {
        changes: {
          oneCategoryPerSeason: true,
          rosterDeadline: { days: 2, time: '20:00' },
          forfeitRuns: 7,
        },
        reason: 'Fake board meeting',
      },
    );
    expect(screen.getByText('Se guardaron las reglas del torneo.').closest('[role="status"]')).toHaveFocus();
    expect(screen.getByLabelText('Carreras por forfeit')).toHaveValue(7);
    expect(screen.getByLabelText('Motivo del cambio')).toHaveValue('');
    const history = screen.getByRole('list', { name: 'Historial de cambios' });
    expect(within(history).getAllByRole('listitem')).toHaveLength(3);
    expect(history).toHaveTextContent('Después: 2 días después del juego, a las 20:00');
    expect(history).toHaveTextContent('Después: Sí');
  });

  it('sends only one request for two clicks before the page updates', async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    const save = await openForm();
    await user.clear(screen.getByLabelText('Carreras por forfeit'));
    await user.type(screen.getByLabelText('Carreras por forfeit'), '7');
    await writeReason(user);

    // Both clicks inside one act: the second one runs before React renders the disabled button.
    act(() => {
      save.click();
      save.click();
    });

    expect(await screen.findByText('Se guardaron las reglas del torneo.')).toBeInTheDocument();
    expect(api.updateTournamentSettings).toHaveBeenCalledTimes(1);
  });

  it('sends null when an optional setting that was set is cleared', async () => {
    tournament = buildTournament({ settings: { ...buildTournament().settings, rainMinInnings: 5 } });
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await openForm();

    await user.clear(screen.getByLabelText('Entradas mínimas con lluvia'));
    await writeReason(user);
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

    await waitFor(() => {
      expect(api.updateTournamentSettings).toHaveBeenCalledWith(
        expect.anything(),
        FAKE_ORGANIZATION_ID,
        FAKE_TOURNAMENT_ID,
        { changes: { rainMinInnings: null }, reason: 'Fake board meeting' },
      );
    });
  });

  // Many typed keys and clicks: about 1.5 s alone, but over the default 5 s when every worker is busy.
  it('edits the ordered list of standings tie-breakers', { timeout: 15_000 }, async () => {
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await openForm();

    await user.click(screen.getByRole('button', { name: 'Agregar criterio' }));
    expect(screen.getByLabelText('Criterio 1')).toHaveFocus();
    await user.type(screen.getByLabelText('Criterio 1'), 'Fake head to head');
    await user.click(screen.getByRole('button', { name: 'Agregar criterio' }));
    await user.type(screen.getByLabelText('Criterio 2'), 'Fake run difference');
    await user.click(screen.getByRole('button', { name: 'Agregar criterio' }));
    await user.click(screen.getByRole('button', { name: 'Subir el criterio 2' }));
    expect(screen.getByLabelText('Criterio 1')).toHaveValue('Fake run difference');
    await user.click(screen.getByRole('button', { name: 'Bajar el criterio 1' }));
    expect(screen.getByLabelText('Criterio 1')).toHaveValue('Fake head to head');

    // The third one is empty: it must be written or removed.
    await writeReason(user);
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    expect(screen.getByText('Escribe cada criterio o quita los vacíos.')).toBeInTheDocument();
    expect(screen.getByLabelText('Criterio 3')).toHaveFocus();

    await user.click(screen.getByRole('button', { name: 'Quitar el criterio 3' }));
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

    await waitFor(() => {
      expect(api.updateTournamentSettings).toHaveBeenCalledWith(
        expect.anything(),
        FAKE_ORGANIZATION_ID,
        FAKE_TOURNAMENT_ID,
        {
          changes: { standingsTiebreakers: ['Fake head to head', 'Fake run difference'] },
          reason: 'Fake board meeting',
        },
      );
    });
  });

  it('lists the history newest first with readable values and no account id', async () => {
    tournament = buildTournament({
      changeHistory: [
        {
          at: '2027-03-01T12:00:00.000Z',
          actorId: ACTOR_ID,
          field: 'forfeitCredit',
          from: true,
          to: false,
          reason: 'Fake first meeting',
        },
        {
          at: '2027-04-01T12:00:00.000Z',
          actorId: ACTOR_ID,
          field: 'rosterDeadline',
          from: { days: 2, time: '23:59' },
          to: { days: 3, time: '20:00' },
          reason: 'Fake second meeting',
        },
        {
          at: '2027-05-01T12:00:00.000Z',
          actorId: ACTOR_ID,
          field: 'innings',
          from: 7,
          to: null,
          reason: 'Fake third meeting',
        },
      ],
    });
    renderAppRoute(PATH, 'es', signedInAs('board'));

    const history = await screen.findByRole('list', { name: 'Historial de cambios' });
    const items = within(history).getAllByRole('listitem');

    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent('1 de mayo de 2027');
    expect(items[0]).toHaveTextContent('Entradas por juego');
    expect(items[0]).toHaveTextContent('Antes: 7');
    expect(items[0]).toHaveTextContent('Después: Sin definir');
    expect(items[0]).toHaveTextContent('Motivo: Fake third meeting');
    expect(items[1]).toHaveTextContent('Cierre de rosters');
    expect(items[1]).toHaveTextContent('Antes: 2 días después del juego, a las 23:59');
    expect(items[1]).toHaveTextContent('Después: 3 días después del juego, a las 20:00');
    expect(items[2]).toHaveTextContent('Antes: Sí');
    expect(items[2]).toHaveTextContent('Después: No');
    expect(items[2]).toHaveTextContent('Motivo: Fake first meeting');
    expect(history).not.toHaveTextContent(ACTOR_ID);
  });

  it('shows TOURNAMENT_CLOSED above the form', async () => {
    api.updateTournamentSettings.mockRejectedValue(new ApiError({ status: 409, code: 'TOURNAMENT_CLOSED' }));
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await openForm();

    await user.click(screen.getByLabelText('El forfeit cuenta como aparición'));
    await writeReason(user);
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

    expect(
      await screen.findByText('El torneo está terminado o cancelado; sus reglas ya no se pueden cambiar.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Guardar cambios' })).toBeEnabled();
  });

  it('puts a rule the API reports next to its field', async () => {
    api.updateTournamentSettings.mockRejectedValue(
      new ApiError({
        status: 400,
        code: 'VALIDATION_FAILED',
        details: { fields: [{ field: 'changes.forfeitRuns', constraints: ['max'] }] },
      }),
    );
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));
    await openForm();

    await user.clear(screen.getByLabelText('Carreras por forfeit'));
    await user.type(screen.getByLabelText('Carreras por forfeit'), '8');
    await writeReason(user);
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

    expect(await screen.findByText('Escribe un número entero entre 1 y 11.')).toBeInTheDocument();
    expect(screen.getByLabelText('Carreras por forfeit')).toHaveFocus();
    expect(screen.getByLabelText('Carreras por forfeit')).toHaveAttribute('aria-invalid', 'true');
  });

  it('shows a scorer the settings read-only', async () => {
    tournament = buildTournament({ status: 'active' });
    renderAppRoute(PATH, 'es', signedInAs('scorer'));

    expect(
      await screen.findByText('Puedes consultar las reglas; solo la directiva puede cambiarlas.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Guardar cambios' })).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Reglas actuales' })).toBeInTheDocument();
    expect(screen.getByText('2 días después del juego, a las 23:59')).toBeInTheDocument();
    expect(
      screen.getByText('Entradas extra y, si sigue el empate, volado, sin límite de entradas extra'),
    ).toBeInTheDocument();
    expect(screen.getAllByText('Sin definir')).toHaveLength(2);
    expect(screen.getByText('Aún no se decide')).toBeInTheDocument();
  });

  it.each([
    ['finished', 'El torneo está terminado: sus reglas ya no se pueden cambiar.'],
    ['cancelled', 'El torneo está cancelado: sus reglas ya no se pueden cambiar.'],
  ] as const)('shows the board a %s tournament read-only', async (status, notice) => {
    tournament = buildTournament({ status });
    renderAppRoute(PATH, 'es', signedInAs('board'));

    expect(await screen.findByText(notice)).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveAccessibleDescription(notice);
    expect(screen.queryByRole('button', { name: 'Guardar cambios' })).not.toBeInTheDocument();
  });

  it('shows the load error and loads again on retry', async () => {
    api.fetchTournament.mockRejectedValueOnce(new ApiError({ status: 404, code: 'TOURNAMENT_NOT_FOUND' }));
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInAs('board'));

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Reglas del torneo' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Intentar de nuevo' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Reglas de Fake Aluminum Cup' })).toBeInTheDocument();
  });

  it('shows the screen in english', async () => {
    renderAppRoute(PATH, 'en', signedInAs('board'));

    expect(await screen.findByRole('heading', { level: 1, name: 'Rules of Fake Aluminum Cup' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to the tournaments' })).toBeInTheDocument();
    expect(screen.getByLabelText('Runs for a forfeit')).toHaveValue(9);
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeInTheDocument();
    expect(screen.getByText('Change history')).toBeInTheDocument();
  });
});
