import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { ClientSession, Model } from 'mongoose';
import { toDuplicateKeyError } from '../../common/database/duplicate-key-error';
import { type Page, type PageRequest, skipFor } from '../../common/database/page';
import type { CreateOrganizationInput, OrganizationRecord, UpdateOrganizationInput } from './organizations.types';
import { Organization, type OrganizationStored } from './schemas/organization.schema';

/** Oldest first; `_id` breaks ties of the same millisecond, so pages never overlap or skip. */
const DEFAULT_SORT = { createdAt: 1, _id: 1 } as const;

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

  /**
   * Sets the fields of `patch` (`$set`, with the schema validators) and returns the updated
   * organization, or `null` when there is none with `id`. A slug already taken by another organization
   * → `DuplicateKeyError`.
   */
  async update(
    id: string,
    patch: UpdateOrganizationInput,
    session?: ClientSession,
  ): Promise<OrganizationRecord | null> {
    const set: Partial<Pick<Organization, 'name' | 'slug'>> = {};
    if (patch.name !== undefined) set.name = patch.name;
    if (patch.slug !== undefined) set.slug = patch.slug;
    try {
      const updated = await this.organizationModel
        .findByIdAndUpdate(id, { $set: set }, { returnDocument: 'after', runValidators: true, session })
        .lean<OrganizationStored>()
        .exec();
      return updated === null ? null : toOrganizationRecord(updated);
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

  /** One page of every organization, whatever its status (platform administration). */
  async findPage(request: PageRequest): Promise<Page<OrganizationRecord>> {
    const [found, total] = await Promise.all([
      this.organizationModel
        .find()
        .sort(DEFAULT_SORT)
        .skip(skipFor(request))
        .limit(request.limit)
        .lean<OrganizationStored[]>()
        .exec(),
      this.organizationModel.countDocuments().exec(),
    ]);
    return { items: found.map(toOrganizationRecord), total };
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
