import type { CreateSeasonInput } from '../../src/modules/seasons/seasons.types';

let sequence = 0;

/**
 * Fake input for a season: years 2030, 2031... (unique in a run, inside `SEASON_YEAR_LIMITS`) and the
 * label `Fake Season 1`... Override only what the test needs; `buildUnnamedSeasonInput` gives one
 * without label.
 */
export function buildSeasonInput(overrides: Partial<CreateSeasonInput> = {}): CreateSeasonInput {
  sequence += 1;
  return {
    name: `Fake Season ${String(sequence)}`,
    year: 2029 + sequence,
    ...overrides,
  };
}

/** A season input without label. */
export function buildUnnamedSeasonInput(overrides: Partial<CreateSeasonInput> = {}): CreateSeasonInput {
  const { name: _name, ...rest } = buildSeasonInput(overrides);
  return rest;
}
