import type { MyGameResponse } from '@baseball-tournaments/contracts/baseball';
import {
  type MeMembership,
  type OrganizationResponse,
  PLATFORM_ROLES,
  type PlatformRole,
} from '@baseball-tournaments/contracts/core';
import { screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../../../src/core/http/api-error';
import { renderAppRoute } from '../../../app/render-app-route';
import { buildMyGame } from '../../../builders/game-response';
import { buildOrganizationResponse } from '../../../builders/organization-response';
import {
  buildMe,
  buildMembership,
  FAKE_ORGANIZATION_ID,
  SECOND_FAKE_ORGANIZATION_ID,
} from '../../../builders/me-response';
import { FAKE_TEAM_ID } from '../../../builders/team-response';
import { createFakeSession } from '../../../helpers/fake-session';

const myGamesApi = vi.hoisted(() => ({
  fetchAllMyGames: vi.fn<(client: unknown, leagueId: string) => Promise<MyGameResponse[]>>(),
}));

// A super admin without a membership has the league looked up through the API.
const leaguesApi = vi.hoisted(() => ({
  findOrganization: vi.fn<(client: unknown, organizationId: string) => Promise<OrganizationResponse>>(),
  checkLeagueAccess: vi.fn<(client: unknown, leagueId: string) => Promise<void>>(),
}));

// The real routes and pages, with the API calls replaced: no network.
vi.mock('../../../../src/features/my-games/services/my-games-api', () => myGamesApi);
vi.mock('../../../../src/features/leagues/services/leagues-api', () => leaguesApi);

const HOME_PATH = `/admin/leagues/${FAKE_ORGANIZATION_ID}`;
const PAGE_PATH = `${HOME_PATH}/my-games`;
const SCORER = buildMembership({ role: 'scorer' });

beforeEach(() => {
  leaguesApi.findOrganization.mockResolvedValue(buildOrganizationResponse({ id: FAKE_ORGANIZATION_ID }));
  leaguesApi.checkLeagueAccess.mockResolvedValue(undefined);
});

function signedInWith(memberships: MeMembership[], platformRoles: PlatformRole[] = []) {
  return createFakeSession({ me: buildMe({ memberships, platformRoles }) }).controller;
}

describe('my games card on the league home', () => {
  beforeEach(() => {
    myGamesApi.fetchAllMyGames.mockResolvedValue([]);
  });

  afterEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    document.documentElement.lang = '';
    document.title = '';
  });

  it('shows a scorer the card, which opens my games', async () => {
    const user = userEvent.setup();
    const { router } = renderAppRoute(HOME_PATH, 'es', signedInWith([SCORER]));

    await user.click(await screen.findByRole('link', { name: /Mis partidos/ }));

    expect(router.state.location.pathname).toBe(PAGE_PATH);
    expect(await screen.findByRole('heading', { level: 1, name: 'Mis partidos' })).toBeInTheDocument();
  });

  it('asks the API nothing on the home', async () => {
    renderAppRoute(HOME_PATH, 'es', signedInWith([SCORER]));

    expect(await screen.findByRole('link', { name: /Mis partidos/ })).toBeInTheDocument();
    expect(myGamesApi.fetchAllMyGames).not.toHaveBeenCalled();
  });

  it.each([
    ['a board member', [buildMembership({ role: 'board' })], []],
    ['a manager', [buildMembership({ role: 'manager', scope: { type: 'team', id: FAKE_TEAM_ID } })], []],
    [
      'a scorer of another league only',
      [
        buildMembership({ role: 'board' }),
        buildMembership({ organizationId: SECOND_FAKE_ORGANIZATION_ID, role: 'scorer' }),
      ],
      [],
    ],
    ['a super admin without the scorer role', [], [PLATFORM_ROLES.SUPER_ADMIN]],
  ])('hides the card from %s', async (_case, memberships, platformRoles) => {
    renderAppRoute(HOME_PATH, 'es', signedInWith(memberships, platformRoles));

    expect(await screen.findByRole('navigation', { name: 'Secciones de la liga' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Mis partidos/ })).not.toBeInTheDocument();
  });

  it('shows the card in English', async () => {
    renderAppRoute(HOME_PATH, 'en', signedInWith([SCORER]));

    expect(await screen.findByRole('link', { name: /My games/ })).toBeInTheDocument();
  });
});

