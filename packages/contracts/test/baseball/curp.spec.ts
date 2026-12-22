import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  computeCurpCheckDigit,
  CURP_LENGTH,
  CURP_NOTICE_VERSION,
  CURP_PATTERN,
  CURP_STATE_CODES,
  curpBirthDate,
  isValidCurp,
  maskCurp,
  normalizeCurp,
} from '../../src/baseball/index.js';
import type { CurpNoticeVersion, CurpStateCode } from '../../src/baseball/index.js';
import { buildSyntheticCurp } from '../builders/curp.builder.js';

/** Replaces the character at `index` (0-based) of `value`. */
function withCharAt(value: string, index: number, char: string): string {
  return value.slice(0, index) + char + value.slice(index + 1);
}

describe('computeCurpCheckDigit', () => {
  it('matches a hand-computed example', () => {
    // XXXX000101HYNXXX0 with X=34, H=17, Y=35, N=23 and weights 18..2:
    // 34*(18+17+16+15) = 2244; 1*11 + 1*9 = 20; H 17*8 = 136; Y 35*7 = 245; N 23*6 = 138;
    // 34*(5+4+3) = 408; 0*2 = 0. Sum 3191, 3191 mod 10 = 1, (10 - 1) mod 10 = 9.
    expect(computeCurpCheckDigit('XXXX000101HYNXXX0')).toBe('9');
  });

  it('gives 0 when the sum is a multiple of 10', () => {
    // All zeros: the sum is 0 and (10 - 0) mod 10 = 0.
    expect(computeCurpCheckDigit('0'.repeat(17))).toBe('0');
  });

  it('values Ñ between N and O', () => {
    // Only the first character differs: N=23, Ñ=24, O=25, weight 18; each step adds 18 (8 mod 10).
    const n = Number(computeCurpCheckDigit('N' + '0'.repeat(16)));
    const enye = Number(computeCurpCheckDigit('Ñ' + '0'.repeat(16)));
    expect((n - enye + 10) % 10).toBe(8);
  });

  it.each(['X'.repeat(16), 'X'.repeat(18), 'XXXX000101HYNXXX-'])('throws on "%s"', (input) => {
    expect(() => computeCurpCheckDigit(input)).toThrow(RangeError);
  });
});

