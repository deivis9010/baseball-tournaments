import { describe, expect, it } from '@jest/globals';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  DecideRosterEntryDto,
  toDecideRosterEntryInput,
} from '../../../../src/modules/rosters/dto/decide-roster-entry.dto';

async function constraintsOf(body: object): Promise<Record<string, string[]>> {
  const errors = await validate(plainToInstance(DecideRosterEntryDto, body), {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  return Object.fromEntries(errors.map((error) => [error.property, Object.keys(error.constraints ?? {})]));
}

function inputOf(body: object): unknown {
  try {
    return toDecideRosterEntryInput(plainToInstance(DecideRosterEntryDto, body));
  } catch (error: unknown) {
    return error;
  }
}

describe('DecideRosterEntryDto', () => {
  it('accepts an approval and a rejection with a reason', async () => {
    expect(await constraintsOf({ status: 'approved', revision: 1 })).toEqual({});
    expect(await constraintsOf({ status: 'rejected', revision: 3, reason: ' Fake reason ' })).toEqual({});
  });

  it('rejects another status, a revision below 1 and a reason of only spaces or too long', async () => {
    expect(await constraintsOf({ status: 'released', revision: 1 })).toEqual({ status: ['isIn'] });
    expect(await constraintsOf({ status: 'approved', revision: 0 })).toEqual({ revision: ['min'] });
    expect(await constraintsOf({ status: 'rejected', revision: 1, reason: '   ' })).toHaveProperty('reason');
    expect(await constraintsOf({ status: 'rejected', revision: 1, reason: 'x'.repeat(301) })).toHaveProperty('reason');
    expect(await constraintsOf({ status: 'approved', revision: 1, curpExceptionReason: null })).toHaveProperty(
      'curpExceptionReason',
    );
  });
});

describe('toDecideRosterEntryInput', () => {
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

  it.each([
    [{ status: 'rejected', revision: 1 }, 'reason', 'requiredToReject'],
    [{ status: 'approved', revision: 1, reason: 'Fake' }, 'reason', 'notForDecision'],
    [
      { status: 'rejected', revision: 1, reason: 'Fake', curpExceptionReason: 'Fake' },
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
