import { describe, expect, it } from '@jest/globals';
import {
  type AuditAction,
  CORE_AUDIT_ACTIONS,
  defineAuditActions,
  isAuditActionName,
} from '../../../../src/core/audit-log/audit-actions';

describe('CORE_AUDIT_ACTIONS', () => {
  it('has only well-formed action names', () => {
    for (const action of Object.values(CORE_AUDIT_ACTIONS)) expect(isAuditActionName(action)).toBe(true);
  });

  it('does not accept a plain string as an action at compile time', () => {
    // @ts-expect-error a string literal is not an AuditAction: only the constants are.
    const action: AuditAction = 'auth.login.sucess';

    expect(typeof action).toBe('string');
  });
});

describe('isAuditActionName', () => {
  it.each(['game.approved', 'roster.entry.added', 'a.b'])('accepts %s', (name) => {
    expect(isAuditActionName(name)).toBe(true);
  });

  it.each(['game', 'Game.approved', 'game..approved', 'game.approved.', 'game approved', `a.${'b'.repeat(63)}`, ''])(
    'rejects %p',
    (name) => {
      expect(isAuditActionName(name)).toBe(false);
    },
  );
});

describe('defineAuditActions', () => {
  it('returns the same names typed as actions', () => {
    const actions = defineAuditActions({ GAME_APPROVED: 'game.approved' });

    const action: AuditAction = actions.GAME_APPROVED;

    expect(action).toBe('game.approved');
    expect(Object.isFrozen(actions)).toBe(true);
  });

  it('rejects a malformed name', () => {
    expect(() => defineAuditActions({ BAD: 'Game Approved' })).toThrow('Malformed audit action name');
  });

  it.each(['auth.game.approved', 'user.custom', 'organization.renamed', 'membership.moved'])(
    'rejects %s because it uses a core namespace',
    (name) => {
      expect(() => defineAuditActions({ ACTION: name })).toThrow('core namespace');
    },
  );
});
