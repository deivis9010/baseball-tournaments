import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { ClientSession, Model, UpdateQuery } from 'mongoose';
import { toDuplicateKeyError } from '../../common/database/duplicate-key-error';
import { type Page, type PageRequest, skipFor } from '../../common/database/page';
import { NAME_COLLATION } from '../league/name-collation';
import type { CategoryListFilter, CategoryRecord, CreateCategoryData, UpdateCategoryInput } from './categories.types';
import { Category, type CategoryStored } from './schemas/category.schema';

/** By name with `NAME_COLLATION` (case ignored, Spanish order); `_id` breaks ties, so pages never overlap or skip. */
const DEFAULT_SORT = { name: 1, _id: 1 } as const;

/**
 * Queries of the `categories` collection. Ids arrive as valid ObjectId strings. It returns plain
 * `CategoryRecord`s, never documents. Writes and the reads a transaction depends on accept an optional
 * `ClientSession`.
 *
 * Scoping (OWASP A01): every query filters by `leagueId`, so a category of another league looks
 * missing (the service answers 404).
 *
 * Name comparisons use `NAME_COLLATION`, the collation of the unique name index; writes need none (the
 * index enforces it), and the slug index stays binary.
 *
 * Errors: a missing id → `null` / `false`. A duplicate `name` or `slug` in the league →
 * `DuplicateKeyError` with the index fields (the service picks the 409 code from them). A Mongoose
 * `ValidationError` propagates as it is (400 VALIDATION_FAILED from the filter).
 */
@Injectable()
export class CategoriesRepository {
  constructor(@InjectModel(Category.name) private readonly categoryModel: Model<Category>) {}

  async create(data: CreateCategoryData, session?: ClientSession): Promise<CategoryRecord> {
    try {
      const created = await new this.categoryModel({
        leagueId: data.leagueId,
        name: data.name,
        ...(data.slug === undefined ? {} : { slug: data.slug }),
        ...(data.description === undefined ? {} : { description: data.description }),
      }).save({ session });
      return toCategoryRecord(created.toObject<CategoryStored>());
    } catch (error) {
      throw toDuplicateKeyError(error);
    }
  }

  async findById(leagueId: string, id: string, session?: ClientSession): Promise<CategoryRecord | null> {
    const found = await this.categoryModel
      .findOne({ _id: id, leagueId }, undefined, { session })
      .lean<CategoryStored>()
      .exec();
    return found === null ? null : toCategoryRecord(found);
  }

  async findPage(leagueId: string, filter: CategoryListFilter, request: PageRequest): Promise<Page<CategoryRecord>> {
    const query = {
      leagueId,
      ...(filter.active === undefined ? {} : { active: filter.active }),
    };
    const [found, total] = await Promise.all([
      this.categoryModel
        .find(query)
        .sort(DEFAULT_SORT)
        .collation(NAME_COLLATION)
        .skip(skipFor(request))
        .limit(request.limit)
        .lean<CategoryStored[]>()
        .exec(),
      this.categoryModel.countDocuments(query).exec(),
    ]);
    return { items: found.map(toCategoryRecord), total };
  }

  /**
   * Sets the given fields, removes (`$unset`) the ones that are `null`, runs the schema validators on
   * the changed fields and returns the updated record.
   */
  async update(
    leagueId: string,
    id: string,
    patch: UpdateCategoryInput,
    session?: ClientSession,
  ): Promise<CategoryRecord | null> {
    try {
      const updated = await this.categoryModel
        .findOneAndUpdate({ _id: id, leagueId }, toUpdateQuery(patch), {
          returnDocument: 'after',
          runValidators: true,
          session,
        })
        .lean<CategoryStored>()
        .exec();
      return updated === null ? null : toCategoryRecord(updated);
    } catch (error) {
      throw toDuplicateKeyError(error);
    }
  }

  /**
   * Only increases `revision` and returns the category, so the caller's transaction conflicts with any
   * other transaction that writes this category (a lock for the rest of the transaction).
   */
  async bumpRevision(leagueId: string, id: string, session?: ClientSession): Promise<CategoryRecord | null> {
    const updated = await this.categoryModel
      .findOneAndUpdate({ _id: id, leagueId }, { $inc: { revision: 1 } }, { returnDocument: 'after', session })
      .lean<CategoryStored>()
      .exec();
    return updated === null ? null : toCategoryRecord(updated);
  }

  /** True when the category existed in the league and was deleted. */
  async delete(leagueId: string, id: string, session?: ClientSession): Promise<boolean> {
    const { deletedCount } = await this.categoryModel.deleteOne({ _id: id, leagueId }, { session }).exec();
    return deletedCount === 1;
  }
}

/**
 * `$set` for the fields with a value, `$unset` for the ones that are `null`, nothing for the absent
 * ones. An empty operator is left out, since MongoDB rejects some empty ones.
 */
function toUpdateQuery(patch: UpdateCategoryInput): UpdateQuery<Category> {
  const set: Partial<Category> = {};
  const unset: Partial<Record<keyof Category, 1>> = {};
  if (patch.name !== undefined) set.name = patch.name;
  if (patch.active !== undefined) set.active = patch.active;
  if (patch.slug === null) unset.slug = 1;
  else if (patch.slug !== undefined) set.slug = patch.slug;
  if (patch.description === null) unset.description = 1;
  else if (patch.description !== undefined) set.description = patch.description;
  return {
    ...(Object.keys(set).length > 0 ? { $set: set } : {}),
    ...(Object.keys(unset).length > 0 ? { $unset: unset } : {}),
  };
}

/** Copies only the public fields, so no internal key (`_id`, `revision`...) leaves the repository. */
function toCategoryRecord(stored: CategoryStored): CategoryRecord {
  return {
    id: stored._id.toHexString(),
    leagueId: stored.leagueId.toHexString(),
    name: stored.name,
    ...(stored.slug === undefined ? {} : { slug: stored.slug }),
    ...(stored.description === undefined ? {} : { description: stored.description }),
    active: stored.active,
    createdAt: stored.createdAt,
    updatedAt: stored.updatedAt,
  };
}
