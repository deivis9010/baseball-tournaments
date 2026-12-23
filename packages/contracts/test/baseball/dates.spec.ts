import { describe, expect, it } from 'vitest';
import {
  CALENDAR_DATE_PATTERN,
  isCalendarDate,
  isSeasonYearEnded,
  isUnderAge,
  TOURNAMENT_END_YEARS_AFTER_SEASON,
  tournamentDateBounds,
  validateTournamentDates,
  yearOf,
} from '../../src/baseball/index.js';

describe('isCalendarDate', () => {
  it.each(['2026-01-01', '2026-12-31', '2024-02-29', '2000-02-29', '2026-04-30'])('accepts %s', (date) => {
    expect(isCalendarDate(date)).toBe(true);
  });

  it.each([
    '2026-02-30',
    '2026-02-29',
    '1900-02-29',
    '2026-04-31',
    '2026-13-01',
    '2026-00-10',
    '2026-01-00',
    '2026-1-5',
    '26-01-05',
    '2026/01/05',
    '2026-01-05T00:00:00Z',
    '',
  ])('rejects %s', (date) => {
    expect(isCalendarDate(date)).toBe(false);
  });

  it('rejects a value that is not a string', () => {
    expect(isCalendarDate(20260105)).toBe(false);
    expect(isCalendarDate(null)).toBe(false);
  });

  it('only matches zero-padded dates with its pattern', () => {
    expect(CALENDAR_DATE_PATTERN.test('2026-01-05')).toBe(true);
    expect(CALENDAR_DATE_PATTERN.test('2026-1-05')).toBe(false);
  });
});

describe('yearOf', () => {
  it('returns the year of a calendar date', () => {
    expect(yearOf('2027-01-15')).toBe(2027);
  });
});

describe('validateTournamentDates', () => {
  it('accepts a tournament inside the season year', () => {
    expect(validateTournamentDates(2026, '2026-03-01', '2026-08-30')).toBeNull();
  });

  it('accepts a tournament that starts in December and ends in January of the next year', () => {
    expect(validateTournamentDates(2026, '2026-12-06', '2027-01-31')).toBeNull();
  });

  it('accepts a one-day tournament', () => {
    expect(validateTournamentDates(2026, '2026-05-10', '2026-05-10')).toBeNull();
  });

  it('accepts an end on December 31 of the next year', () => {
    expect(validateTournamentDates(2026, '2026-01-01', '2027-12-31')).toBeNull();
  });

  it('rejects an end before the start', () => {
    expect(validateTournamentDates(2026, '2026-05-10', '2026-05-09')).toBe('TOURNAMENT_DATES_INVALID');
  });

  it('rejects a date that does not exist', () => {
    expect(validateTournamentDates(2026, '2026-02-30', '2026-03-10')).toBe('TOURNAMENT_DATES_INVALID');
    expect(validateTournamentDates(2026, '2026-02-01', '2026-13-01')).toBe('TOURNAMENT_DATES_INVALID');
  });

  it('rejects a start in the next year', () => {
    expect(validateTournamentDates(2026, '2027-01-10', '2027-03-01')).toBe('TOURNAMENT_START_OUTSIDE_SEASON_YEAR');
  });

  it('rejects a start in the previous year', () => {
    expect(validateTournamentDates(2026, '2025-12-20', '2026-02-01')).toBe('TOURNAMENT_START_OUTSIDE_SEASON_YEAR');
  });

  it('accepts a start on December 31 of the season year', () => {
    expect(validateTournamentDates(2026, '2026-12-31', '2027-01-02')).toBeNull();
  });

  it('rejects an end before the start even across years', () => {
    expect(validateTournamentDates(2026, '2026-12-31', '2026-12-30')).toBe('TOURNAMENT_DATES_INVALID');
  });

  it('reports invalid dates before the season year', () => {
    expect(validateTournamentDates(2026, '2025-02-30', '2025-03-01')).toBe('TOURNAMENT_DATES_INVALID');
  });

  it('reports a start outside the season year before a late end', () => {
    expect(validateTournamentDates(2026, '2027-01-01', '2029-01-01')).toBe('TOURNAMENT_START_OUTSIDE_SEASON_YEAR');
  });

  it('rejects an end after December 31 of the next year', () => {
    expect(validateTournamentDates(2026, '2026-03-01', '2028-01-01')).toBe('TOURNAMENT_END_TOO_LATE');
  });
});

describe('isSeasonYearEnded', () => {
  it('is false during the season year', () => {
    expect(isSeasonYearEnded(2026, '2026-12-31')).toBe(false);
  });

  it('is true from January 1 of the next year', () => {
    expect(isSeasonYearEnded(2026, '2027-01-01')).toBe(true);
  });

  it('is false for a future season', () => {
    expect(isSeasonYearEnded(2027, '2026-06-15')).toBe(false);
  });
});

describe('tournamentDateBounds', () => {
  it('starts within the season year and ends by December 31 of the allowed next year', () => {
    expect(tournamentDateBounds(2026)).toEqual({
      startsFrom: '2026-01-01',
      startsUntil: '2026-12-31',
      endsUntil: '2027-12-31',
    });
  });

  it('agrees with validateTournamentDates at its edges', () => {
    const { startsFrom, startsUntil, endsUntil } = tournamentDateBounds(2026);

    expect(validateTournamentDates(2026, startsFrom, endsUntil)).toBeNull();
    expect(validateTournamentDates(2026, startsUntil, endsUntil)).toBeNull();
    expect(validateTournamentDates(2026, startsFrom, '2028-01-01')).toBe('TOURNAMENT_END_TOO_LATE');
  });

  it('lets a tournament end one year after its season', () => {
    expect(TOURNAMENT_END_YEARS_AFTER_SEASON).toBe(1);
  });
});

describe('isUnderAge', () => {
  it.each([
    ['the day before the birthday', '2008-06-15', '2026-06-14', true],
    ['on the birthday', '2008-06-15', '2026-06-15', false],
    ['the last day of the year before', '2009-01-01', '2026-12-31', true],
    ['with a birth date in the future', '2099-01-01', '2026-06-15', true],
    ['born on February 29, on February 28 of a common year', '2008-02-29', '2026-02-28', true],
    ['born on February 29, on March 1 of a common year', '2008-02-29', '2026-03-01', false],
  ])('checks 18 years %s', (_label, birthDate, today, expected) => {
    expect(isUnderAge(birthDate, 18, today)).toBe(expected);
  });

  it('uses February 29 itself when the birthday year is a leap year', () => {
    expect(isUnderAge('2008-02-29', 20, '2028-02-28')).toBe(true);
    expect(isUnderAge('2008-02-29', 20, '2028-02-29')).toBe(false);
  });
});
