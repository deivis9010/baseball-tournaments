import { describe, expect, it } from '@jest/globals';
import { normalizeName, playerNormalizedName, searchWordsOf } from '../../../../src/modules/players/player-name';

describe('normalizeName', () => {
  it.each([
    ['  Jugador   PRUEBA ', 'jugador prueba'],
    ['Jugadór Prüeba Ñandú', 'jugador prueba nandu'],
    ['Jugado\u0301r', 'jugador'],
    ['Jugador\u00a0\tPrueba', 'jugador prueba'],
    ['Jugador\u0000Prueba', 'jugador prueba'],
    ['\u0301', ''],
  ])('turns %j into %j', (text, expected) => {
    expect(normalizeName(text)).toBe(expected);
  });
});

describe('playerNormalizedName', () => {
  it('joins the first and the last name', () => {
    expect(playerNormalizedName({ firstName: 'Jugadór', lastName: 'Prueba Uno' })).toBe('jugador prueba uno');
  });
});

describe('searchWordsOf', () => {
  it('gives the distinct normalized words', () => {
    expect(searchWordsOf(' Uno  PRUEBA uno ')).toEqual(['uno', 'prueba']);
  });

  it.each(['', '   ', '\u0000'])('gives no word for %j', (text) => {
    expect(searchWordsOf(text)).toEqual([]);
  });
});
