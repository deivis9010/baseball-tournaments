import { describe, expect, it } from 'vitest';

import { canManageLeague } from '../../../src/features/leagues/use-can-manage-league';
import {
  buildMe,
  buildMembership,
  FAKE_ORGANIZATION_ID,
  SECOND_FAKE_ORGANIZATION_ID,
} from '../../builders/me-response';

describe('canManageLeague', () => {
  it('lets a board member of the league write', () => {
    const me = buildMe({ memberships: [buildMembership({ role: 'board' })] });

    expect(canManageLeague(me, FAKE_ORGANIZATION_ID)).toBe(true);
  });

  it('lets a super admin write without a membership', () => {
    const me = buildMe({ memberships: [], platformRoles: ['superAdmin'] });

    expect(canManageLeague(me, FAKE_ORGANIZATION_ID)).toBe(true);
  });

  it.each(['scorer', 'manager'])('keeps a %s read-only', (role) => {
    const me = buildMe({ memberships: [buildMembership({ role })] });

    expect(canManageLeague(me, FAKE_ORGANIZATION_ID)).toBe(false);
  });

  it('does not count a board role in another league', () => {
    const me = buildMe({
      memberships: [buildMembership({ organizationId: SECOND_FAKE_ORGANIZATION_ID, role: 'board' })],
    });

    expect(canManageLeague(me, FAKE_ORGANIZATION_ID)).toBe(false);
  });
});
