import { describe, expect, it } from '@jest/globals';
import { DuplicateKeyError } from '../../../../src/common/database/duplicate-key-error';
import { AppError } from '../../../../src/common/errors/app-error';
import { BASEBALL_ERRORS } from '../../../../src/modules/league/baseball-errors';
import { toConflict } from '../../../../src/modules/league/to-conflict';

describe('toConflict', () => {
  it('turns a duplicate key error into a 409 with the given code', () => {
    const error = toConflict(new DuplicateKeyError(['organizationId', 'name']), BASEBALL_ERRORS.TEAM_NAME_TAKEN);

    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code: 'TEAM_NAME_TAKEN', status: 409 });
    expect(error).not.toHaveProperty('cause');
  });

  it('returns any other error as it is', () => {
    const other = new Error('fake failure');

    expect(toConflict(other, BASEBALL_ERRORS.TEAM_NAME_TAKEN)).toBe(other);
  });
});
