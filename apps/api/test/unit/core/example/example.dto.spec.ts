// class-validator reads decorator metadata; in the app Nest loads this polyfill, here nothing else does.
import 'reflect-metadata';
import { describe, expect, it } from '@jest/globals';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { AppError } from '../../../../src/common/errors/app-error';
import { CreateExampleDto, toCreateExampleInput } from '../../../../src/core/example/dto/create-example.dto';
import { toUpdateExampleInput, UpdateExampleDto } from '../../../../src/core/example/dto/update-example.dto';
import {
  EXAMPLE_DESCRIPTION_MAX_LENGTH,
  EXAMPLE_NAME_MAX_LENGTH,
} from '../../../../src/core/example/schemas/example.schema';

/** The options of the global ValidationPipe that matter for a body. */
const PIPE_OPTIONS = { whitelist: true, forbidNonWhitelisted: true } as const;

/** What the global ValidationPipe does with a body: transform, then validate. Returns `property.constraint` keys. */
function failuresOf(dtoClass: new () => object, body: Record<string, unknown>): string[] {
  const dto = plainToInstance(dtoClass, body);
  return validateSync(dto, PIPE_OPTIONS).flatMap((error) =>
    Object.keys(error.constraints ?? {}).map((constraint) => `${error.property}.${constraint}`),
  );
}

describe('CreateExampleDto', () => {
  it('accepts a name and a description', () => {
    const failed = failuresOf(CreateExampleDto, { name: 'Fake name', description: 'Fake description' });

    expect(failed).toEqual([]);
  });

  it('accepts a name without description', () => {
    const failed = failuresOf(CreateExampleDto, { name: 'Fake name' });

    expect(failed).toEqual([]);
  });

  it('requires a name', () => {
    const failed = failuresOf(CreateExampleDto, { description: 'Fake description' });

    expect(failed).toEqual(expect.arrayContaining(['name.isString', 'name.isNotEmpty']));
  });

  it('rejects an empty name', () => {
    const failed = failuresOf(CreateExampleDto, { name: '' });

    expect(failed).toEqual(['name.isNotEmpty']);
  });

  it('accepts a name of exactly the maximum length', () => {
    const failed = failuresOf(CreateExampleDto, { name: 'x'.repeat(EXAMPLE_NAME_MAX_LENGTH) });

    expect(failed).toEqual([]);
  });

  it('rejects a name longer than the maximum', () => {
    const failed = failuresOf(CreateExampleDto, { name: 'x'.repeat(EXAMPLE_NAME_MAX_LENGTH + 1) });

    expect(failed).toEqual(['name.maxLength']);
  });

  it('rejects a description longer than the maximum', () => {
    const body = { name: 'Fake name', description: 'x'.repeat(EXAMPLE_DESCRIPTION_MAX_LENGTH + 1) };

    const failed = failuresOf(CreateExampleDto, body);

    expect(failed).toEqual(['description.maxLength']);
  });

  it('rejects a name that is not a string', () => {
    const failed = failuresOf(CreateExampleDto, { name: 42 });

    expect(failed).toContain('name.isString');
  });

  it('rejects a description that is not a string', () => {
    const failed = failuresOf(CreateExampleDto, { name: 'Fake name', description: ['Fake'] });

    expect(failed).toContain('description.isString');
  });

  it('rejects a name holding a query operator object', () => {
    const failed = failuresOf(CreateExampleDto, { name: { $ne: null } });

    expect(failed).toContain('name.isString');
  });

  it('rejects an unknown property', () => {
    const failed = failuresOf(CreateExampleDto, { name: 'Fake name', $where: 'true' });

    expect(failed).toEqual(['$where.whitelistValidation']);
  });

  it('rejects a null name', () => {
    const failed = failuresOf(CreateExampleDto, { name: null });

    expect(failed).toContain('name.isString');
  });

  it('rejects a null description, which would be stored and returned as null', () => {
    const failed = failuresOf(CreateExampleDto, { name: 'Fake name', description: null });

    expect(failed).toContain('description.isString');
  });

  it('rejects a name of only spaces, because it is trimmed before validation', () => {
    const failed = failuresOf(CreateExampleDto, { name: '   ' });

    expect(failed).toEqual(['name.isNotEmpty']);
  });

  it('accepts a name that fits the maximum once trimmed', () => {
    const failed = failuresOf(CreateExampleDto, { name: `  ${'x'.repeat(EXAMPLE_NAME_MAX_LENGTH)}  ` });

    expect(failed).toEqual([]);
  });

  it('trims the name and the description', () => {
    const dto = plainToInstance(CreateExampleDto, { name: '  Fake name ', description: ' Fake description  ' });

    expect(dto).toEqual({ name: 'Fake name', description: 'Fake description' });
  });
});

