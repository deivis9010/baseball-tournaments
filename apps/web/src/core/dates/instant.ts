import type { Locale } from '../i18n/types';

/**
 * An ISO 8601 instant written out for people in `locale`, with its date and time in the device's time
 * zone ("16 de diciembre de 2026, 18:30"). A value that is not a valid instant is returned as it is.
 */
export function formatInstant(instant: string, locale: Locale): string {
  const time = Date.parse(instant);
  if (Number.isNaN(time)) {
    return instant;
  }
  return new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeStyle: 'short' }).format(time);
}
