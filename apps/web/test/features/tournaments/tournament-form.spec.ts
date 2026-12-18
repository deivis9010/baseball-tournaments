import { describe, expect, it } from 'vitest';

import { ApiError } from '../../../src/core/http/api-error';
import type { TranslateFunction } from '../../../src/core/i18n/types';
import {
  checkTournamentForm,
  firstTournamentProblemField,
  newTournamentFormValues,
  toCreateTournamentRequest,
  toUpdateTournamentRequest,
  type TournamentFormValues,
  tournamentFormValuesOf,
  tournamentProblemsOf,
  tournamentProblemText,
} from '../../../src/features/tournaments/tournament-form';
import { buildTournament } from '../../builders/tournament-response';

const VALID: TournamentFormValues = {
  seasonId: '665f1c2a9b1e8a00bbbb0001',
  categoryId: '665f1c2a9b1e8a00aaaa0001',
  name: 'Fake Aluminum Cup',
  slug: 'fake-aluminum-cup',
  startsOn: '2027-03-01',
  endsOn: '2027-08-30',
};

const t: TranslateFunction = (key, params) => (params === undefined ? key : `${key}:${JSON.stringify(params)}`);

function validationError(fields: { field: string; constraints: string[] }[]): ApiError {
  return new ApiError({ status: 400, code: 'VALIDATION_FAILED', details: { fields } });
}

