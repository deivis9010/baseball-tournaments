import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import { toDuplicateKeyError } from '../../common/database/duplicate-key-error';
import { type Page, type PageRequest, skipFor } from '../../common/database/page';
import { Example, type ExampleStored } from './schemas/example.schema';

/** An example as the rest of the app sees it: a plain object, `id` as a string, no Mongoose types. */
export interface ExampleRecord {
  readonly id: string;
  readonly name: string;
  readonly description?: string;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface CreateExampleInput {
  readonly name: string;
  readonly description?: string;
}

/** Fields to change; a missing key keeps its value. */
export type UpdateExampleInput = Partial<CreateExampleInput>;

/** Newest first; `_id` breaks ties of the same millisecond, so pages never overlap or skip. */
const DEFAULT_SORT = { createdAt: -1, _id: -1 } as const;

/**
 * Queries of the `examples` collection. Ids arrive as strings already validated by
 * `ParseObjectIdPipe`. It returns plain `ExampleRecord`s, never documents.
 *
 * Errors: a missing id → `null` / `false`. A duplicate `name` → `DuplicateKeyError` (the service
 * turns it into a 409 with its code). A Mongoose `ValidationError` (a value the DTO let through but
 * the schema rejects) propagates as it is; the global filter answers 400 VALIDATION_FAILED.
 */
@Injectable()
export class ExampleRepository {
  constructor(@InjectModel(Example.name) private readonly exampleModel: Model<Example>) {}

  async create(input: CreateExampleInput): Promise<ExampleRecord> {
    try {
      const created = await this.exampleModel.create(input);
      return toExampleRecord(created.toObject<ExampleStored>());
    } catch (error) {
      throw toDuplicateKeyError(error);
    }
  }

  async findById(id: string): Promise<ExampleRecord | null> {
    const found = await this.exampleModel.findById(id).lean<ExampleStored>().exec();
    return found === null ? null : toExampleRecord(found);
  }

  async findPage(request: PageRequest): Promise<Page<ExampleRecord>> {
    const [found, total] = await Promise.all([
      this.exampleModel
        .find()
        .sort(DEFAULT_SORT)
        .skip(skipFor(request))
        .limit(request.limit)
        .lean<ExampleStored[]>()
        .exec(),
      this.exampleModel.countDocuments().exec(),
    ]);
    return { items: found.map(toExampleRecord), total };
  }

  /** Runs the schema validators on the changed fields and returns the updated record. */
  async update(id: string, patch: UpdateExampleInput): Promise<ExampleRecord | null> {
    try {
      const updated = await this.exampleModel
        .findByIdAndUpdate(id, { $set: patch }, { returnDocument: 'after', runValidators: true })
        .lean<ExampleStored>()
        .exec();
      return updated === null ? null : toExampleRecord(updated);
    } catch (error) {
      throw toDuplicateKeyError(error);
    }
  }

  /** True when the example existed and was deleted. */
  async delete(id: string): Promise<boolean> {
    const { deletedCount } = await this.exampleModel.deleteOne({ _id: id }).exec();
    return deletedCount === 1;
  }
}

/** Copies only the known fields, so no internal key (`_id`, `$__`...) leaves the repository. */
function toExampleRecord(stored: ExampleStored): ExampleRecord {
  return {
    id: stored._id.toHexString(),
    name: stored.name,
    ...(stored.description === undefined ? {} : { description: stored.description }),
    createdAt: stored.createdAt,
    updatedAt: stored.updatedAt,
  };
}
