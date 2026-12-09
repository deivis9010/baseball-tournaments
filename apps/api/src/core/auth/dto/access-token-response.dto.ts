import type { AccessTokenResponse } from '@baseball-tournaments/contracts/core';
import { ApiProperty } from '@nestjs/swagger';
import type { SignedAccessToken } from '../auth.types';

/**
 * OpenAPI description of `AccessTokenResponse` (body of login and refresh). The refresh token is
 * never here: it travels only in the httpOnly cookie.
 */
export class AccessTokenResponseDto implements AccessTokenResponse {
  @ApiProperty({ description: 'Short-lived JWT for `Authorization: Bearer`.' })
  readonly accessToken!: string;

  @ApiProperty({ description: 'Seconds until the access token expires.', example: 900 })
  readonly expiresIn!: number;
}

export function toAccessTokenResponse(signed: SignedAccessToken): AccessTokenResponse {
  return { accessToken: signed.token, expiresIn: signed.expiresIn };
}
