import { describe, expect, it } from '@jest/globals';
import { AUDIT_REASON_PATTERN } from '../../../../src/core/audit-log/audit-log.constants';
import { auditReasonOf } from '../../../../src/modules/league/audit-reason';

describe('auditReasonOf', () => {
  it.each([
    ['ROSTER_NUMBER_TAKEN', 'rosterNumberTaken'],
    ['PLAYER_CURP_TAKEN', 'playerCurpTaken'],
    ['TOURNAMENT_CLOSED', 'tournamentClosed'],
  ])('writes %s as %s, a valid audit reason', (code, reason) => {
    expect(auditReasonOf(code)).toBe(reason);
    expect(AUDIT_REASON_PATTERN.test(reason)).toBe(true);
  });
});
