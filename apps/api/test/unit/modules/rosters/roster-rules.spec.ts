import { describe, expect, it } from '@jest/globals';
import { findRosterRuleViolation, type RosterTarget } from '../../../../src/modules/rosters/roster-rules';
import type { RosterEntryRecord } from '../../../../src/modules/rosters/rosters.types';

const SEASON = '665f1c2e8a1b2c3d4e5f6a01';
const OTHER_SEASON = '665f1c2e8a1b2c3d4e5f6a02';
const TOURNAMENT = '665f1c2e8a1b2c3d4e5f6a03';
const OTHER_TOURNAMENT = '665f1c2e8a1b2c3d4e5f6a04';
const ENTRY_A = '665f1c2e8a1b2c3d4e5f6a05';
const ENTRY_B = '665f1c2e8a1b2c3d4e5f6a06';
const ENTRY_C = '665f1c2e8a1b2c3d4e5f6a07';
const AT = new Date('2026-03-01T12:00:00.000Z');

function buildEntry(overrides: Partial<RosterEntryRecord> = {}): RosterEntryRecord {
  return {
    id: '665f1c2e8a1b2c3d4e5f6a10',
    leagueId: '665f1c2e8a1b2c3d4e5f6a11',
    seasonId: SEASON,
    tournamentId: TOURNAMENT,
    teamEntryId: ENTRY_A,
    teamId: '665f1c2e8a1b2c3d4e5f6a12',
    playerId: '665f1c2e8a1b2c3d4e5f6a13',
    number: 7,
    positions: [],
    status: 'proposed',
    active: true,
    linkedByCurp: false,
    revision: 1,
    proposedAt: AT,
    proposedBy: '665f1c2e8a1b2c3d4e5f6a14',
    createdAt: AT,
    updatedAt: AT,
    ...overrides,
  };
}

function target(overrides: Partial<RosterTarget['settings']> = {}, teamEntryId = ENTRY_B): RosterTarget {
  return {
    seasonId: SEASON,
    tournamentId: TOURNAMENT,
    teamEntryId,
    settings: { transfersPerPlayer: 0, oneCategoryPerSeason: false, ...overrides },
  };
}

const RELEASED = { status: 'released', active: false } as const;

describe('findRosterRuleViolation', () => {
  it('lets a player without entries join', () => {
    expect(findRosterRuleViolation([], target())).toBeNull();
  });

  it('rejects a player with an active entry in the tournament, with that entry', () => {
    const active = buildEntry();

    expect(findRosterRuleViolation([active], target({ transfersPerPlayer: 5 }))).toStrictEqual({
      rule: 'alreadyRegistered',
      entry: active,
    });
  });

  it('rejects a second active entry on the same team too', () => {
    expect(findRosterRuleViolation([buildEntry()], target({}, ENTRY_A))).toMatchObject({ rule: 'alreadyRegistered' });
  });

  it('rejects a released player joining another team when transfersPerPlayer is 0', () => {
    expect(findRosterRuleViolation([buildEntry(RELEASED)], target())).toStrictEqual({ rule: 'transferLimit' });
  });

  it('lets a released player come back to the same team when transfersPerPlayer is 0', () => {
    expect(findRosterRuleViolation([buildEntry(RELEASED)], target({}, ENTRY_A))).toBeNull();
  });

  it('allows as many team changes as transfersPerPlayer', () => {
    const history = [buildEntry(RELEASED), buildEntry({ ...RELEASED, teamEntryId: ENTRY_B })];

    expect(findRosterRuleViolation(history, target({ transfersPerPlayer: 2 }, ENTRY_C))).toBeNull();
    expect(findRosterRuleViolation(history, target({ transfersPerPlayer: 1 }, ENTRY_C))).toStrictEqual({
      rule: 'transferLimit',
    });
  });

  it('does not count rejected proposals as teams', () => {
    expect(findRosterRuleViolation([buildEntry({ status: 'rejected', active: false })], target())).toBeNull();
  });

  it('ignores entries of other tournaments for the transfer count', () => {
    expect(findRosterRuleViolation([buildEntry({ ...RELEASED, tournamentId: OTHER_TOURNAMENT })], target())).toBeNull();
  });

  it('rejects an active entry in another tournament of the season when oneCategoryPerSeason is on', () => {
    const other = buildEntry({ tournamentId: OTHER_TOURNAMENT });

    expect(findRosterRuleViolation([other], target({ oneCategoryPerSeason: true }))).toStrictEqual({
      rule: 'oneCategoryPerSeason',
    });
  });

  it('allows another tournament of the season when oneCategoryPerSeason is off', () => {
    expect(findRosterRuleViolation([buildEntry({ tournamentId: OTHER_TOURNAMENT })], target())).toBeNull();
  });

  it('ignores inactive entries and other seasons for oneCategoryPerSeason', () => {
    const entries = [
      buildEntry({ ...RELEASED, tournamentId: OTHER_TOURNAMENT }),
      buildEntry({ tournamentId: OTHER_TOURNAMENT, seasonId: OTHER_SEASON }),
    ];

    expect(findRosterRuleViolation(entries, target({ oneCategoryPerSeason: true }))).toBeNull();
  });
});
