import { describe, expect, it } from '@jest/globals';
import { findGameRuleViolation, type GameSlot } from '../../../../src/modules/games/game-rules';

const TOURNAMENT = { startsOn: '2027-03-01', endsOn: '2027-07-31' };
const HOME = '665f1c2e8a1b2c3d4e5f6a01';
const AWAY = '665f1c2e8a1b2c3d4e5f6a02';

function slot(overrides: Partial<GameSlot> = {}): GameSlot {
  return { homeEntryId: HOME, awayEntryId: AWAY, startDate: '2027-03-07', ...overrides };
}

describe('findGameRuleViolation', () => {
  it('accepts two different entries on a date inside the tournament', () => {
    expect(findGameRuleViolation(slot(), TOURNAMENT)).toBeNull();
  });

  it('accepts the first and the last day of the tournament', () => {
    expect(findGameRuleViolation(slot({ startDate: '2027-03-01' }), TOURNAMENT)).toBeNull();
    expect(findGameRuleViolation(slot({ startDate: '2027-07-31' }), TOURNAMENT)).toBeNull();
  });

  it('rejects the same entry on both sides, whatever the case of the ids', () => {
    expect(findGameRuleViolation(slot({ awayEntryId: HOME.toUpperCase() }), TOURNAMENT)).toBe('teamsSame');
  });

  it('rejects a date before the start or after the end of the tournament', () => {
    expect(findGameRuleViolation(slot({ startDate: '2027-02-28' }), TOURNAMENT)).toBe('dateOutsideTournament');
    expect(findGameRuleViolation(slot({ startDate: '2027-08-01' }), TOURNAMENT)).toBe('dateOutsideTournament');
  });

  it('reports the same teams before the date when both rules break', () => {
    expect(findGameRuleViolation(slot({ awayEntryId: HOME, startDate: '2026-01-01' }), TOURNAMENT)).toBe('teamsSame');
  });
});
