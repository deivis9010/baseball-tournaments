import { type GeoLocation, VENUE_LIMITS } from '@baseball-tournaments/contracts/baseball';
import { ApiProperty } from '@nestjs/swagger';
import { IsNumber, Max, Min } from 'class-validator';

/** Only finite numbers: `NaN` and `Infinity` are no coordinate. A string is rejected, never converted. */
const FINITE = { allowNaN: false, allowInfinity: false } as const;

/**
 * `location` of a venue, always whole: both coordinates are required, in decimal degrees, inside the
 * inclusive ranges of `VENUE_LIMITS` (`0` is a valid value). An unknown key → 400 (whitelist).
 */
export class GeoLocationDto implements GeoLocation {
  @ApiProperty({ minimum: VENUE_LIMITS.latitude.min, maximum: VENUE_LIMITS.latitude.max, example: 20.97 })
  @IsNumber(FINITE)
  @Min(VENUE_LIMITS.latitude.min)
  @Max(VENUE_LIMITS.latitude.max)
  readonly latitude!: number;

  @ApiProperty({ minimum: VENUE_LIMITS.longitude.min, maximum: VENUE_LIMITS.longitude.max, example: -89.62 })
  @IsNumber(FINITE)
  @Min(VENUE_LIMITS.longitude.min)
  @Max(VENUE_LIMITS.longitude.max)
  readonly longitude!: number;
}

/** A plain copy of a validated location, so the DTO instance never reaches the service. */
export function toGeoLocation(dto: GeoLocationDto): GeoLocation {
  return { latitude: dto.latitude, longitude: dto.longitude };
}
