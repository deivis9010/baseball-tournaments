import { type CreateVenueRequest, VENUE_LIMITS } from '@baseball-tournaments/contracts/baseball';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsNotEmpty, IsObject, IsString, ValidateNested } from 'class-validator';
import { MaxTextLength } from '../../../common/validation/text-length.decorator';
import { IsOptionalButNotNull } from '../../../common/validation/is-optional-but-not-null.decorator';
import { Trim } from '../../../common/validation/trim.decorator';
import type { CreateVenueInput } from '../venues.types';
import { GeoLocationDto, toGeoLocation } from './geo-location.dto';

/**
 * Body of `POST /api/organizations/:organizationId/venues`. Limits come from the contracts, so the DTO,
 * the schema and the web forms agree. Strings are trimmed before validation, so a name of only spaces
 * fails `isNotEmpty`. `address` and `location` may be omitted but not `null`; an empty address (only
 * spaces included) means "none" (see `toCreateVenueInput`). `location` is validated as a whole object.
 */
export class CreateVenueDto implements CreateVenueRequest {
  @ApiProperty({
    minLength: VENUE_LIMITS.name.minLength,
    maxLength: VENUE_LIMITS.name.maxLength,
    example: 'Fake Ballpark',
  })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxTextLength(VENUE_LIMITS.name.maxLength)
  readonly name!: string;

  @ApiPropertyOptional({ maxLength: VENUE_LIMITS.address.maxLength, description: 'Empty → no address.' })
  @Trim()
  @IsOptionalButNotNull()
  @IsString()
  @MaxTextLength(VENUE_LIMITS.address.maxLength)
  readonly address?: string;

  @ApiPropertyOptional({ type: GeoLocationDto, description: 'Both coordinates together.' })
  @IsOptionalButNotNull()
  @IsObject()
  @ValidateNested()
  @Type(() => GeoLocationDto)
  readonly location?: GeoLocationDto;
}

/** The service input of a validated body. An omitted or empty `address` and an omitted `location` stay absent. */
export function toCreateVenueInput(dto: CreateVenueDto): CreateVenueInput {
  return {
    name: dto.name,
    ...(dto.address === undefined || dto.address === '' ? {} : { address: dto.address }),
    ...(dto.location === undefined ? {} : { location: toGeoLocation(dto.location) }),
  };
}
