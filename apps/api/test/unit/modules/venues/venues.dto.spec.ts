import { describe, expect, it } from '@jest/globals';
import { plainToInstance } from 'class-transformer';
import { validateSync, type ValidationError } from 'class-validator';
import { CreateVenueDto, toCreateVenueInput } from '../../../../src/modules/venues/dto/create-venue.dto';
import { ListVenuesQueryDto } from '../../../../src/modules/venues/dto/list-venues-query.dto';
import { toUpdateVenueInput, UpdateVenueDto } from '../../../../src/modules/venues/dto/update-venue.dto';
import { toVenueResponse } from '../../../../src/modules/venues/dto/venue-response.dto';

/** Flattens nested errors into `path → constraints`, like the global exception factory. */
function flatten(errors: readonly ValidationError[], parent = ''): Record<string, string[]> {
  return Object.fromEntries(
    errors.flatMap((error) => {
      const path = parent === '' ? error.property : `${parent}.${error.property}`;
      const own: [string, string[]][] = error.constraints ? [[path, Object.keys(error.constraints)]] : [];
      return [...own, ...Object.entries(flatten(error.children ?? [], path))];
    }),
  );
}

/** The failed constraints of `plain` as an instance of `type`, by field path. */
function constraintsOf(type: new () => object, plain: object): Record<string, string[]> {
  return flatten(validateSync(plainToInstance(type, plain), { whitelist: true, forbidNonWhitelisted: true }));
}

describe('CreateVenueDto', () => {
  it('accepts a body with only a name, and an empty address as "none"', () => {
    const dto = plainToInstance(CreateVenueDto, { name: ' Fake Ballpark ', address: '  ' });

    expect(validateSync(dto)).toEqual([]);
    expect(toCreateVenueInput(dto)).toEqual({ name: 'Fake Ballpark' });
  });

  it('maps a whole location to a plain object', () => {
    const dto = plainToInstance(CreateVenueDto, {
      name: 'Fake',
      address: ' Fake street ',
      location: { latitude: 0, longitude: 0 },
    });

    expect(validateSync(dto)).toEqual([]);
    expect(toCreateVenueInput(dto)).toStrictEqual({
      name: 'Fake',
      address: 'Fake street',
      location: { latitude: 0, longitude: 0 },
    });
  });

  it.each([
    [{ latitude: 90, longitude: 180 }],
    [{ latitude: -90, longitude: -180 }],
    [{ latitude: 20.967, longitude: -89.623 }],
  ])('accepts the location %j', (location) => {
    expect(constraintsOf(CreateVenueDto, { name: 'Fake', location })).toEqual({});
  });

  it.each([
    [{ latitude: 91, longitude: 0 }, { 'location.latitude': ['max'] }],
    [{ latitude: -91, longitude: 0 }, { 'location.latitude': ['min'] }],
    [{ latitude: 0, longitude: -181 }, { 'location.longitude': ['min'] }],
    [{ latitude: 0, longitude: 181 }, { 'location.longitude': ['max'] }],
    [{ latitude: 0 }, { 'location.longitude': ['isNumber', 'max', 'min'] }],
    [{ latitude: '20', longitude: 0 }, { 'location.latitude': ['isNumber', 'max', 'min'] }],
    [{ latitude: Number.NaN, longitude: 0 }, { 'location.latitude': ['isNumber', 'max', 'min'] }],
    [{ latitude: 0, longitude: 0, altitude: 5 }, { 'location.altitude': ['whitelistValidation'] }],
  ])('rejects the location %j', (location, expected) => {
    const result = constraintsOf(CreateVenueDto, { name: 'Fake', location });

    expect(Object.fromEntries(Object.entries(result).map(([key, value]) => [key, [...value].sort()]))).toEqual(
      expected,
    );
  });

  it.each([[null], ['20,-89'], [[20, -89]]])('rejects the location %p with isObject', (location) => {
    expect(constraintsOf(CreateVenueDto, { name: 'Fake', location }).location).toContain('isObject');
  });

  it('rejects a null address and a name over 80 or an address over 200 characters', () => {
    expect(constraintsOf(CreateVenueDto, { name: 'x'.repeat(81), address: 'x'.repeat(201) })).toEqual({
      name: ['maxLength'],
      address: ['maxLength'],
    });
    expect(constraintsOf(CreateVenueDto, { name: 'Fake', address: null }).address).toContain('isString');
  });
});

describe('UpdateVenueDto', () => {
  it('maps an empty address and a null location to null and keeps active', () => {
    const dto = plainToInstance(UpdateVenueDto, { address: ' ', location: null, active: false });

    expect(validateSync(dto)).toEqual([]);
    expect(toUpdateVenueInput(dto)).toEqual({ address: null, location: null, active: false });
  });

  it('maps a new location and a name', () => {
    const dto = plainToInstance(UpdateVenueDto, { name: 'Fake', location: { latitude: 1, longitude: 2 } });

    expect(validateSync(dto)).toEqual([]);
    expect(toUpdateVenueInput(dto)).toStrictEqual({ name: 'Fake', location: { latitude: 1, longitude: 2 } });
  });

  it('validates a location like the create body', () => {
    expect(constraintsOf(UpdateVenueDto, { location: { latitude: 91, longitude: 0 } })).toEqual({
      'location.latitude': ['max'],
    });
  });

  it.each([['name'], ['address'], ['active']])('rejects a null %s', (field) => {
    expect(Object.keys(constraintsOf(UpdateVenueDto, { [field]: null }))).toEqual([field]);
  });

  it('rejects a body without fields with atLeastOneField on every field', () => {
    expect(() => toUpdateVenueInput(plainToInstance(UpdateVenueDto, {}))).toThrow(
      expect.objectContaining({
        code: 'VALIDATION_FAILED',
        details: {
          fields: ['name', 'address', 'location', 'active'].map((field) => ({
            field,
            constraints: ['atLeastOneField'],
          })),
        },
      }),
    );
  });
});

describe('ListVenuesQueryDto', () => {
  it.each([
    ['true', true],
    ['false', false],
  ])('turns active=%s into %p', (raw, expected) => {
    const dto = plainToInstance(ListVenuesQueryDto, { active: raw });

    expect(validateSync(dto)).toEqual([]);
    expect(dto.active).toBe(expected);
  });

  it('rejects active=yes', () => {
    expect(constraintsOf(ListVenuesQueryDto, { active: 'yes' })).toEqual({ active: ['isBoolean'] });
  });
});

describe('toVenueResponse', () => {
  it('omits the absent address and location and serializes the dates', () => {
    const at = new Date('2026-01-15T10:00:00.000Z');

    const response = toVenueResponse({
      id: 'fake-id',
      leagueId: 'fake-league',
      name: 'Fake',
      active: true,
      createdAt: at,
      updatedAt: at,
    });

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
