import type { UmpireResponse } from '@baseball-tournaments/contracts/baseball';
import { ApiProperty } from '@nestjs/swagger';
import type { UmpireRecord } from '../umpires.types';

/** OpenAPI description of `UmpireResponse`: only public fields, dates as ISO 8601 strings in UTC. */
export class UmpireResponseDto implements UmpireResponse {
  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a7b' })
  readonly id!: string;

  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a70', description: 'The organization (league).' })
  readonly leagueId!: string;

  @ApiProperty()
  readonly name!: string;

  @ApiProperty()
  readonly active!: boolean;

  @ApiProperty({ format: 'date-time' })
  readonly createdAt!: string;

  @ApiProperty({ format: 'date-time' })
  readonly updatedAt!: string;
}

/** Builds the response field by field, so a field added to the record is not exposed by accident. */
export function toUmpireResponse(record: UmpireRecord): UmpireResponse {
  return {
    id: record.id,
    leagueId: record.leagueId,
    name: record.name,
    active: record.active,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}
