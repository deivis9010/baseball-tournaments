import { describe, expect, it } from 'vitest';
import {
  isCalendarDate,
  leagueDateTimeOf,
  leagueDateTimeToInstant,
  leagueToday,
  TIME_OF_DAY_PATTERN,
} from '../../src/baseball/index.js';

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

describe('TIME_OF_DAY_PATTERN', () => {
  it.each(['00:00', '09:05', '10:00', '23:59'])('accepts %s', (time) => {
    expect(TIME_OF_DAY_PATTERN.test(time)).toBe(true);
  });

  it.each(['24:00', '25:00', '10:60', '9:00', '10:0', '10:00:00', '', '1000'])('rejects "%s"', (time) => {
    expect(TIME_OF_DAY_PATTERN.test(time)).toBe(false);
  });
});

describe('leagueDateTimeToInstant', () => {
  it('reads the wall clock of Mérida, six hours behind UTC', () => {
    const instant = leagueDateTimeToInstant('2027-03-07', '10:00');

    expect(instant?.toISOString()).toBe('2027-03-07T16:00:00.000Z');
  });

  it('moves a late evening game to the next UTC day', () => {
    const instant = leagueDateTimeToInstant('2026-12-31', '20:30');

    expect(instant?.toISOString()).toBe('2027-01-01T02:30:00.000Z');
  });

  it('keeps the same offset in summer, since Mérida has no daylight saving time', () => {
    const instant = leagueDateTimeToInstant('2026-07-15', '00:00');

    expect(instant?.toISOString()).toBe('2026-07-15T06:00:00.000Z');
  });

  it('accepts February 29 of a leap year and rejects it in another year', () => {
    expect(leagueDateTimeToInstant('2028-02-29', '12:00')?.toISOString()).toBe('2028-02-29T18:00:00.000Z');
    expect(leagueDateTimeToInstant('2027-02-29', '12:00')).toBeNull();
  });

  it.each([
    ['2027-02-30', '10:00'],
    ['2027-13-01', '10:00'],
    ['2027-3-7', '10:00'],
    ['2027-03-07', '25:00'],
    ['2027-03-07', '10:60'],
    ['2027-03-07', '9:00'],
  ])('answers null for the impossible date or time %s %s', (date, time) => {
    expect(leagueDateTimeToInstant(date, time)).toBeNull();
  });
});

describe('leagueDateTimeOf', () => {
  it('gives the league date and time of an instant', () => {
    expect(leagueDateTimeOf(new Date('2027-03-07T16:00:00.000Z'))).toEqual({ date: '2027-03-07', time: '10:00' });
  });

  it('is still the previous league day in the first hours of the UTC day', () => {
    expect(leagueDateTimeOf(new Date('2027-01-01T05:59:59.000Z'))).toEqual({ date: '2026-12-31', time: '23:59' });
  });

  it.each([
    ['2027-03-07', '10:00'],
    ['2028-02-29', '00:00'],
    ['2026-12-31', '23:59'],
    ['2027-01-01', '00:00'],
  ])('round-trips %s %s through the instant', (date, time) => {
    const instant = leagueDateTimeToInstant(date, time);

    expect(instant).not.toBeNull();
    expect(instant === null ? null : leagueDateTimeOf(instant)).toEqual({ date, time });
  });
});

describe('leagueDateTimeToInstant at the edges of the league day', () => {
  it('keeps a 23:30 game on its league date although it is the next day in UTC', () => {
    const instant = leagueDateTimeToInstant('2027-07-31', '23:30');

    expect(instant?.toISOString()).toBe('2027-08-01T05:30:00.000Z');
    expect(instant === null ? null : leagueDateTimeOf(instant)).toEqual({ date: '2027-07-31', time: '23:30' });
  });

  it('starts the league day at 00:00, six hours after UTC midnight', () => {
    expect(leagueDateTimeToInstant('2027-03-01', '00:00')?.toISOString()).toBe('2027-03-01T06:00:00.000Z');
  });

  it.each([
    ['2027-03-07', '24:00'],
    ['2027-03-07', '10:0'],
    ['2027-03-07', ' 10:00'],
    ['2027-03-07', '10:00:00'],
    ['27-03-07', '10:00'],
    ['2027-03-07T00:00', '10:00'],
    ['2100-02-29', '10:00'],
  ])('answers null for the unpadded or out-of-range input %s %s', (date, time) => {
    expect(leagueDateTimeToInstant(date, time)).toBeNull();
  });

  it('accepts February 29 of a year divisible by 400', () => {
    expect(leagueDateTimeToInstant('2400-02-29', '10:00')?.toISOString()).toBe('2400-02-29T16:00:00.000Z');
  });

  it('reads the offset from the time zone rules, not a constant: Mérida kept summer time until 2022', () => {
    const summer2021 = leagueDateTimeToInstant('2021-07-01', '10:00');

    expect(summer2021?.toISOString()).toBe('2021-07-01T15:00:00.000Z');
    expect(summer2021 === null ? null : leagueDateTimeOf(summer2021)).toEqual({ date: '2021-07-01', time: '10:00' });
  });
});
