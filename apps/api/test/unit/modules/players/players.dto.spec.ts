import { describe, expect, it } from '@jest/globals';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { CreatePlayerDto, toCreatePlayerInput } from '../../../../src/modules/players/dto/create-player.dto';
import { ListPlayersQueryDto } from '../../../../src/modules/players/dto/list-players-query.dto';
import { toPlayerResponse } from '../../../../src/modules/players/dto/player-response.dto';
import { toUpdatePlayerInput, UpdatePlayerDto } from '../../../../src/modules/players/dto/update-player.dto';

/** The failed constraints of `plain` as an instance of `type`, by field. */
function constraintsOf(type: new () => object, plain: object): Record<string, string[]> {
  const errors = validateSync(plainToInstance(type, plain), { whitelist: true, forbidNonWhitelisted: true });
  return Object.fromEntries(errors.map((error) => [error.property, Object.keys(error.constraints ?? {}).sort()]));
}

const VALID = { firstName: 'Jugador', lastName: 'Prueba' };

describe('CreatePlayerDto', () => {
  it('trims the names and keeps the sides', () => {
    const dto = plainToInstance(CreatePlayerDto, {
      firstName: ' Jugador ',
      lastName: ' Prueba Uno ',
      bats: 'switch',
      throws: 'left',
    });

    expect(validateSync(dto)).toEqual([]);
    expect(toCreatePlayerInput(dto)).toStrictEqual({
      firstName: 'Jugador',
      lastName: 'Prueba Uno',
      bats: 'switch',
      throws: 'left',
    });
  });

  it('leaves omitted and empty sides absent', () => {
    const dto = plainToInstance(CreatePlayerDto, { ...VALID, bats: ' ' });

    expect(validateSync(dto)).toEqual([]);
    expect(toCreatePlayerInput(dto)).toStrictEqual(VALID);
  });

  it('counts the 80 characters of a name as code points', () => {
    expect(constraintsOf(CreatePlayerDto, { ...VALID, firstName: '⚾'.repeat(80), lastName: '😀'.repeat(80) })).toEqual(
      {},
    );
    expect(constraintsOf(CreatePlayerDto, { ...VALID, lastName: '😀'.repeat(81) })).toEqual({
      lastName: ['maxLength'],
    });
  });

  it.each([
    [{ ...VALID, firstName: '  ' }, { firstName: ['isNotEmpty'] }],
    [{ ...VALID, lastName: 'x'.repeat(81) }, { lastName: ['maxLength'] }],
    [{ ...VALID, bats: 'both' }, { bats: ['isIn'] }],
    [{ ...VALID, bats: null }, { bats: ['isIn'] }],
    [{ ...VALID, throws: ['left'] }, { throws: ['isIn'] }],
    [{ ...VALID, normalizedName: 'x' }, { normalizedName: ['whitelistValidation'] }],
    [{ ...VALID, revision: 5 }, { revision: ['whitelistValidation'] }],
    [{ ...VALID, curp: 'x' }, { curp: ['whitelistValidation'] }],
  ])('rejects %j', (plain, expected) => {
    expect(constraintsOf(CreatePlayerDto, plain)).toEqual(expected);
  });

  it('requires both names', () => {
    expect(Object.keys(constraintsOf(CreatePlayerDto, {})).sort()).toEqual(['firstName', 'lastName']);
  });
});

describe('UpdatePlayerDto', () => {
  it('maps the revision and the given fields, an empty side as null', () => {
    const dto = plainToInstance(UpdatePlayerDto, { revision: 3, lastName: ' Nueva ', bats: '', throws: 'left' });

    expect(validateSync(dto)).toEqual([]);
    expect(toUpdatePlayerInput(dto)).toStrictEqual({
      revision: 3,
      changes: { lastName: 'Nueva', bats: null, throws: 'left' },
    });
  });

  it.each([undefined, null, 0, 1.5, '1'])('rejects the revision %p', (revision) => {
    expect(Object.keys(constraintsOf(UpdatePlayerDto, { lastName: 'Nueva', revision }))).toEqual(['revision']);
  });

  it.each(['firstName', 'lastName', 'bats', 'throws'])('rejects a null %s', (field) => {
    expect(Object.keys(constraintsOf(UpdatePlayerDto, { revision: 1, [field]: null }))).toEqual([field]);
  });

  it('rejects a body with only the revision with atLeastOneField on every field', () => {
    expect(() => toUpdatePlayerInput(plainToInstance(UpdatePlayerDto, { revision: 1 }))).toThrow(
      expect.objectContaining({
        code: 'VALIDATION_FAILED',
        details: {
          fields: ['firstName', 'lastName', 'bats', 'throws'].map((field) => ({
            field,
            constraints: ['atLeastOneField'],
          })),
        },
      }),
    );
  });
});

describe('ListPlayersQueryDto', () => {
  it('trims the search text', () => {
    const dto = plainToInstance(ListPlayersQueryDto, { q: ' prueba ' });

    expect(validateSync(dto)).toEqual([]);
    expect(dto.q).toBe('prueba');
  });

  it.each([
    [{ q: 'x'.repeat(162) }, ['maxLength']],
    [{ q: ['a', 'b'] }, ['isString', 'maxLength']],
    [{ q: { $ne: 'x' } }, ['isString', 'maxLength']],
  ])('rejects %j', (plain, constraints) => {
    expect(constraintsOf(ListPlayersQueryDto, plain)).toEqual({ q: constraints });
  });
});

describe('toPlayerResponse', () => {
  it('omits the absent sides and serializes the dates', () => {
    const at = new Date('2026-01-15T10:00:00.000Z');

    const response = toPlayerResponse({
      id: 'fake-id',
      leagueId: 'fake-league',
      ...VALID,
      revision: 2,
      createdAt: at,
      updatedAt: at,
    });

    expect(response).toStrictEqual({
      id: 'fake-id',
      leagueId: 'fake-league',
      ...VALID,
      revision: 2,
      createdAt: '2026-01-15T10:00:00.000Z',
      updatedAt: '2026-01-15T10:00:00.000Z',
    });
  });
});
