import type { UpdateVenueRequest } from '@baseball-tournaments/contracts/baseball';
import { ApiPropertyOptional, OmitType, PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsBoolean, IsObject, IsOptional, ValidateNested } from 'class-validator';
import { assertAtLeastOneField } from '../../../common/validation/at-least-one-field';
import { IsOptionalButNotNull } from '../../../common/validation/is-optional-but-not-null.decorator';
import type { UpdateVenueInput } from '../venues.types';
import { CreateVenueDto } from './create-venue.dto';
import { GeoLocationDto, toGeoLocation } from './geo-location.dto';

/**
 * Body of `PATCH /api/organizations/:organizationId/venues/:id`: `name` and `address` of
 * `CreateVenueDto`, optional with the same validators, plus `location` and `active` (`false`
 * deactivates, `true` reactivates). A missing field keeps its value. An empty (after trim) `address`
 * removes it and `location: null` removes the location; `null` is rejected for every other field. A
 * body without any field is rejected by `toUpdateVenueInput`.
 *
 * `location` is declared here, not inherited: the inherited one rejects `null`, and class-validator
 * would add its validators to any redeclared ones.
 */
export class UpdateVenueDto
  extends PartialType(OmitType(CreateVenueDto, ['location'] as const), { skipNullProperties: false })
  implements UpdateVenueRequest
{
  @ApiPropertyOptional({ type: GeoLocationDto, nullable: true, description: '`null` removes the location.' })
  // `@IsOptional` skips `null` too: here `null` means "remove the location".
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => GeoLocationDto)
  readonly location?: GeoLocationDto | null;

  @ApiPropertyOptional({ description: '`false` deactivates the venue, `true` reactivates it.' })
  @IsOptionalButNotNull()
  @IsBoolean()
  readonly active?: boolean;
}

/** Every field a PATCH may change; `toUpdateVenueInput` requires at least one of them. */
const UPDATABLE_FIELDS = ['name', 'address', 'location', 'active'] as const satisfies readonly (keyof UpdateVenueDto)[];

/**
 * The service input of a validated body: only the defined fields, an empty `address` as `null`
 * ("remove the field"), `location: null` as it is. A body with no field → 400 VALIDATION_FAILED
 * (`atLeastOneField`).
 */
export function toUpdateVenueInput(dto: UpdateVenueDto): UpdateVenueInput {
  assertAtLeastOneField(dto, UPDATABLE_FIELDS);
  const { location } = dto;
  return {
    ...(dto.name === undefined ? {} : { name: dto.name }),
    ...(dto.address === undefined ? {} : { address: dto.address === '' ? null : dto.address }),
    ...(location === undefined ? {} : { location: location === null ? null : toGeoLocation(location) }),
    ...(dto.active === undefined ? {} : { active: dto.active }),
  };
}
