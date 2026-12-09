import { Injectable } from '@nestjs/common';
import type { ClientSession } from 'mongoose';
import { isSafeRequestId } from '../../common/logging/request-id';
import { Clock } from '../../common/time/clock';
import { type AuditAction, isRecordableAuditAction } from './audit-actions';
import { AUDIT_CHANGED_FIELDS_MAX, AUDIT_IDENTIFIER_PATTERN, AUDIT_REASON_PATTERN } from './audit-log.constants';
import { AuditLogRepository } from './audit-log.repository';
import { AUDIT_ACTOR_TYPES, type AuditLogData, type AuditLogEntry, type AuditLogRecord } from './audit-log.types';

/** Prefix of the actions kept for a limited time (security events, not business history). */
export const LIMITED_RETENTION_PREFIX = 'auth.';
/** How long `auth.*` entries are kept before the TTL index removes them. */
export const AUTH_AUDIT_RETENTION_DAYS = 365;

const MS_PER_DAY = 86_400_000;
const OBJECT_ID_PATTERN = /^[0-9a-f]{24}$/i;

/** The only keys an entry may have; anything else is a bug (or an attempt to log a value). */
const ENTRY_KEYS: ReadonlySet<string> = new Set<keyof AuditLogEntry>([
  'action',
  'actorType',
  'actorId',
  'organizationId',
  'entityType',
  'entityId',
  'changedFields',
  'reason',
  'requestId',
]);

/**
 * An entry that breaks the audit log rules. It is a programming error (our code builds entries), so
 * it is not an `AppError`: the filter answers a generic 500. The message names the rule and the key,
 * never the rejected value, which could be personal data or a secret.
 */
export class InvalidAuditEntryError extends Error {
  override readonly name = 'InvalidAuditEntryError';

  constructor(readonly field: string) {
    super(`Invalid audit log entry: ${field}`);
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/**
 * Records audit log entries (OWASP A09). Callers say who did what on which entity; the service adds
 * the time from the injected `Clock` and the retention (`auth.*` → `expiresAt`), so no caller decides
 * either. Pass the caller's `session` to write the entry in its transaction: if the transaction
 * aborts, the entry is gone with the change it describes.
 *
 * `requestId` comes from the caller (`req.id` in a controller). The app has no request-scoped context
 * of its own: nestjs-pino keeps one, but does not export it.
 */
@Injectable()
export class AuditLogService {
  constructor(
    private readonly repository: AuditLogRepository,
    private readonly clock: Clock,
  ) {}

  /** @throws InvalidAuditEntryError when the entry breaks a rule (see `assertValidAuditEntry`). */
  async record(entry: AuditLogEntry, session?: ClientSession): Promise<AuditLogRecord> {
    assertValidAuditEntry(entry);
    const at = this.clock.now();
    const expiresAt = expiresAtFor(entry.action, at);
    const data: AuditLogData = {
      ...pickEntry(entry),
      at,
      ...(expiresAt === undefined ? {} : { expiresAt }),
    };
    return this.repository.create(data, session);
  }
}

/** When an entry of `action` written at `at` expires: `at + 365 days` for `auth.*`, never otherwise. */
export function expiresAtFor(action: AuditAction, at: Date): Date | undefined {
  return action.startsWith(LIMITED_RETENTION_PREFIX)
    ? new Date(at.getTime() + AUTH_AUDIT_RETENTION_DAYS * MS_PER_DAY)
    : undefined;
}

/**
 * Checks an entry at run time, where TypeScript cannot help (spread objects, casts):
 * - no key outside `AuditLogEntry` (no free-form data, no before/after values);
 * - `action` well formed and, in a core namespace (`auth`, `user`...), one of `CORE_AUDIT_ACTIONS`
 *   (a cast such as `'auth.custom' as DomainAuditAction` fails here); `actorType` known; `actorType: 'user'` needs `actorId`;
 * - ids are ObjectId strings; `entityType` and every `changedFields` item are short identifiers,
 *   so a value cannot be smuggled in as a field name; at most `AUDIT_CHANGED_FIELDS_MAX` of them;
 * - `reason` a code matching `AUDIT_REASON_PATTERN` (no spaces, no `@`, at most 64 characters); `requestId` with the shape the logger accepts.
 */
export function assertValidAuditEntry(entry: AuditLogEntry): void {
  for (const key of Object.keys(entry)) {
    if (!ENTRY_KEYS.has(key)) throw new InvalidAuditEntryError('unknownKey');
  }
  if (!isRecordableAuditAction(entry.action)) throw new InvalidAuditEntryError('action');
  if (!Object.values<string>(AUDIT_ACTOR_TYPES).includes(entry.actorType)) {
    throw new InvalidAuditEntryError('actorType');
  }
  if (entry.actorType === AUDIT_ACTOR_TYPES.USER && entry.actorId === undefined) {
    throw new InvalidAuditEntryError('actorId');
  }
  for (const key of ['actorId', 'organizationId', 'entityId'] as const) {
    const id = entry[key];
    if (id !== undefined && !OBJECT_ID_PATTERN.test(id)) throw new InvalidAuditEntryError(key);
  }
  if (!AUDIT_IDENTIFIER_PATTERN.test(entry.entityType)) throw new InvalidAuditEntryError('entityType');
  if (entry.changedFields !== undefined) assertChangedFields(entry.changedFields);
  if (entry.reason !== undefined && !AUDIT_REASON_PATTERN.test(entry.reason)) {
    throw new InvalidAuditEntryError('reason');
  }
  if (entry.requestId !== undefined && !isSafeRequestId(entry.requestId)) {
    throw new InvalidAuditEntryError('requestId');
  }
}

function assertChangedFields(fields: readonly string[]): void {
  if (fields.length > AUDIT_CHANGED_FIELDS_MAX) throw new InvalidAuditEntryError('changedFields');
  for (const field of fields) {
    if (typeof field !== 'string' || !AUDIT_IDENTIFIER_PATTERN.test(field)) {
      throw new InvalidAuditEntryError('changedFields');
    }
  }
}

/** A copy with only the declared keys (and copied arrays), so the caller cannot change it after the check. */
function pickEntry(entry: AuditLogEntry): AuditLogEntry {
  return {
    action: entry.action,
    actorType: entry.actorType,
    ...(entry.actorId === undefined ? {} : { actorId: entry.actorId }),
    ...(entry.organizationId === undefined ? {} : { organizationId: entry.organizationId }),
    entityType: entry.entityType,
    ...(entry.entityId === undefined ? {} : { entityId: entry.entityId }),
    ...(entry.changedFields === undefined ? {} : { changedFields: [...entry.changedFields] }),
    ...(entry.reason === undefined ? {} : { reason: entry.reason }),
    ...(entry.requestId === undefined ? {} : { requestId: entry.requestId }),
  };
}
