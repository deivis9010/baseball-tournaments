import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  LEAGUE_ROLES,
  LEAGUE_SCOPE_TYPES,
  type LeagueMembership,
  type LeagueRole,
  type LeagueScopeType,
} from '../../src/baseball/index.js';
import { PLATFORM_ROLES, type Membership, type PlatformRole } from '../../src/core/index.js';

const ROLE_FORMAT = /^[a-z][a-zA-Z0-9]*$/;

describe('LEAGUE_ROLES', () => {
  it('has the league roles named as in the glossary', () => {
    expect(LEAGUE_ROLES).toEqual({ BOARD: 'board', SCORER: 'scorer', MANAGER: 'manager' });
  });

  it('only has camelCase values', () => {
    const values = Object.values(LEAGUE_ROLES);

    for (const value of values) {
      expect(value).toMatch(ROLE_FORMAT);
    }
  });

  it('does not store visitor as a role', () => {
    const values: readonly string[] = Object.values(LEAGUE_ROLES);

    expect(values).not.toContain('visitor');
  });

  it('does not repeat a platform role', () => {
    const platformValues: readonly string[] = Object.values(PLATFORM_ROLES);

    const repeated = Object.values(LEAGUE_ROLES).filter((value) => platformValues.includes(value));

    expect(repeated).toEqual([]);
  });

  it('types LeagueRole as the union of the role values', () => {
    expectTypeOf<LeagueRole>().toEqualTypeOf<'board' | 'scorer' | 'manager'>();
  });

  it('shares no role value with the platform roles at type level', () => {
    expectTypeOf<Extract<PlatformRole, LeagueRole>>().toBeNever();
  });

  it('types a league membership with the league roles', () => {
    expectTypeOf<Membership<LeagueRole>['role']>().toEqualTypeOf<'board' | 'scorer' | 'manager'>();
    expectTypeOf<LeagueMembership>().toEqualTypeOf<Membership<LeagueRole>>();
  });
});

describe('LEAGUE_SCOPE_TYPES', () => {
  it('has the team scope of the manager memberships, as a camelCase value', () => {
    expect(LEAGUE_SCOPE_TYPES).toEqual({ TEAM: 'team' });
    expect(LEAGUE_SCOPE_TYPES.TEAM).toMatch(ROLE_FORMAT);
    expectTypeOf<LeagueScopeType>().toEqualTypeOf<'team'>();
  });
});
