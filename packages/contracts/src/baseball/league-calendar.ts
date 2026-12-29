import { isCalendarDate } from './dates.js';

/**
 * IANA time zone of the leagues (Mérida, Yucatán). Leagues do not store their own time zone yet, so
 * this one applies to all of them; when they do, only the callers of `leagueToday` change.
 */
export const LEAGUE_TIME_ZONE = 'America/Merida';

const CALENDAR_PARTS = new Intl.DateTimeFormat('en-US', {
  calendar: 'gregory',
  numberingSystem: 'latn',
  timeZone: LEAGUE_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/**
 * The calendar date `YYYY-MM-DD` of an instant in the league's time zone, for rules that compare against
 * "today". The caller passes the current time (the API from its injected clock).
 */
export function leagueToday(now: Date): string {
  const parts = new Map(CALENDAR_PARTS.formatToParts(now).map(({ type, value }) => [type, value]));
  const year = (parts.get('year') ?? '').padStart(4, '0');
  return `${year}-${parts.get('month') ?? ''}-${parts.get('day') ?? ''}`;
}

/** A time of day `HH:mm` on a 24-hour clock, from `00:00` to `23:59` (zero-padded). */
export const TIME_OF_DAY_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

/** A date and a time of day on the league's wall clock. */
export interface LeagueDateTime {
  /** Calendar date `YYYY-MM-DD`. */
  readonly date: string;
  /** Time of day `HH:mm` (`TIME_OF_DAY_PATTERN`). */
  readonly time: string;
}

const DATE_TIME_PARTS = new Intl.DateTimeFormat('en-US', {
  calendar: 'gregory',
  numberingSystem: 'latn',
  timeZone: LEAGUE_TIME_ZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

/**
 * Milliseconds of a wall-clock date and time read as if it were UTC. `setUTCFullYear` keeps years
 * 0-99 as they are (`Date.UTC` would move them to 1900-1999).
 */
function wallClockMs(year: number, month: number, day: number, hour: number, minute: number, second = 0): number {
  const value = new Date(Date.UTC(2000, month - 1, day, hour, minute, second));
  value.setUTCFullYear(year);
  return value.getTime();
}

/** The league's wall clock at `instant`, read as if it were UTC (seconds kept, milliseconds dropped). */
function leagueWallClockMs(instant: number): number {
  const parts = new Map(DATE_TIME_PARTS.formatToParts(instant).map(({ type, value }) => [type, Number(value)]));
  const part = (type: Intl.DateTimeFormatPartTypes): number => parts.get(type) ?? Number.NaN;
  return wallClockMs(part('year'), part('month'), part('day'), part('hour'), part('minute'), part('second'));
}

/** Offset of the league's time zone from UTC at `instant`, in milliseconds (−6 h in Mérida). */
function leagueOffsetMs(instant: number): number {
  const whole = instant - (((instant % 1000) + 1000) % 1000);
  return leagueWallClockMs(whole) - whole;
}

function twoDigits(value: number): string {
  return String(value).padStart(2, '0');
}

/**
 * The instant at which the league's wall clock shows `date` (`YYYY-MM-DD`) and `time` (`HH:mm`), or
 * `null` when the date does not exist (`2027-02-29`), the time is not `TIME_OF_DAY_PATTERN` or the
 * league's clock skips that time (a daylight saving gap). The offset comes from `Intl`, not a constant,
 * so the result stays right if the time zone ever changes its rules again; a time the clock shows twice
 * (when it moves back) gives the first of the two instants.
 */
export function leagueDateTimeToInstant(date: string, time: string): Date | null {
  if (!isCalendarDate(date) || !TIME_OF_DAY_PATTERN.test(time)) return null;
  const wall = wallClockMs(
    Number(date.slice(0, 4)),
    Number(date.slice(5, 7)),
    Number(date.slice(8, 10)),
    Number(time.slice(0, 2)),
    Number(time.slice(3, 5)),
  );
  // The offsets one day before and after cover any single change of the clock around this time.
  const offsets = new Set([leagueOffsetMs(wall - DAY_MS), leagueOffsetMs(wall), leagueOffsetMs(wall + DAY_MS)]);
  const candidates = [...offsets]
    .map((offset) => wall - offset)
    .filter((instant) => leagueWallClockMs(instant) === wall)
    .sort((a, b) => a - b);
  const first = candidates[0];
  return first === undefined ? null : new Date(first);
}

/**
 * The date `YYYY-MM-DD` and time `HH:mm` the league's wall clock shows at `instant` (seconds dropped),
 * the inverse of `leagueDateTimeToInstant`. The caller passes a valid date.
 */
export function leagueDateTimeOf(instant: Date): LeagueDateTime {
  const wall = new Date(leagueWallClockMs(instant.getTime()));
  const year = String(wall.getUTCFullYear()).padStart(4, '0');
  return {
    date: `${year}-${twoDigits(wall.getUTCMonth() + 1)}-${twoDigits(wall.getUTCDate())}`,
    time: `${twoDigits(wall.getUTCHours())}:${twoDigits(wall.getUTCMinutes())}`,
  };
}
