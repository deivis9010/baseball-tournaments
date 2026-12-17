import { describe, expect, it } from 'vitest';

import { formatInstant } from '../../../src/core/dates/instant';

describe('formatInstant', () => {
  it('writes the date and time of an instant in the locale', () => {
    // Noon UTC is the same calendar day in every time zone between UTC-11 and UTC+11.
    expect(formatInstant('2027-03-10T12:00:00.000Z', 'es')).toContain('10 de marzo de 2027');
    expect(formatInstant('2027-03-10T12:00:00.000Z', 'en')).toContain('March 10, 2027');
  });

  it('returns a value that is not an instant as it is', () => {
    expect(formatInstant('yesterday', 'es')).toBe('yesterday');
  });
});
