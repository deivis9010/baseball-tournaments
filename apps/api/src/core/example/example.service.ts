import { HttpStatus, Injectable } from '@nestjs/common';
import { DuplicateKeyError } from '../../common/database/duplicate-key-error';
import type { PageRequest } from '../../common/database/page';
import type { PaginatedResponse } from '../../common/dto/paginated-response';
import { AppError } from '../../common/errors/app-error';
import { ERROR_CODES } from '../../common/errors/error-codes';
import { type ExampleResponse, toExampleResponse } from './dto/example-response.dto';
import { ExampleRepository } from './example.repository';
import type { CreateExampleInput, ExampleRecord, UpdateExampleInput } from './example.types';

/**
 * Business rules of the reference `example` resource. It knows nothing about HTTP or Mongoose: it
 * takes plain inputs (the controller maps the validated DTOs to them) and string ids, returns
 * response objects and throws `AppError` with a code.
 *
 * Errors: a missing id → 404 EXAMPLE_NOT_FOUND. A duplicate `name` (`DuplicateKeyError` from the
 * repository) → 409 EXAMPLE_NAME_TAKEN, without the driver error as `cause` (it holds the value).
 * Any other error propagates unchanged to the global filter.
 */
@Injectable()
export class ExampleService {
  constructor(private readonly repository: ExampleRepository) {}

  async create(input: CreateExampleInput): Promise<ExampleResponse> {
    try {
      const created = await this.repository.create(input);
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

  async update(id: string, input: UpdateExampleInput): Promise<ExampleResponse> {
    let updated: ExampleRecord | null;
    try {
      updated = await this.repository.update(id, input);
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

function notFound(): AppError {
  return new AppError(ERROR_CODES.EXAMPLE_NOT_FOUND, HttpStatus.NOT_FOUND);
}

/** A 409 for a duplicate name; any other error as it is. */
function toNameTaken(error: unknown): unknown {
  return error instanceof DuplicateKeyError ? new AppError(ERROR_CODES.EXAMPLE_NAME_TAKEN, HttpStatus.CONFLICT) : error;
}
