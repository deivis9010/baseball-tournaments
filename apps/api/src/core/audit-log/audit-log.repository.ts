import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { ClientSession, Model, Types } from 'mongoose';
import type { AuditLogData, AuditLogRecord } from './audit-log.types';
import { AuditLog, type AuditLogStored } from './schemas/audit-log.schema';

/**
 * Writes the `auditLogs` collection. Append-only on purpose (OWASP A08): it has `create` and nothing
 * to update or delete entries; expired `auth.*` entries are removed by MongoDB's TTL index only.
 *
 * `create` accepts an optional `ClientSession`, so the entry is written in the caller's transaction
 * and disappears with it when the transaction aborts. A key the schema does not declare makes
 * Mongoose throw (`strict: 'throw'`); a Mongoose `ValidationError` propagates as it is.
 */
@Injectable()
export class AuditLogRepository {
  constructor(@InjectModel(AuditLog.name) private readonly auditLogModel: Model<AuditLog>) {}

  async create(data: AuditLogData, session?: ClientSession): Promise<AuditLogRecord> {
    const created = await new this.auditLogModel(data).save({ session });
    return toAuditLogRecord(created.toObject<AuditLogStored>());
  }
}

/** Copies only the declared fields, ids as strings, absent fields left out. */
function toAuditLogRecord(stored: AuditLogStored): AuditLogRecord {
  return {
    id: stored._id.toHexString(),
    // Written by the service from a checked `AuditAction`; the database holds it as a plain string.
    action: stored.action as AuditLogRecord['action'],
    actorType: stored.actorType,
    ...optionalId('actorId', stored.actorId),
    ...optionalId('organizationId', stored.organizationId),
    entityType: stored.entityType,
    ...optionalId('entityId', stored.entityId),
    ...(stored.changedFields === undefined ? {} : { changedFields: [...stored.changedFields] }),
    ...(stored.reason === undefined ? {} : { reason: stored.reason }),
    ...(stored.requestId === undefined ? {} : { requestId: stored.requestId }),
    at: stored.at,
    ...(stored.expiresAt === undefined ? {} : { expiresAt: stored.expiresAt }),
  };
}

function optionalId<K extends string>(key: K, id: Types.ObjectId | undefined): Partial<Record<K, string>> {
  return id === undefined ? {} : ({ [key]: id.toHexString() } as Partial<Record<K, string>>);
}
