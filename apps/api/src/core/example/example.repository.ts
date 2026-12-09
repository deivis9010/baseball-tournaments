import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Model, UpdateQuery } from 'mongoose';
import { toDuplicateKeyError } from '../../common/database/duplicate-key-error';
import { type Page, type PageRequest, skipFor } from '../../common/database/page';
import type { CreateExampleData, ExampleRecord, UpdateExampleInput } from './example.types';
import { Example, type ExampleStored } from './schemas/example.schema';

/** Newest first; `_id` breaks ties of the same millisecond, so pages never overlap or skip. */
const DEFAULT_SORT = { createdAt: -1, _id: -1 } as const;

/**
 * Queries of the `examples` collection. Ids arrive as strings already validated (`ParseObjectIdPipe`
 * and the access policy guard). It returns plain `ExampleRecord`s, never documents.
 *
 * Scoping (OWASP A01): every query filters by `organizationId`, so an example of another
 * organization looks missing (the service answers 404, never 403, and reveals nothing about it).
 *
 * Errors: a missing id → `null` / `false`. A duplicate `name` in the organization → `DuplicateKeyError` (the service
 * turns it into a 409 with its code). A Mongoose `ValidationError` (a value the DTO let through but
 * the schema rejects) propagates as it is; the global filter answers 400 VALIDATION_FAILED.
 */
@Injectable()
export class ExampleRepository {
  constructor(@InjectModel(Example.name) private readonly exampleModel: Model<Example>) {}

  async create(data: CreateExampleData): Promise<ExampleRecord> {
    try {
      const created = await this.exampleModel.create({ ...data });
      return toExampleRecord(created.toObject<ExampleStored>());
    } catch (error) {
      throw toDuplicateKeyError(error);
    }
  }

  async findById(organizationId: string, id: string): Promise<ExampleRecord | null> {
    const found = await this.exampleModel.findOne({ _id: id, organizationId }).lean<ExampleStored>().exec();
    return found === null ? null : toExampleRecord(found);
  }

  async findPage(organizationId: string, request: PageRequest): Promise<Page<ExampleRecord>> {
    const [found, total] = await Promise.all([
      this.exampleModel
        .find({ organizationId })
        .sort(DEFAULT_SORT)
        .skip(skipFor(request))
        .limit(request.limit)
        .lean<ExampleStored[]>()
        .exec(),
      this.exampleModel.countDocuments({ organizationId }).exec(),
    ]);
    return { items: found.map(toExampleRecord), total };
  }

  /**
   * Sets the given fields, removes (`$unset`) the ones that are `null`, runs the schema validators on
   * the changed fields and returns the updated record.
   */
  async update(organizationId: string, id: string, patch: UpdateExampleInput): Promise<ExampleRecord | null> {
    try {
      const updated = await this.exampleModel
        .findOneAndUpdate({ _id: id, organizationId }, toUpdateQuery(patch), {
          returnDocument: 'after',
          runValidators: true,
        })
        .lean<ExampleStored>()
        .exec();
      return updated === null ? null : toExampleRecord(updated);
    } catch (error) {
      throw toDuplicateKeyError(error);
    }
  }

  /** True when the example existed in the organization and was deleted. */
  async delete(organizationId: string, id: string): Promise<boolean> {
    const { deletedCount } = await this.exampleModel.deleteOne({ _id: id, organizationId }).exec();
    return deletedCount === 1;
  }
}

/**
 * `$set` for the fields with a value, `$unset` for the ones that are `null` (remove), nothing for the
 * absent ones (keep). An empty operator is left out, since MongoDB rejects some empty ones.
 */
function toUpdateQuery(patch: UpdateExampleInput): UpdateQuery<Example> {
  const set: Partial<Example> = {};
  const unset: Partial<Record<keyof Example, 1>> = {};
  if (patch.name !== undefined) set.name = patch.name;
  if (patch.description === null) unset.description = 1;
  else if (patch.description !== undefined) set.description = patch.description;
  return {
    ...(Object.keys(set).length > 0 ? { $set: set } : {}),
    ...(Object.keys(unset).length > 0 ? { $unset: unset } : {}),
  };
}

/** Copies only the known fields, so no internal key (`_id`, `$__`...) leaves the repository. */
function toExampleRecord(stored: ExampleStored): ExampleRecord {
  return {
    id: stored._id.toHexString(),
    organizationId: stored.organizationId.toHexString(),
    name: stored.name,
    ...(stored.description === undefined ? {} : { description: stored.description }),
    createdAt: stored.createdAt,
    updatedAt: stored.updatedAt,
  };
}
