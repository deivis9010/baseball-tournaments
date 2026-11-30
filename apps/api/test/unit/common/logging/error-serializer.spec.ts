import { describe, expect, it } from '@jest/globals';
import { mongo } from 'mongoose';
import { OMITTED_DRIVER_MESSAGE, serializeError } from '../../../../src/common/logging/error-serializer';

const FAKE_VALUE = 'fake-duplicated-value';

function fakeDuplicateKeyDriverError(): mongo.MongoServerError {
  return Object.assign(
    new mongo.MongoServerError({
      code: 11000,
      codeName: 'DuplicateKey',
      errmsg: `E11000 dup key: { name: "${FAKE_VALUE}" }`,
    }),
    { keyPattern: { tournamentId: 1, name: 1 }, keyValue: { tournamentId: 'fake', name: FAKE_VALUE } },
  );
}

describe('serializeError', () => {
  it('keeps type, message and stack of an ordinary error', () => {
    const error = new Error('fake failure');

    expect(serializeError(error)).toEqual({ type: 'Error', message: 'fake failure', stack: error.stack });
  });

  it('omits the message, errmsg and key values of a MongoDB driver error, also in the stack', () => {
    const serialized = serializeError(fakeDuplicateKeyDriverError());

    expect(serialized).toMatchObject({
      type: 'MongoServerError',
      message: OMITTED_DRIVER_MESSAGE,
      code: 11000,
      codeName: 'DuplicateKey',
      keyFields: ['tournamentId', 'name'],
    });
    expect(JSON.stringify(serialized)).not.toContain(FAKE_VALUE);
  });

  it('keeps the stack frames of a driver error', () => {
    const serialized = serializeError(fakeDuplicateKeyDriverError());

    expect(serialized).toHaveProperty(
      'stack',
      expect.stringMatching(/^MongoServerError: \[driver message omitted\]\n {4}at /),
    );
  });

  it('serializes the cause with the same rules', () => {
    const error = new Error('wrapper', { cause: fakeDuplicateKeyDriverError() });

    const serialized = serializeError(error);

    expect(serialized).toMatchObject({
      message: 'wrapper',
      cause: { type: 'MongoServerError', message: OMITTED_DRIVER_MESSAGE },
    });
    expect(JSON.stringify(serialized)).not.toContain(FAKE_VALUE);
  });

  it('stops following a cyclic cause', () => {
    const error = new Error('loop');
    Object.assign(error, { cause: error });

    expect(() => JSON.stringify(serializeError(error))).not.toThrow();
  });

  it('describes a thrown value that is not an Error without logging it', () => {
    expect(serializeError({ email: FAKE_VALUE })).toBe('[non-error thrown: object]');
  });
});
