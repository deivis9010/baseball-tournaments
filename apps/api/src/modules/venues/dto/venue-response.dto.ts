import type { VenueResponse } from '@baseball-tournaments/contracts/baseball';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { VenueRecord } from '../venues.types';
import { GeoLocationDto } from './geo-location.dto';

/** OpenAPI description of `VenueResponse`: only public fields, dates as ISO 8601 strings in UTC. */
export class VenueResponseDto implements VenueResponse {
  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a7b' })
  readonly id!: string;

  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a70', description: 'The organization (league).' })
  readonly leagueId!: string;

  @ApiProperty()
  readonly name!: string;

  @ApiPropertyOptional()
  readonly address?: string;

  @ApiPropertyOptional({ type: GeoLocationDto })
  readonly location?: GeoLocationDto;

  @ApiProperty()
  readonly active!: boolean;

  @ApiProperty({ format: 'date-time' })
  readonly createdAt!: string;

  @ApiProperty({ format: 'date-time' })
  readonly updatedAt!: string;
}

/** Builds the response field by field, so a field added to the record is not exposed by accident. */
export function toVenueResponse(record: VenueRecord): VenueResponse {
  const { location } = record;
  return {
    id: record.id,
    leagueId: record.leagueId,
    name: record.name,
    ...(record.address === undefined ? {} : { address: record.address }),
    ...(location === undefined ? {} : { location: { latitude: location.latitude, longitude: location.longitude } }),
    active: record.active,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}
