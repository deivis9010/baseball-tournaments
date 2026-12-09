import type { MeResponse, Membership, MembershipScope, PlatformRole } from '@baseball-tournaments/contracts/core';
import { PLATFORM_ROLES } from '@baseball-tournaments/contracts/core';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { UserRecord } from '../../users/users.types';

/** OpenAPI description of `MembershipScope`. */
export class MembershipScopeDto implements MembershipScope {
  @ApiProperty({ example: 'team' })
  readonly type!: string;

  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a7c' })
  readonly id!: string;
}

/** OpenAPI description of a membership of the account (the role is opaque to the core). */
export class MeMembershipDto implements Membership<string> {
  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a70' })
  readonly organizationId!: string;

  @ApiProperty({ description: 'A role registered by the domain.' })
  readonly role!: string;

  @ApiPropertyOptional({ type: MembershipScopeDto, description: 'Absent when the role covers the whole organization.' })
  readonly scope?: MembershipScope;
}

/**
 * OpenAPI description of `MeResponse` (body of `GET /api/me`): public fields only, never the
 * password hash, `tokenVersion` or the lockout counters.
 */
export class MeResponseDto implements MeResponse {
  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a7b' })
  readonly id!: string;

  @ApiProperty({ example: 'user@example.test' })
  readonly email!: string;

  @ApiPropertyOptional()
  readonly displayName?: string;

  @ApiProperty({ enum: Object.values(PLATFORM_ROLES), isArray: true })
  readonly platformRoles!: readonly PlatformRole[];

  @ApiProperty({ type: MeMembershipDto, isArray: true })
  readonly memberships!: readonly Membership<string>[];

  @ApiProperty({ description: 'While true, only this route and the password change are allowed.' })
  readonly mustChangePassword!: boolean;
}

/**
 * Builds the response field by field (a whitelist), so a field added to the account, a secret
 * included, is not exposed until it is added here on purpose.
 */
export function toMeResponse(user: UserRecord, memberships: readonly Membership<string>[]): MeResponse {
  return {
    id: user.id,
    email: user.email,
    ...(user.displayName === undefined ? {} : { displayName: user.displayName }),
    platformRoles: [...user.platformRoles],
    memberships: memberships.map(toMembership),
    mustChangePassword: user.mustChangePassword,
  };
}

function toMembership(membership: Membership<string>): Membership<string> {
  return {
    organizationId: membership.organizationId,
    role: membership.role,
    ...(membership.scope === undefined ? {} : { scope: { type: membership.scope.type, id: membership.scope.id } }),
  };
}
