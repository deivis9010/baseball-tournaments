import type { ExampleResponse } from '@baseball-tournaments/contracts/core';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { ExampleRecord } from '../example.types';

/**
 * OpenAPI description of `ExampleResponse` from the contracts package (the service returns plain
 * objects of that shape): only public fields, dates as ISO 8601 strings in UTC.
 */
export class ExampleResponseDto implements ExampleResponse {
  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a7b' })
  readonly id!: string;

  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a70' })
  readonly organizationId!: string;

  @ApiProperty()
  readonly name!: string;

  @ApiPropertyOptional()
  readonly description?: string;

  @ApiProperty({ format: 'date-time' })
  readonly createdAt!: string;

  @ApiProperty({ format: 'date-time' })
  readonly updatedAt!: string;
}

/**
 * Builds the response field by field, so a field added to the record is not exposed until it is
 * added here on purpose.
 */
export function toExampleResponse(record: ExampleRecord): ExampleResponse {
  return {
    id: record.id,
    organizationId: record.organizationId,
    name: record.name,
    ...(record.description === undefined ? {} : { description: record.description }),
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}