describe('my games page', () => {
  afterEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    document.documentElement.lang = '';
    document.title = '';
  });

  it('groups the games to capture, returned and submitted, each with its date, teams, venue and tournament', async () => {
    myGamesApi.fetchAllMyGames.mockResolvedValue([
      buildMyGame({ id: '665f1c2a9b1e8a00ffff0001' }),
      buildMyGame({
        id: '665f1c2a9b1e8a00ffff0002',
        status: 'returned',
        startDate: '2027-03-14',
        startTime: '12:30',
        tournament: { id: '665f1c2a9b1e8a00bbbb0002', name: 'Fake Spring Cup' },
      }),
      buildMyGame({ id: '665f1c2a9b1e8a00ffff0003', status: 'submitted' }),
      buildMyGame({ id: '665f1c2a9b1e8a00ffff0004' }),
    ]);
    renderAppRoute(PAGE_PATH, 'es', signedInWith([SCORER]));

    const toCapture = await screen.findByRole('region', { name: 'Por capturar' });
    const returned = screen.getByRole('region', { name: 'Devueltos' });
    const submitted = screen.getByRole('region', { name: 'Enviados' });

    expect(myGamesApi.fetchAllMyGames).toHaveBeenCalledWith(expect.anything(), FAKE_ORGANIZATION_ID, expect.anything());
    expect(within(toCapture).getAllByRole('listitem')).toHaveLength(2);
    expect(within(submitted).getAllByRole('listitem')).toHaveLength(1);
    const [item] = within(returned).getAllByRole('listitem');
    expect(item).toHaveTextContent('14 de marzo de 2027, 12:30');
    expect(item).toHaveTextContent('LocalFake Lions');
    expect(item).toHaveTextContent('VisitanteFake Bears');
    expect(item).toHaveTextContent('Estadio: Fake Ballpark');
    expect(item).toHaveTextContent('Torneo: Fake Spring Cup');
    expect(screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)).toEqual([
      'Por capturar',
      'Devueltos',
      'Enviados',
    ]);
  });

  it('offers "Capturar" on the games to capture and returned, not on the submitted ones', async () => {
    myGamesApi.fetchAllMyGames.mockResolvedValue([
      buildMyGame({ id: '665f1c2a9b1e8a00ffff0001' }),
      buildMyGame({ id: '665f1c2a9b1e8a00ffff0002', status: 'returned' }),
      buildMyGame({ id: '665f1c2a9b1e8a00ffff0003', status: 'submitted' }),
    ]);
    renderAppRoute(PAGE_PATH, 'es', signedInWith([SCORER]));

    const submitted = await screen.findByRole('region', { name: 'Enviados' });
    const links = screen.getAllByRole('link', { name: /^Capturar Fake Bears en Fake Lions, / });

    expect(links).toHaveLength(2);
    expect(links[0]).toHaveTextContent('Capturar');
    expect(links[0]).toHaveAttribute(
      'href',
      `${HOME_PATH}/tournaments/${buildMyGame().tournament.id}/games/665f1c2a9b1e8a00ffff0001/capture`,
    );
    expect(within(submitted).queryByRole('link', { name: /^Capturar/ })).not.toBeInTheDocument();
  });

  it('shows the empty state of each group without games', async () => {
    myGamesApi.fetchAllMyGames.mockResolvedValue([buildMyGame({ status: 'returned' })]);
    renderAppRoute(PAGE_PATH, 'es', signedInWith([SCORER]));

    expect(await screen.findByText('No tienes partidos por capturar.')).toBeInTheDocument();
    expect(screen.getByText('No tienes partidos enviados esperando revisión.')).toBeInTheDocument();
    expect(screen.queryByText('No tienes partidos devueltos por la directiva.')).not.toBeInTheDocument();
  });

  it('shows a load error with a way to try again', async () => {
    myGamesApi.fetchAllMyGames
      .mockRejectedValueOnce(new ApiError({ status: 503, code: 'SERVICE_UNAVAILABLE' }))
      .mockResolvedValueOnce([buildMyGame()]);
    const user = userEvent.setup();
    renderAppRoute(PAGE_PATH, 'es', signedInWith([SCORER]));

    await user.click(await screen.findByRole('button', { name: 'Intentar de nuevo' }));

    expect(await screen.findByText('Fake Lions')).toBeInTheDocument();
  });

  it.each([
    ['a board member', [buildMembership({ role: 'board' })], []],
    ['a super admin without the scorer role', [], [PLATFORM_ROLES.SUPER_ADMIN]],
  ])('answers the 403 page to %s, asking the API nothing', async (_case, memberships, platformRoles) => {
    renderAppRoute(PAGE_PATH, 'es', signedInWith(memberships, platformRoles));

    expect(await screen.findByRole('heading', { level: 1, name: 'Sin acceso' })).toBeInTheDocument();
    expect(myGamesApi.fetchAllMyGames).not.toHaveBeenCalled();
  });

  it('shows the groups in English', async () => {
    myGamesApi.fetchAllMyGames.mockResolvedValue([]);
    renderAppRoute(PAGE_PATH, 'en', signedInWith([SCORER]));

    expect(await screen.findByRole('region', { name: 'To capture' })).toBeInTheDocument();
    expect(screen.getByText('You have no submitted games waiting for review.')).toBeInTheDocument();
  });
});
