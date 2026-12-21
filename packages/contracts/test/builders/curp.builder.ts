import { computeCurpCheckDigit } from '../../src/baseball/index.js';

/** Parts of a synthetic CURP a test may change; the name parts are always `XXXX` and `XXX`. */
export interface SyntheticCurpParts {
  /** Birth date `YYMMDD`. Default `000101`. */
  readonly birthDate?: string;
  /** `H`, `M` or `X`. Default `H`. */
  readonly sex?: string;
  /** State code. Default `YN`. */
  readonly state?: string;
  /** Digit for the 1900s, letter for the 2000s. Default `0`. */
  readonly differentiator?: string;
}

/**
 * A CURP that passes validation but is obviously fake: initials `XXXX`, internal consonants `XXX`, and
 * the check digit computed. The repository is public, so tests never use a realistic CURP.
 */
export function buildSyntheticCurp(parts: SyntheticCurpParts = {}): string {
  const first17 =
    'XXXX' +
    (parts.birthDate ?? '000101') +
    (parts.sex ?? 'H') +
    (parts.state ?? 'YN') +
    'XXX' +
    (parts.differentiator ?? '0');
  return first17 + computeCurpCheckDigit(first17);
}
