import { ORGANIZATION_STATUSES, type OrganizationStatus } from '@baseball-tournaments/contracts/core';
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import type { HydratedDocument, Types } from 'mongoose';
import { textLengthValidators } from '../../../common/database/text-length-validators';

export const ORGANIZATION_COLLECTION = 'organizations';
export const ORGANIZATION_NAME_MAX_LENGTH = 120;
export const ORGANIZATION_SLUG_MIN_LENGTH = 2;
export const ORGANIZATION_SLUG_MAX_LENGTH = 60;
/** Lowercase letters and digits in groups joined by single hyphens: `liga-5-colonias`. */
export const ORGANIZATION_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * An organization of the platform (the domain calls it a league). `slug` is stored trimmed and
 * lowercase and is unique: the index is the rule, the repository reports a violation as
 * `DuplicateKeyError`. New organizations start `active`.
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
    validate: textLengthValidators({ min: 1, max: ORGANIZATION_NAME_MAX_LENGTH }),
  })
  name!: string;

  @Prop({
    type: String,
    required: true,
    unique: true,
    trim: true,
    lowercase: true,
    validate: textLengthValidators({ min: ORGANIZATION_SLUG_MIN_LENGTH, max: ORGANIZATION_SLUG_MAX_LENGTH }),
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
