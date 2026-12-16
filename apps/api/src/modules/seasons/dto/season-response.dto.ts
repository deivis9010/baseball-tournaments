import { SEASON_STATUSES, type SeasonResponse, type SeasonStatus } from '@baseball-tournaments/contracts/baseball';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { SeasonRecord } from '../seasons.types';

/** OpenAPI description of `SeasonResponse`: only public fields, dates as ISO 8601 strings in UTC. */
export class SeasonResponseDto implements SeasonResponse {
  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a7b' })
  readonly id!: string;

  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a70', description: 'The organization (league).' })
  readonly leagueId!: string;

  @ApiPropertyOptional({ description: 'Optional label; absent when the season has none.' })
  readonly name?: string;

  @ApiProperty({ type: 'integer', example: 2026 })
  readonly year!: number;

  @ApiProperty({ enum: Object.values(SEASON_STATUSES) })
  readonly status!: SeasonStatus;

  @ApiProperty({ format: 'date-time' })
  readonly createdAt!: string;

  @ApiProperty({ format: 'date-time' })
  readonly updatedAt!: string;
}

/** Builds the response field by field, so a field added to the record is not exposed by accident. */
export function toSeasonResponse(record: SeasonRecord): SeasonResponse {
  return {
    id: record.id,
    leagueId: record.leagueId,
    ...(record.name === undefined ? {} : { name: record.name }),
    year: record.year,
    status: record.status,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}
