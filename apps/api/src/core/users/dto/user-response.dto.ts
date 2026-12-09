import {
  type CreateUserResponse,
  type PasswordSetupLinkResponse,
  PLATFORM_ROLES,
  type PlatformRole,
  USER_STATUSES,
  type UserResponse,
  type UserStatus,
} from '@baseball-tournaments/contracts/core';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  PasswordSetupLinkResponseDto,
  toPasswordSetupLinkResponse,
} from '../../auth/dto/password-setup-link-response.dto';
import type { CreatedUser } from '../user-administration.service';
import type { UserRecord } from '../users.types';

/**
 * OpenAPI description of `UserResponse`: public fields only, never the password hash,
 * `tokenVersion` or the lockout counters.
 */
export class UserResponseDto implements UserResponse {
  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a7b' })
  readonly id!: string;

  @ApiProperty({ example: 'user@example.test' })
  readonly email!: string;

  @ApiPropertyOptional()
  readonly displayName?: string;

  @ApiProperty({ enum: Object.values(USER_STATUSES) })
  readonly status!: UserStatus;

  @ApiProperty({ enum: Object.values(PLATFORM_ROLES), isArray: true })
  readonly platformRoles!: readonly PlatformRole[];

  @ApiProperty()
  readonly mustChangePassword!: boolean;

  @ApiProperty({ format: 'date-time' })
  readonly createdAt!: string;

  @ApiProperty({ format: 'date-time' })
  readonly updatedAt!: string;
}

/** OpenAPI description of `CreateUserResponse`: the account and its invitation link. */
export class CreateUserResponseDto implements CreateUserResponse {
  @ApiProperty({ type: UserResponseDto })
  readonly user!: UserResponse;

  @ApiProperty({ type: PasswordSetupLinkResponseDto })
  readonly setupLink!: PasswordSetupLinkResponse;
}

/**
 * Builds the response field by field (a whitelist), so a field added to the account, a secret
 * included, is not exposed until it is added here on purpose.
 */
export function toUserResponse(user: UserRecord): UserResponse {
  return {
    id: user.id,
    email: user.email,
    ...(user.displayName === undefined ? {} : { displayName: user.displayName }),
    status: user.status,
    platformRoles: [...user.platformRoles],
    mustChangePassword: user.mustChangePassword,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}

export function toCreateUserResponse(created: CreatedUser): CreateUserResponse {
  return { user: toUserResponse(created.user), setupLink: toPasswordSetupLinkResponse(created.setupLink) };
}
