import type { PasswordSetupLinkResponse } from '@baseball-tournaments/contracts/core';
import { ApiProperty } from '@nestjs/swagger';
import type { IssuedPasswordSetupLink } from '../password-setup.types';

/**
 * OpenAPI description of `PasswordSetupLinkResponse`: the bare one-use token, shown only in this
 * response. The web builds `/reset-password#token=<token>` (fragment: never sent to a server).
 */
export class PasswordSetupLinkResponseDto implements PasswordSetupLinkResponse {
  @ApiProperty({ description: 'One-use token, 43 characters of base64url. Shown only once.' })
  readonly token!: string;

  @ApiProperty({ format: 'date-time', description: 'The token is rejected from this moment on.' })
  readonly expiresAt!: string;
}

export function toPasswordSetupLinkResponse(link: IssuedPasswordSetupLink): PasswordSetupLinkResponse {
  return { token: link.token, expiresAt: link.expiresAt.toISOString() };
}
