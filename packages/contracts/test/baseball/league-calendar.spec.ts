import { describe, expect, it } from 'vitest';
import { isCalendarDate, leagueToday } from '../../src/baseball/index.js';

describe('leagueToday', () => {
  it('is still the previous day in Mérida during the first hours of the UTC day', () => {
    expect(leagueToday(new Date('2026-06-15T05:59:59.999Z'))).toBe('2026-06-14');
    expect(leagueToday(new Date('2026-06-15T06:00:00.000Z'))).toBe('2026-06-15');
  });

  it('crosses the year in league time and always gives a calendar date', () => {
    const today = leagueToday(new Date('2027-01-01T03:00:00.000Z'));

    expect(today).toBe('2026-12-31');
    expect(isCalendarDate(today)).toBe(true);
  });
});
