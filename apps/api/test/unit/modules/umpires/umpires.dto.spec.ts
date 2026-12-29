import { describe, expect, it } from '@jest/globals';
import { plainToInstance } from 'class-transformer';
import { validateSync, type ValidationError } from 'class-validator';
import { CreateUmpireDto, toCreateUmpireInput } from '../../../../src/modules/umpires/dto/create-umpire.dto';
import { ListUmpiresQueryDto } from '../../../../src/modules/umpires/dto/list-umpires-query.dto';
import { toUpdateUmpireInput, UpdateUmpireDto } from '../../../../src/modules/umpires/dto/update-umpire.dto';
import { toUmpireResponse } from '../../../../src/modules/umpires/dto/umpire-response.dto';

/** The failed constraints of `plain` as an instance of `type`, by field. */
function constraintsOf(type: new () => object, plain: object): Record<string, string[]> {
  const errors: ValidationError[] = validateSync(plainToInstance(type, plain), {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  return Object.fromEntries(errors.map((error) => [error.property, Object.keys(error.constraints ?? {})]));
}

describe('CreateUmpireDto', () => {
  it('trims the name and maps it to the service input', () => {
    const dto = plainToInstance(CreateUmpireDto, { name: ' Fake Umpire 1 ' });

    expect(validateSync(dto)).toEqual([]);
    expect(toCreateUmpireInput(dto)).toStrictEqual({ name: 'Fake Umpire 1' });
  });

  it.each([
    [{ name: '  ' }, 'isNotEmpty'],
    [{ name: 'x'.repeat(81) }, 'maxLength'],
    [{ name: null }, 'isString'],
  ])('rejects %j', (plain, constraint) => {
    expect(constraintsOf(CreateUmpireDto, plain).name).toContain(constraint);
  });

  it.each([['phone'], ['position'], ['active']])('rejects the unknown field %s', (field) => {
    expect(constraintsOf(CreateUmpireDto, { name: 'Fake', [field]: 'x' })).toEqual({
      [field]: ['whitelistValidation'],
    });
  });
});

describe('UpdateUmpireDto', () => {
  it('maps a name and active', () => {
    const dto = plainToInstance(UpdateUmpireDto, { name: ' Fake ', active: false });

    expect(validateSync(dto)).toEqual([]);
    expect(toUpdateUmpireInput(dto)).toStrictEqual({ name: 'Fake', active: false });
  });

  it.each([['name'], ['active']])('rejects a null %s', (field) => {
    expect(Object.keys(constraintsOf(UpdateUmpireDto, { [field]: null }))).toEqual([field]);
  });

  it('rejects a body without fields with atLeastOneField on every field', () => {
    expect(() => toUpdateUmpireInput(plainToInstance(UpdateUmpireDto, {}))).toThrow(
      expect.objectContaining({
        code: 'VALIDATION_FAILED',
        details: {
          fields: ['name', 'active'].map((field) => ({ field, constraints: ['atLeastOneField'] })),
        },
      }),
    );
  });
});

describe('ListUmpiresQueryDto', () => {
  it.each([
    ['true', true],
    ['false', false],
  ])('turns active=%s into %p', (raw, expected) => {
    const dto = plainToInstance(ListUmpiresQueryDto, { active: raw });

    expect(validateSync(dto)).toEqual([]);
    expect(dto.active).toBe(expected);
  });

  it('rejects active=yes', () => {
    expect(constraintsOf(ListUmpiresQueryDto, { active: 'yes' })).toEqual({ active: ['isBoolean'] });
  });
});

describe('toUmpireResponse', () => {
  it('returns only the public fields and serializes the dates', () => {
    const at = new Date('2026-01-15T10:00:00.000Z');
    const record = { id: 'fake-id', leagueId: 'fake-league', name: 'Fake', active: true, createdAt: at, updatedAt: at };

    const response = toUmpireResponse({ ...record, revision: 3 } as typeof record);

    expect(response).toStrictEqual({
      id: 'fake-id',
      leagueId: 'fake-league',
      name: 'Fake',
      active: true,
      createdAt: '2026-01-15T10:00:00.000Z',
      updatedAt: '2026-01-15T10:00:00.000Z',
    });
  });
});
