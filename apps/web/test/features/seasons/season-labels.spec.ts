import { describe, expect, it } from 'vitest';

import type { TranslateFunction } from '../../../src/core/i18n/types';
import { nextSeasonStatuses, seasonLabel, seasonNeedsClosing } from '../../../src/features/seasons/season-labels';
import { buildSeason } from '../../builders/season-response';

const t: TranslateFunction = (key, params) => `${key}:${String(params?.year)}`;

describe('season labels', () => {
  it('shows the own name of a season', () => {
    expect(seasonLabel(buildSeason({ name: 'Fake Cup' }), t)).toBe('Fake Cup');
  });

  it('shows the translated default built from the year without a name', () => {
    expect(seasonLabel(buildSeason({ year: 2026 }), t)).toBe('seasons.defaultName:2026');
  });

  it('offers only the transitions of the contracts', () => {
    expect(nextSeasonStatuses('planned')).toEqual(['active']);
    expect(nextSeasonStatuses('active')).toEqual(['finished']);
    expect(nextSeasonStatuses('finished')).toEqual([]);
  });

  it.each([
    ['planned', '2027-01-01', true],
    ['active', '2027-01-01', true],
    ['finished', '2027-01-01', false],
    ['active', '2026-12-31', false],
  ] as const)('a %s 2026 season on %s needs closing: %s', (status, today, expected) => {
    expect(seasonNeedsClosing(buildSeason({ year: 2026, status }), today)).toBe(expected);
  });
});
