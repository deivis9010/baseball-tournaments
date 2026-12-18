import { describe, expect, it } from 'vitest';

import { ApiError } from '../../../src/core/http/api-error';
import {
  checkSeasonForm,
  firstSeasonProblemField,
  newSeasonFormValues,
  seasonFormValuesOf,
  seasonProblemsOf,
  toCreateSeasonRequest,
  toUpdateSeasonRequest,
} from '../../../src/features/seasons/season-form';
import { buildSeason } from '../../builders/season-response';

function validationError(fields: { field: string; constraints: string[] }[]): ApiError {
  return new ApiError({ status: 400, code: 'VALIDATION_FAILED', details: { fields } });
}

describe('season form', () => {
  it('starts a new season in the year of today, without a name', () => {
    const values = newSeasonFormValues('2027-06-15');

    expect(values).toEqual({ year: '2027', name: '' });
  });

  it('fills the form with an existing season, a missing name as empty', () => {
    const values = seasonFormValuesOf(buildSeason({ year: 2026 }));

    expect(values).toEqual({ year: '2026', name: '' });
  });

  it('accepts the year limits and a name of 60 characters', () => {
    expect(checkSeasonForm({ year: '2000', name: 'a'.repeat(60) })).toEqual({});
    expect(checkSeasonForm({ year: '2100', name: '' })).toEqual({});
  });

  it('asks for the year', () => {
    expect(checkSeasonForm({ year: '  ', name: '' })).toEqual({ year: 'required' });
  });

  it.each(['1999', '2101', '2027.5', '-2027', 'abc'])('rejects the year %s as out of range', (year) => {
    expect(checkSeasonForm({ year, name: '' })).toEqual({ year: 'range' });
  });

  it('counts the name in characters, not code units', () => {
    expect(checkSeasonForm({ year: '2027', name: '🥎'.repeat(60) })).toEqual({});
    expect(checkSeasonForm({ year: '2027', name: '🥎'.repeat(61) })).toEqual({ name: 'maxLength' });
  });

  it('skips the year when it cannot change', () => {
    expect(checkSeasonForm({ year: '', name: '' }, false)).toEqual({});
  });

  it('names the first field with a problem', () => {
    expect(firstSeasonProblemField({ name: 'maxLength', year: 'range' })).toBe('year');
    expect(firstSeasonProblemField({})).toBeUndefined();
  });

  it('builds the create body with the year as a number and no empty name', () => {
    expect(toCreateSeasonRequest({ year: ' 2027 ', name: '   ' })).toEqual({ year: 2027 });
    expect(toCreateSeasonRequest({ year: '2027', name: ' Fake Cup ' })).toEqual({ year: 2027, name: 'Fake Cup' });
  });

  it('sends only a changed name, a cleared one as an empty string', () => {
    const named = buildSeason({ name: 'Fake Cup' });

    expect(toUpdateSeasonRequest(named, { year: '2027', name: ' Fake Cup ' })).toBeUndefined();
    expect(toUpdateSeasonRequest(named, { year: '2027', name: '' })).toEqual({ name: '' });
    expect(toUpdateSeasonRequest(buildSeason(), { year: '2027', name: 'Fake Cup' })).toEqual({ name: 'Fake Cup' });
  });

  it('reads the field problems the API reports', () => {
    const error = validationError([
      { field: 'year', constraints: ['min'] },
      { field: 'name', constraints: ['maxLength'] },
    ]);

    expect(seasonProblemsOf(error)).toEqual({ year: 'range', name: 'maxLength' });
  });

  it('leaves any other error to the general message', () => {
    expect(seasonProblemsOf(new ApiError({ status: 409, code: 'SEASON_YEAR_TAKEN' }))).toBeUndefined();
    expect(seasonProblemsOf(validationError([{ field: 'status', constraints: ['whitelistValidation'] }]))).toBe(
      undefined,
    );
    expect(seasonProblemsOf(validationError([{ field: 'name', constraints: ['isString'] }]))).toBeUndefined();
    expect(seasonProblemsOf(new Error('boom'))).toBeUndefined();
  });
});
