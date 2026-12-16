import type { Locale } from '../i18n/types';

function pad(value: number, length: number): string {
  return String(value).padStart(length, '0');
}

/**
 * The calendar date `YYYY-MM-DD` of `date` in the device's time zone (not UTC), for rules that compare
 * against "today" as the user sees it.
 */
export function localCalendarDate(date: Date): string {
  return `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1, 2)}-${pad(date.getDate(), 2)}`;
}

/**
 * A calendar date `YYYY-MM-DD` written out for people in `locale` ("1 de marzo de 2027", "March 1,
 * 2027"). The date is not an instant: it is formatted in UTC so no time zone moves it to another day.
 * A value that is not `YYYY-MM-DD` is returned as it is.
 */
export function formatCalendarDate(date: string, locale: Locale): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (match === null) {
    return date;
  }
  const instant = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' }).format(instant);
}
