import { computeCurpCheckDigit, type PlayerIdentityResponse } from '@baseball-tournaments/contracts/baseball';

/**
 * A CURP that passes validation but is obviously fake (initials `XXXX`, consonants `XXX`). `birthDate` is
 * `YYMMDD`; the differentiator is a digit for the 1900s (the default) and a letter for the 2000s.
 */
export function buildSyntheticCurp(birthDate = '900615', differentiator = '0'): string {
  const first17 = `XXXX${birthDate}HYNXXX${differentiator}`;
  return first17 + computeCurpCheckDigit(first17);
}

/** The identity of a player with a CURP. Override only what the test cares about. */
export function buildIdentity(overrides: Partial<PlayerIdentityResponse> = {}): PlayerIdentityResponse {
  return {
    hasCurp: true,
    curpMasked: '••••••••••••••XX09',
    noticeVersion: 'v1',
    noticeAcceptedAt: '2026-01-15T18:00:00.000Z',
    ...overrides,
  };
}
