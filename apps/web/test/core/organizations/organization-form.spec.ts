import { ORGANIZATION_LIMITS } from '@baseball-tournaments/contracts/core';
import { describe, expect, it } from 'vitest';

import { finishSlugInput, toSlugInput } from '../../../src/core/forms/slug-input';
import { ApiError } from '../../../src/core/http/api-error';
import type { TranslateFunction } from '../../../src/core/i18n/types';
import {
  checkOrganizationForm,
  firstOrganizationProblemField,
  type OrganizationFormProblems,
  organizationProblemsOf,
  organizationProblemText,
  toCreateOrganizationRequest,
  toUpdateOrganizationRequest,
} from '../../../src/core/organizations/organization-form';
import { buildOrganizationResponse } from '../../builders/organization-response';

const NORTE = buildOrganizationResponse();

/** Shows the key and its params, so a test sees which text and limits a problem picks. */
const echo: TranslateFunction = (key, params) => `${key} ${JSON.stringify(params ?? {})}`;

function validationFailed(field: string, constraints: string[]): ApiError {
  return new ApiError({ status: 400, code: 'VALIDATION_FAILED', details: { fields: [{ field, constraints }] } });
}

/** An emoji outside the BMP: one code point, two UTF-16 units. */
const WIDE = '😀';

