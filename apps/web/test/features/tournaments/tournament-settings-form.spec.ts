import { DEFAULT_TOURNAMENT_SETTINGS, type TournamentSettings } from '@baseball-tournaments/contracts/baseball';
import { describe, expect, it } from 'vitest';

import { ApiError } from '../../../src/core/http/api-error';
import type { TranslateFunction } from '../../../src/core/i18n/types';
import {
  checkSettingsValues,
  firstSettingsProblemField,
  NUMBER_FIELD_LIMITS,
  reasonProblemOf,
  type SettingsFormValues,
  settingsChangesOf,
  settingsFormValuesOf,
  settingsProblemsOf,
  settingsProblemText,
  toUpdateSettingsRequest,
  usesExtraInnings,
} from '../../../src/features/tournaments/tournament-settings-form';

const t: TranslateFunction = (key, params) => (params === undefined ? key : `${key}:${JSON.stringify(params)}`);

const CURRENT: TournamentSettings = {
  ...DEFAULT_TOURNAMENT_SETTINGS,
  rainMinInnings: 5,
  gameTiebreak: { method: 'extraInnings', maxExtraInnings: 3 },
  standingsTiebreakers: ['Fake head to head', 'Fake run difference'],
};

const VALUES: SettingsFormValues = { ...settingsFormValuesOf(CURRENT), reason: 'Fake board meeting' };

function validationError(fields: { field: string; constraints: string[] }[]): ApiError {
  return new ApiError({ status: 400, code: 'VALIDATION_FAILED', details: { fields } });
}

