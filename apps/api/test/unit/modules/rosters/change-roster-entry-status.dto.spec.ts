import { describe, expect, it } from '@jest/globals';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  ChangeRosterEntryStatusDto,
  toChangeRosterEntryStatusInput,
} from '../../../../src/modules/rosters/dto/change-roster-entry-status.dto';

async function constraintsOf(body: object): Promise<Record<string, string[]>> {
  const errors = await validate(plainToInstance(ChangeRosterEntryStatusDto, body), {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  return Object.fromEntries(errors.map((error) => [error.property, Object.keys(error.constraints ?? {})]));
}

function inputOf(body: object): unknown {
  try {
    return toChangeRosterEntryStatusInput(plainToInstance(ChangeRosterEntryStatusDto, body));
  } catch (error: unknown) {
    return error;
  }
}

describe('ChangeRosterEntryStatusDto', () => {
  it('accepts an approval, and a rejection and a release with a reason', async () => {
    expect(await constraintsOf({ status: 'approved', revision: 1 })).toEqual({});
    expect(await constraintsOf({ status: 'rejected', revision: 3, reason: ' Fake reason ' })).toEqual({});
    expect(await constraintsOf({ status: 'released', revision: 2, reason: 'Fake reason' })).toEqual({});
  });

  it('rejects another status, a revision below 1 and a reason of only spaces or too long', async () => {
    expect(await constraintsOf({ status: 'proposed', revision: 1 })).toEqual({ status: ['isIn'] });
    expect(await constraintsOf({ status: 'provisional', revision: 1 })).toEqual({ status: ['isIn'] });
    expect(await constraintsOf({ status: 'released', revision: 1, reason: 'x'.repeat(301) })).toHaveProperty('reason');
    expect(await constraintsOf({ status: 'approved', revision: 0 })).toEqual({ revision: ['min'] });
    expect(await constraintsOf({ status: 'rejected', revision: 1, reason: '   ' })).toHaveProperty('reason');
    expect(await constraintsOf({ status: 'rejected', revision: 1, reason: 'x'.repeat(301) })).toHaveProperty('reason');
    expect(await constraintsOf({ status: 'approved', revision: 1, curpExceptionReason: null })).toHaveProperty(
      'curpExceptionReason',
    );
  });
});

describe('toChangeRosterEntryStatusInput', () => {
  it('keeps the trimmed reason of a rejection and the exception of an approval', () => {
    expect(inputOf({ status: 'rejected', revision: 2, reason: ' Fake reason ' })).toEqual({
      status: 'rejected',
      revision: 2,
      reason: 'Fake reason',
    });
    expect(inputOf({ status: 'approved', revision: 2, curpExceptionReason: 'Fake' })).toEqual({
      status: 'approved',
      revision: 2,
      curpExceptionReason: 'Fake',
    });
    expect(inputOf({ status: 'approved', revision: 2 })).toEqual({ status: 'approved', revision: 2 });
  });

  it('keeps the trimmed reason of a release', () => {
    expect(inputOf({ status: 'released', revision: 3, reason: ' Fake reason ' })).toEqual({
      status: 'released',
      revision: 3,
      reason: 'Fake reason',
    });
  });

  it.each([
    [{ status: 'rejected', revision: 1 }, 'reason', 'requiredToReject'],
    [{ status: 'approved', revision: 1, reason: 'Fake' }, 'reason', 'notForDecision'],
    [
      { status: 'rejected', revision: 1, reason: 'Fake', curpExceptionReason: 'Fake' },
      'curpExceptionReason',
      'notForDecision',
    ],
    [{ status: 'released', revision: 1 }, 'reason', 'requiredToRelease'],
    [
      { status: 'released', revision: 1, reason: 'Fake', curpExceptionReason: 'Fake' },
      'curpExceptionReason',
      'notForDecision',
    ],
  ])('answers 400 VALIDATION_FAILED for %j', (body, field, constraint) => {
    expect(inputOf(body)).toMatchObject({
      code: 'VALIDATION_FAILED',
      status: 400,
      details: { fields: [{ field, constraints: [constraint] }] },
    });
  });
});
