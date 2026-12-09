import { ERROR_CODES, type ExampleResponse, type PaginatedResponse } from '@baseball-tournaments/contracts/core';
import { HttpStatus, Injectable } from '@nestjs/common';
import { DuplicateKeyError } from '../../common/database/duplicate-key-error';
import type { PageRequest } from '../../common/database/page';
import { AppError } from '../../common/errors/app-error';
import { toExampleResponse } from './dto/example-response.dto';
import { ExampleRepository } from './example.repository';
import type { CreateExampleInput, ExampleRecord, UpdateExampleInput } from './example.types';

/**
 * Business rules of the reference `example` resource. It knows nothing about HTTP or Mongoose: it
 * takes plain inputs (the controller maps the validated DTOs to them) and string ids, returns
 * response objects and throws `AppError` with a code.
 *
 * Every method takes the organization of the route first and passes it to every query: an example is
 * created in that organization and only read, changed or deleted there (OWASP A01). An example of
 * another organization is therefore the same 404 as a missing one. Whether the caller may act in the
 * organization is decided before, by the access policy of the route.
 *
 * Errors: a missing id (or one of another organization) → 404 EXAMPLE_NOT_FOUND. A duplicate `name`
 * in the organization (`DuplicateKeyError` from the repository) → 409 EXAMPLE_NAME_TAKEN, without the driver error as `cause` (it holds the value).
 * Any other error propagates unchanged to the global filter.
 */
@Injectable()
export class ExampleService {
  constructor(private readonly repository: ExampleRepository) {}

  async create(organizationId: string, input: CreateExampleInput): Promise<ExampleResponse> {
    try {
      const created = await this.repository.create({ ...input, organizationId });
      return toExampleResponse(created);
    } catch (error) {
      throw toNameTaken(error);
    }
  }

  async findById(organizationId: string, id: string): Promise<ExampleResponse> {
    const found = await this.repository.findById(organizationId, id);
    if (found === null) throw notFound();
    return toExampleResponse(found);
  }

  async findPage(organizationId: string, request: PageRequest): Promise<PaginatedResponse<ExampleResponse>> {
    const { items, total } = await this.repository.findPage(organizationId, request);
    return { items: items.map(toExampleResponse), total, page: request.page, limit: request.limit };
  }

  async update(organizationId: string, id: string, input: UpdateExampleInput): Promise<ExampleResponse> {
    let updated: ExampleRecord | null;
    try {
      updated = await this.repository.update(organizationId, id, input);
    } catch (error) {
      throw toNameTaken(error);
    }
    if (updated === null) throw notFound();
    return toExampleResponse(updated);
  }

  async delete(organizationId: string, id: string): Promise<void> {
    const deleted = await this.repository.delete(organizationId, id);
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
