import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { formatCalendarDate, localCalendarDate } from '../../../src/core/dates/calendar-date';

describe('localCalendarDate', () => {
  it('writes the local date zero-padded', () => {
    const date = new Date(2027, 0, 5, 23, 30);

    const value = localCalendarDate(date);

    expect(value).toBe('2027-01-05');
  });

  describe('in a time zone behind UTC', () => {
    const originalTimeZone = process.env.TZ;

    beforeEach(() => {
      // Mérida, Yucatán: UTC-6 all year. Node reads TZ again when it changes.
      process.env.TZ = 'America/Merida';
    });

    afterEach(() => {
      if (originalTimeZone === undefined) {
        delete process.env.TZ;
      } else {
        process.env.TZ = originalTimeZone;
      }
    });

    it('keeps the local day late at night, when UTC is already on the next day', () => {
      const lateOnNewYearsEve = new Date('2027-01-01T05:30:00Z');

      const value = localCalendarDate(lateOnNewYearsEve);

      expect(value).toBe('2026-12-31');
    });

    it('moves to the next day after local midnight', () => {
      const justAfterMidnight = new Date('2027-01-01T06:00:30Z');

      const value = localCalendarDate(justAfterMidnight);

      expect(value).toBe('2027-01-01');
    });
  });
});

describe('formatCalendarDate', () => {
  it('writes the date out in spanish', () => {
    const text = formatCalendarDate('2027-03-01', 'es');

    expect(text).toBe('1 de marzo de 2027');
  });

  it('writes the date out in english', () => {
    const text = formatCalendarDate('2027-12-31', 'en');

    expect(text).toBe('December 31, 2027');
  });

  it('returns a value that is not a calendar date as it is', () => {
    const text = formatCalendarDate('soon', 'es');

    expect(text).toBe('soon');
  });
});
