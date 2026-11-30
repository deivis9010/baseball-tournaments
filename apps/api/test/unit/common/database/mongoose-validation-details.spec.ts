import { describe, expect, it } from '@jest/globals';
import { Error as MongooseError } from 'mongoose';
import { toMongooseValidationDetails } from '../../../../src/common/database/mongoose-validation-details';
import {
  INVALID_FIELD_PLACEHOLDER,
  MAX_FIELD_ERRORS,
} from '../../../../src/common/errors/validation-exception.factory';

function buildValidationError(paths: readonly string[], kind = 'required'): MongooseError.ValidationError {
  const error = new MongooseError.ValidationError();
  for (const path of paths) {
    error.addError(path, new MongooseError.ValidatorError({ path, type: kind, message: 'fake message' }));
  }
  return error;
}

describe('toMongooseValidationDetails', () => {
  it('replaces a path that is not safe to echo with the placeholder', () => {
    const error = new MongooseError.CastError('ObjectId', 'fake', 'fake path with spaces');

    const details = toMongooseValidationDetails(error);

    expect(details).toEqual({ fields: [{ field: INVALID_FIELD_PLACEHOLDER, constraints: ['cast'] }] });
  });

  it('keeps a nested path in dotted form', () => {
    const details = toMongooseValidationDetails(buildValidationError(['items.0.name']));

    expect(details).toEqual({ fields: [{ field: 'items.0.name', constraints: ['required'] }] });
  });

  it('truncates the invalid fields beyond the maximum', () => {
    const paths = Array.from({ length: MAX_FIELD_ERRORS + 1 }, (_, index) => `field${String(index)}`);

    const details = toMongooseValidationDetails(buildValidationError(paths));

    expect(details?.fields).toHaveLength(MAX_FIELD_ERRORS);
    expect(details?.truncated).toBe(true);
  });

  it('ignores a ValidationError without field errors', () => {
    expect(toMongooseValidationDetails(new MongooseError.ValidationError())).toBeUndefined();
  });

  it('ignores an error named CastError without a path', () => {
    const error = Object.assign(new Error('fake'), { name: 'CastError' });

    expect(toMongooseValidationDetails(error)).toBeUndefined();
  });

  it('ignores a plain object that only looks like a CastError', () => {
    expect(toMongooseValidationDetails({ name: 'CastError', path: 'fake' })).toBeUndefined();
  });
});
