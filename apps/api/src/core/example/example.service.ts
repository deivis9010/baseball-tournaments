import { HttpStatus, Injectable } from '@nestjs/common';
import { DuplicateKeyError } from '../../common/database/duplicate-key-error';
import type { PageRequest } from '../../common/database/page';
import type { PaginatedResponse } from '../../common/dto/paginated-response';
import { AppError } from '../../common/errors/app-error';
import { ERROR_CODES } from '../../common/errors/error-codes';
import type { CreateExampleDto } from './dto/create-example.dto';
import { type ExampleResponse, toExampleResponse } from './dto/example-response.dto';
import type { UpdateExampleDto } from './dto/update-example.dto';
import {
  type CreateExampleInput,
  type ExampleRecord,
  ExampleRepository,
  type UpdateExampleInput,
} from './example.repository';

/**
 * Business rules of the reference `example` resource. It knows nothing about HTTP or Mongoose: it
 * takes validated DTOs and string ids, returns response objects and throws `AppError` with a code.
 *
 * Errors: a missing id → 404 EXAMPLE_NOT_FOUND. A duplicate `name` (`DuplicateKeyError` from the
 * repository) → 409 EXAMPLE_NAME_TAKEN, without the driver error as `cause` (it holds the value).
 * Any other error propagates unchanged to the global filter.
 */
@Injectable()
export class ExampleService {
  constructor(private readonly repository: ExampleRepository) {}

  async create(dto: CreateExampleDto): Promise<ExampleResponse> {
    try {
      const created = await this.repository.create(toCreateInput(dto));
      return toExampleResponse(created);
    } catch (error) {
      throw toNameTaken(error);
    }
  }

  async findById(id: string): Promise<ExampleResponse> {
    const found = await this.repository.findById(id);
    if (found === null) throw notFound();
    return toExampleResponse(found);
  }

  async findPage(request: PageRequest): Promise<PaginatedResponse<ExampleResponse>> {
    const { items, total } = await this.repository.findPage(request);
    return { items: items.map(toExampleResponse), total, page: request.page, limit: request.limit };
  }

  async update(id: string, dto: UpdateExampleDto): Promise<ExampleResponse> {
    let updated: ExampleRecord | null;
    try {
      updated = await this.repository.update(id, toUpdateInput(dto));
    } catch (error) {
      throw toNameTaken(error);
    }
    if (updated === null) throw notFound();
    return toExampleResponse(updated);
  }

  async delete(id: string): Promise<void> {
    const deleted = await this.repository.delete(id);
    if (!deleted) throw notFound();
  }
}

/**
 * Copies only the known fields and drops the ones left `undefined`: DTO class fields exist on the
 * instance even when the body omits them, and a `$set` with `undefined` must not touch the document.
 */
function toUpdateInput(dto: UpdateExampleDto): UpdateExampleInput {
  return {
    ...(dto.name === undefined ? {} : { name: dto.name }),
    ...(dto.description === undefined ? {} : { description: dto.description }),
  };
}

function toCreateInput(dto: CreateExampleDto): CreateExampleInput {
  return { name: dto.name, ...(dto.description === undefined ? {} : { description: dto.description }) };
}

function notFound(): AppError {
  return new AppError(ERROR_CODES.EXAMPLE_NOT_FOUND, HttpStatus.NOT_FOUND);
}

/** A 409 for a duplicate name; any other error as it is. */
function toNameTaken(error: unknown): unknown {
  return error instanceof DuplicateKeyError ? new AppError(ERROR_CODES.EXAMPLE_NAME_TAKEN, HttpStatus.CONFLICT) : error;
}