describe('isValidCurp', () => {
  it('accepts the hand-computed example', () => {
    expect(isValidCurp('XXXX000101HYNXXX09')).toBe(true);
    expect(buildSyntheticCurp()).toBe('XXXX000101HYNXXX09');
  });

  it.each([
    ['born in the 1900s', { birthDate: '851231', differentiator: '0' }],
    ['born in the 2000s', { birthDate: '100615', differentiator: 'A' }],
    ['February 29 of a leap year in the 1900s', { birthDate: '960229', differentiator: '1' }],
    ['February 29 of 2000 (leap)', { birthDate: '000229', differentiator: 'B' }],
    ['sex M', { sex: 'M' }],
    ['sex X', { sex: 'X' }],
    ['born abroad (NE)', { state: 'NE' }],
    ['Mexico City (DF)', { state: 'DF' }],
  ])('accepts a synthetic CURP %s', (_label, parts) => {
    expect(isValidCurp(buildSyntheticCurp(parts))).toBe(true);
  });

  it('accepts every official state code', () => {
    for (const state of CURP_STATE_CODES) {
      expect(isValidCurp(buildSyntheticCurp({ state }))).toBe(true);
    }
  });

  it('accepts Ñ in the initials and internal consonants', () => {
    const first17 = 'ÑXÑÑ000101HYNÑÑÑ0';
    expect(isValidCurp(first17 + computeCurpCheckDigit(first17))).toBe(true);
  });

  it('rejects a wrong check digit', () => {
    const curp = buildSyntheticCurp();
    const wrong = String((Number(curp.charAt(17)) + 1) % 10);
    expect(isValidCurp(withCharAt(curp, 17, wrong))).toBe(false);
  });

  it.each([
    ['February 30', { birthDate: '000230' }],
    ['February 29 in a non-leap year (1900s)', { birthDate: '970229', differentiator: '0' }],
    ['February 29 of 1900 (not leap)', { birthDate: '000229', differentiator: '0' }],
    ['February 29 in a non-leap year (2000s)', { birthDate: '010229', differentiator: 'A' }],
    ['month 00', { birthDate: '000001' }],
    ['month 13', { birthDate: '001301' }],
    ['day 00', { birthDate: '000100' }],
    ['day 32', { birthDate: '000132' }],
    ['April 31', { birthDate: '000431' }],
    ['an unknown state code', { state: 'XX' }],
    ['Mexico City as CX', { state: 'CX' }],
    ['sex F', { sex: 'F' }],
  ])('rejects %s even with a correct check digit', (_label, parts) => {
    expect(isValidCurp(buildSyntheticCurp(parts))).toBe(false);
  });

  it.each([
    ['a vowel among the internal consonants', 'XXXX000101HYNAXX0'],
    ['a consonant as the internal vowel', 'XBXX000101HYNXXX0'],
    ['a symbol as differentiator', 'XXXX000101HYNXXX-'],
  ])('rejects %s', (_label, first17) => {
    expect(CURP_PATTERN.test(first17 + '0')).toBe(false);
    expect(isValidCurp(first17 + '0')).toBe(false);
  });

  it.each([
    ['too short', buildSyntheticCurp().slice(0, 17)],
    ['too long', buildSyntheticCurp() + '0'],
    ['empty', ''],
    ['lowercase (not normalized)', buildSyntheticCurp().toLowerCase()],
    ['surrounding spaces (not normalized)', ` ${buildSyntheticCurp()} `],
    ['a letter as check digit', withCharAt(buildSyntheticCurp(), 17, 'A')],
    ['a character outside the alphabet', withCharAt(buildSyntheticCurp(), 0, 'Ç')],
    ['an inner space', withCharAt(buildSyntheticCurp(), 10, ' ')],
  ])('rejects a value %s', (_label, value) => {
    expect(isValidCurp(value)).toBe(false);
  });

  it('accepts a second hand-computed example (2000s, sex M, DF)', () => {
    // XXXX000229MDFXXXB: 2244 + (2*11 + 2*10 + 9*9) + M 22*8 + D 13*7 + F 15*6 + 408 + B 11*2 = 3154 → 6.
    expect(buildSyntheticCurp({ birthDate: '000229', sex: 'M', state: 'DF', differentiator: 'B' })).toBe(
      'XXXX000229MDFXXXB6',
    );
    expect(isValidCurp('XXXX000229MDFXXXB6')).toBe(true);
  });

  it.each([
    ['a full-width X', withCharAt(buildSyntheticCurp(), 0, '\uFF38')],
    ['a Cyrillic Х lookalike', withCharAt(buildSyntheticCurp(), 0, '\u0425')],
    ['a dotted capital İ', withCharAt(buildSyntheticCurp(), 1, '\u0130')],
    ['a dotless ı', withCharAt(buildSyntheticCurp(), 1, '\u0131')],
    ['a full-width digit', withCharAt(buildSyntheticCurp(), 4, '\uFF10')],
    ['an Arabic-Indic digit', withCharAt(buildSyntheticCurp(), 4, '\u0660')],
    ['a decomposed Ñ (N + combining tilde)', 'N\u0303' + buildSyntheticCurp().slice(1)],
    ['a decomposed Ñ replacing two characters', 'N\u0303' + buildSyntheticCurp().slice(2)],
    ['a zero-width space', buildSyntheticCurp().slice(0, 17) + '\u200B'],
    ['a trailing newline', buildSyntheticCurp().slice(0, 17) + '9\n'],
  ])('rejects a value with %s', (_label, value) => {
    expect(isValidCurp(value)).toBe(false);
  });

  it('rejects a valid CURP embedded in a longer text (anchored pattern)', () => {
    const curp = buildSyntheticCurp();
    expect(CURP_PATTERN.test(`A${curp}`)).toBe(false);
    expect(CURP_PATTERN.test(`${curp}A`)).toBe(false);
    expect(CURP_PATTERN.test(`A${curp.slice(1)}`)).toBe(true);
  });

  it('answers quickly on a long hostile input', () => {
    const hostile = 'X'.repeat(100_000) + '!';
    const started = performance.now();
    expect(CURP_PATTERN.test(hostile)).toBe(false);
    expect(isValidCurp(hostile)).toBe(false);
    expect(performance.now() - started).toBeLessThan(500);
  });

  it('accepts a typed CURP once normalized', () => {
    const typed = `  ${buildSyntheticCurp().toLowerCase()}\n`;
    expect(isValidCurp(normalizeCurp(typed))).toBe(true);
  });
});

