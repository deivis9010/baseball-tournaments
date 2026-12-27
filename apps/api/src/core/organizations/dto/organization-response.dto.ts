import {
  type MembershipAccount,
  type MembershipResponse,
  type MembershipWithAccountResponse,
  type MembershipScope,
  ORGANIZATION_STATUSES,
  type OrganizationResponse,
  type OrganizationStatus,
} from '@baseball-tournaments/contracts/core';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { MembershipScopeDto } from '../../auth/dto/me-response.dto';
import type { MembershipRecord, MembershipWithAccountRecord, OrganizationRecord } from '../organizations.types';

/** OpenAPI description of `OrganizationResponse`. */
export class OrganizationResponseDto implements OrganizationResponse {
  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a70' })
  readonly id!: string;

  @ApiProperty({ example: 'Fake League' })
  readonly name!: string;

  @ApiProperty({ example: 'fake-league' })
  readonly slug!: string;

  @ApiProperty({ enum: Object.values(ORGANIZATION_STATUSES) })
  readonly status!: OrganizationStatus;

  @ApiProperty({ format: 'date-time' })
  readonly createdAt!: string;

  @ApiProperty({ format: 'date-time' })
  readonly updatedAt!: string;
}

/** OpenAPI description of `MembershipResponse`. */
export class MembershipResponseDto implements MembershipResponse {
  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a71' })
  readonly id!: string;

  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a7b' })
  readonly userId!: string;

  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a70' })
  readonly organizationId!: string;

  @ApiProperty({ description: 'A role registered by the app.' })
  readonly role!: string;

  @ApiPropertyOptional({ type: MembershipScopeDto, description: 'Absent when the role covers the whole organization.' })
  readonly scope?: MembershipScope;

  @ApiProperty({ format: 'date-time' })
  readonly createdAt!: string;
}

/** OpenAPI description of `MembershipAccount`: only the public fields of the account. */
export class MembershipAccountDto implements MembershipAccount {
  @ApiProperty({ example: 'member@example.test' })
  readonly email!: string;

  @ApiPropertyOptional({ example: 'Fake Member', description: 'Absent when the account has none.' })
  readonly displayName?: string;

  @ApiProperty({ description: '`false` when the account is deactivated.' })
  readonly active!: boolean;
}

/** OpenAPI description of `MembershipWithAccountResponse`. */
export class MembershipWithAccountResponseDto extends MembershipResponseDto implements MembershipWithAccountResponse {
  @ApiProperty({ type: MembershipAccountDto })
  readonly account!: MembershipAccount;
}

/** Field by field (a whitelist), dates as ISO 8601 strings. */
export function toOrganizationResponse(record: OrganizationRecord): OrganizationResponse {
  return {
    id: record.id,
    name: record.name,
    slug: record.slug,
    status: record.status,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

/** Field by field (a whitelist), `scope` only when present. */
export function toMembershipResponse(record: MembershipRecord): MembershipResponse {
  return {
    id: record.id,
    userId: record.userId,
    organizationId: record.organizationId,
    role: record.role,
    ...(record.scope === undefined ? {} : { scope: { type: record.scope.type, id: record.scope.id } }),
    createdAt: record.createdAt.toISOString(),
  };
}

/** The membership plus its account, field by field, so no other field of the account is ever exposed. */
export function toMembershipWithAccountResponse(record: MembershipWithAccountRecord): MembershipWithAccountResponse {
  const { account } = record;
  return {
    ...toMembershipResponse(record),
    account: {
      email: account.email,
      ...(account.displayName === undefined ? {} : { displayName: account.displayName }),
      active: account.active,
    },
  };
}
