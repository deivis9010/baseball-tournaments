import type { TeamManagerResponse } from '@baseball-tournaments/contracts/baseball';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { DelegatedMembershipRecord } from '../../../core/organizations/organizations.types';

/** OpenAPI description of `TeamManagerResponse`: the membership id, its account and when it was given. */
export class TeamManagerResponseDto implements TeamManagerResponse {
  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a71', description: 'Id of the membership.' })
  readonly id!: string;

  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a7b' })
  readonly userId!: string;

  @ApiProperty({ example: 'manager@example.test' })
  readonly email!: string;

  @ApiPropertyOptional({ example: 'Fake Manager', description: 'Absent when the account has none.' })
  readonly displayName?: string;

  @ApiProperty({ description: '`false` when the account is deactivated.' })
  readonly accountActive!: boolean;

  @ApiProperty({ format: 'date-time' })
  readonly createdAt!: string;
}

/** Builds the response field by field, so a field added to the record is not exposed by accident. */
export function toTeamManagerResponse(record: DelegatedMembershipRecord): TeamManagerResponse {
  const { account } = record;
  return {
    id: record.id,
    userId: record.userId,
    email: account.email,
    ...(account.displayName === undefined ? {} : { displayName: account.displayName }),
    accountActive: account.active,
    createdAt: record.createdAt.toISOString(),
  };
}