describe('curpBirthDate', () => {
  it.each([
    ['a digit as the 1900s', { birthDate: '991231', differentiator: '9' }, '1999-12-31'],
    ['a letter as the 2000s', { birthDate: '000101', differentiator: 'A' }, '2000-01-01'],
    ['the same year with a digit', { birthDate: '080615', differentiator: '0' }, '1908-06-15'],
    ['the same year with a letter', { birthDate: '080615', differentiator: 'Z' }, '2008-06-15'],
  ])('reads %s', (_label, parts, expected) => {
    expect(curpBirthDate(buildSyntheticCurp(parts))).toBe(expected);
  });
});

describe('normalizeCurp', () => {
  it('trims and uppercases, including ñ', () => {
    expect(normalizeCurp('  ñxxx000101hynxxx0a \t')).toBe('ÑXXX000101HYNXXX0A');
  });

  it('changes nothing else', () => {
    expect(normalizeCurp('xx xx-00')).toBe('XX XX-00');
    expect(normalizeCurp('XXXX000101HYNXXX09')).toBe('XXXX000101HYNXXX09');
  });

  it.each([
    ['Ñ', 'N\u0303'],
    ['ñ', 'n\u0303'],
  ])('composes a decomposed %s so the CURP becomes valid', (_label, decomposed) => {
    const first17 = '\u00D1XXX000101HYNXXX0';
    const composed = first17 + computeCurpCheckDigit(first17);
    const typed = decomposed + composed.slice(1);

    const normalized = normalizeCurp(typed);

    expect(isValidCurp(typed)).toBe(false);
    expect(normalized).toBe(composed);
    expect(normalized).toHaveLength(CURP_LENGTH);
    expect(isValidCurp(normalized)).toBe(true);
  });

  it('does not turn full-width or Cyrillic lookalikes into an accepted value', () => {
    const fullWidth = '\uFF58' + buildSyntheticCurp().slice(1).toLowerCase();
    const cyrillic = '\u0445' + buildSyntheticCurp().slice(1).toLowerCase();
    expect(isValidCurp(normalizeCurp(fullWidth))).toBe(false);
    expect(isValidCurp(normalizeCurp(cyrillic))).toBe(false);
  });

  it('keeps a dotted i as I and does not depend on a Turkish locale', () => {
    expect(normalizeCurp('xixx')).toBe('XIXX');
    expect(normalizeCurp('x\u0130xx')).toBe('X\u0130XX');
  });
});

describe('maskCurp with values that are not 18 characters', () => {
  it.each([
    ['5 characters', 'AB123', '•B123'],
    ['17 characters', 'XXXX000101HYNXXX0', '•••••••••••••XXX0'],
    ['19 characters', 'XXXX000101HYNXXX09A', '•'.repeat(15) + 'X09A'],
    ['1 character', 'A', '•'],
  ])('keeps the length and hides all but the last four for %s', (_label, input, expected) => {
    const masked = maskCurp(input);
    expect(masked).toBe(expected);
    expect(masked).toHaveLength(input.length);
  });
});

describe('maskCurp', () => {
  it('shows only the last four characters and keeps the length', () => {
    const masked = maskCurp('XXXX000101HYNXXX09');
    expect(masked).toBe('••••••••••••••XX09');
    expect(masked).toHaveLength(CURP_LENGTH);
  });

  it('masks a value of four characters or fewer completely', () => {
    expect(maskCurp('AB12')).toBe('••••');
    expect(maskCurp('')).toBe('');
  });
});

describe('CURP types and constants', () => {
  it('has 33 state codes including NE', () => {
    expect(CURP_STATE_CODES).toHaveLength(33);
    expect(new Set(CURP_STATE_CODES).size).toBe(33);
    expect(CURP_STATE_CODES).toContain('NE');
    expectTypeOf<'NE'>().toExtend<CurpStateCode>();
    expectTypeOf<'XX'>().not.toExtend<CurpStateCode>();
  });

  it('exposes the privacy notice version as a literal', () => {
    expect(CURP_NOTICE_VERSION).toBe('v1');
    expectTypeOf(CURP_NOTICE_VERSION).toEqualTypeOf<CurpNoticeVersion>();
    expectTypeOf(normalizeCurp).returns.toEqualTypeOf<string>();
    expectTypeOf(isValidCurp).returns.toEqualTypeOf<boolean>();
  });
});
