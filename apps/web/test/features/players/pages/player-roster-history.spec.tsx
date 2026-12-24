import type { PlayerResponse, PlayerRosterHistoryItem } from '@baseball-tournaments/contracts/baseball';
import { screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as RostersApi from '../../../../src/features/rosters/services/rosters-api';

import { ApiError } from '../../../../src/core/http/api-error';
import type { Locale } from '../../../../src/core/i18n/types';
import { renderAppRoute } from '../../../app/render-app-route';
import { buildMe, buildMembership, FAKE_ORGANIZATION_ID } from '../../../builders/me-response';
import { buildPlayer, FAKE_PLAYER_ID } from '../../../builders/player-response';
import { buildPlayerRosterHistoryItem } from '../../../builders/roster-entry-response';
import { createFakeSession } from '../../../helpers/fake-session';

const playersApi = vi.hoisted(() => ({
  fetchPlayerPage: vi.fn(),
  fetchPlayer: vi.fn<() => Promise<PlayerResponse>>(),
  createPlayer: vi.fn(),
  updatePlayer: vi.fn(),
}));
const identityApi = vi.hoisted(() => ({
  fetchPlayerIdentity: vi.fn(() => Promise.resolve({ hasCurp: false })),
  savePlayerIdentity: vi.fn(),
  revealPlayerIdentity: vi.fn(),
  searchPlayerByCurp: vi.fn(),
}));
const history = vi.hoisted(() =>
  vi.fn<(client: unknown, leagueId: string, playerId: string) => Promise<PlayerRosterHistoryItem[]>>(),
);

// The real route and page, with the API calls replaced: no network.
vi.mock('../../../../src/features/players/services/players-api', () => playersApi);
vi.mock('../../../../src/features/players/services/player-identity-api', () => identityApi);
vi.mock('../../../../src/features/rosters/services/rosters-api', async (importOriginal) => ({
  ...(await importOriginal<typeof RostersApi>()),
  fetchPlayerRosterHistory: history,
}));

const PATH = `/admin/leagues/${FAKE_ORGANIZATION_ID}/players/${FAKE_PLAYER_ID}`;

function render(role: 'board' | 'scorer' | 'manager' = 'board', locale: Locale = 'es') {
  const me = buildMe({ memberships: [buildMembership({ role })] });
  return renderAppRoute(PATH, locale, createFakeSession({ me }).controller);
}

beforeEach(() => {
  playersApi.fetchPlayer.mockResolvedValue(buildPlayer());
  history.mockResolvedValue([
    buildPlayerRosterHistoryItem({
      id: 'h2',
      number: 21,
      status: 'released',
      active: false,
      from: '2027-03-02',
      to: '2027-04-01',
      releaseReason: 'Fake reason: moved away',
    }),
    buildPlayerRosterHistoryItem({
      id: 'h1',
      status: 'rejected',
      active: false,
      from: null,
      rejectionReason: 'Fake reason: missing form',
      tournament: { id: 't0', name: 'Torneo Anterior' },
    }),
  ]);
});

afterEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  document.documentElement.lang = '';
  document.title = '';
});

describe('player roster history', () => {
  it.each(['board', 'scorer', 'manager'] as const)(
    'shows a %s each tournament and team with the number, status, dates and reason',
    async (role) => {
      render(role);

      const section = await screen.findByRole('region', { name: 'Historial de nóminas' });
      const items = await within(section).findAllByRole('listitem');

      expect(history).toHaveBeenCalledWith(expect.anything(), FAKE_ORGANIZATION_ID, FAKE_PLAYER_ID, expect.anything());
      expect(items).toHaveLength(2);
      const [first, second] = items;
      if (first === undefined || second === undefined) throw new Error('expected two items');
      expect(within(first).getByText('Equipo de Prueba · número 21')).toBeInTheDocument();
      expect(within(first).getByText('Dado de baja')).toBeInTheDocument();
      expect(within(first).getByText('Torneo: Torneo de Prueba')).toBeInTheDocument();
      expect(within(first).getByText('Del 2 de marzo de 2027 al 1 de abril de 2027')).toBeInTheDocument();
      expect(within(first).getByText('Motivo de la baja: Fake reason: moved away')).toBeInTheDocument();
      expect(within(second).getByText('Rechazado')).toBeInTheDocument();
      expect(within(second).getByText('Torneo: Torneo Anterior')).toBeInTheDocument();
      expect(within(second).getByText('Motivo del rechazo: Fake reason: missing form')).toBeInTheDocument();
    },
  );

  it('shows the history in English', async () => {
    render('board', 'en');

    const section = await screen.findByRole('region', { name: 'Roster history' });

    expect(await within(section).findByText('From March 2, 2027 to April 1, 2027')).toBeInTheDocument();
    expect(within(section).getByText('Reason for the release: Fake reason: moved away')).toBeInTheDocument();
  });

  it('shows only the release date of an entry approved before the approval date was stored', async () => {
    history.mockResolvedValue([
      buildPlayerRosterHistoryItem({ id: 'h3', status: 'released', active: false, from: null, to: '2027-04-01' }),
    ]);
    render('board');

    const section = await screen.findByRole('region', { name: 'Historial de nóminas' });

    expect(await within(section).findByText('Hasta el 1 de abril de 2027')).toBeInTheDocument();
    expect(within(section).queryByText(/^Del |^Desde el /)).not.toBeInTheDocument();
  });

  it('says when there is nothing the account may see', async () => {
    history.mockResolvedValue([]);
    render('manager');

    expect(
      await screen.findByText('Este jugador aún no aparece en ninguna nómina que puedas consultar.'),
    ).toBeInTheDocument();
  });

  it('shows the translated error of the load and tries again', async () => {
    history.mockRejectedValueOnce(new ApiError({ status: 404, code: 'PLAYER_NOT_FOUND' }));
    const user = userEvent.setup();
    render('scorer');

    const section = await screen.findByRole('region', { name: 'Historial de nóminas' });
    expect(await within(section).findByRole('alert')).toBeInTheDocument();
    await user.click(within(section).getByRole('button', { name: 'Intentar de nuevo' }));

    expect(await within(section).findAllByRole('listitem')).toHaveLength(2);
    expect(history).toHaveBeenCalledTimes(2);
  });
});
