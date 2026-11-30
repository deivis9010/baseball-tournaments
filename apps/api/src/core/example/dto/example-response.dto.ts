import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { ExampleRecord } from '../example.repository';

/** An example as the API returns it: only public fields, dates as ISO 8601 strings in UTC. */
export interface ExampleResponse {
  readonly id: string;
  readonly name: string;
  readonly description?: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** OpenAPI description of `ExampleResponse` (the service returns plain objects of that shape). */
export class ExampleResponseDto implements ExampleResponse {
  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a7b' })
  readonly id!: string;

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
    name: record.name,
    ...(record.description === undefined ? {} : { description: record.description }),
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}
