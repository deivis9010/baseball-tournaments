import { CORE_AUDIT_ACTIONS } from '../../src/core/audit-log/audit-actions';
import type { AuditLogEntry } from '../../src/core/audit-log/audit-log.types';

/** Fake ObjectId strings (no real accounts behind them). */
export const FAKE_ACTOR_ID = '665f1c2e8a1b2c3d4e5f6a7b';
export const FAKE_ENTITY_ID = '665f1c2e8a1b2c3d4e5f6a7c';
export const FAKE_ORGANIZATION_ID = '665f1c2e8a1b2c3d4e5f6a7d';

/** A valid business entry (`user.deactivated` by a user). Override only what the test needs. */
export function buildAuditLogEntry(overrides: Partial<AuditLogEntry> = {}): AuditLogEntry {
  return {
    action: CORE_AUDIT_ACTIONS.USER_DEACTIVATED,
    actorType: 'user',
    actorId: FAKE_ACTOR_ID,
    organizationId: FAKE_ORGANIZATION_ID,
    entityType: 'user',
    entityId: FAKE_ENTITY_ID,
    changedFields: ['status'],
    requestId: 'fake-request-0001',
    ...overrides,
  };
}
