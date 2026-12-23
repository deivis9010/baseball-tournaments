import { isCalendarDate } from './dates.js';

/**
 * CURP (Clave Única de Registro de Población): the 18-character personal key RENAPO assigns to every
 * person in Mexico. The app uses it to recognize a player across teams and tournaments. Format, birth
 * date, state and check digit are validated here; that does not prove the CURP belongs to the person.
 */
export const CURP_LENGTH = 18;

/**
 * Longest text the API accepts where a CURP is typed (`curp` of the identity and of the search by CURP):
 * room for surrounding spaces, which `normalizeCurp` trims. A longer one is `400 VALIDATION_FAILED`
 * (`maxLength`) before any normalization or hashing.
 */
export const CURP_INPUT_MAX_LENGTH = 64;

/**
 * State-of-birth codes of the CURP (positions 12-13), as RENAPO publishes them. Mexico City keeps `DF`;
 * `NE` (nacido en el extranjero) is a person born abroad.
 */
export const CURP_STATE_CODES = [
  'AS',
  'BC',
  'BS',
  'CC',
  'CL',
  'CM',
  'CS',
  'CH',
  'DF',
  'DG',
  'GT',
  'GR',
  'HG',
  'JC',
  'MC',
  'MN',
  'MS',
  'NT',
  'NL',
  'OC',
  'PL',
  'QT',
  'QR',
  'SP',
  'SL',
  'SR',
  'TC',
  'TS',
  'TL',
  'VZ',
  'YN',
  'ZS',
  'NE',
] as const;

export type CurpStateCode = (typeof CURP_STATE_CODES)[number];

/**
 * Structure of a normalized CURP (uppercase, no spaces):
 *
 * - 1-4: initial of the first surname, its first internal vowel (or `X`), initial of the second surname
 *   and initial of the given name. RENAPO writes `X` for `Ñ` today, but `Ñ` is accepted: it is in the
 *   check-digit alphabet and older keys may carry it, and rejecting a real CURP is worse than accepting it.
 * - 5-10: birth date `YYMMDD` (its existence is checked by `isValidCurp`, not by this pattern).
 * - 11: sex, `H` (hombre), `M` (mujer) or `X` (non-binary, issued by RENAPO since 2023).
 * - 12-13: state of birth, one of `CURP_STATE_CODES`.
 * - 14-16: first internal consonant of the first surname, second surname and given name (`Ñ` accepted).
 * - 17: differentiator, a digit for people born before 2000 and a letter from 2000 on.
 * - 18: check digit.
 */
export const CURP_PATTERN = new RegExp(
  '^[A-ZÑ][AEIOUX][A-ZÑ]{2}' +
    '\\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\\d|3[01])' +
    '[HMX]' +
    `(?:${CURP_STATE_CODES.join('|')})` +
    '[B-DF-HJ-NP-TV-ZÑ]{3}' +
    '[0-9A-Z]' +
    '\\d$',
);

/** Alphabet of the check-digit algorithm: each character is worth its index (`Ñ` sits after `N`). */
const CHECK_DIGIT_ALPHABET = '0123456789ABCDEFGHIJKLMNÑOPQRSTUVWXYZ';

/**
 * Trims and uppercases a CURP typed by a person (`ñ` becomes `Ñ`) and composes it with Unicode NFC, so
 * an `Ñ` sent as `N` plus a combining tilde (U+0303) becomes the single character and both forms give
 * the same fingerprint. Not NFKC: that would turn full-width lookalikes into plain letters. Inner spaces
 * and any other character stay so that `isValidCurp` rejects them instead of guessing. `toUpperCase`
 * uses the Unicode default mapping, so the result does not depend on the runtime locale.
 */
export function normalizeCurp(input: string): string {
  return input.trim().toUpperCase().normalize('NFC');
}

/**
 * Check digit (position 18) of the first 17 characters of a CURP: each character's value in the
 * alphabet `0-9 A-N Ñ O-Z` times a weight from 18 down to 2, summed; the digit is
 * `(10 - sum mod 10) mod 10`. Throws on a string that is not 17 characters of that alphabet.
 */
export function computeCurpCheckDigit(first17: string): string {
  if (first17.length !== CURP_LENGTH - 1) {
    throw new RangeError(`A CURP check digit needs ${String(CURP_LENGTH - 1)} characters`);
  }
  let sum = 0;
  for (let index = 0; index < first17.length; index += 1) {
    const value = CHECK_DIGIT_ALPHABET.indexOf(first17.charAt(index));
    if (value < 0) throw new RangeError('A CURP check digit needs characters of its alphabet');
    sum += value * (CURP_LENGTH - index);
  }
  return String((10 - (sum % 10)) % 10);
}

/**
 * Birth date `YYYY-MM-DD` in a normalized CURP. The two-digit year takes its century from the
 * differentiator (character 17): a digit is a person born in 1900-1999, a letter from 2000 on. The date
 * only surely exists when the CURP is valid (`isValidCurp`).
 */
export function curpBirthDate(curp: string): string {
  const century = /\d/.test(curp.charAt(16)) ? '19' : '20';
  return `${century}${curp.slice(4, 6)}-${curp.slice(6, 8)}-${curp.slice(8, 10)}`;
}

/**
 * Whether `value` is a well-formed CURP: `CURP_PATTERN`, a birth date that exists (century from the
 * differentiator: digit → 1900s, letter → 2000s, so February 29 only in leap years) and the right check
 * digit. Expects a normalized value (`normalizeCurp`) and does not normalize it, so lowercase or
 * surrounding spaces are rejected: the value checked is the value stored and fingerprinted.
 */
export function isValidCurp(value: string): boolean {
  if (value.length !== CURP_LENGTH || !CURP_PATTERN.test(value)) return false;
  if (!isCalendarDate(curpBirthDate(value))) return false;
  return computeCurpCheckDigit(value.slice(0, CURP_LENGTH - 1)) === value.charAt(CURP_LENGTH - 1);
}

/** Character that hides the masked part of a CURP. */
export const CURP_MASK_CHAR = '•';

/** Characters of a CURP left visible when masked: the last ones (the first ones reveal the initials). */
export const CURP_VISIBLE_CHARS = 4;

/**
 * A CURP for screens where it must not be read: every character but the last four becomes `•`, keeping
 * the length (`••••••••••••••AB12`). A value of four characters or fewer is masked completely.
 */
export function maskCurp(curp: string): string {
  if (curp.length <= CURP_VISIBLE_CHARS) return CURP_MASK_CHAR.repeat(curp.length);
  const hidden = curp.length - CURP_VISIBLE_CHARS;
  return CURP_MASK_CHAR.repeat(hidden) + curp.slice(hidden);
}
