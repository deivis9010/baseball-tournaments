import { computeCurpCheckDigit } from '@baseball-tournaments/contracts/baseball';

/** Parts of a synthetic CURP a test may change; the name parts are always `XXXX` and `XXX`. */
export interface SyntheticCurpParts {
  /** Birth date `YYMMDD`. Default `000101`. */
  readonly birthDate?: string;
  /** Digit for the 1900s, letter for the 2000s. Default `0`. */
  readonly differentiator?: string;
}

/**
 * A CURP that passes validation but is obviously fake (initials `XXXX`, consonants `XXX`), of an adult
 * by default. Same style as the builder of the contracts tests, which that package does not export.
 */
export function buildSyntheticCurp(parts: SyntheticCurpParts = {}): string {
  const first17 = `XXXX${parts.birthDate ?? '000101'}HYNXXX${parts.differentiator ?? '0'}`;
  return first17 + computeCurpCheckDigit(first17);
}
