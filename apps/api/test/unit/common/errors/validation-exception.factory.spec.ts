import { INVALID_FIELD_PLACEHOLDER, MAX_FIELD_ERRORS } from '@baseball-tournaments/contracts/core';
import { describe, expect, it } from '@jest/globals';
import { plainToInstance, Type } from 'class-transformer';
import { IsInt, IsString, MinLength, ValidateNested, ValidationError, validateSync } from 'class-validator';
import { AppError } from '../../../../src/common/errors/app-error';
import { validationExceptionFactory } from '../../../../src/common/errors/validation-exception.factory';

function buildValidationError(fields: Partial<ValidationError>): ValidationError {
  return Object.assign(new ValidationError(), { children: [] }, fields);
}

function unknownFieldError(property: string): ValidationError {
  return buildValidationError({ property, constraints: { whitelistValidation: 'fake message' } });
}

class FakeAddress {
  @IsString()
  street!: string;
}

class FakeItem {
  @IsString()
  @MinLength(2)
  name!: string;
}

class FakeInput {
  @IsInt()
  count!: number;

  @ValidateNested()
  @Type(() => FakeAddress)
  address!: FakeAddress;

  @ValidateNested({ each: true })
  @Type(() => FakeItem)
  items!: FakeItem[];
}

const validPlain = { count: 1, address: { street: 'Fake street' }, items: [{ name: 'fake' }] };

function validate(plain: Record<string, unknown>): AppError {
  const errors = validateSync(plainToInstance(FakeInput, plain));
  return validationExceptionFactory(errors);
}

describe('validationExceptionFactory', () => {
  it('returns a 400 VALIDATION_FAILED AppError', () => {
    const error = validate({ ...validPlain, count: 'fake' });

    const { code, status } = error;

    expect(error).toBeInstanceOf(AppError);
    expect({ code, status }).toEqual({ code: 'VALIDATION_FAILED', status: 400 });
  });

  it('lists each invalid field with its constraint keys', () => {
    const error = validate({ ...validPlain, count: 'fake' });

    const { details } = error;

    expect(details).toEqual({ fields: [{ field: 'count', constraints: ['isInt'] }] });
  });

  it('uses dotted paths for nested objects and array items', () => {
    const error = validate({ ...validPlain, address: { street: 7 }, items: [{ name: 'ok' }, { name: 3 }] });

    const { details } = error;

    expect(details).toEqual({
      fields: [
        { field: 'address.street', constraints: ['isString'] },
        { field: 'items.1.name', constraints: expect.arrayContaining(['minLength', 'isString']) as unknown },
      ],
    });
  });

  it('never includes the constraint messages or the rejected value', () => {
    const error = validate({ ...validPlain, items: [{ name: 'q' }] });

    const serialized = JSON.stringify(error.details);

    expect(serialized).not.toMatch(/must be|longer/);
    expect(serialized).not.toContain('"q"');
  });

  it('replaces an unsafe client-supplied field name with the placeholder', () => {
    const errors = [unknownFieldError('<script>k')];

    const { details } = validationExceptionFactory(errors);

    expect(details).toEqual({ fields: [{ field: INVALID_FIELD_PLACEHOLDER, constraints: ['whitelistValidation'] }] });
  });

  it('replaces a field path longer than 64 characters with the placeholder', () => {
    const errors = [unknownFieldError('k'.repeat(65))];

    const { details } = validationExceptionFactory(errors);

    expect(details).toEqual({ fields: [{ field: INVALID_FIELD_PLACEHOLDER, constraints: ['whitelistValidation'] }] });
  });

  it('keeps a field path of exactly 64 safe characters', () => {
    const field = 'k'.repeat(64);

    const { details } = validationExceptionFactory([unknownFieldError(field)]);

    expect(details).toEqual({ fields: [{ field, constraints: ['whitelistValidation'] }] });
  });

  it('replaces a nested path whose client-supplied key is unsafe', () => {
    const parent = buildValidationError({ property: 'address', children: [unknownFieldError('fake key')] });

    const { details } = validationExceptionFactory([parent]);

    expect(details).toEqual({ fields: [{ field: INVALID_FIELD_PLACEHOLDER, constraints: ['whitelistValidation'] }] });
  });

  it('keeps a safe nested path', () => {
    const parent = buildValidationError({ property: 'address', children: [unknownFieldError('extra_1')] });

    const { details } = validationExceptionFactory([parent]);

    expect(details).toEqual({ fields: [{ field: 'address.extra_1', constraints: ['whitelistValidation'] }] });
  });

  it('reports at most 50 fields and marks the details as truncated', () => {
    const errors = Array.from({ length: 60 }, (_, index) => unknownFieldError(`fake${String(index)}`));

    const { details } = validationExceptionFactory(errors);

    expect(MAX_FIELD_ERRORS).toBe(50);
    expect(details).toMatchObject({ truncated: true });
    expect(details?.fields).toHaveLength(50);
  });

  it('does not mark the details as truncated at exactly the cap', () => {
    const errors = Array.from({ length: MAX_FIELD_ERRORS }, (_, index) => unknownFieldError(`fake${String(index)}`));

    const { details } = validationExceptionFactory(errors);

    expect(details).not.toHaveProperty('truncated');
    expect(details?.fields).toHaveLength(MAX_FIELD_ERRORS);
  });
});