describe('tournament settings form', () => {
  it('fills the form with the settings, empty for the ones not set', () => {
    expect(settingsFormValuesOf(DEFAULT_TOURNAMENT_SETTINGS)).toEqual({
      minAppearances: '5',
      oneCategoryPerSeason: false,
      transfersPerPlayer: '0',
      rosterDeadlineDays: '2',
      rosterDeadlineTime: '23:59',
      innings: '',
      rainMinInnings: '',
      tiebreakMethod: 'extraInningsThenCoin',
      maxExtraInnings: '',
      forfeitRuns: '9',
      forfeitCredit: true,
      standingsTiebreakers: [],
      reason: '',
    });
  });

  it('takes the ranges from SETTINGS_LIMITS', () => {
    expect(NUMBER_FIELD_LIMITS.forfeitRuns).toEqual({ min: 1, max: 11 });
    expect(checkSettingsValues({ ...VALUES, forfeitRuns: '12' })).toEqual({ forfeitRuns: 'range' });
    expect(checkSettingsValues({ ...VALUES, forfeitRuns: '0' })).toEqual({ forfeitRuns: 'range' });
    expect(checkSettingsValues({ ...VALUES, forfeitRuns: '11', minAppearances: '50' })).toEqual({});
    expect(checkSettingsValues({ ...VALUES, minAppearances: '2.5' })).toEqual({ minAppearances: 'range' });
  });

  it('requires the required numbers and lets the optional ones stay empty', () => {
    const problems = checkSettingsValues({
      ...VALUES,
      minAppearances: ' ',
      innings: '',
      rainMinInnings: '',
      maxExtraInnings: '',
    });

    expect(problems).toEqual({ minAppearances: 'required' });
    expect(firstSettingsProblemField(problems)).toBe('minAppearances');
  });

  it('checks the cap of extra innings only for a method that plays them', () => {
    expect(usesExtraInnings('coinToss')).toBe(false);
    expect(usesExtraInnings('extraInningsThenCoin')).toBe(true);
    expect(checkSettingsValues({ ...VALUES, maxExtraInnings: '11' })).toEqual({ maxExtraInnings: 'range' });
    expect(checkSettingsValues({ ...VALUES, tiebreakMethod: 'coinToss', maxExtraInnings: '11' })).toEqual({});
  });

  it('checks the deadline time', () => {
    expect(checkSettingsValues({ ...VALUES, rosterDeadlineTime: '' })).toEqual({ rosterDeadlineTime: 'required' });
    expect(checkSettingsValues({ ...VALUES, rosterDeadlineTime: '24:00' })).toEqual({ rosterDeadlineTime: 'invalid' });
  });

  it('checks the tie-breakers list', () => {
    expect(checkSettingsValues({ ...VALUES, standingsTiebreakers: ['a', ' '] })).toEqual({
      standingsTiebreakers: 'itemRequired',
    });
    expect(checkSettingsValues({ ...VALUES, standingsTiebreakers: ['🥎'.repeat(65)] })).toEqual({
      standingsTiebreakers: 'itemMaxLength',
    });
    expect(checkSettingsValues({ ...VALUES, standingsTiebreakers: ['🥎'.repeat(64)] })).toEqual({});
    expect(checkSettingsValues({ ...VALUES, standingsTiebreakers: Array.from({ length: 11 }, () => 'x') })).toEqual({
      standingsTiebreakers: 'maxItems',
    });
  });

  it('requires a reason of at most 500 characters', () => {
    expect(reasonProblemOf('  ')).toBe('required');
    expect(reasonProblemOf('🥎'.repeat(501))).toBe('maxLength');
    expect(reasonProblemOf('🥎'.repeat(500))).toBeUndefined();
  });

  it('sends nothing when nothing changed', () => {
    expect(settingsChangesOf(CURRENT, VALUES)).toBeUndefined();
    expect(toUpdateSettingsRequest(CURRENT, { ...VALUES, minAppearances: ' 5 ' })).toBeUndefined();
  });

  it('sends only the changed settings, objects whole, with the trimmed reason', () => {
    const body = toUpdateSettingsRequest(CURRENT, {
      ...VALUES,
      forfeitRuns: '7',
      rosterDeadlineTime: '20:00',
      oneCategoryPerSeason: true,
      standingsTiebreakers: [' Fake run difference ', 'Fake head to head'],
      reason: '  Fake board meeting  ',
    });

    expect(body).toEqual({
      changes: {
        forfeitRuns: 7,
        rosterDeadline: { days: 2, time: '20:00' },
        oneCategoryPerSeason: true,
        standingsTiebreakers: ['Fake run difference', 'Fake head to head'],
      },
      reason: 'Fake board meeting',
    });
  });

  it('sends null to clear an optional setting that was set, and nothing for one never set', () => {
    expect(settingsChangesOf(CURRENT, { ...VALUES, rainMinInnings: '' })).toEqual({ rainMinInnings: null });
    expect(settingsChangesOf(CURRENT, { ...VALUES, innings: '7' })).toEqual({ innings: 7 });
    expect(settingsChangesOf(CURRENT, { ...VALUES, innings: '' })).toBeUndefined();
  });

  it('sends the game tie-break whole, without a cap for a coin toss', () => {
    expect(settingsChangesOf(CURRENT, { ...VALUES, maxExtraInnings: '' })).toEqual({
      gameTiebreak: { method: 'extraInnings' },
    });
    expect(settingsChangesOf(CURRENT, { ...VALUES, tiebreakMethod: 'coinToss' })).toEqual({
      gameTiebreak: { method: 'coinToss' },
    });
    // A cap stored with a coin toss means nothing: keeping the method is no change.
    const coin: TournamentSettings = { ...CURRENT, gameTiebreak: { method: 'coinToss', maxExtraInnings: 2 } };
    expect(settingsChangesOf(coin, settingsFormValuesOf(coin))).toBeUndefined();
  });

  it('maps the fields the API reports to the form fields', () => {
    const problems = settingsProblemsOf(
      validationError([
        { field: 'changes.forfeitRuns', constraints: ['max'] },
        { field: 'changes.rosterDeadline.time', constraints: ['matches'] },
        { field: 'changes.rosterDeadline.days', constraints: ['isInt'] },
        { field: 'changes.gameTiebreak.maxExtraInnings', constraints: ['min'] },
        { field: 'changes.standingsTiebreakers', constraints: ['maxLength'] },
        { field: 'reason', constraints: ['isNotEmpty'] },
      ]),
    );

    expect(problems).toEqual({
      forfeitRuns: 'range',
      rosterDeadlineTime: 'invalid',
      rosterDeadlineDays: 'range',
      maxExtraInnings: 'range',
      standingsTiebreakers: 'itemMaxLength',
      reason: 'required',
    });
  });

  it('maps the other API constraints of the list and the reason', () => {
    expect(
      settingsProblemsOf(validationError([{ field: 'changes.standingsTiebreakers', constraints: ['arrayMaxSize'] }])),
    ).toEqual({
      standingsTiebreakers: 'maxItems',
    });
    expect(
      settingsProblemsOf(validationError([{ field: 'changes.standingsTiebreakers', constraints: ['isNotEmpty'] }])),
    ).toEqual({
      standingsTiebreakers: 'itemRequired',
    });
    expect(settingsProblemsOf(validationError([{ field: 'reason', constraints: ['maxLength'] }]))).toEqual({
      reason: 'maxLength',
    });
  });

  it('leaves anything else to the general error', () => {
    expect(settingsProblemsOf(new ApiError({ status: 409, code: 'TOURNAMENT_CLOSED' }))).toBeUndefined();
    expect(settingsProblemsOf(new Error('boom'))).toBeUndefined();
    expect(
      settingsProblemsOf(validationError([{ field: 'changes.minAppearances', constraints: ['atLeastOneField'] }])),
    ).toBeUndefined();
    expect(
      settingsProblemsOf(validationError([{ field: 'changes.gameTiebreak.method', constraints: ['isIn'] }])),
    ).toBeUndefined();
    expect(settingsProblemsOf(validationError([{ field: 'reason', constraints: ['other'] }]))).toBeUndefined();
    expect(
      settingsProblemsOf(validationError([{ field: 'changes.rosterDeadline.time', constraints: ['other'] }])),
    ).toBeUndefined();
    expect(
      settingsProblemsOf(validationError([{ field: 'changes.standingsTiebreakers', constraints: ['other'] }])),
    ).toBeUndefined();
  });

  it('writes each problem with the limits of the contracts', () => {
    expect(settingsProblemText('forfeitRuns', { forfeitRuns: 'range' }, t)).toBe(
      'tournaments.settings.problems.numberRange:{"min":1,"max":11}',
    );
    expect(settingsProblemText('minAppearances', { minAppearances: 'required' }, t)).toBe(
      'tournaments.settings.problems.numberRequired:{"min":0,"max":50}',
    );
    expect(settingsProblemText('rosterDeadlineTime', { rosterDeadlineTime: 'required' }, t)).toBe(
      'tournaments.settings.problems.timeRequired',
    );
    expect(settingsProblemText('rosterDeadlineTime', { rosterDeadlineTime: 'invalid' }, t)).toBe(
      'tournaments.settings.problems.timeInvalid',
    );
    expect(settingsProblemText('standingsTiebreakers', { standingsTiebreakers: 'itemRequired' }, t)).toBe(
      'tournaments.settings.problems.criterionRequired',
    );
    expect(settingsProblemText('standingsTiebreakers', { standingsTiebreakers: 'itemMaxLength' }, t)).toBe(
      'tournaments.settings.problems.criterionMaxLength:{"max":64}',
    );
    expect(settingsProblemText('standingsTiebreakers', { standingsTiebreakers: 'maxItems' }, t)).toBe(
      'tournaments.settings.problems.criteriaMaxItems:{"max":10}',
    );
    expect(settingsProblemText('reason', { reason: 'required' }, t)).toBe(
      'tournaments.settings.problems.reasonRequired',
    );
    expect(settingsProblemText('reason', { reason: 'maxLength' }, t)).toBe(
      'tournaments.settings.problems.reasonMaxLength:{"max":500}',
    );
    expect(settingsProblemText('reason', {}, t)).toBeUndefined();
    expect(settingsProblemText('rosterDeadlineTime', {}, t)).toBeUndefined();
    expect(settingsProblemText('standingsTiebreakers', {}, t)).toBeUndefined();
    expect(settingsProblemText('innings', {}, t)).toBeUndefined();
  });
});
