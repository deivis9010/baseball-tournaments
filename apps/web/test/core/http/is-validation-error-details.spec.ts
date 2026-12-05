import { MAX_FIELD_ERRORS, type ErrorDetails, type ValidationErrorDetails } from '@baseball-tournaments/contracts/core';
import { describe, expect, expectTypeOf, it } from 'vitest';

import { isValidationErrorDetails } from '../../../src/core/http/is-validation-error-details';

const field = { field: 'name', constraints: ['isString', 'maxLength'] };

function manyFields(count: number): { field: string; constraints: string[] }[] {
  return Array.from({ length: count }, (_item: unknown, index: number) => ({
    field: `items.${String(index)}.name`,
    constraints: ['isString'],
  }));
}

describe('isValidationErrorDetails', () => {
  it.each([
    ['a list of fields', { fields: [field] }],
    ['an empty list', { fields: [] }],
    ['a truncated list', { fields: manyFields(MAX_FIELD_ERRORS), truncated: true }],
    ['a field without constraints', { fields: [{ field: 'name', constraints: [] }] }],
    ['exactly MAX_FIELD_ERRORS entries without truncated', { fields: manyFields(MAX_FIELD_ERRORS) }],
    ['an entry with extra keys', { fields: [{ ...field, extra: 'ignored' }] }],
    ['details with extra keys', { fields: [field], other: 1 }],
    ['an entry without prototype', { fields: [Object.assign(Object.create(null) as object, field)] }],
    ['a frozen object', Object.freeze({ fields: Object.freeze([Object.freeze(field)]) })],
  ])('accepts %s', (_label: string, details: ErrorDetails) => {
    const result = isValidationErrorDetails(details);

    expect(result).toBe(true);
  });

  it.each([
    ['undefined', undefined],
    ['missing fields', {}],
    ['fields that are not an array', { fields: { 0: field } }],
    ['fields that are a string', { fields: 'name' }],
    ['a field that is not a string', { fields: [{ field: 3, constraints: ['isString'] }] }],
    ['a missing field', { fields: [{ constraints: ['isString'] }] }],
    ['constraints that are not an array', { fields: [{ field: 'name', constraints: 'isString' }] }],
    ['missing constraints', { fields: [{ field: 'name' }] }],
    ['constraints with non-strings', { fields: [{ field: 'name', constraints: ['isString', 1] }] }],
    ['truncated set to false', { fields: [field], truncated: false }],
    ['truncated set to a string', { fields: [field], truncated: 'true' }],
    ['an entry that is null', { fields: [field, null] }],
    ['an entry that is an array', { fields: [['name', ['isString']]] }],
    ['an entry that is a string', { fields: ['name'] }],
    ['constraints with null', { fields: [{ field: 'name', constraints: [null] }] }],
    ['more than MAX_FIELD_ERRORS entries', { fields: manyFields(MAX_FIELD_ERRORS + 1), truncated: true }],
  ])('rejects %s', (_label: string, details: ErrorDetails | undefined) => {
    const result = isValidationErrorDetails(details);

    expect(result).toBe(false);
  });

  it('narrows the details to ValidationErrorDetails', () => {
    const details: ErrorDetails | undefined = { fields: [field] };

    if (!isValidationErrorDetails(details)) {
      throw new Error('expected validation details');
    }

    expectTypeOf(details).toEqualTypeOf<ValidationErrorDetails>();
    expect(details.fields[0]?.field).toBe('name');
  });
});
