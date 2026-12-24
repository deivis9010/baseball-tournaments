import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  ACTIVE_ROSTER_ENTRY_STATUSES,
  type DecideRosterEntryRequest,
  isRosterPlayerHidden,
  ROSTER_DECISIONS,
  ROSTER_REASON_LIMITS,
  isValidRosterNumber,
  PLAYER_POSITIONS,
  type ProposeRosterEntryRequest,
  ROSTER_ENTRY_STATUSES,
  ROSTER_LIMITS,
  ROSTER_PLAYER_SOURCES,
} from '../../src/baseball/index.js';

describe('ROSTER_ENTRY_STATUSES', () => {
  it('keeps the stored values', () => {
    expect(Object.values(ROSTER_ENTRY_STATUSES)).toEqual([
      'provisional',
      'proposed',
      'approved',
      'rejected',
      'released',
    ]);
  });

  it('counts only proposed and approved entries as active', () => {
    expect(ACTIVE_ROSTER_ENTRY_STATUSES).toEqual(['proposed', 'approved']);
  });
});

describe('PLAYER_POSITIONS', () => {
  it('has the nine field positions and the designated hitter, each once', () => {
    const values = Object.values(PLAYER_POSITIONS);

    expect(values).toHaveLength(10);
    expect(new Set(values).size).toBe(10);
    expect(ROSTER_LIMITS.positions.maxItems).toBe(10);
  });
});

describe('ROSTER_PLAYER_SOURCES', () => {
  it('keeps the answered values', () => {
    expect(ROSTER_PLAYER_SOURCES).toEqual({
      EXISTING: 'existing',
      CREATED: 'created',
      MATCHED_BY_CURP: 'matchedByCurp',
    });
  });
});

describe('isValidRosterNumber', () => {
  it.each([0, 7, 99])('accepts %d', (value) => {
    expect(isValidRosterNumber(value)).toBe(true);
  });

  it.each([-1, 100, 1.5, Number.NaN, Number.POSITIVE_INFINITY])('rejects %d', (value) => {
    expect(isValidRosterNumber(value)).toBe(false);
  });
});

describe('ProposeRosterEntryRequest', () => {
  it('takes exactly one of playerId and newPlayer', () => {
    expectTypeOf({ playerId: 'x', number: 1, positions: [] } as const).toExtend<ProposeRosterEntryRequest>();
    expectTypeOf({
      newPlayer: { firstName: 'Fake', lastName: 'Player' },
      number: 1,
      positions: ['pitcher'],
    } as const).toExtend<ProposeRosterEntryRequest>();
    expectTypeOf({
      playerId: 'x',
      newPlayer: { firstName: 'Fake', lastName: 'Player' },
      number: 1,
      positions: [],
    } as const).not.toExtend<ProposeRosterEntryRequest>();
    expectTypeOf({ number: 1, positions: [] } as const).not.toExtend<ProposeRosterEntryRequest>();
  });
});

describe('roster decisions', () => {
  it('lets the board approve or reject only', () => {
    expect(Object.values(ROSTER_DECISIONS)).toEqual(['approved', 'rejected']);
  });

  it('limits the reasons to 1–300 characters', () => {
    expect(ROSTER_REASON_LIMITS).toEqual({ minLength: 1, maxLength: 300 });
  });

  it('asks a reason of a rejection and no exception', () => {
    expectTypeOf<{ status: 'rejected'; revision: 1 }>().not.toExtend<DecideRosterEntryRequest>();
    expectTypeOf<{ status: 'approved'; revision: 1 }>().toExtend<DecideRosterEntryRequest>();
  });
});

describe('isRosterPlayerHidden', () => {
  it.each([
    [true, 'proposed', true],
    [true, 'rejected', true],
    [true, 'approved', false],
    [false, 'proposed', false],
  ] as const)('linkedByCurp %s and %s → hidden %s', (linkedByCurp, status, hidden) => {
    expect(isRosterPlayerHidden({ linkedByCurp, status })).toBe(hidden);
  });
});
