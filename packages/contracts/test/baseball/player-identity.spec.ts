import { describe, expect, expectTypeOf, it } from 'vitest';
import { isCurpOfMinor } from '../../src/baseball/index.js';
import type { PlayerIdentityResponse, SetPlayerIdentityRequest } from '../../src/baseball/index.js';
import { buildSyntheticCurp } from '../builders/curp.builder.js';

describe('isCurpOfMinor', () => {
  it('stops being a minor on the 18th birthday', () => {
    const curp = buildSyntheticCurp({ birthDate: '080615', differentiator: 'A' });

    expect(isCurpOfMinor(curp, '2026-06-14')).toBe(true);
    expect(isCurpOfMinor(curp, '2026-06-15')).toBe(false);
  });

  it('takes the century from the differentiator', () => {
    expect(isCurpOfMinor(buildSyntheticCurp({ birthDate: '100615', differentiator: '0' }), '2026-06-15')).toBe(false);
    expect(isCurpOfMinor(buildSyntheticCurp({ birthDate: '100615', differentiator: 'A' }), '2026-06-15')).toBe(true);
  });
});

describe('player identity shapes', () => {
  it('never offers the full CURP in a response and only sends an accepted notice', () => {
    expectTypeOf<PlayerIdentityResponse>().not.toHaveProperty('curp');
    expectTypeOf<SetPlayerIdentityRequest['noticeAccepted']>().toEqualTypeOf<true>();
  });
});