describe('organization form', () => {
  it('accepts a name and a slug within the limits', () => {
    const problems = checkOrganizationForm({ name: ' Fake Liga Norte ', slug: 'fake-liga-norte' });

    expect(problems).toEqual({});
  });

  it('asks for a name of only spaces', () => {
    const problems = checkOrganizationForm({ name: '   ', slug: 'fake-liga-norte' });

    expect(problems).toEqual({ name: 'required' });
  });

  it('counts the name in code points, as the API does', () => {
    const atLimit = WIDE.repeat(ORGANIZATION_LIMITS.name.maxLength);

    expect(checkOrganizationForm({ name: atLimit, slug: 'fake-liga-norte' })).toEqual({});
    expect(checkOrganizationForm({ name: `${atLimit}a`, slug: 'fake-liga-norte' })).toEqual({ name: 'maxLength' });
  });

  it.each([
    ['', 'required'],
    ['a', 'minLength'],
    ['a'.repeat(ORGANIZATION_LIMITS.slug.maxLength + 1), 'maxLength'],
    ['Fake-Liga', 'pattern'],
    ['fake--liga', 'pattern'],
    ['-fake', 'pattern'],
    ['fake_liga', 'pattern'],
  ])('rejects the slug %j as %s', (slug, problem) => {
    const problems = checkOrganizationForm({ name: 'Fake Liga Norte', slug });

    expect(problems).toEqual({ slug: problem });
  });

  it('accepts a slug at both length limits', () => {
    expect(checkOrganizationForm({ name: 'x', slug: 'ab' })).toEqual({});
    expect(checkOrganizationForm({ name: 'x', slug: 'a'.repeat(ORGANIZATION_LIMITS.slug.maxLength) })).toEqual({});
  });

  it('never leaves a capital letter in a slug typed with them', () => {
    const typed = finishSlugInput(toSlugInput('Fake LIGA Ñorte-'));

    expect(typed).toBe('fake-liga-norte');
    expect(checkOrganizationForm({ name: 'Fake Liga Norte', slug: typed })).toEqual({});
  });

  it('focuses the first field with a problem', () => {
    expect(firstOrganizationProblemField({ slug: 'pattern', name: 'required' })).toBe('name');
    expect(firstOrganizationProblemField({ slug: 'pattern' })).toBe('slug');
    expect(firstOrganizationProblemField({})).toBeUndefined();
  });

  it('sends trimmed values on create', () => {
    const body = toCreateOrganizationRequest({ name: ' Fake Liga Norte ', slug: 'fake-liga-norte ' });

    expect(body).toEqual({ name: 'Fake Liga Norte', slug: 'fake-liga-norte' });
  });

  it('sends only what changed on edit, and nothing when nothing changed', () => {
    expect(toUpdateOrganizationRequest(NORTE, { name: 'Fake Liga Sur', slug: NORTE.slug })).toEqual({
      name: 'Fake Liga Sur',
    });
    expect(toUpdateOrganizationRequest(NORTE, { name: NORTE.name, slug: 'fake-liga-sur' })).toEqual({
      slug: 'fake-liga-sur',
    });
    expect(toUpdateOrganizationRequest(NORTE, { name: ` ${NORTE.name} `, slug: NORTE.slug })).toBeUndefined();
  });

  it('reads 409 ORGANIZATION_SLUG_TAKEN as a problem of the slug', () => {
    const problems = organizationProblemsOf(new ApiError({ status: 409, code: 'ORGANIZATION_SLUG_TAKEN' }));

    expect(problems).toEqual({ slug: 'taken' });
  });

  it('reads the field rules of a 400 VALIDATION_FAILED', () => {
    const error = new ApiError({
      status: 400,
      code: 'VALIDATION_FAILED',
      details: {
        fields: [
          { field: 'name', constraints: ['maxLength'] },
          { field: 'slug', constraints: ['matches'] },
        ],
      },
    });

    expect(organizationProblemsOf(error)).toEqual({ name: 'maxLength', slug: 'pattern' });
  });

  it('leaves any other error to the general message', () => {
    expect(organizationProblemsOf(new ApiError({ status: 403, code: 'FORBIDDEN' }))).toBeUndefined();
    expect(
      organizationProblemsOf(
        new ApiError({
          status: 400,
          code: 'VALIDATION_FAILED',
          details: { fields: [{ field: 'status', constraints: ['whitelistValidation'] }] },
        }),
      ),
    ).toBeUndefined();
    expect(organizationProblemsOf(new Error('boom'))).toBeUndefined();
  });

  it.each([
    ['name', ['isNotEmpty'], { name: 'required' }],
    ['name', ['isString'], { name: 'required' }],
    ['name', ['maxLength'], { name: 'maxLength' }],
    ['slug', ['isString'], { slug: 'required' }],
    ['slug', ['minLength'], { slug: 'minLength' }],
    ['slug', ['maxLength'], { slug: 'maxLength' }],
    ['slug', ['matches'], { slug: 'pattern' }],
  ])('reads the API rule of %s %j as a problem of the field', (field, constraints, expected) => {
    const problems = organizationProblemsOf(validationFailed(field, constraints));

    expect(problems).toEqual(expected);
  });

  it('leaves a rule the form does not know on a known field to the general message', () => {
    expect(organizationProblemsOf(validationFailed('name', ['isUnknownRule']))).toBeUndefined();
    expect(organizationProblemsOf(validationFailed('slug', ['isUnknownRule']))).toBeUndefined();
  });

  it.each<[OrganizationFormProblems, string, string]>([
    [{ name: 'required' }, 'name', 'organizations.form.problems.nameRequired {}'],
    [
      { name: 'maxLength' },
      'name',
      `organizations.form.problems.nameMaxLength {"max":${String(ORGANIZATION_LIMITS.name.maxLength)}}`,
    ],
    [{ slug: 'required' }, 'slug', 'organizations.form.problems.slugRequired {}'],
    [
      { slug: 'minLength' },
      'slug',
      `organizations.form.problems.slugMinLength {"min":${String(ORGANIZATION_LIMITS.slug.minLength)}}`,
    ],
    [
      { slug: 'maxLength' },
      'slug',
      `organizations.form.problems.slugMaxLength {"max":${String(ORGANIZATION_LIMITS.slug.maxLength)}}`,
    ],
    [{ slug: 'pattern' }, 'slug', 'organizations.form.problems.slugPattern {}'],
    [{ slug: 'taken' }, 'slug', 'organizations.form.problems.slugTaken {}'],
  ])('describes the problem %j with the text and limits of the contracts', (problems, field, text) => {
    const described = organizationProblemText(field === 'name' ? 'name' : 'slug', problems, echo);

    expect(described).toBe(text);
  });

  it('describes nothing for a field without a problem', () => {
    expect(organizationProblemText('name', { slug: 'pattern' }, echo)).toBeUndefined();
    expect(organizationProblemText('slug', { name: 'required' }, echo)).toBeUndefined();
  });
});
