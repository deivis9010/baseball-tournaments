/*
 * Plain types shared by the layers of the `audit-log` module.
 */
import type { AuditAction } from './audit-actions';

/** Who did it: a signed-in account, the system itself (jobs, seeds) or nobody known. */
export const AUDIT_ACTOR_TYPES = {
  USER: 'user',
  SYSTEM: 'system',
  ANONYMOUS: 'anonymous',
} as const;

export type AuditActorType = (typeof AUDIT_ACTOR_TYPES)[keyof typeof AUDIT_ACTOR_TYPES];

/**
 * What a caller records. Only these keys are accepted (the service rejects any other key at run
 * time): the log stores who, what and on which entity, never values. In H6 there are no before/after
 * values, because accounts carry secrets; a domain module that needs them adds a whitelist later.
 *
 * Never put an IP, a typed email or anything a user typed into an entry: on a failed login with an
 * unknown email the entry identifies nobody (`actorType: 'anonymous'`, no `actorId`, no `entityId`).
 */
export interface AuditLogEntry {
  readonly action: AuditAction;
  readonly actorType: AuditActorType;
  /**
   * ObjectId string. Required for `actorType: 'user'`. A failed login has none (the caller has not
   * proved who it is): the account, if it exists, goes in `entityId`.
   */
  readonly actorId?: string;
  /** ObjectId string of the organization the action belongs to, if any. */
  readonly organizationId?: string;
  /** Short identifier of the kind of entity (`user`, `organization`, `membership`...). */
  readonly entityType: string;
  /** ObjectId string of the entity, if there is one. */
  readonly entityId?: string;
  /** Names of the changed fields (identifiers such as `status`), never their values. */
  readonly changedFields?: readonly string[];
  /**
   * A code written by our code (`adminRequest`, `seed`, `passwordResetByAdmin`), never free text:
   * `AUDIT_REASON_PATTERN` (no spaces, no `@`, at most 64 characters) keeps personal data, secrets
   * and text typed by a user out.
   */
  readonly reason?: string;
  /** Id of the HTTP request (`req.id`, set by pino-http), to join the entry with the logs. */
  readonly requestId?: string;
}

/** What the repository stores: the entry plus the time and, for `auth.*`, the expiry. */
export interface AuditLogData extends AuditLogEntry {
  readonly at: Date;
  /** Present only on entries with a limited retention; the TTL index removes them after it. */
  readonly expiresAt?: Date;
}

/** A stored entry as the rest of the app sees it (plain object, ids as strings). */
export interface AuditLogRecord extends AuditLogData {
  readonly id: string;
}
