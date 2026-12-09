import { AUDIT_ACTOR_TYPES, type AuditLogEntry } from './audit-log.types';

/**
 * Who performs an operation that writes the audit log: a signed-in account or the system itself
 * (seeds, jobs). Services take it from their caller (the controller reads it from the session), so
 * they never guess it.
 */
export type AuditActor = { readonly type: 'user'; readonly id: string } | { readonly type: 'system' };

/** What a service receives with each audited write: the actor and, from HTTP, the request id. */
export interface AuditContext {
  readonly actor: AuditActor;
  /** `req.id` of the HTTP request, to join the entry with the logs. */
  readonly requestId?: string;
}

/** The `actorType`, `actorId` and `requestId` keys of an audit log entry for `context`. */
export function auditContextFields(context: AuditContext): Pick<AuditLogEntry, 'actorType' | 'actorId' | 'requestId'> {
  const { actor, requestId } = context;
  return {
    ...(actor.type === 'user'
      ? { actorType: AUDIT_ACTOR_TYPES.USER, actorId: actor.id }
      : { actorType: AUDIT_ACTOR_TYPES.SYSTEM }),
    ...(requestId === undefined ? {} : { requestId }),
  };
}
