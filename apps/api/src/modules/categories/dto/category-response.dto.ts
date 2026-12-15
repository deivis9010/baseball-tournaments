import type { CategoryResponse } from '@baseball-tournaments/contracts/baseball';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { CategoryRecord } from '../categories.types';

/** OpenAPI description of `CategoryResponse`: only public fields, dates as ISO 8601 strings in UTC. */
export class CategoryResponseDto implements CategoryResponse {
  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a7b' })
  readonly id!: string;

  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a70', description: 'The organization (league).' })
  readonly leagueId!: string;

  @ApiProperty()
  readonly name!: string;

  @ApiPropertyOptional()
  readonly slug?: string;

  @ApiPropertyOptional()
  readonly description?: string;

  @ApiProperty()
  readonly active!: boolean;

  @ApiProperty({ format: 'date-time' })
  readonly createdAt!: string;

  @ApiProperty({ format: 'date-time' })
  readonly updatedAt!: string;
}

/** Builds the response field by field, so a field added to the record is not exposed by accident. */
export function toCategoryResponse(record: CategoryRecord): CategoryResponse {
  return {
    id: record.id,
    leagueId: record.leagueId,
    name: record.name,
    ...(record.slug === undefined ? {} : { slug: record.slug }),
    ...(record.description === undefined ? {} : { description: record.description }),
    active: record.active,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}
