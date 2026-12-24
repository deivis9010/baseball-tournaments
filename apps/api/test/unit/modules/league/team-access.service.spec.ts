import { describe, expect, it } from '@jest/globals';
import { ERROR_CODES, type MeMembership } from '@baseball-tournaments/contracts/core';
import { HttpStatus } from '@nestjs/common';
import { AppError } from '../../../../src/common/errors/app-error';
import type { AuthenticatedUser } from '../../../../src/core/auth/authenticated-user';
import { TeamAccessService } from '../../../../src/modules/league/team-access.service';

const LEAGUE_ID = '665f1c2e8a1b2c3d4e5f6a70';
const OTHER_LEAGUE_ID = '665f1c2e8a1b2c3d4e5f6a71';
const TEAM_ID = '665f1c2e8a1b2c3d4e5f6a7e';
const OTHER_TEAM_ID = '665f1c2e8a1b2c3d4e5f6a7f';

function membership(overrides: Partial<MeMembership> = {}): MeMembership {
  return {
    organizationId: LEAGUE_ID,
    organizationName: 'Fake League',
    organizationSlug: 'fake-league',
    role: 'manager',
    scope: { type: 'team', id: TEAM_ID },
    ...overrides,
  };
}

function userWith(memberships: readonly MeMembership[], superAdmin = false): AuthenticatedUser {
  return {
    id: '665f1c2e8a1b2c3d4e5f6a7b',
    platformRoles: superAdmin ? ['superAdmin'] : [],
    memberships,
    mustChangePassword: false,
  };
}

/** The error `run` threw, so its fields can be asserted. */
function errorOf(run: () => void): unknown {
  try {
    run();
  } catch (error: unknown) {
    return error;
  }
  throw new Error('expected the call to throw');
}

describe('TeamAccessService', () => {
  const service = new TeamAccessService();

  describe('managedTeamIds', () => {
    it('gives the team of a manager membership with a team scope in the league', () => {
      expect(service.managedTeamIds(userWith([membership()]), LEAGUE_ID)).toEqual([TEAM_ID]);
    });

    it('gives every managed team once, in membership order, compared in lowercase', () => {
      const user = userWith([
        membership({ scope: { type: 'team', id: OTHER_TEAM_ID.toUpperCase() } }),
        membership(),
        membership({ role: 'scorer' }),
        membership({ scope: { type: 'team', id: OTHER_TEAM_ID } }),
      ]);

      expect(service.managedTeamIds(user, LEAGUE_ID.toUpperCase())).toEqual([OTHER_TEAM_ID, TEAM_ID]);
    });

    it('ignores a manager membership without scope', () => {
      const { scope: _scope, ...unscoped } = membership();

      expect(service.managedTeamIds(userWith([unscoped]), LEAGUE_ID)).toEqual([]);
    });

    it('ignores a manager membership with another scope type', () => {
      const user = userWith([membership({ scope: { type: 'venue', id: TEAM_ID } })]);

      expect(service.managedTeamIds(user, LEAGUE_ID)).toEqual([]);
    });

    it('ignores the memberships of another league', () => {
      const user = userWith([membership({ organizationId: OTHER_LEAGUE_ID })]);

      expect(service.managedTeamIds(user, LEAGUE_ID)).toEqual([]);
    });

    it('gives no team to a board member or a super admin without a manager membership', () => {
      expect(service.managedTeamIds(userWith([membership({ role: 'board', scope: undefined })]), LEAGUE_ID)).toEqual(
        [],
      );
      expect(service.managedTeamIds(userWith([], true), LEAGUE_ID)).toEqual([]);
    });
  });

  describe('canReadEveryTeam', () => {
    it('is true for a board member, a scorer of the league and a super admin', () => {
      expect(service.canReadEveryTeam(userWith([membership({ role: 'board', scope: undefined })]), LEAGUE_ID)).toBe(
        true,
      );
      expect(service.canReadEveryTeam(userWith([membership({ role: 'scorer', scope: undefined })]), LEAGUE_ID)).toBe(
        true,
      );
      expect(service.canReadEveryTeam(userWith([], true), LEAGUE_ID)).toBe(true);
    });

    it('is false for a manager and for a scorer of another league', () => {
      expect(service.canReadEveryTeam(userWith([membership()]), LEAGUE_ID)).toBe(false);
      expect(
        service.canReadEveryTeam(
          userWith([membership({ role: 'scorer', scope: undefined, organizationId: OTHER_LEAGUE_ID })]),
          LEAGUE_ID,
        ),
      ).toBe(false);
    });
  });

  describe('assertCanManageTeam', () => {
    it('lets a manager act on its own team, whatever the case of the id', () => {
      expect(() => {
        service.assertCanManageTeam(userWith([membership()]), LEAGUE_ID, TEAM_ID.toUpperCase());
      }).not.toThrow();
    });

    it('lets a board member of the league and a super admin act on every team', () => {
      const board = userWith([membership({ role: 'board', scope: undefined })]);

      expect(() => {
        service.assertCanManageTeam(board, LEAGUE_ID, OTHER_TEAM_ID);
      }).not.toThrow();
      expect(() => {
        service.assertCanManageTeam(userWith([], true), LEAGUE_ID, OTHER_TEAM_ID);
      }).not.toThrow();
      expect(service.canManageEveryTeam(board, LEAGUE_ID)).toBe(true);
    });

    it.each([
      ['a manager of another team', [membership({ scope: { type: 'team', id: OTHER_TEAM_ID } })]],
      ['a manager without scope', [membership({ scope: undefined })]],
      ['a manager with another scope type', [membership({ scope: { type: 'venue', id: TEAM_ID } })]],
      ['a manager of the team in another league', [membership({ organizationId: OTHER_LEAGUE_ID })]],
      ['a board member of another league', [membership({ organizationId: OTHER_LEAGUE_ID, role: 'board' })]],
      ['a scorer of the league', [membership({ role: 'scorer', scope: undefined })]],
    ])('rejects %s with 403 FORBIDDEN', (_case, memberships) => {
      const error = errorOf(() => {
        service.assertCanManageTeam(userWith(memberships), LEAGUE_ID, TEAM_ID);
      });

      expect(error).toBeInstanceOf(AppError);
      expect(error).toMatchObject({ code: ERROR_CODES.FORBIDDEN, status: HttpStatus.FORBIDDEN });
    });
  });
});
