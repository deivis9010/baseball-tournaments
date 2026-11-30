import { describe, expect, it } from '@jest/globals';
import { mongo } from 'mongoose';
import { DuplicateKeyError, toDuplicateKeyError } from '../../../../src/common/database/duplicate-key-error';

describe('toDuplicateKeyError', () => {
  it('turns a duplicate key error into a DuplicateKeyError with the index fields', () => {
    const cause = Object.assign(new mongo.MongoServerError({ code: 11000, errmsg: 'E11000 (fake)' }), {
      keyPattern: { tournamentId: 1, name: 1 },
      keyValue: { tournamentId: 'fake', name: 'fake-duplicated-value' },
    });

    const error = toDuplicateKeyError(cause);

    expect(error).toBeInstanceOf(DuplicateKeyError);
    expect(error).toMatchObject({ fields: ['tournamentId', 'name'] });
    expect(error).toHaveProperty('message', 'Duplicate key');
  });

  it('does not keep the driver error, which holds the duplicated value', () => {
    const cause = Object.assign(
      new mongo.MongoServerError({ code: 11000, errmsg: 'E11000 dup key: { name: "fake-value" }' }),
      {
        keyPattern: { name: 1 },
        keyValue: { name: 'fake-value' },
      },
    );

    const error = toDuplicateKeyError(cause);

    expect(error).not.toHaveProperty('cause');
    expect(JSON.stringify(error)).not.toContain('fake-value');
    expect(error instanceof Error ? error.stack : '').not.toContain('fake-value');
  });

  it('reports no fields when the server did not send the key pattern', () => {
    const cause = Object.assign(new Error('fake bulk write error'), { writeErrors: [{ code: 11000 }] });

    expect(toDuplicateKeyError(cause)).toMatchObject({ fields: [] });
  });

  it('returns any other error as it is', () => {
    const cause = new Error('fake');

    expect(toDuplicateKeyError(cause)).toBe(cause);
  });
});
