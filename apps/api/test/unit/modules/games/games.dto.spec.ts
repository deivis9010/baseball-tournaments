import { describe, expect, it } from '@jest/globals';
import { plainToInstance } from 'class-transformer';
import { validateSync, type ValidationError } from 'class-validator';
import {
  CreateGameDto,
  toCreateGameInput,
  UMPIRE_IDS_REQUEST_CAP,
} from '../../../../src/modules/games/dto/create-game.dto';
import { toUpdateGameInput, UpdateGameDto } from '../../../../src/modules/games/dto/update-game.dto';

const BODY = {
  homeEntryId: '665f1c2e8a1b2c3d4e5f6a7f',
  awayEntryId: '665f1c2e8a1b2c3d4e5f6a80',
  startDate: '2027-03-07',
  startTime: '10:00',
  venueId: '665f1c2e8a1b2c3d4e5f6a81',
};

/** `count` distinct fake ObjectIds. */
function umpireIds(count: number): string[] {
  return Array.from({ length: count }, (_, index) => `665f1c2e8a1b2c3d4e5f${index.toString(16).padStart(4, '0')}`);
}

/** The failed constraints of `plain` as an instance of `type`, by field. */
function constraintsOf(type: new () => object, plain: object): Record<string, string[]> {
  const errors: ValidationError[] = validateSync(plainToInstance(type, plain), {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  return Object.fromEntries(errors.map((error) => [error.property, Object.keys(error.constraints ?? {})]));
}

describe('CreateGameDto umpireIds', () => {
  it('maps the umpire ids in lowercase, in the order sent', () => {
    const dto = plainToInstance(CreateGameDto, {
      ...BODY,
      umpireIds: ['665F1C2E8A1B2C3D4E5F6A82', '665f1c2e8a1b2c3d4e5f6a83'],
    });

    expect(validateSync(dto)).toEqual([]);
    expect(toCreateGameInput(dto).umpireIds).toEqual(['665f1c2e8a1b2c3d4e5f6a82', '665f1c2e8a1b2c3d4e5f6a83']);
  });

  it('leaves the count and repeats to the service: five items or a repeat pass the DTO', () => {
    expect(constraintsOf(CreateGameDto, { ...BODY, umpireIds: umpireIds(5) })).toEqual({});
    expect(constraintsOf(CreateGameDto, { ...BODY, umpireIds: [...umpireIds(1), ...umpireIds(1)] })).toEqual({});
  });

  it('accepts up to the abuse cap and rejects one more with arrayMaxSize', () => {
    expect(constraintsOf(CreateGameDto, { ...BODY, umpireIds: umpireIds(UMPIRE_IDS_REQUEST_CAP) })).toEqual({});
    expect(
      constraintsOf(CreateGameDto, { ...BODY, umpireIds: umpireIds(UMPIRE_IDS_REQUEST_CAP + 1) }).umpireIds,
    ).toContain('arrayMaxSize');
  });

  it.each([
    [['fake-umpire'], 'isMongoId'],
    [null, 'isArray'],
    ['665f1c2e8a1b2c3d4e5f6a82', 'isArray'],
  ])('rejects %j', (value, constraint) => {
    expect(constraintsOf(CreateGameDto, { ...BODY, umpireIds: value }).umpireIds).toContain(constraint);
  });
});

describe('UpdateGameDto umpireIds', () => {
  it('accepts only the umpires as the field of an edit, with no reason', () => {
    const dto = plainToInstance(UpdateGameDto, { revision: 2, umpireIds: [] });

    expect(validateSync(dto)).toEqual([]);
    expect(toUpdateGameInput(dto)).toStrictEqual({ revision: 2, umpireIds: [] });
  });

  it('applies the same abuse cap', () => {
    expect(
      constraintsOf(UpdateGameDto, { revision: 2, umpireIds: umpireIds(UMPIRE_IDS_REQUEST_CAP + 1) }).umpireIds,
    ).toContain('arrayMaxSize');
  });
});

describe('scorerId', () => {
  it('maps an id in lowercase, keeps null (no scorer, or remove it) and leaves an absent one out', () => {
    const withId = plainToInstance(CreateGameDto, { ...BODY, scorerId: '665F1C2E8A1B2C3D4E5F6A91' });
    const withNull = plainToInstance(UpdateGameDto, { revision: 2, scorerId: null });

    expect(validateSync(withId)).toEqual([]);
    expect(toCreateGameInput(withId).scorerId).toBe('665f1c2e8a1b2c3d4e5f6a91');
    expect(toCreateGameInput(plainToInstance(CreateGameDto, BODY))).not.toHaveProperty('scorerId');
    expect(validateSync(withNull)).toEqual([]);
    expect(toUpdateGameInput(withNull)).toStrictEqual({ revision: 2, scorerId: null });
  });

  it.each([['fake-scorer'], [42]])('rejects %j with isMongoId', (value) => {
    expect(constraintsOf(CreateGameDto, { ...BODY, scorerId: value }).scorerId).toContain('isMongoId');
  });
});
