import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { type HydratedDocument, SchemaTypes, type Types } from 'mongoose';
import { textLengthValidators } from '../../../common/database/text-length-validators';
import {
  AUDIT_CHANGED_FIELDS_MAX,
  AUDIT_IDENTIFIER_PATTERN,
  AUDIT_REASON_MAX_LENGTH,
  AUDIT_REASON_PATTERN,
} from '../audit-log.constants';
import { AUDIT_ACTOR_TYPES, type AuditActorType } from '../audit-log.types';

export const AUDIT_LOG_COLLECTION = 'auditLogs';
export const AUDIT_ACTION_MAX_LENGTH = 64;
export const AUDIT_REQUEST_ID_MAX_LENGTH = 64;

/**
 * One entry of the audit log: who did what, on which entity, when. Append-only: the repository
 * exposes no update or delete; `auth.*` entries carry `expiresAt` and the TTL index removes them.
 *
 * `strict: 'throw'` rejects any key not declared here (no free-form data), `versionKey: false`
 * drops `__v`, and there are no `timestamps`: `at` comes from the injected `Clock`. The service
 * validates every field first; the schema rules repeat the important ones as a second line.
 *
 * The `!` on the properties only tells TypeScript that Mongoose fills them; the class is never
 * instantiated by our code (it only describes the schema).
 */
@Schema({ collection: AUDIT_LOG_COLLECTION, strict: 'throw', versionKey: false })
export class AuditLog {
  @Prop({ type: String, required: true, validate: textLengthValidators({ max: AUDIT_ACTION_MAX_LENGTH }) })
  action!: string;

  @Prop({ type: SchemaTypes.ObjectId })
  actorId?: Types.ObjectId;

  @Prop({ type: String, required: true, enum: Object.values(AUDIT_ACTOR_TYPES) })
  actorType!: AuditActorType;

  @Prop({ type: SchemaTypes.ObjectId })
  organizationId?: Types.ObjectId;

  @Prop({ type: String, required: true, match: AUDIT_IDENTIFIER_PATTERN })
  entityType!: string;

  @Prop({ type: SchemaTypes.ObjectId })
  entityId?: Types.ObjectId;

  /** `default: undefined`: an entry without changed fields stores no empty array. */
  @Prop({
    type: [{ type: String, match: AUDIT_IDENTIFIER_PATTERN }],
    default: undefined,
    validate: {
      validator: (fields: readonly string[]): boolean => fields.length <= AUDIT_CHANGED_FIELDS_MAX,
      message: 'too many changed fields',
    },
  })
  changedFields?: string[];

  /** A code (`adminRequest`), never free text: the pattern leaves no room for names or emails. */
  @Prop({ type: String, validate: textLengthValidators({ max: AUDIT_REASON_MAX_LENGTH }), match: AUDIT_REASON_PATTERN })
  reason?: string;

  @Prop({ type: String, validate: textLengthValidators({ max: AUDIT_REQUEST_ID_MAX_LENGTH }) })
  requestId?: string;

  @Prop({ type: Date, required: true })
  at!: Date;

  @Prop({ type: Date })
  expiresAt?: Date;
}

export type AuditLogDocument = HydratedDocument<AuditLog>;

/** An `auditLogs` document as stored (what `lean()` and `toObject()` return). */
export interface AuditLogStored extends AuditLog {
  readonly _id: Types.ObjectId;
}

export const AuditLogSchema = SchemaFactory.createForClass(AuditLog);

/** Entries of an organization, newest first (the future read endpoint). */
AuditLogSchema.index({ organizationId: 1, at: -1 });
/** What an account did, newest first. */
AuditLogSchema.index({ actorId: 1, at: -1 });
/**
 * Retention: MongoDB removes an entry once `expiresAt` has passed. Partial, so only the entries that
 * have an expiry (`auth.*`) are in the index; business entries have none and are kept forever.
 */
AuditLogSchema.index(
  { expiresAt: 1 },
  { expireAfterSeconds: 0, partialFilterExpression: { expiresAt: { $exists: true } } },
);