describe('UpdateExampleDto', () => {
  it('passes an empty body to the mapping, which rejects it', () => {
    const failed = failuresOf(UpdateExampleDto, {});

    expect(failed).toEqual([]);
  });

  it('rejects a name of only spaces, because it is trimmed before validation', () => {
    const failed = failuresOf(UpdateExampleDto, { name: '   ' });

    expect(failed).toEqual(['name.isNotEmpty']);
  });

  it('accepts only a description', () => {
    const failed = failuresOf(UpdateExampleDto, { description: 'Fake description' });

    expect(failed).toEqual([]);
  });

  it('rejects an empty name', () => {
    const failed = failuresOf(UpdateExampleDto, { name: '' });

    expect(failed).toEqual(['name.isNotEmpty']);
  });

  it('rejects a name longer than the maximum', () => {
    const failed = failuresOf(UpdateExampleDto, { name: 'x'.repeat(EXAMPLE_NAME_MAX_LENGTH + 1) });

    expect(failed).toEqual(['name.maxLength']);
  });

  it('rejects a description longer than the maximum', () => {
    const failed = failuresOf(UpdateExampleDto, { description: 'x'.repeat(EXAMPLE_DESCRIPTION_MAX_LENGTH + 1) });

    expect(failed).toEqual(['description.maxLength']);
  });

  it('rejects a name that is not a string', () => {
    const failed = failuresOf(UpdateExampleDto, { name: true });

    expect(failed).toContain('name.isString');
  });

  it('rejects a name holding a query operator object', () => {
    const failed = failuresOf(UpdateExampleDto, { name: { $gt: '' } });

    expect(failed).toContain('name.isString');
  });

  it('rejects a null name instead of passing it to the database', () => {
    const failed = failuresOf(UpdateExampleDto, { name: null });

    expect(failed).toContain('name.isString');
  });

  it('rejects a null description, which would be stored and returned as null', () => {
    const failed = failuresOf(UpdateExampleDto, { description: null });

    expect(failed).toContain('description.isString');
  });

  it('rejects an unknown property', () => {
    const failed = failuresOf(UpdateExampleDto, { $set: { name: 'Fake name' } });

    expect(failed).toEqual(['$set.whitelistValidation']);
  });
});

describe('toCreateExampleInput', () => {
  it('copies the name and the description', () => {
    const dto = plainToInstance(CreateExampleDto, { name: 'Fake name', description: 'Fake description' });

    expect(toCreateExampleInput(dto)).toEqual({ name: 'Fake name', description: 'Fake description' });
  });

  it('leaves out an omitted description instead of passing undefined', () => {
    const dto = plainToInstance(CreateExampleDto, { name: 'Fake name' });

    expect(toCreateExampleInput(dto)).not.toHaveProperty('description');
  });

  it('leaves out a description of only spaces, because empty means no description', () => {
    const dto = plainToInstance(CreateExampleDto, { name: 'Fake name', description: '   ' });

    expect(toCreateExampleInput(dto)).toEqual({ name: 'Fake name' });
  });
});

describe('toUpdateExampleInput', () => {
  it('copies only the fields present in the body', () => {
    const dto = plainToInstance(UpdateExampleDto, { description: 'New fake description' });

    const input = toUpdateExampleInput(dto);

    expect(input).toEqual({ description: 'New fake description' });
    expect(input).not.toHaveProperty('name');
  });

  it('copies both fields when both are present', () => {
    const dto = plainToInstance(UpdateExampleDto, { name: 'Fake name', description: 'Fake description' });

    expect(toUpdateExampleInput(dto)).toEqual({ name: 'Fake name', description: 'Fake description' });
  });

  it('maps a description of only spaces to null, which means remove it', () => {
    const dto = plainToInstance(UpdateExampleDto, { description: '   ' });

    expect(toUpdateExampleInput(dto)).toEqual({ description: null });
  });

  it('rejects a body without fields with 400 VALIDATION_FAILED and atLeastOneField', () => {
    const dto = plainToInstance(UpdateExampleDto, {});

    let error: unknown;
    try {
      toUpdateExampleInput(dto);
    } catch (thrown) {
      error = thrown;
    }

    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({
      code: 'VALIDATION_FAILED',
      status: 400,
      details: {
        fields: [
          { field: 'name', constraints: ['atLeastOneField'] },
          { field: 'description', constraints: ['atLeastOneField'] },
        ],
      },
    });
  });
});

/** Metadata key `@ApiProperty()` writes per property (`DECORATORS.API_MODEL_PROPERTIES` in `@nestjs/swagger`). */
const API_MODEL_PROPERTIES = 'swagger/apiModelProperties';

function openApiPropertyOf(dtoClass: new () => object, property: string): Record<string, unknown> {
  const metadata: unknown = Reflect.getMetadata(API_MODEL_PROPERTIES, dtoClass.prototype as object, property);
  return typeof metadata === 'object' && metadata !== null ? (metadata as Record<string, unknown>) : {};
}

describe('UpdateExampleDto OpenAPI metadata', () => {
  it('documents name as optional with the limits of the create body', () => {
    const name = openApiPropertyOf(UpdateExampleDto, 'name');

    expect(name).toMatchObject({ required: false, minLength: 1, maxLength: EXAMPLE_NAME_MAX_LENGTH });
  });

  it('documents description as optional with the limit of the create body', () => {
    const description = openApiPropertyOf(UpdateExampleDto, 'description');

    expect(description).toMatchObject({ required: false, maxLength: EXAMPLE_DESCRIPTION_MAX_LENGTH });
  });
});
