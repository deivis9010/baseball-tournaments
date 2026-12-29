import { describe, expect, it } from 'vitest';

import { ApiError } from '../../../src/core/http/api-error';
import type { TranslateFunction } from '../../../src/core/i18n/types';
import {
  checkUmpireForm,
  EMPTY_UMPIRE_FORM,
  toCreateUmpireRequest,
  toUpdateUmpireRequest,
  umpireFormValuesOf,
  umpireProblemsOf,
  umpireProblemText,
} from '../../../src/features/umpires/umpire-form';
import { buildUmpire } from '../../builders/umpire-response';

function validationError(fields: { field: string; constraints: string[] }[]) {
  return new ApiError({ status: 400, code: 'VALIDATION_FAILED', details: { fields } });
}

/** Echoes the key and its params, so the test sees which text and limits were chosen. */
const echo: TranslateFunction = (key, params) => `${key} ${JSON.stringify(params ?? {})}`;

describe('umpire form', () => {
  describe('checkUmpireForm', () => {
    it('accepts a name', () => {
      expect(checkUmpireForm({ name: ' Fake Umpire 1 ' })).toEqual({});
    });

    it.each(['', '   '])('requires a name, not %j', (name) => {
      expect(checkUmpireForm({ name })).toEqual({ name: 'required' });
    });

    it('limits the name to 80 characters, counting code points', () => {
      expect(checkUmpireForm({ name: '😀'.repeat(80) })).toEqual({});
      expect(checkUmpireForm({ name: 'x'.repeat(81) })).toEqual({ name: 'maxLength' });
    });
  });

  describe('requests', () => {
    it('creates with the trimmed name', () => {
      expect(toCreateUmpireRequest({ name: ' Fake Umpire 1 ' })).toEqual({ name: 'Fake Umpire 1' });
    });

    it('starts empty and edits the name of an umpire', () => {
      expect(EMPTY_UMPIRE_FORM).toEqual({ name: '' });
      expect(umpireFormValuesOf(buildUmpire({ name: 'Fake Umpire 7' }))).toEqual({ name: 'Fake Umpire 7' });
    });

    it('sends nothing when the trimmed name did not change', () => {
      expect(
        toUpdateUmpireRequest(buildUmpire({ name: 'Fake Umpire 1' }), { name: ' Fake Umpire 1 ' }),
      ).toBeUndefined();
    });

    it('sends the new trimmed name', () => {
      expect(toUpdateUmpireRequest(buildUmpire(), { name: ' Fake Umpire 2 ' })).toEqual({ name: 'Fake Umpire 2' });
    });
  });

  describe('umpireProblemsOf', () => {
    it.each([
      [['isNotEmpty'], { name: 'required' }],
      [['minLength'], { name: 'required' }],
      [['maxLength'], { name: 'maxLength' }],
    ])('maps the rule %j on the name', (constraints, expected) => {
      expect(umpireProblemsOf(validationError([{ field: 'name', constraints }]))).toEqual(expected);
    });

    it('ignores another field, an unknown rule and other errors', () => {
      expect(umpireProblemsOf(validationError([{ field: 'phone', constraints: ['whitelistValidation'] }]))).toBe(
        undefined,
      );
      expect(umpireProblemsOf(validationError([{ field: 'name', constraints: ['isString'] }]))).toBeUndefined();
      expect(umpireProblemsOf(new ApiError({ status: 409, code: 'UMPIRE_NAME_TAKEN' }))).toBeUndefined();
      expect(umpireProblemsOf(new Error('fake'))).toBeUndefined();
    });
  });

  describe('umpireProblemText', () => {
    it('gives each problem its text with the limit of the contracts', () => {
      expect(umpireProblemText({}, echo)).toBeUndefined();
      expect(umpireProblemText({ name: 'required' }, echo)).toBe('umpires.form.problems.nameRequired {}');
      expect(umpireProblemText({ name: 'maxLength' }, echo)).toBe('umpires.form.problems.nameMaxLength {"max":80}');
    });
  });
});
