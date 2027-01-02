import { describe, expect, it } from '@jest/globals';
import { BASEBALL_ERROR_CODES } from '@baseball-tournaments/contracts/baseball';
import { isRecordableAuditAction } from '../../../../src/core/audit-log/audit-actions';
import { BASEBALL_AUDIT_ACTIONS } from '../../../../src/modules/league/baseball-audit-actions';
import { BASEBALL_ERRORS } from '../../../../src/modules/league/baseball-errors';

describe('BASEBALL_ERRORS', () => {
  it('holds the same codes as the contracts', () => {
    expect(BASEBALL_ERRORS).toEqual(BASEBALL_ERROR_CODES);
    expect(Object.isFrozen(BASEBALL_ERRORS)).toBe(true);
  });
});

describe('BASEBALL_AUDIT_ACTIONS', () => {
  it('declares only recordable, distinct actions', () => {
    const actions = Object.values(BASEBALL_AUDIT_ACTIONS);

    for (const action of actions) expect(isRecordableAuditAction(action)).toBe(true);
    expect(new Set(actions).size).toBe(actions.length);
  });

  it('covers every audited event of the league base', () => {
    expect(Object.values(BASEBALL_AUDIT_ACTIONS)).toEqual(
      expect.arrayContaining([
        'category.deleted',
        'season.statusChanged',
        'tournament.settingsChanged',
        'venue.deactivated',
        'umpire.deactivated',
        'team.activated',
        'teamEntry.created',
        'game.created',
        'game.updated',
        'game.statusChanged',
        'game.published',
        'game.resultCorrected',
        'gameReport.submitted',
        'gameReport.returned',
        'player.updated',
        'playerIdentity.set',
        'playerIdentity.replaced',
        'playerIdentity.revealed',
        'player.searchedByCurp',
      ]),
    );
  });
});
