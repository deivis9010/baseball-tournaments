import { describe, expect, it } from '@jest/globals';
import { AppError } from '../../../../src/common/errors/app-error';
import { assertAtLeastOneField } from '../../../../src/common/validation/at-least-one-field';

interface FakePatch {
  readonly fakeName?: string;
  readonly fakeCount?: number;
}

const FIELDS = ['fakeName', 'fakeCount'] as const;

function errorOf(action: () => void): unknown {
  try {
    action();
  } catch (error) {
    return error;
  }
  throw new Error('expected the action to throw');
}

describe('assertAtLeastOneField', () => {
  it('accepts a patch with one defined field', () => {
    const patch: FakePatch = { fakeCount: 0 };

    expect(() => {
      assertAtLeastOneField(patch, FIELDS);
    }).not.toThrow();
  });

  it('rejects an empty patch with 400 VALIDATION_FAILED listing every field', () => {
    const patch: FakePatch = {};

    const error = errorOf(() => {
      assertAtLeastOneField(patch, FIELDS);
    });

    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({
      code: 'VALIDATION_FAILED',
      status: 400,
      details: {
        fields: [
          { field: 'fakeName', constraints: ['atLeastOneField'] },
          { field: 'fakeCount', constraints: ['atLeastOneField'] },
        ],
      },
    });
  });

  it('rejects a patch whose fields are all undefined', () => {
    const patch: FakePatch = { fakeName: undefined, fakeCount: undefined };

    const error = errorOf(() => {
      assertAtLeastOneField(patch, FIELDS);
    });

    expect(error).toMatchObject({ code: 'VALIDATION_FAILED' });
  });
});
