import type { MyTeamResponse } from '@baseball-tournaments/contracts/baseball';
import type { MeMembership } from '@baseball-tournaments/contracts/core';
import { screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../../src/core/http/api-error';
import { renderAppRoute } from '../../app/render-app-route';
import {
  buildMe,
  buildMembership,
  FAKE_ORGANIZATION_ID,
  SECOND_FAKE_ORGANIZATION_ID,
} from '../../builders/me-response';
import { buildMyTeam } from '../../builders/team-manager-response';
import { FAKE_TEAM_ID } from '../../builders/team-response';
import { FAKE_TOURNAMENT_ID } from '../../builders/tournament-response';
import { createFakeSession } from '../../helpers/fake-session';

const myTeamsApi = vi.hoisted(() => ({
  fetchAllMyTeams: vi.fn<(client: unknown, leagueId: string) => Promise<MyTeamResponse[]>>(),
}));

// The real routes and home page, with the API call replaced: no network.
vi.mock('../../../src/features/leagues/services/my-teams-api', () => myTeamsApi);

const PATH = `/admin/leagues/${FAKE_ORGANIZATION_ID}`;

function signedInWith(...memberships: MeMembership[]) {
  return createFakeSession({ me: buildMe({ memberships }) }).controller;
}

const MANAGER = buildMembership({ role: 'manager', scope: { type: 'team', id: FAKE_TEAM_ID } });

describe('my team on the league home', () => {
  beforeEach(() => {
    myTeamsApi.fetchAllMyTeams.mockResolvedValue([buildMyTeam()]);
  });

  afterEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    document.documentElement.lang = '';
    document.title = '';
  });

  it('shows a manager its team, with its colors and open tournaments, the API answer only', async () => {
    const user = userEvent.setup();
    const { router } = renderAppRoute(PATH, 'es', signedInWith(MANAGER));

    const section = await screen.findByRole('region', { name: 'Mi equipo' });

    expect(myTeamsApi.fetchAllMyTeams).toHaveBeenCalledWith(expect.anything(), FAKE_ORGANIZATION_ID, expect.anything());
    const teams = within(section)
      .getAllByRole('listitem')
      .filter((item) => item.textContent.includes('Fake Lions'));
    expect(teams).toHaveLength(1);
    expect(within(section).getByRole('img', { name: 'Color principal: #aa0000' })).toBeInTheDocument();
    expect(within(section).getByText('Borrador')).toBeInTheDocument();
    await user.click(within(section).getByRole('link', { name: 'Fake Aluminum Cup' }));
    expect(router.state.location.pathname).toBe(`${PATH}/tournaments/${FAKE_TOURNAMENT_ID}/teams`);
  });

  it('links each open tournament of the team to its roster, named by the tournament', async () => {
    renderAppRoute(PATH, 'es', signedInWith(MANAGER));

    const section = await screen.findByRole('region', { name: 'Mi equipo' });
    const link = await within(section).findByRole('link', { name: /^Nómina\s*Fake Aluminum Cup$/ });

    expect(link).toHaveAttribute(
      'href',
      `${PATH}/tournaments/${FAKE_TOURNAMENT_ID}/teams/665f1c2a9b1e8a00cccc0001/roster`,
    );
  });

  it('says so when a managed team is not registered in an open tournament, and marks it inactive', async () => {
    myTeamsApi.fetchAllMyTeams.mockResolvedValue([buildMyTeam({ active: false, tournaments: [] })]);
    renderAppRoute(PATH, 'es', signedInWith(MANAGER));

    const section = await screen.findByRole('region', { name: 'Mi equipo' });

    expect(await within(section).findByText('Aún no está inscrito en un torneo abierto.')).toBeInTheDocument();
    expect(within(section).getByText('Inactivo')).toBeInTheDocument();
  });

  it('shows the empty state when the API has no team for the manager', async () => {
    myTeamsApi.fetchAllMyTeams.mockResolvedValue([]);
    renderAppRoute(PATH, 'es', signedInWith(MANAGER));

    expect(await screen.findByText(/Todavía no tienes equipos asignados en esta liga/)).toBeInTheDocument();
  });

  it('shows a load error with a way to try again', async () => {
    myTeamsApi.fetchAllMyTeams.mockRejectedValueOnce(new ApiError({ status: 503, code: 'SERVICE_UNAVAILABLE' }));
    const user = userEvent.setup();
    renderAppRoute(PATH, 'es', signedInWith(MANAGER));

    await user.click(await screen.findByRole('button', { name: 'Intentar de nuevo' }));

    expect(await screen.findByText('Fake Lions')).toBeInTheDocument();
  });

  it.each([
    ['a board member', [buildMembership({ role: 'board' })]],
    ['a scorer', [buildMembership({ role: 'scorer' })]],
    [
      'a manager of another league',
      [
        buildMembership({ role: 'scorer' }),
        buildMembership({ organizationId: SECOND_FAKE_ORGANIZATION_ID, role: 'manager' }),
      ],
    ],
  ])('hides the card from %s and asks nothing', async (_case, memberships) => {
    renderAppRoute(PATH, 'es', signedInWith(...memberships));

    expect(await screen.findByRole('navigation', { name: 'Secciones de la liga' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Mi equipo' })).not.toBeInTheDocument();
    expect(myTeamsApi.fetchAllMyTeams).not.toHaveBeenCalled();
  });

  it('shows the texts in English', async () => {
    renderAppRoute(PATH, 'en', signedInWith(MANAGER));

    expect(await screen.findByRole('region', { name: 'My team' })).toBeInTheDocument();
  });
});
