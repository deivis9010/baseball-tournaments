import { PLATFORM_ROLES } from '@baseball-tournaments/contracts/core';
import { describe, expect, it } from 'vitest';

import { canProposeForTeam, canReadTeamRoster, isManagerOfTeam } from '../../../src/features/rosters/roster-access';
import { buildMe, buildMembership, FAKE_ORGANIZATION_ID } from '../../builders/me-response';
import { FAKE_TEAM_ID } from '../../builders/team-response';

const OTHER_TEAM = '665f1c2a9b1e8a00dddd9999';

function meWith(role: string, teamId?: string) {
  return buildMe({
    memberships: [buildMembership({ role, ...(teamId === undefined ? {} : { scope: { type: 'team', id: teamId } }) })],
  });
}

describe('roster access', () => {
  it('lets the manager of the team propose and read, and not another manager', () => {
    expect(isManagerOfTeam(meWith('manager', FAKE_TEAM_ID), FAKE_ORGANIZATION_ID, FAKE_TEAM_ID)).toBe(true);
    expect(canProposeForTeam(meWith('manager', OTHER_TEAM), FAKE_ORGANIZATION_ID, FAKE_TEAM_ID)).toBe(false);
    expect(canReadTeamRoster(meWith('manager', OTHER_TEAM), FAKE_ORGANIZATION_ID, FAKE_TEAM_ID)).toBe(false);
  });

  it('lets the board and a super admin propose for any team', () => {
    expect(canProposeForTeam(meWith('board'), FAKE_ORGANIZATION_ID, FAKE_TEAM_ID)).toBe(true);
    expect(
      canProposeForTeam(
        buildMe({ platformRoles: [PLATFORM_ROLES.SUPER_ADMIN], memberships: [] }),
        FAKE_ORGANIZATION_ID,
        FAKE_TEAM_ID,
      ),
    ).toBe(true);
  });

  it('lets a scorer read but not propose', () => {
    expect(canReadTeamRoster(meWith('scorer'), FAKE_ORGANIZATION_ID, FAKE_TEAM_ID)).toBe(true);
    expect(canProposeForTeam(meWith('scorer'), FAKE_ORGANIZATION_ID, FAKE_TEAM_ID)).toBe(false);
  });

  it('ignores memberships of another league', () => {
    expect(canReadTeamRoster(meWith('board'), 'another-league', FAKE_TEAM_ID)).toBe(false);
  });
});
