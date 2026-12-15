import { describe, expect, it } from '@jest/globals';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { CreateSeasonDto, toCreateSeasonInput } from '../../../../src/modules/seasons/dto/create-season.dto';
import { ListSeasonsQueryDto } from '../../../../src/modules/seasons/dto/list-seasons-query.dto';
import { toSeasonResponse } from '../../../../src/modules/seasons/dto/season-response.dto';
import { toUpdateSeasonInput, UpdateSeasonDto } from '../../../../src/modules/seasons/dto/update-season.dto';
import { UpdateSeasonStatusDto } from '../../../../src/modules/seasons/dto/update-season-status.dto';

/** The failed constraints of `plain` as an instance of `type`, by field. */
function constraintsOf(type: new () => object, plain: object): Record<string, string[]> {
  const errors = validateSync(plainToInstance(type, plain));
  return Object.fromEntries(errors.map((error) => [error.property, Object.keys(error.constraints ?? {})]));
}

describe('CreateSeasonDto', () => {
  it('accepts a body with only a year, and an empty name as "none"', () => {
    const dto = plainToInstance(CreateSeasonDto, { name: '   ', year: 2026 });

    expect(validateSync(dto)).toEqual([]);
    expect(toCreateSeasonInput(dto)).toEqual({ year: 2026 });
  });

  it('trims the name', () => {
    const dto = plainToInstance(CreateSeasonDto, { name: ' Fake Cup ', year: 2026 });

    expect(toCreateSeasonInput(dto)).toEqual({ name: 'Fake Cup', year: 2026 });
  });

  it.each([2000, 2100])('accepts the year %p at the limits', (year) => {
    expect(constraintsOf(CreateSeasonDto, { year })).toEqual({});
  });

  it.each([
    [1999, 'min'],
    [2101, 'max'],
    [2026.5, 'isInt'],
    ['2026', 'isInt'],
    [null, 'isInt'],
  ])('rejects the year %p with %s', (year, constraint) => {
    expect(constraintsOf(CreateSeasonDto, { year }).year).toContain(constraint);
  });

  it('rejects a missing year, a null name and a name over 60 characters', () => {
    expect(constraintsOf(CreateSeasonDto, {}).year).toContain('isInt');
    expect(constraintsOf(CreateSeasonDto, { name: null, year: 2026 }).name).toContain('isString');
    expect(constraintsOf(CreateSeasonDto, { name: 'x'.repeat(61), year: 2026 })).toEqual({ name: ['maxLength'] });
  });
});

describe('UpdateSeasonDto', () => {
  it('maps a name and an empty name to null', () => {
    expect(toUpdateSeasonInput(plainToInstance(UpdateSeasonDto, { name: ' Fake ' }))).toEqual({ name: 'Fake' });
    expect(toUpdateSeasonInput(plainToInstance(UpdateSeasonDto, { name: '  ' }))).toEqual({ name: null });
  });

  it('rejects a null name', () => {
    expect(constraintsOf(UpdateSeasonDto, { name: null }).name).toContain('isString');
  });

  it('rejects a body without fields with atLeastOneField on name', () => {
    expect(() => toUpdateSeasonInput(plainToInstance(UpdateSeasonDto, {}))).toThrow(
      expect.objectContaining({
        code: 'VALIDATION_FAILED',
        details: { fields: [{ field: 'name', constraints: ['atLeastOneField'] }] },
      }),
    );
  });
});

describe('UpdateSeasonStatusDto', () => {
  it.each(['planned', 'active', 'finished'])('accepts %p', (status) => {
    expect(constraintsOf(UpdateSeasonStatusDto, { status })).toEqual({});
  });

  it.each(['closed', 'ACTIVE', null, undefined])('rejects %p with isIn', (status) => {
    expect(constraintsOf(UpdateSeasonStatusDto, { status })).toEqual({ status: ['isIn'] });
  });
});

describe('ListSeasonsQueryDto', () => {
  it('accepts a known status and no status', () => {
    expect(constraintsOf(ListSeasonsQueryDto, { status: 'active' })).toEqual({});
    expect(constraintsOf(ListSeasonsQueryDto, {})).toEqual({});
  });

  it.each([['closed'], [['active', 'planned']]])('rejects status=%p', (status) => {
    expect(constraintsOf(ListSeasonsQueryDto, { status })).toEqual({ status: ['isIn'] });
  });
});

describe('toSeasonResponse', () => {
  it('leaves the name out when the season has none and writes dates as ISO strings', () => {
    const at = new Date('2026-01-15T10:00:00.000Z');

    const response = toSeasonResponse({
      id: 'fake-id',
      leagueId: 'fake-league',
      year: 2026,
      status: 'planned',
      createdAt: at,
      updatedAt: at,
    });

    expect(response).toStrictEqual({
      id: 'fake-id',
      leagueId: 'fake-league',
      year: 2026,
      status: 'planned',
      createdAt: '2026-01-15T10:00:00.000Z',
      updatedAt: '2026-01-15T10:00:00.000Z',
    });
  });
});
