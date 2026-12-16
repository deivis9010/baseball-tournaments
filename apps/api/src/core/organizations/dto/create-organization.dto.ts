import type { CreateOrganizationRequest } from '@baseball-tournaments/contracts/core';
import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, Matches } from 'class-validator';
import { MaxTextLength, MinTextLength } from '../../../common/validation/text-length.decorator';
import { Trim } from '../../../common/validation/trim.decorator';
import type { CreateOrganizationInput } from '../organizations.types';
import {
  ORGANIZATION_NAME_MAX_LENGTH,
  ORGANIZATION_SLUG_MAX_LENGTH,
  ORGANIZATION_SLUG_MIN_LENGTH,
  ORGANIZATION_SLUG_PATTERN,
} from '../schemas/organization.schema';

/**
 * Body of `POST /api/organizations` (super admin only). The limits come from the schema, so the DTO
 * and the database never disagree. Both fields are trimmed; the slug must already be lowercase
 * letters, digits and single hyphens (`matches`), so what is sent is what is stored.
 */
export class CreateOrganizationDto implements CreateOrganizationRequest {
  @ApiProperty({ minLength: 1, maxLength: ORGANIZATION_NAME_MAX_LENGTH, example: 'Fake League' })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxTextLength(ORGANIZATION_NAME_MAX_LENGTH)
  readonly name!: string;

  @ApiProperty({
    minLength: ORGANIZATION_SLUG_MIN_LENGTH,
    maxLength: ORGANIZATION_SLUG_MAX_LENGTH,
    pattern: ORGANIZATION_SLUG_PATTERN.source,
    example: 'fake-league',
  })
  @Trim()
  @IsString()
  @MinTextLength(ORGANIZATION_SLUG_MIN_LENGTH)
  @MaxTextLength(ORGANIZATION_SLUG_MAX_LENGTH)
  @Matches(ORGANIZATION_SLUG_PATTERN)
  readonly slug!: string;
}

export function toCreateOrganizationInput(dto: CreateOrganizationDto): CreateOrganizationInput {
  return { name: dto.name, slug: dto.slug };
}
