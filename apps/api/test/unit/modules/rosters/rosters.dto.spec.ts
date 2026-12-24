import { describe, expect, it } from '@jest/globals';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  ProposeRosterEntryDto,
  toProposeRosterEntryInput,
} from '../../../../src/modules/rosters/dto/propose-roster-entry.dto';

const PLAYER_ID = '665f1c2e8a1b2c3d4e5f6a7b';

async function constraintsOf(body: object): Promise<Record<string, string[]>> {
  const errors = await validate(plainToInstance(ProposeRosterEntryDto, body), {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  const flat: Record<string, string[]> = {};
  const walk = (list: typeof errors, prefix: string): void => {
    for (const error of list) {
      const path = `${prefix}${error.property}`;
      if (error.constraints !== undefined) flat[path] = Object.keys(error.constraints);
      walk(error.children ?? [], `${path}.`);
    }
  };
  walk(errors, '');
  return flat;
}

function dtoOf(body: object): ProposeRosterEntryDto {
  return plainToInstance(ProposeRosterEntryDto, body);
}

describe('ProposeRosterEntryDto', () => {
  it('accepts an existing player with a number and distinct positions', async () => {
    expect(await constraintsOf({ playerId: PLAYER_ID, number: 7, positions: ['pitcher', 'shortstop'] })).toEqual({});
  });

  it('rejects unknown, repeated or too many positions', async () => {
    expect(await constraintsOf({ playerId: PLAYER_ID, number: 7, positions: ['goalkeeper'] })).toHaveProperty(
      'positions',
    );
    expect(await constraintsOf({ playerId: PLAYER_ID, number: 7, positions: ['pitcher', 'pitcher'] })).toEqual({
      positions: ['arrayUnique'],
    });
  });

  it('leaves the range of the number to the service but rejects a text', async () => {
    expect(await constraintsOf({ playerId: PLAYER_ID, number: 120, positions: [] })).toEqual({});
    expect(await constraintsOf({ playerId: PLAYER_ID, number: '7', positions: [] })).toEqual({ number: ['isNumber'] });
  });

  it('validates the names of a new player and rejects a null CURP', async () => {
    const constraints = await constraintsOf({
      newPlayer: { firstName: '  ', lastName: 'Prueba', curp: null },
      number: 7,
      positions: [],
    });

    expect(constraints).toMatchObject({
      'newPlayer.firstName': ['isNotEmpty'],
      'newPlayer.curp': expect.arrayContaining(['isString']),
    });
  });
});

describe('toProposeRosterEntryInput', () => {
  it('maps an existing player', () => {
    expect(toProposeRosterEntryInput(dtoOf({ playerId: PLAYER_ID, number: 7, positions: ['catcher'] }))).toEqual({
      player: { kind: 'existing', playerId: PLAYER_ID },
      number: 7,
      positions: ['catcher'],
    });
  });

  it('maps a new player with a CURP and its notice, and treats an empty CURP as none', () => {
    const withCurp = toProposeRosterEntryInput(
      dtoOf({
        newPlayer: {
          firstName: 'Jugador',
          lastName: 'Prueba',
          curp: ' fake ',
          noticeVersion: 'v1',
          noticeAccepted: true,
        },
        number: 7,
        positions: [],
      }),
    );
    const without = toProposeRosterEntryInput(
      dtoOf({ newPlayer: { firstName: 'Jugador', lastName: 'Prueba', curp: '  ' }, number: 7, positions: [] }),
    );

    expect(withCurp.player).toEqual({
      kind: 'new',
      player: {
        firstName: 'Jugador',
        lastName: 'Prueba',
        curp: { value: 'fake', noticeVersion: 'v1', noticeAccepted: true },
      },
    });
    expect(without.player).toEqual({ kind: 'new', player: { firstName: 'Jugador', lastName: 'Prueba' } });
  });

  it('sends a CURP without the notice as not accepted', () => {
    const input = toProposeRosterEntryInput(
      dtoOf({ newPlayer: { firstName: 'Jugador', lastName: 'Prueba', curp: 'fake' }, number: 7, positions: [] }),
    );

    expect(input.player).toMatchObject({ player: { curp: { noticeVersion: '', noticeAccepted: false } } });
  });

  it.each([
    ['both', { playerId: PLAYER_ID, newPlayer: { firstName: 'Jugador', lastName: 'Prueba' } }],
    ['neither', {}],
  ])('rejects %s of playerId and newPlayer with exactlyOneOf on both', (_case, body) => {
    expect(() => toProposeRosterEntryInput(dtoOf({ ...body, number: 7, positions: [] }))).toThrow(
      expect.objectContaining({
        code: 'VALIDATION_FAILED',
        status: 400,
        details: {
          fields: [
            { field: 'playerId', constraints: ['exactlyOneOf'] },
            { field: 'newPlayer', constraints: ['exactlyOneOf'] },
          ],
        },
      }),
    );
  });
});
