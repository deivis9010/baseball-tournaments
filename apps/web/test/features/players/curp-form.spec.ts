import { CURP_NOTICE_VERSION } from '@baseball-tournaments/contracts/baseball';
import { describe, expect, it } from 'vitest';

import { checkCurpForm, toSetPlayerIdentityRequest } from '../../../src/features/players/curp-form';
import { buildSyntheticCurp } from '../../builders/curp';

const TODAY = '2026-06-15';

describe('checkCurpForm', () => {
  it('accepts a valid CURP typed in lowercase with spaces around it', () => {
    const curp = ` ${buildSyntheticCurp().toLowerCase()} `;

    expect(checkCurpForm({ curp, noticeAccepted: true }, TODAY)).toEqual({});
  });

  it.each([
    ['  ', 'players.identity.form.problems.required'],
    ['XXXX', 'baseballErrors.PLAYER_CURP_INVALID'],
    [buildSyntheticCurp('080616', 'A'), 'baseballErrors.PLAYER_CURP_MINOR'],
    [buildSyntheticCurp('080615', 'A'), undefined],
  ])('checks %j', (curp, problem) => {
    expect(checkCurpForm({ curp, noticeAccepted: true }, TODAY).curp).toBe(problem);
  });

  it('requires the notice', () => {
    expect(checkCurpForm({ curp: buildSyntheticCurp(), noticeAccepted: false }, TODAY)).toEqual({
      notice: 'players.identity.form.problems.notice',
    });
  });
});

describe('toSetPlayerIdentityRequest', () => {
  it('sends the normalized CURP with the current notice, and replace only to correct', () => {
    const values = { curp: ` ${buildSyntheticCurp().toLowerCase()}`, noticeAccepted: true };
    const body = { curp: buildSyntheticCurp(), noticeVersion: CURP_NOTICE_VERSION, noticeAccepted: true };

    expect(toSetPlayerIdentityRequest(values, false)).toStrictEqual(body);
    expect(toSetPlayerIdentityRequest(values, true)).toStrictEqual({ ...body, replace: true });
  });
});
