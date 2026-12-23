import type { ArgumentMetadata } from '@nestjs/common';
import { describe, expect, it } from '@jest/globals';
import { AppError } from '../../../../src/common/errors/app-error';
import { ParseObjectIdPipe } from '../../../../src/common/pipes/parse-object-id.pipe';

const VALID_ID = '65f1c2a4b3d4e5f60718293a';

function paramMetadata(data?: string): ArgumentMetadata {
  return { type: 'param', data };
}

function errorOf(value: unknown, metadata: ArgumentMetadata = paramMetadata('teamId')): AppError {
  try {
    new ParseObjectIdPipe().transform(value, metadata);
  } catch (error: unknown) {
    if (error instanceof AppError) return error;
    throw error;
  }
  throw new Error('expected the pipe to reject the value');
}

describe('ParseObjectIdPipe', () => {
  it('returns a valid id unchanged as a string', () => {
    const result = new ParseObjectIdPipe().transform(VALID_ID, paramMetadata('teamId'));

    expect(result).toBe(VALID_ID);
  });

  it('accepts uppercase hexadecimal and returns it in the canonical lowercase form', () => {
    const result = new ParseObjectIdPipe().transform(VALID_ID.toUpperCase(), paramMetadata('teamId'));

    expect(result).toBe(VALID_ID.toLowerCase());
  });

  it('rejects an id of the wrong length with VALIDATION_FAILED on the parameter', () => {
    const error = errorOf(VALID_ID.slice(1));

    expect(error.status).toBe(400);
    expect(error.code).toBe('VALIDATION_FAILED');
    expect(error.details).toEqual({ fields: [{ field: 'teamId', constraints: ['isMongoId'] }] });
  });

  it('rejects a 24-character id with non-hexadecimal characters', () => {
    const error = errorOf('zzzzzzzzzzzzzzzzzzzzzzzz');

    expect(error.code).toBe('VALIDATION_FAILED');
  });

  it('rejects a valid id followed by extra characters', () => {
    const error = errorOf(`${VALID_ID}0`);

    expect(error.code).toBe('VALIDATION_FAILED');
  });

  it('rejects a valid id preceded by extra characters', () => {
    const error = errorOf(`fake/${VALID_ID}`);

    expect(error.code).toBe('VALIDATION_FAILED');
  });

  it('rejects a 12-character string that Types.ObjectId.isValid would accept', () => {
    const error = errorOf('fake-12-char');

    expect(error.code).toBe('VALIDATION_FAILED');
  });

  it('rejects an object such as an operator payload', () => {
    const error = errorOf({ $gt: '' });

    expect(error.code).toBe('VALIDATION_FAILED');
  });

  it('reports the field as id when the parameter has no name', () => {
    const error = errorOf('fake', paramMetadata());

    expect(error.details).toEqual({ fields: [{ field: 'id', constraints: ['isMongoId'] }] });
  });

  it('replaces a parameter name that is not safe to echo', () => {
    const error = errorOf('fake', paramMetadata('$where'));

    expect(error.details).toEqual({ fields: [{ field: '<invalid-field>', constraints: ['isMongoId'] }] });
  });

  it('does not echo the rejected value', () => {
    const error = errorOf('fake-rejected-value');

    expect(JSON.stringify(error.details)).not.toContain('fake-rejected-value');
    expect(error.message).toBe('');
  });
});
