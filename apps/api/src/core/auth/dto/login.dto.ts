import { type LoginRequest, PASSWORD_MAX_LENGTH } from '@baseball-tournaments/contracts/core';
import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsString } from 'class-validator';
import { MaxTextLength, MinTextLength } from '../../../common/validation/text-length.decorator';
import { Trim } from '../../../common/validation/trim.decorator';
import type { LoginInput } from '../auth.types';

/** Longest email address (RFC 5321 path limit). */
export const EMAIL_MAX_LENGTH = 254;

/**
 * Body of `POST /api/auth/login`. The password is only checked for type and an upper bound (it
 * bounds the hashing cost): the minimum length of the policy is not applied here, so an old or
 * seeded shorter password still gets the normal `401 INVALID_CREDENTIALS` instead of a 400 that
 * would reveal something about it. The password is never trimmed.
 */
export class LoginDto implements LoginRequest {
  @ApiProperty({ maxLength: EMAIL_MAX_LENGTH, example: 'user@example.test' })
  @Trim()
  @IsString()
  @MaxTextLength(EMAIL_MAX_LENGTH)
  @IsEmail()
  readonly email!: string;

  @ApiProperty({ minLength: 1, maxLength: PASSWORD_MAX_LENGTH, format: 'password' })
  @IsString()
  @MinTextLength(1)
  @MaxTextLength(PASSWORD_MAX_LENGTH)
  readonly password!: string;
}

export function toLoginInput(dto: LoginDto): LoginInput {
  return { email: dto.email, password: dto.password };
}
