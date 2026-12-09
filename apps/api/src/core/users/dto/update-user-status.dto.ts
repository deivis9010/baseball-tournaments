import { type UpdateUserStatusRequest, USER_STATUSES, type UserStatus } from '@baseball-tournaments/contracts/core';
import { ApiProperty } from '@nestjs/swagger';
import { IsIn } from 'class-validator';

/** Body of `PATCH /api/users/:id/status` (super admin only). */
export class UpdateUserStatusDto implements UpdateUserStatusRequest {
  @ApiProperty({ enum: Object.values(USER_STATUSES) })
  @IsIn(Object.values(USER_STATUSES))
  readonly status!: UserStatus;
}
