import type { CreateMembershipRequest, MembershipScope } from '@baseball-tournaments/contracts/core';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsMongoId, IsNotEmpty, IsString, Matches, ValidateNested } from 'class-validator';
import { MaxTextLength } from '../../../common/validation/text-length.decorator';
import { IsOptionalButNotNull } from '../../../common/validation/is-optional-but-not-null.decorator';
import { Trim } from '../../../common/validation/trim.decorator';
import type { CreateMembershipInput } from '../organizations.types';
import { MEMBERSHIP_SCOPE_ID_PATTERN, MEMBERSHIP_SCOPE_TYPE_PATTERN } from '../schemas/membership.schema';

/** Longest role the DTO lets through; the service then checks it is registered (`isOrganizationRole`). */
const MEMBERSHIP_ROLE_MAX_LENGTH = 32;

/** `scope` of a new membership: `{ type, id }`, both short identifiers (patterns of the schema). */
export class MembershipScopeBodyDto implements MembershipScope {
  @ApiProperty({ pattern: MEMBERSHIP_SCOPE_TYPE_PATTERN.source, example: 'team' })
  @IsString()
  @Matches(MEMBERSHIP_SCOPE_TYPE_PATTERN)
  readonly type!: string;

  @ApiProperty({ pattern: MEMBERSHIP_SCOPE_ID_PATTERN.source, example: '665f1c2e8a1b2c3d4e5f6a7c' })
  @IsString()
  @Matches(MEMBERSHIP_SCOPE_ID_PATTERN)
  readonly id!: string;
}

/**
 * Body of `POST /api/organizations/:organizationId/memberships` (super admin only). The organization
 * comes from the path. `role` is opaque here: the service checks it against the roles registered by
 * the app and answers 400 VALIDATION_FAILED on `role` with the constraint `isOrganizationRole`.
 * `scope` may be omitted but not `null`; unknown keys inside it are rejected too.
 */
export class CreateMembershipDto implements CreateMembershipRequest {
  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a7b' })
  @IsMongoId()
  readonly userId!: string;

  @ApiProperty({ description: 'A role registered by the app.', maxLength: MEMBERSHIP_ROLE_MAX_LENGTH })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxTextLength(MEMBERSHIP_ROLE_MAX_LENGTH)
  readonly role!: string;

  @ApiPropertyOptional({
    type: MembershipScopeBodyDto,
    description: 'Absent when the role covers the whole organization.',
  })
  @IsOptionalButNotNull()
  @ValidateNested()
  @Type(() => MembershipScopeBodyDto)
  readonly scope?: MembershipScopeBodyDto;
}

/** The service input of a validated body; ids lowercase, `scope` copied only when present. */
export function toCreateMembershipInput(dto: CreateMembershipDto): CreateMembershipInput {
  return {
    userId: dto.userId.toLowerCase(),
    role: dto.role,
    ...(dto.scope === undefined ? {} : { scope: { type: dto.scope.type, id: dto.scope.id } }),
  };
}
