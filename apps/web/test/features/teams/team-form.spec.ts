import { describe, expect, it } from 'vitest';

import { ApiError } from '../../../src/core/http/api-error';
import type { TranslateFunction } from '../../../src/core/i18n/types';
import {
  checkTeamForm,
  EMPTY_TEAM_FORM,
  hexColorOf,
  teamFormValuesOf,
  teamProblemsOf,
  teamProblemText,
  toCreateTeamRequest,
  toUpdateTeamRequest,
} from '../../../src/features/teams/team-form';
import { buildTeam } from '../../builders/team-response';

function validationError(fields: { field: string; constraints: string[] }[]) {
  return new ApiError({ status: 400, code: 'VALIDATION_FAILED', details: { fields } });
}

const VALID = { name: 'Fake Lions', slug: 'fake-lions', primary: '#AA0000', secondary: '' };

const TWO_COLORS = buildTeam({ colors: { primary: '#aa0000', secondary: '#ffffff' } });

/** Echoes the key and its params, so the test sees which text and limits were chosen. */
const echo: TranslateFunction = (key, params) => `${key} ${JSON.stringify(params ?? {})}`;

describe('team form', () => {
  describe('hexColorOf', () => {
    it('gives a valid color in lowercase, trimmed', () => {
      expect(hexColorOf(' #1A2b3C ')).toBe('#1a2b3c');
    });

    it.each([undefined, '', '#12345', '#1234567', 'red', '#ggg000', '123456', '#abc', 'url(x)'])(
      'gives nothing for %j',
      (text) => {
        expect(hexColorOf(text)).toBeUndefined();
      },
    );
  });

  describe('checkTeamForm', () => {
    it('accepts a name, a slug and a primary color', () => {
      expect(checkTeamForm(VALID)).toEqual({});
    });

    it('requires every field but the secondary color', () => {
      const problems = checkTeamForm({ name: ' ', slug: '', primary: '', secondary: '' });

      expect(problems).toEqual({ name: 'required', slug: 'required', primary: 'required' });
    });

    it('limits the name to 60 characters, counting code points', () => {
      expect(checkTeamForm({ ...VALID, name: '\u{1F600}'.repeat(60) })).toEqual({});
      expect(checkTeamForm({ ...VALID, name: 'a'.repeat(61) })).toEqual({ name: 'maxLength' });
    });

    it.each(['Fake Lions', 'a', '-lions', 'li--ons'])('rejects the slug %j', (slug) => {
      expect(checkTeamForm({ ...VALID, slug })).toEqual({ slug: 'pattern' });
    });

    it.each(['#12345', 'red', '#abc'])('rejects the colors %j', (color) => {
      expect(checkTeamForm({ ...VALID, primary: color, secondary: color })).toEqual({
        primary: 'pattern',
        secondary: 'pattern',
      });
    });
  });

  describe('requests', () => {
    it('creates with trimmed values and lowercase colors, without an empty secondary', () => {
      const body = toCreateTeamRequest({ ...VALID, name: ' Fake Lions ', slug: ' fake-lions ' });

      expect(body).toEqual({ name: 'Fake Lions', slug: 'fake-lions', colors: { primary: '#aa0000' } });
    });

    it('creates with both colors', () => {
      const body = toCreateTeamRequest({ ...VALID, secondary: '#FFFFFF' });

      expect(body.colors).toEqual({ primary: '#aa0000', secondary: '#ffffff' });
    });

    it('edits the values of a team', () => {
      expect(teamFormValuesOf(TWO_COLORS)).toEqual({
        name: 'Fake Lions',
        slug: 'fake-lions',
        primary: '#aa0000',
        secondary: '#ffffff',
      });
      expect(teamFormValuesOf(buildTeam()).secondary).toBe('');
    });

    it('sends nothing when nothing changed, a color only changed in case included', () => {
      const body = toUpdateTeamRequest(TWO_COLORS, { ...teamFormValuesOf(TWO_COLORS), primary: '#AA0000' });

      expect(body).toBeUndefined();
    });

    it('sends both colors when only one changed, since colors replace the whole object', () => {
      const body = toUpdateTeamRequest(TWO_COLORS, { ...teamFormValuesOf(TWO_COLORS), primary: '#00aa00' });

      expect(body).toEqual({ colors: { primary: '#00aa00', secondary: '#ffffff' } });
    });

    it('removes the secondary color by sending the colors without it', () => {
      const body = toUpdateTeamRequest(TWO_COLORS, { ...teamFormValuesOf(TWO_COLORS), secondary: '' });

      expect(body).toEqual({ colors: { primary: '#aa0000' } });
    });

    it('sends a changed name and slug', () => {
      const team = buildTeam();

      const body = toUpdateTeamRequest(team, { ...teamFormValuesOf(team), name: 'Fake Tigers', slug: 'fake-tigers' });

      expect(body).toEqual({ name: 'Fake Tigers', slug: 'fake-tigers' });
    });
  });

  describe('teamProblemsOf', () => {
    it('maps the rules the API reports to the fields', () => {
      const problems = teamProblemsOf(
        validationError([
          { field: 'name', constraints: ['maxLength'] },
          { field: 'slug', constraints: ['matches'] },
          { field: 'colors.primary', constraints: ['matches'] },
          { field: 'colors.secondary', constraints: ['matches'] },
        ]),
      );

      expect(problems).toEqual({ name: 'maxLength', slug: 'pattern', primary: 'pattern', secondary: 'pattern' });
    });

    it('reads an empty name', () => {
      expect(teamProblemsOf(validationError([{ field: 'name', constraints: ['isNotEmpty'] }]))).toEqual({
        name: 'required',
      });
    });

    it.each([
      new ApiError({ status: 409, code: 'TEAM_SLUG_TAKEN' }),
      validationError([{ field: 'colors', constraints: ['isObject'] }]),
      validationError([{ field: 'name', constraints: ['isString'] }]),
      validationError([{ field: 'slug', constraints: ['isString'] }]),
      validationError([{ field: 'colors.primary', constraints: ['isString'] }]),
      validationError([{ field: 'colors.secondary', constraints: ['isString'] }]),
      new Error('boom'),
    ])('leaves %s as a general error', (error) => {
      expect(teamProblemsOf(error)).toBeUndefined();
    });
  });

  describe('teamProblemText', () => {
    it('gives each problem its text', () => {
      expect(teamProblemText('name', {}, echo)).toBeUndefined();
      expect(teamProblemText('name', { name: 'required' }, echo)).toBe('teams.form.problems.nameRequired {}');
      expect(teamProblemText('name', { name: 'maxLength' }, echo)).toBe('teams.form.problems.nameMaxLength {"max":60}');
      expect(teamProblemText('slug', {}, echo)).toBeUndefined();
      expect(teamProblemText('slug', { slug: 'required' }, echo)).toBe('teams.form.problems.slugRequired {}');
      expect(teamProblemText('slug', { slug: 'pattern' }, echo)).toBe('teams.form.problems.slugPattern {}');
      expect(teamProblemText('primary', {}, echo)).toBeUndefined();
      expect(teamProblemText('primary', { primary: 'required' }, echo)).toBe('teams.form.problems.colorRequired {}');
      expect(teamProblemText('secondary', { secondary: 'pattern' }, echo)).toBe('teams.form.problems.colorPattern {}');
    });
  });

  it('starts a new team with a primary color and no secondary one', () => {
    expect(checkTeamForm({ ...EMPTY_TEAM_FORM, name: 'Fake Lions', slug: 'fake-lions' })).toEqual({});
  });
});
