import type { RosterEntryResponse } from '@baseball-tournaments/contracts/baseball';

import { formatCalendarDate } from '../../core/dates/calendar-date';
import type { Locale, TranslateFunction } from '../../core/i18n/types';

/** The text of an entry's dates on the team (approval to release), or `null` when it has none. */
export function rosterDatesText(
  entry: Pick<RosterEntryResponse, 'from' | 'to'>,
  locale: Locale,
  t: TranslateFunction,
): string | null {
  const from = entry.from === null ? null : formatCalendarDate(entry.from, locale);
  const to = entry.to === null ? null : formatCalendarDate(entry.to, locale);
  if (from !== null && to !== null) return t('rosters.dates.range', { from, to });
  if (from !== null) return t('rosters.dates.from', { date: from });
  // An entry approved before the date was stored has no `from`.
  if (to !== null) return t('rosters.dates.until', { date: to });
  return null;
}
