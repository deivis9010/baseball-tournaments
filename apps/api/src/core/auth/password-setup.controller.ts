import { AUTH_PATHS } from '@baseball-tournaments/contracts/core';
import { Body, Controller, HttpCode, HttpStatus, Post, Req } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiNoContentResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import { Public } from '../../common/decorators/public.decorator';
import { AuthThrottle } from '../../common/security/throttler.config';
import { PasswordResetDto, toPasswordResetInput } from './dto/password-reset.dto';
import { PasswordSetupService } from './password-setup.service';
import { type AuthRequest, contextOf } from './request-context';

const RESET_REJECTED =
  'PASSWORD_SETUP_TOKEN_INVALID: unknown, used or expired link, or inactive account (always the same). ' +
  'VALIDATION_FAILED: invalid body or `newPassword` against the policy (`minLength`, `maxLength`, `differsFromEmail`).';
const CONFLICT = 'PASSWORD_CHANGE_CONFLICT: the account changed meanwhile; the link still works.';
const RATE_LIMITED = 'RATE_LIMIT_EXCEEDED: too many requests from this client.';

/**
 * `POST /api/auth/password-reset`: sets a password with a one-use setup link (invitation or reset).
 *
 * - `@Public()`: the caller has no session; the token in the body is the credential.
 * - `@AuthThrottle()`: it checks a secret, so it shares the stricter `auth` throttler with the login.
 * - No `CsrfGuard`: it neither reads nor sets the refresh cookie, so a cross-site request carries no
 *   ambient credential it could abuse; it only works with a token the attacker would have to know.
 * - `204` without a session: the account signs in with its new password afterwards.
 */
@ApiTags('auth')
@Controller()
export class PasswordSetupController {
  constructor(private readonly passwordSetup: PasswordSetupService) {}

  @Post(AUTH_PATHS.PASSWORD_RESET)
  @Public()
  @AuthThrottle()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({ description: 'Password set; every session of the account is revoked.' })
  @ApiBadRequestResponse({ description: RESET_REJECTED })
  @ApiConflictResponse({ description: CONFLICT })
  @ApiTooManyRequestsResponse({ description: RATE_LIMITED })
  resetPassword(@Body() dto: PasswordResetDto, @Req() req: AuthRequest): Promise<void> {
    return this.passwordSetup.resetPassword(toPasswordResetInput(dto), contextOf(req));
  }
}
