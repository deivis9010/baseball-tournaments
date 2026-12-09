import { LEAGUE_ROLES } from '@baseball-tournaments/contracts/baseball';
import { describe, expect, it } from 'vitest';

import { leagueRoleLabel } from '../../src/app/role-labels';

describe('leagueRoleLabel', () => {
  it.each([
    [LEAGUE_ROLES.BOARD, 'roles.board'],
    [LEAGUE_ROLES.SCORER, 'roles.scorer'],
    [LEAGUE_ROLES.MANAGER, 'roles.manager'],
  ])('names the league role %s', (role, key) => {
    const label = leagueRoleLabel(role);

    expect(label).toBe(key);
  });

  it.each(['visitor', 'superAdmin', '', 'toString'])('does not name %j, which is not a league role', (role) => {
    const label = leagueRoleLabel(role);

    expect(label).toBeUndefined();
  });
});
