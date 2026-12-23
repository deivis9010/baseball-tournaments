import { describe, expect, it } from 'vitest';

import { ApiError } from '../../../src/core/http/api-error';
import {
  checkPlayerForm,
  EMPTY_PLAYER_FORM,
  type PlayerFormValues,
  playerFormValuesOf,
  playerProblemsOf,
  toCreatePlayerRequest,
  toUpdatePlayerRequest,
} from '../../../src/features/players/player-form';
import { buildPlayer } from '../../builders/player-response';

const VALUES: PlayerFormValues = { firstName: ' Jugador ', lastName: ' Prueba Uno ', bats: '', throws: 'left' };

describe('checkPlayerForm', () => {
  it('accepts trimmed names of up to 80 characters, counted like the API', () => {
    expect(checkPlayerForm({ ...VALUES, firstName: ` ${'😀'.repeat(80)} ` })).toEqual({});
  });

  it('reports empty and too long names', () => {
    expect(checkPlayerForm({ ...EMPTY_PLAYER_FORM, firstName: '  ', lastName: 'x'.repeat(81) })).toEqual({
      firstName: 'required',
      lastName: 'maxLength',
    });
  });
});

describe('request bodies', () => {
  it('creates with trimmed names and without the unknown sides', () => {
    expect(toCreatePlayerRequest(VALUES)).toStrictEqual({
      firstName: 'Jugador',
      lastName: 'Prueba Uno',
      throws: 'left',
    });
  });

  it('updates only what changed, with the revision, an emptied side as an empty text', () => {
    const player = buildPlayer({ bats: 'right', throws: 'left', revision: 7 });

    expect(toUpdatePlayerRequest(player, { ...VALUES, lastName: 'Cambiado' })).toStrictEqual({
      revision: 7,
      lastName: 'Cambiado',
      bats: '',
    });
  });

  it('gives no update when nothing changed', () => {
    const player = buildPlayer({ bats: 'switch' });

    expect(toUpdatePlayerRequest(player, playerFormValuesOf(player))).toBeUndefined();
  });
});

describe('playerProblemsOf', () => {
  function validationError(field: string, constraints: string[]): ApiError {
    return new ApiError({ status: 400, code: 'VALIDATION_FAILED', details: { fields: [{ field, constraints }] } });
  }

  it.each([
    ['firstName', 'isNotEmpty', { firstName: 'required' }],
    ['lastName', 'minLength', { lastName: 'required' }],
    ['lastName', 'maxLength', { lastName: 'maxLength' }],
  ])('maps %s %s to its field', (field, constraint, expected) => {
    expect(playerProblemsOf(validationError(field, [constraint]))).toEqual(expected);
  });

  it('gives nothing for another field, rule or error', () => {
    expect(playerProblemsOf(validationError('bats', ['isIn']))).toBeUndefined();
    expect(playerProblemsOf(validationError('firstName', ['isString']))).toBeUndefined();
    expect(playerProblemsOf(new ApiError({ status: 409, code: 'PLAYER_REVISION_CONFLICT' }))).toBeUndefined();
    expect(playerProblemsOf(new Error('fake'))).toBeUndefined();
  });
});
