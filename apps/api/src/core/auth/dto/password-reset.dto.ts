import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  type PasswordResetRequest,
} from '@baseball-tournaments/contracts/core';
import { ApiProperty } from '@nestjs/swagger';
import { IsString } from 'class-validator';
import { MaxTextLength, MinTextLength } from '../../../common/validation/text-length.decorator';
import type { PasswordResetInput } from '../password-setup.types';

/** Longest token accepted by the DTO; a real one is 43 characters, the service checks the exact shape. */
export const PASSWORD_SETUP_TOKEN_MAX_LENGTH = 256;

/**
 * Body of `POST /api/auth/password-reset`. The token is only checked for type and length here: a
 * malformed one gets the same 400 PASSWORD_SETUP_TOKEN_INVALID from the service as an unknown, used
 * or expired one. `newPassword` follows the length policy (`differsFromEmail` is checked by the
 * service, which knows the account). Neither value is trimmed or ever echoed.
 */
export class PasswordResetDto implements PasswordResetRequest {
  @ApiProperty({ description: 'Token of the setup link (from the `#token=` fragment of the web link).' })
  @IsString()
  @MinTextLength(1)
  @MaxTextLength(PASSWORD_SETUP_TOKEN_MAX_LENGTH)
  readonly token!: string;

  @ApiProperty({ minLength: PASSWORD_MIN_LENGTH, maxLength: PASSWORD_MAX_LENGTH, format: 'password' })
  @IsString()
  @MinTextLength(PASSWORD_MIN_LENGTH)
  @MaxTextLength(PASSWORD_MAX_LENGTH)
  readonly newPassword!: string;
}

export function toPasswordResetInput(dto: PasswordResetDto): PasswordResetInput {
  return { token: dto.token, newPassword: dto.newPassword };
}
