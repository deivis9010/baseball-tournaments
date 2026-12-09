import { describe, expect, it } from '@jest/globals';
import { auditContextFields } from '../../../../src/core/audit-log/audit-actor';
import { FAKE_ACTOR_ID } from '../../../builders/audit-log-entry.builder';

describe('auditContextFields', () => {
  it('maps a user actor to actorType user with its id and keeps the request id', () => {
    const fields = auditContextFields({ actor: { type: 'user', id: FAKE_ACTOR_ID }, requestId: 'fake-request-0001' });

    expect(fields).toEqual({ actorType: 'user', actorId: FAKE_ACTOR_ID, requestId: 'fake-request-0001' });
  });

  it('maps the system actor to actorType system without an id or a request id', () => {
    const fields = auditContextFields({ actor: { type: 'system' } });

    expect(fields).toEqual({ actorType: 'system' });
  });
});
