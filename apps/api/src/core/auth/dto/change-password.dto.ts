import {
  type ChangePasswordRequest,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
} from '@baseball-tournaments/contracts/core';
import { ApiProperty } from '@nestjs/swagger';
import { IsString } from 'class-validator';
import { MaxTextLength, MinTextLength } from '../../../common/validation/text-length.decorator';
import type { ChangePasswordInput } from '../auth.types';

/**
 * Body of `PUT /api/me/password`. Neither password is trimmed.
 *
 * - `currentPassword` is only bounded (like the login): an older, shorter password must still be
 *   accepted as the current one.
 * - `newPassword` follows the length policy here (`minLength` / `maxLength`, counted in code points
 *   with `textLength`, as `password-policy.ts` does); the rules that need the account (differs from
 *   the email, differs from the current one) are checked by the service with the same field name.
 */
export class ChangePasswordDto implements ChangePasswordRequest {
  @ApiProperty({ minLength: 1, maxLength: PASSWORD_MAX_LENGTH, format: 'password' })
  @IsString()
  @MinTextLength(1)
  @MaxTextLength(PASSWORD_MAX_LENGTH)
  readonly currentPassword!: string;

  @ApiProperty({ minLength: PASSWORD_MIN_LENGTH, maxLength: PASSWORD_MAX_LENGTH, format: 'password' })
  @IsString()
  @MinTextLength(PASSWORD_MIN_LENGTH)
  @MaxTextLength(PASSWORD_MAX_LENGTH)
  readonly newPassword!: string;
}

export function toChangePasswordInput(dto: ChangePasswordDto): ChangePasswordInput {
  return { currentPassword: dto.currentPassword, newPassword: dto.newPassword };
}
