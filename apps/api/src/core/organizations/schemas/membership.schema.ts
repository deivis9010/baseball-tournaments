import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { type HydratedDocument, SchemaTypes, type Types } from 'mongoose';
import { ORGANIZATION_ROLE_PATTERN } from '../organization-roles';

export const MEMBERSHIP_COLLECTION = 'memberships';
/** A scope type: a lowercase-led camelCase identifier (`team`), at most 32 characters. */
export const MEMBERSHIP_SCOPE_TYPE_PATTERN = /^[a-z][A-Za-z0-9]{0,31}$/;
/** A scope id: letters, digits, `_` and `-`, 1 to 64 characters (an ObjectId string fits). */
export const MEMBERSHIP_SCOPE_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * Optional narrowing of a membership to one resource of the organization (`{ type: 'team', id }`).
 * Generic: the domain decides which types exist and what they mean. No `_id` of its own.
 * `strict: 'throw'`, like the parent: a key other than `type` and `id` is rejected, not dropped.
 */
@Schema({ _id: false, strict: 'throw', versionKey: false })
export class MembershipScopeValue {
  @Prop({ type: String, required: true, match: MEMBERSHIP_SCOPE_TYPE_PATTERN })
  type!: string;

  @Prop({ type: String, required: true, match: MEMBERSHIP_SCOPE_ID_PATTERN })
  id!: string;
}

const MembershipScopeSchema = SchemaFactory.createForClass(MembershipScopeValue);

/**
 * A role an account holds inside one organization. Memberships are created and deleted, never
 * updated, so only `createdAt` is kept. `role` is an opaque identifier for the core: the service
 * checks it against the roles registered at composition; the pattern here is a second line.
 *
 * `strict: 'throw'` rejects undeclared keys. The `!` on the properties only tells TypeScript that
 * Mongoose fills them; the class is never instantiated by our code.
 */
@Schema({
  collection: MEMBERSHIP_COLLECTION,
  strict: 'throw',
  timestamps: { createdAt: true, updatedAt: false },
  versionKey: false,
})
export class Membership {
  @Prop({ type: SchemaTypes.ObjectId, required: true })
  userId!: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, required: true })
  organizationId!: Types.ObjectId;

  @Prop({ type: String, required: true, match: ORGANIZATION_ROLE_PATTERN })
  role!: string;

  /** Absent when the role applies to the whole organization (`default: undefined` stores nothing). */
  @Prop({ type: MembershipScopeSchema, default: undefined })
  scope?: MembershipScopeValue;
}

export type MembershipDocument = HydratedDocument<Membership>;

/** A `memberships` document as stored (what `lean()` and `toObject()` return). */
export interface MembershipStored extends Membership {
  readonly _id: Types.ObjectId;
  readonly createdAt: Date;
}

export const MembershipSchema = SchemaFactory.createForClass(Membership);

/**
 * One membership per account, organization, role and scope. A unique index stores a missing field as
 * `null`, so two memberships without `scope` (same account, organization and role) have the same key
 * and collide, which is what we want; the index is neither sparse nor partial on purpose.
 */
MembershipSchema.index({ userId: 1, organizationId: 1, role: 1, 'scope.type': 1, 'scope.id': 1 }, { unique: true });
/** The memberships of an account (the session guard reads them on every request). */
MembershipSchema.index({ userId: 1 });
/** The members of an organization. */
MembershipSchema.index({ organizationId: 1 });
