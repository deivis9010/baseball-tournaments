import type { CreateUserRequest } from '@baseball-tournaments/contracts/core';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEmail, IsString } from 'class-validator';
import { MaxTextLength } from '../../../common/validation/text-length.decorator';
import { IsOptionalButNotNull } from '../../../common/validation/is-optional-but-not-null.decorator';
import { Trim } from '../../../common/validation/trim.decorator';
import { USER_DISPLAY_NAME_MAX_LENGTH, USER_EMAIL_MAX_LENGTH } from '../schemas/user.schema';
import type { CreateUserInput } from '../users.types';

/**
 * Body of `POST /api/users` (super admin only). No password and no platform roles: the account sets
 * its password through the invitation link, and roles are never granted through this endpoint. The
 * email is trimmed here and lowercased by the repository; an empty (after trim) `displayName` means
 * "no display name".
 */
export class CreateUserDto implements CreateUserRequest {
  @ApiProperty({ maxLength: USER_EMAIL_MAX_LENGTH, example: 'user@example.test' })
  @Trim()
  @IsString()
  @MaxTextLength(USER_EMAIL_MAX_LENGTH)
  @IsEmail()
  readonly email!: string;

  @ApiPropertyOptional({ maxLength: USER_DISPLAY_NAME_MAX_LENGTH, example: 'Fake User' })
  @Trim()
  @IsOptionalButNotNull()
  @IsString()
  @MaxTextLength(USER_DISPLAY_NAME_MAX_LENGTH)
  readonly displayName?: string;
}

/** The service input of a validated body; an omitted or empty `displayName` stays absent. */
export function toCreateUserInput(dto: CreateUserDto): CreateUserInput {
  return {
    email: dto.email,
    ...(dto.displayName === undefined || dto.displayName === '' ? {} : { displayName: dto.displayName }),
  };
}