describe('tournament form', () => {
  it('starts a new tournament empty in the given season', () => {
    expect(newTournamentFormValues('s1')).toEqual({
      ...VALID,
      seasonId: 's1',
      categoryId: '',
      name: '',
      slug: '',
      startsOn: '',
      endsOn: '',
    });
  });

  it('fills the form with an existing tournament', () => {
    const tournament = buildTournament();

    expect(tournamentFormValuesOf(tournament)).toEqual({
      seasonId: tournament.seasonId,
      categoryId: tournament.categoryId,
      name: tournament.name,
      slug: tournament.slug,
      startsOn: tournament.startsOn,
      endsOn: tournament.endsOn,
    });
  });

  it('accepts valid values, also a tournament that ends in the next year', () => {
    expect(checkTournamentForm(VALID, 2027)).toEqual({});
    expect(checkTournamentForm({ ...VALID, startsOn: '2027-12-01', endsOn: '2028-12-31' }, 2027)).toEqual({});
  });

  it('asks for every field', () => {
    const problems = checkTournamentForm(newTournamentFormValues(''), 2027);

    expect(problems).toEqual({
      seasonId: 'required',
      categoryId: 'required',
      name: 'required',
      slug: 'required',
      startsOn: 'required',
      endsOn: 'required',
    });
    expect(firstTournamentProblemField(problems)).toBe('seasonId');
  });

  it('checks the name length in characters and the slug pattern', () => {
    expect(checkTournamentForm({ ...VALID, name: '🥎'.repeat(81) }, 2027)).toEqual({ name: 'maxLength' });
    expect(checkTournamentForm({ ...VALID, name: '🥎'.repeat(80) }, 2027)).toEqual({});
    expect(checkTournamentForm({ ...VALID, slug: 'Fake Cup' }, 2027)).toEqual({ slug: 'pattern' });
  });

  it('applies the date rules of the contracts against the season year', () => {
    expect(checkTournamentForm({ ...VALID, startsOn: '2026-12-31' }, 2027)).toEqual({ startsOn: 'outsideSeasonYear' });
    expect(checkTournamentForm({ ...VALID, endsOn: '2029-01-01' }, 2027)).toEqual({ endsOn: 'tooLate' });
    expect(checkTournamentForm({ ...VALID, endsOn: '2027-02-28' }, 2027)).toEqual({ endsOn: 'beforeStart' });
    expect(checkTournamentForm({ ...VALID, startsOn: '2027-02-30' }, 2027)).toEqual({ startsOn: 'invalid' });
  });

  it('only checks the order of the dates when the season year is unknown', () => {
    expect(checkTournamentForm({ ...VALID, startsOn: '2020-01-01', endsOn: '2020-02-01' }, undefined)).toEqual({});
    expect(checkTournamentForm({ ...VALID, endsOn: '2027-02-01' }, undefined)).toEqual({ endsOn: 'beforeStart' });
  });

  it('builds the create body with trimmed texts', () => {
    expect(toCreateTournamentRequest({ ...VALID, name: '  Fake Aluminum Cup ', slug: ' fake-aluminum-cup ' })).toEqual(
      VALID,
    );
  });

  it('sends only the changed fields, never the season', () => {
    const tournament = buildTournament();
    const values = { ...tournamentFormValuesOf(tournament), seasonId: 'other' };

    expect(toUpdateTournamentRequest(tournament, values)).toBeUndefined();
    expect(
      toUpdateTournamentRequest(tournament, {
        ...values,
        name: ' Fake Wood Cup ',
        endsOn: '2028-01-31',
        categoryId: 'c2',
      }),
    ).toEqual({ name: 'Fake Wood Cup', endsOn: '2028-01-31', categoryId: 'c2' });
    expect(toUpdateTournamentRequest(tournament, { ...values, slug: 'fake-cup', startsOn: '2027-04-01' })).toEqual({
      slug: 'fake-cup',
      startsOn: '2027-04-01',
    });
  });

  it('reads the field problems the API reports', () => {
    const error = validationError([
      { field: 'seasonId', constraints: ['isMongoId'] },
      { field: 'categoryId', constraints: ['isMongoId'] },
      { field: 'name', constraints: ['isNotEmpty'] },
      { field: 'slug', constraints: ['matches'] },
      { field: 'startsOn', constraints: ['matches'] },
      { field: 'endsOn', constraints: ['matches'] },
    ]);

    expect(tournamentProblemsOf(error)).toEqual({
      seasonId: 'required',
      categoryId: 'required',
      name: 'required',
      slug: 'pattern',
      startsOn: 'invalid',
      endsOn: 'invalid',
    });
    expect(tournamentProblemsOf(validationError([{ field: 'name', constraints: ['maxLength'] }]))).toEqual({
      name: 'maxLength',
    });
  });

  it('leaves the date rule codes and any other error to the general message', () => {
    expect(
      tournamentProblemsOf(new ApiError({ status: 400, code: 'TOURNAMENT_START_OUTSIDE_SEASON_YEAR' })),
    ).toBeUndefined();
    expect(tournamentProblemsOf(validationError([{ field: 'status', constraints: ['whitelistValidation'] }]))).toBe(
      undefined,
    );
    expect(tournamentProblemsOf(validationError([{ field: 'name', constraints: ['isString'] }]))).toBeUndefined();
  });

  it('writes the date problems with the range of the season year', () => {
    const format = (date: string) => `<${date}>`;

    expect(tournamentProblemText('startsOn', { startsOn: 'outsideSeasonYear' }, 2027, t, format)).toBe(
      'tournaments.form.problems.startsOnOutsideSeasonYear:{"from":"<2027-01-01>","until":"<2027-12-31>"}',
    );
    expect(tournamentProblemText('endsOn', { endsOn: 'tooLate' }, 2027, t, format)).toBe(
      'tournaments.form.problems.endsOnTooLate:{"until":"<2028-12-31>"}',
    );
    expect(tournamentProblemText('endsOn', { endsOn: 'tooLate' }, undefined, t, format)).toBe(
      'baseballErrors.TOURNAMENT_END_TOO_LATE',
    );
    expect(tournamentProblemText('startsOn', { startsOn: 'outsideSeasonYear' }, undefined, t, format)).toBe(
      'baseballErrors.TOURNAMENT_START_OUTSIDE_SEASON_YEAR',
    );
    expect(tournamentProblemText('endsOn', {}, 2027, t, format)).toBeUndefined();
  });
});
