import { describe, expect, it } from 'vitest';

import {
  checkProposeForm,
  EMPTY_PROPOSE_FORM,
  firstProposeProblem,
  parseRosterNumber,
  type ProposeFormValues,
  toProposeRequest,
} from '../../../src/features/rosters/propose-form';
import { buildSyntheticCurp } from '../../builders/curp';

const TODAY = '2027-03-01';
const CURP = buildSyntheticCurp();

function values(overrides: Partial<ProposeFormValues>): ProposeFormValues {
  return { ...EMPTY_PROPOSE_FORM, ...overrides };
}

describe('parseRosterNumber', () => {
  it.each([
    ['0', 0],
    [' 7 ', 7],
    ['99', 99],
  ])('reads %j as %d', (typed, expected) => {
    expect(parseRosterNumber(typed)).toBe(expected);
  });

  it.each(['', '100', '-1', '1.5', '7a', '٣'])('rejects %j', (typed) => {
    expect(parseRosterNumber(typed)).toBeUndefined();
  });
});

describe('checkProposeForm', () => {
  it('asks to choose a player and a number', () => {
    const problems = checkProposeForm(values({}), TODAY);

    expect(problems).toEqual({ player: 'rosters.form.problems.player', number: 'rosters.form.problems.number' });
    expect(firstProposeProblem(problems)).toBe('player');
  });

  it('accepts a chosen player with a number', () => {
    expect(checkProposeForm(values({ playerId: 'p1', number: '7' }), TODAY)).toEqual({});
  });

  it('checks the names of a new player and needs no notice without a CURP', () => {
    const problems = checkProposeForm(values({ mode: 'new', lastName: 'Prueba', number: '7' }), TODAY);

    expect(problems).toEqual({ names: { firstName: 'required' } });
    expect(firstProposeProblem(problems)).toBe('firstName');
  });

  it('checks a typed CURP and its notice', () => {
    const problems = checkProposeForm(
      values({ mode: 'new', firstName: 'Jugador', lastName: 'Prueba', curp: 'nope', number: '7' }),
      TODAY,
    );
    const notice = checkProposeForm(
      values({ mode: 'new', firstName: 'Jugador', lastName: 'Prueba', curp: CURP, number: '7' }),
      TODAY,
    );

    expect(problems).toMatchObject({ curp: 'baseballErrors.PLAYER_CURP_INVALID' });
    expect(notice).toEqual({ notice: 'players.identity.form.problems.notice' });
    expect(firstProposeProblem(notice)).toBe('notice');
  });
});

describe('toProposeRequest', () => {
  it('sends a chosen player', () => {
    expect(toProposeRequest(values({ playerId: 'p1', number: '07', positions: ['catcher'] }))).toEqual({
      playerId: 'p1',
      number: 7,
      positions: ['catcher'],
    });
  });

  it('sends a new player with the normalized CURP and the notice', () => {
    const body = toProposeRequest(
      values({
        mode: 'new',
        firstName: ' Jugador ',
        lastName: 'Prueba ',
        curp: ` ${CURP.toLowerCase()} `,
        noticeAccepted: true,
        number: '12',
      }),
    );

    expect(body).toEqual({
      newPlayer: { firstName: 'Jugador', lastName: 'Prueba', curp: CURP, noticeVersion: 'v1', noticeAccepted: true },
      number: 12,
      positions: [],
    });
  });

  it('leaves the CURP out when none was typed', () => {
    expect(toProposeRequest(values({ mode: 'new', firstName: 'J', lastName: 'P', number: '1' }))).toEqual({
      newPlayer: { firstName: 'J', lastName: 'P' },
      number: 1,
      positions: [],
    });
  });
});
