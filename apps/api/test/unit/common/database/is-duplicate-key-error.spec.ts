import { describe, expect, it } from '@jest/globals';
import { mongo } from 'mongoose';
import { isDuplicateKeyError } from '../../../../src/common/database/is-duplicate-key-error';

describe('isDuplicateKeyError', () => {
  it('recognizes a MongoServerError with code 11000', () => {
    const error = new mongo.MongoServerError({ code: 11000, errmsg: 'E11000 duplicate key error (fake)' });

    expect(isDuplicateKeyError(error)).toBe(true);
  });

  it('ignores a MongoServerError with another code', () => {
    const error = new mongo.MongoServerError({ code: 112, errmsg: 'WriteConflict (fake)' });

    expect(isDuplicateKeyError(error)).toBe(false);
  });

  it('ignores the legacy code 11001, which current servers no longer send for duplicates', () => {
    const error = new mongo.MongoServerError({ code: 11001, errmsg: 'fake legacy error' });

    expect(isDuplicateKeyError(error)).toBe(false);
  });

  it('ignores a bulk write error whose write errors only have other codes close to 11000', () => {
    const error = Object.assign(new Error('fake bulk write error'), { writeErrors: [{ code: 11001 }] });

    expect(isDuplicateKeyError(error)).toBe(false);
  });

  it('recognizes a bulk write error whose write errors include a duplicate key', () => {
    const error = Object.assign(new Error('fake bulk write error'), {
      code: 121,
      writeErrors: [{ code: 121 }, { code: 11000 }],
    });

    expect(isDuplicateKeyError(error)).toBe(true);
  });

  it('ignores a bulk write error without duplicate keys', () => {
    const error = Object.assign(new Error('fake bulk write error'), { writeErrors: [{ code: 121 }, null] });

    expect(isDuplicateKeyError(error)).toBe(false);
  });

  it('ignores a plain Error', () => {
    expect(isDuplicateKeyError(new Error('fake'))).toBe(false);
  });

  it('ignores a non-object value', () => {
    expect(isDuplicateKeyError(11000)).toBe(false);
  });

  it('ignores a plain object that only looks like the error', () => {
    expect(isDuplicateKeyError({ code: 11000 })).toBe(false);
  });
});
