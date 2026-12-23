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
