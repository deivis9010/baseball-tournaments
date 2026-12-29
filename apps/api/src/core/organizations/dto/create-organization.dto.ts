import {
  type CreateOrganizationRequest,
  ORGANIZATION_LIMITS,
  ORGANIZATION_SLUG_PATTERN,
} from '@baseball-tournaments/contracts/core';
import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, Matches } from 'class-validator';
import { MaxTextLength, MinTextLength } from '../../../common/validation/text-length.decorator';
import { Trim } from '../../../common/validation/trim.decorator';
import type { CreateOrganizationInput } from '../organizations.types';

/**
 * Body of `POST /api/organizations` (super admin only). The limits come from the contracts, like the
 * schema's, so the DTO and the database never disagree. Both fields are trimmed; the slug must already
 * be lowercase letters, digits and single hyphens (`matches`), so what is sent is what is stored.
 */
export class CreateOrganizationDto implements CreateOrganizationRequest {
  @ApiProperty({
    minLength: ORGANIZATION_LIMITS.name.minLength,
    maxLength: ORGANIZATION_LIMITS.name.maxLength,
    example: 'Fake League',
  })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxTextLength(ORGANIZATION_LIMITS.name.maxLength)
  readonly name!: string;

  @ApiProperty({
    minLength: ORGANIZATION_LIMITS.slug.minLength,
    maxLength: ORGANIZATION_LIMITS.slug.maxLength,
    pattern: ORGANIZATION_SLUG_PATTERN.source,
    example: 'fake-league',
  })
  @Trim()
  @IsString()
  @MinTextLength(ORGANIZATION_LIMITS.slug.minLength)
  @MaxTextLength(ORGANIZATION_LIMITS.slug.maxLength)
  @Matches(ORGANIZATION_SLUG_PATTERN)
  readonly slug!: string;
}

export function toCreateOrganizationInput(dto: CreateOrganizationDto): CreateOrganizationInput {
  return { name: dto.name, slug: dto.slug };
}
