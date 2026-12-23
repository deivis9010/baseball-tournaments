import { TOURNAMENT_ERROR_CODES } from './errors.js';

/**
 * A calendar date `YYYY-MM-DD` (zero-padded). It is a date in the league's calendar, not an instant:
 * it is compared as a date and never converted to a time zone (ADR 0012).
 */
export const CALENDAR_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** Error codes `validateTournamentDates` can return. */
export type TournamentDatesErrorCode =
  | typeof TOURNAMENT_ERROR_CODES.TOURNAMENT_DATES_INVALID
  | typeof TOURNAMENT_ERROR_CODES.TOURNAMENT_START_OUTSIDE_SEASON_YEAR
  | typeof TOURNAMENT_ERROR_CODES.TOURNAMENT_END_TOO_LATE;

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

/** Whether `value` is a `YYYY-MM-DD` date that exists (rejects `2026-02-30`, `2026-13-01`, `2026-1-5`). */
export function isCalendarDate(value: unknown): value is string {
  if (typeof value !== 'string' || !CALENDAR_DATE_PATTERN.test(value)) return false;
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  return month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month);
}

/** Year of a calendar date `YYYY-MM-DD`. The caller checks the date with `isCalendarDate` first. */
export function yearOf(date: string): number {
  return Number(date.slice(0, 4));
}

/**
 * Years after its season's year in which a tournament may still end, so games postponed by rain or
 * made up after December 31 still belong to the tournament. A guard against typos, not a schedule rule.
 */
export const TOURNAMENT_END_YEARS_AFTER_SEASON = 1;

/** The range of dates a tournament of one season may use, as calendar dates `YYYY-MM-DD` (inclusive). */
export interface TournamentDateBounds {
  /** First day the tournament may start: January 1 of the season's year. */
  readonly startsFrom: string;
  /** Last day the tournament may start: December 31 of the season's year. */
  readonly startsUntil: string;
  /** Last day the tournament may end: December 31 of the last year allowed after the season's year. */
  readonly endsUntil: string;
}

function paddedYear(year: number): string {
  return String(year).padStart(4, '0');
}

/**
 * The dates `validateTournamentDates` accepts for a season's year, so a form can show them as a hint
 * and as the `min`/`max` of its date fields. The end is also never before the start.
 */
export function tournamentDateBounds(seasonYear: number): TournamentDateBounds {
  const year = paddedYear(seasonYear);
  return {
    startsFrom: `${year}-01-01`,
    startsUntil: `${year}-12-31`,
    endsUntil: `${paddedYear(seasonYear + TOURNAMENT_END_YEARS_AFTER_SEASON)}-12-31`,
  };
}

/**
 * Checks a tournament's dates against the year of its season, so the API and the web apply the same
 * rule. A tournament belongs to the season of the year it starts in; it may end in the next year, but
 * no later than December 31 of that year (`TOURNAMENT_END_YEARS_AFTER_SEASON`). Returns `null` when the dates are valid, or the code of the
 * first broken rule: `TOURNAMENT_DATES_INVALID` (a date is not a calendar date, or `endsOn` is before
 * `startsOn`), `TOURNAMENT_START_OUTSIDE_SEASON_YEAR`, `TOURNAMENT_END_TOO_LATE`.
 */
export function validateTournamentDates(
  seasonYear: number,
  startsOn: string,
  endsOn: string,
): TournamentDatesErrorCode | null {
  // Zero-padded YYYY-MM-DD strings sort as dates, so a string comparison is a date comparison.
  if (!isCalendarDate(startsOn) || !isCalendarDate(endsOn) || endsOn < startsOn) {
    return TOURNAMENT_ERROR_CODES.TOURNAMENT_DATES_INVALID;
  }
  if (yearOf(startsOn) !== seasonYear) return TOURNAMENT_ERROR_CODES.TOURNAMENT_START_OUTSIDE_SEASON_YEAR;
  if (yearOf(endsOn) > seasonYear + TOURNAMENT_END_YEARS_AFTER_SEASON)
    return TOURNAMENT_ERROR_CODES.TOURNAMENT_END_TOO_LATE;
  return null;
}

/**
 * Whether the calendar year of a season has ended, for the season closing alert. `today` is a calendar
 * date `YYYY-MM-DD` in the league's time zone; the caller picks the time zone.
 */
export function isSeasonYearEnded(year: number, today: string): boolean {
  return yearOf(today) > year;
}

/**
 * Whether a person born on `birthDate` is younger than `age` on `today` (both calendar dates
 * `YYYY-MM-DD`). They reach the age on their birthday; one born on February 29 reaches it on March 1 when
 * that year is not a leap year. A birth date after `today` counts as under age.
 */
export function isUnderAge(birthDate: string, age: number, today: string): boolean {
  // Compared as text: a February 29 that does not exist sorts after February 28 and before March 1.
  return today < `${paddedYear(yearOf(birthDate) + age)}${birthDate.slice(4)}`;
}
