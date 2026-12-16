import { describe, expect, it } from 'vitest';

import { ApiError } from '../../../src/core/http/api-error';
import {
  categoryFormValuesOf,
  categoryProblemsOf,
  checkCategoryForm,
  toCreateCategoryRequest,
  toUpdateCategoryRequest,
} from '../../../src/features/categories/category-form';
import { buildCategory } from '../../builders/category-response';

function validationError(fields: { field: string; constraints: string[] }[]) {
  return new ApiError({ status: 400, code: 'VALIDATION_FAILED', details: { fields } });
}

describe('category form', () => {
  describe('checkCategoryForm', () => {
    it('accepts a name with an empty slug and description', () => {
      const problems = checkCategoryForm({ name: 'Fake Wood', slug: '', description: '' });

      expect(problems).toEqual({});
    });

    it('requires a name that is not only spaces', () => {
      const problems = checkCategoryForm({ name: '   ', slug: '', description: '' });

      expect(problems).toEqual({ name: 'required' });
    });

    it('limits the name to 60 characters, counting an emoji as one', () => {
      const atLimit = checkCategoryForm({ name: '⚾'.repeat(60), slug: '', description: '' });
      const overLimit = checkCategoryForm({ name: 'a'.repeat(61), slug: '', description: '' });

      expect(atLimit).toEqual({});
      expect(overLimit).toEqual({ name: 'maxLength' });
    });

    it('counts code points as the API does: 60 astral emoji pass, a heart with its variation selector is 2', () => {
      const astral = checkCategoryForm({ name: '\u{1F600}'.repeat(60), slug: '', description: '' });
      const hearts = checkCategoryForm({ name: `${'\u2764\uFE0F'.repeat(30)}x`, slug: '', description: '' });

      expect(astral).toEqual({});
      expect(hearts).toEqual({ name: 'maxLength' });
    });

    it.each(['Aluminio', 'a', '-aluminio', 'alu--minio', 'aluminío'])('rejects the slug %j', (slug) => {
      const problems = checkCategoryForm({ name: 'Fake Wood', slug, description: '' });

      expect(problems).toEqual({ slug: 'pattern' });
    });

    it('accepts a slug with spaces around it, as the API trims it', () => {
      const problems = checkCategoryForm({ name: 'Fake Wood', slug: ' fake-wood-2027 ', description: '' });

      expect(problems).toEqual({});
    });

    it('limits the description to 300 characters', () => {
      const problems = checkCategoryForm({ name: 'Fake Wood', slug: '', description: 'a'.repeat(301) });

      expect(problems).toEqual({ description: 'maxLength' });
    });
  });

  describe('toCreateCategoryRequest', () => {
    it('trims the values and leaves out an empty slug and description', () => {
      const body = toCreateCategoryRequest({ name: ' Fake Wood ', slug: ' ', description: '' });

      expect(body).toEqual({ name: 'Fake Wood' });
    });

    it('sends a slug and a description when present', () => {
      const body = toCreateCategoryRequest({ name: 'Fake Wood', slug: 'fake-wood', description: ' Invented ' });

      expect(body).toEqual({ name: 'Fake Wood', slug: 'fake-wood', description: 'Invented' });
    });
  });

  describe('toUpdateCategoryRequest', () => {
    const category = buildCategory({ name: 'Fake Wood', slug: 'fake-wood', description: 'Invented' });

    it('sends nothing when no field changed', () => {
      const body = toUpdateCategoryRequest(category, categoryFormValuesOf(category));

      expect(body).toBeUndefined();
    });

    it('sends only the changed fields', () => {
      const body = toUpdateCategoryRequest(category, {
        name: 'Fake Wood 2',
        slug: 'fake-wood',
        description: 'Invented',
      });

      expect(body).toEqual({ name: 'Fake Wood 2' });
    });

    it('sends a cleared slug and description as empty strings, which remove them', () => {
      const body = toUpdateCategoryRequest(category, { name: 'Fake Wood', slug: '', description: '  ' });

      expect(body).toEqual({ slug: '', description: '' });
    });

    it('reads a missing slug and description as empty fields', () => {
      const values = categoryFormValuesOf(buildCategory());

      expect(values).toEqual({ name: 'Fake Aluminum', slug: '', description: '' });
    });
  });

  describe('categoryProblemsOf', () => {
    it('maps the rules the API reports to the problems of each field', () => {
      const error = validationError([
        { field: 'name', constraints: ['isNotEmpty'] },
        { field: 'slug', constraints: ['matches'] },
        { field: 'description', constraints: ['maxLength'] },
      ]);

      const problems = categoryProblemsOf(error);

      expect(problems).toEqual({ name: 'required', slug: 'pattern', description: 'maxLength' });
    });

    it('maps a name that is too short (minLength, as the database reports it) to required', () => {
      const problems = categoryProblemsOf(validationError([{ field: 'name', constraints: ['minLength'] }]));

      expect(problems).toEqual({ name: 'required' });
    });

    it('maps a name that is too long', () => {
      const problems = categoryProblemsOf(validationError([{ field: 'name', constraints: ['maxLength'] }]));

      expect(problems).toEqual({ name: 'maxLength' });
    });

    it.each([
      ['another code', new ApiError({ status: 409, code: 'CATEGORY_NAME_TAKEN' })],
      ['no details', new ApiError({ status: 400, code: 'VALIDATION_FAILED' })],
      ['an unknown field', validationError([{ field: 'revision', constraints: ['whitelistValidation'] }])],
      ['an unknown rule', validationError([{ field: 'name', constraints: ['isString'] }])],
      ['a value that is not an ApiError', new Error('boom')],
    ])('gives nothing for %s', (_case, error) => {
      const problems = categoryProblemsOf(error);

      expect(problems).toBeUndefined();
    });
  });
});
