import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { ClientSession, Model } from 'mongoose';
import { toDuplicateKeyError } from '../../common/database/duplicate-key-error';
import type { CreateOrganizationInput, OrganizationRecord } from './organizations.types';
import { Organization, type OrganizationStored } from './schemas/organization.schema';

/**
 * Queries of the `organizations` collection. Ids arrive as valid ObjectId strings. It returns plain
 * records, never documents. Writes and the reads a transaction depends on accept an optional
 * `ClientSession`.
 *
 * Errors: a missing id or slug → `null`. A duplicate `slug` → `DuplicateKeyError` (the service turns
 * it into a 409). A Mongoose `ValidationError` propagates as it is (400 VALIDATION_FAILED).
 */
@Injectable()
export class OrganizationsRepository {
  constructor(@InjectModel(Organization.name) private readonly organizationModel: Model<Organization>) {}

  async create(input: CreateOrganizationInput, session?: ClientSession): Promise<OrganizationRecord> {
    try {
      const created = await new this.organizationModel({ name: input.name, slug: input.slug }).save({ session });
      return toOrganizationRecord(created.toObject<OrganizationStored>());
    } catch (error) {
      throw toDuplicateKeyError(error);
    }
  }

  async findById(id: string, session?: ClientSession): Promise<OrganizationRecord | null> {
    const found = await this.organizationModel.findById(id, undefined, { session }).lean<OrganizationStored>().exec();
    return found === null ? null : toOrganizationRecord(found);
  }

  /** The slug is compared in its stored form (trimmed, lowercase). */
  async findBySlug(slug: string): Promise<OrganizationRecord | null> {
    const found = await this.organizationModel
      .findOne({ slug: slug.trim().toLowerCase() })
      .lean<OrganizationStored>()
      .exec();
    return found === null ? null : toOrganizationRecord(found);
  }
}

/** Copies only the known fields, so no internal key (`_id`, `$__`...) leaves the repository. */
function toOrganizationRecord(stored: OrganizationStored): OrganizationRecord {
  return {
    id: stored._id.toHexString(),
    name: stored.name,
    slug: stored.slug,
    status: stored.status,
    createdAt: stored.createdAt,
    updatedAt: stored.updatedAt,
  };
}
