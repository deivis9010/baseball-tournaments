import {
  ORGANIZATION_LIMITS,
  ORGANIZATION_SLUG_PATTERN,
  ORGANIZATION_STATUSES,
  type OrganizationStatus,
} from '@baseball-tournaments/contracts/core';
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import type { HydratedDocument, Types } from 'mongoose';
import { textLengthValidators } from '../../../common/database/text-length-validators';

export const ORGANIZATION_COLLECTION = 'organizations';

/**
 * An organization of the platform (the domain calls it a league). `slug` is stored trimmed and
 * lowercase and is unique: the index is the rule, the repository reports a violation as
 * `DuplicateKeyError`. New organizations start `active`. The limits and the slug pattern come from
 * the contracts (`ORGANIZATION_LIMITS`, `ORGANIZATION_SLUG_PATTERN`), shared with the DTOs and the web.
 *
 * The `!` on the properties only tells TypeScript that Mongoose fills them; the class is never
 * instantiated by our code (it only describes the schema).
 */
@Schema({ collection: ORGANIZATION_COLLECTION, timestamps: true, versionKey: false })
export class Organization {
  @Prop({
    type: String,
    required: true,
    trim: true,
    validate: textLengthValidators({
      min: ORGANIZATION_LIMITS.name.minLength,
      max: ORGANIZATION_LIMITS.name.maxLength,
    }),
  })
  name!: string;

  @Prop({
    type: String,
    required: true,
    unique: true,
    trim: true,
    lowercase: true,
    validate: textLengthValidators({
      min: ORGANIZATION_LIMITS.slug.minLength,
      max: ORGANIZATION_LIMITS.slug.maxLength,
    }),
    match: ORGANIZATION_SLUG_PATTERN,
  })
  slug!: string;

  @Prop({
    type: String,
    required: true,
    enum: Object.values(ORGANIZATION_STATUSES),
    default: ORGANIZATION_STATUSES.ACTIVE,
  })
  status!: OrganizationStatus;
}

export type OrganizationDocument = HydratedDocument<Organization>;

/** An `organizations` document as stored (what `lean()` and `toObject()` return). */
export interface OrganizationStored extends Organization {
  readonly _id: Types.ObjectId;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export const OrganizationSchema = SchemaFactory.createForClass(Organization);
