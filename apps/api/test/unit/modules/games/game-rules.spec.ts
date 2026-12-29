import { describe, expect, it } from '@jest/globals';
import { GAME_MIN_GAP_MINUTES } from '@baseball-tournaments/contracts/baseball';
import { findGameRuleViolation, gameConflictWindow, type GameSlot } from '../../../../src/modules/games/game-rules';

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

describe('gameConflictWindow', () => {
  const START = new Date('2027-03-07T16:00:00.000Z');

  it('opens the window GAME_MIN_GAP_MINUTES before and closes it as long after the start', () => {
    const window = gameConflictWindow(START);

    expect(GAME_MIN_GAP_MINUTES).toBe(120);
    expect(window).toEqual({
      after: new Date('2027-03-07T14:00:00.000Z'),
      before: new Date('2027-03-07T18:00:00.000Z'),
    });
  });

  it('crosses midnight and the day in UTC without losing a minute', () => {
    const window = gameConflictWindow(new Date('2027-08-01T05:30:00.000Z'));

    expect(window.after.toISOString()).toBe('2027-08-01T03:30:00.000Z');
    expect(window.before.toISOString()).toBe('2027-08-01T07:30:00.000Z');
  });

  it('does not change the start it receives', () => {
    const start = new Date(START);

    gameConflictWindow(start);

    expect(start).toEqual(START);
  });
});
