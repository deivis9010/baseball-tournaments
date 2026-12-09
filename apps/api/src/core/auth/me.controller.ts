import { ACCOUNT_PATHS, type AccessTokenResponse, type MeResponse } from '@baseball-tournaments/contracts/core';
import { Body, Controller, Get, Header, HttpCode, HttpStatus, Put, Req, Res } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiOkResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { AuthThrottle } from '../../common/security/throttler.config';
import { AppConfigService, type AuthCookieConfig } from '../config/app-config.service';
import { AccountService } from './account.service';
import type { AuthenticatedUser } from './authenticated-user';
import { AllowWhilePasswordChangeRequired, Authenticated } from './decorators/access-policy.decorators';
import { CurrentUser } from './decorators/current-user.decorator';
import { AccessTokenResponseDto, toAccessTokenResponse } from './dto/access-token-response.dto';
import { ChangePasswordDto, toChangePasswordInput } from './dto/change-password.dto';
import { MeResponseDto } from './dto/me-response.dto';
import { type CookieWriter, setRefreshCookie } from './refresh-cookie';
import { type AuthRequest, contextOf } from './request-context';

const UNAUTHENTICATED = 'UNAUTHENTICATED: missing, invalid, expired or revoked access token.';
const CHANGE_REJECTED =
  'VALIDATION_FAILED: invalid body or `newPassword` against the policy (`details.fields`: `minLength`, ' +
  '`maxLength`, `differsFromEmail`, `differsFromCurrent`). CURRENT_PASSWORD_INCORRECT: wrong current ' +
  'password, or the account is locked.';
const RATE_LIMITED = 'RATE_LIMIT_EXCEEDED: too many requests from this client.';

/**
 * "My account" under `/api/me`: any signed-in account (`@Authenticated()`), also while it must
 * change its password, since these are the routes that let it do so.
 *
 * The password change replies like a login: a new access token in the body and a new refresh cookie
 * (`Path=/api/auth`; a response may set a cookie for another path of the same host). The request
 * itself is authenticated by the `Authorization: Bearer` header, which a browser never attaches on its
 * own, and it does not read the cookie (which is not even sent to `/api/me`), so it is not a CSRF
 * target and needs no `CsrfGuard`. It checks a password, so it shares the stricter `auth` throttler.
 */
@ApiTags('account')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: UNAUTHENTICATED })
@Controller()
export class MeController {
  private readonly cookieConfig: AuthCookieConfig;

  constructor(
    private readonly accountService: AccountService,
    config: AppConfigService,
  ) {
    this.cookieConfig = config.authCookie;
  }

  @Get(ACCOUNT_PATHS.ME)
  @Authenticated()
  @AllowWhilePasswordChangeRequired()
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: MeResponseDto })
  getMe(@CurrentUser() user: AuthenticatedUser): Promise<MeResponse> {
    return this.accountService.getMe(user);
  }

  @Put(ACCOUNT_PATHS.PASSWORD)
  @Authenticated()
  @AllowWhilePasswordChangeRequired()
  @AuthThrottle()
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({
    type: AccessTokenResponseDto,
    description: 'Every other session is revoked; sets a new refresh cookie.',
  })
  @ApiBadRequestResponse({ description: CHANGE_REJECTED })
  @ApiTooManyRequestsResponse({ description: RATE_LIMITED })
  async changePassword(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ChangePasswordDto,
    @Req() req: AuthRequest,
    @Res({ passthrough: true }) res: CookieWriter,
  ): Promise<AccessTokenResponse> {
    const tokens = await this.accountService.changePassword(user.id, toChangePasswordInput(dto), contextOf(req));
    setRefreshCookie(res, this.cookieConfig, tokens.refreshToken.token, tokens.refreshToken.maxAgeSeconds);
    return toAccessTokenResponse(tokens.accessToken);
  }
}
