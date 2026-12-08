import { AUTH_PATHS, type AccessTokenResponse } from '@baseball-tournaments/contracts/core';
import { Body, Controller, Header, HttpCode, HttpStatus, Post, Req, Res, UseGuards } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Public } from '../../common/decorators/public.decorator';
import { isSafeRequestId } from '../../common/logging/request-id';
import { AuthThrottle } from '../../common/security/throttler.config';
import { AppConfigService, type AuthCookieConfig } from '../config/app-config.service';
import { AuthService } from './auth.service';
import type { AuthRequestContext, SessionTokens } from './auth.types';
import { CsrfGuard } from './csrf.guard';
import { AccessTokenResponseDto, toAccessTokenResponse } from './dto/access-token-response.dto';
import { LoginDto, toLoginInput } from './dto/login.dto';
import { clearRefreshCookie, type CookieWriter, readRefreshCookie, setRefreshCookie } from './refresh-cookie';

/** The part of the Express request the controller reads: the pino-http id and the `Cookie` header. */
interface AuthRequest {
  readonly id?: unknown;
  readonly headers: { readonly cookie?: string };
}

const INVALID_CREDENTIALS = 'INVALID_CREDENTIALS: wrong email or password, or the account cannot sign in.';
const UNAUTHENTICATED = 'UNAUTHENTICATED: missing, expired, revoked or reused refresh cookie (the cookie is cleared).';
const CSRF_CHECK_FAILED = `CSRF_CHECK_FAILED: missing \`X-Requested-With: fetch\`, or a foreign Origin / Sec-Fetch-Site.`;
const RATE_LIMITED = 'RATE_LIMIT_EXCEEDED: too many requests from this client.';

/**
 * Session endpoints under `/api/auth`. All `@Public()`: they are how a session starts and ends.
 * HTTP only: the service decides; the controller moves the refresh token between the service and
 * the httpOnly cookie (`refresh-cookie.ts`) and passes the request id for the audit log.
 *
 * - login: stricter rate limit (`@AuthThrottle`) on top of the global one.
 * - refresh and logout act on the cookie, so they need the CSRF checks (`CsrfGuard`).
 *
 * Responses with tokens carry `Cache-Control: no-store`. `@Res({ passthrough: true })` lets the
 * handler set cookies while Nest still serializes the return value and runs the filter on errors.
 */
@ApiTags('auth')
@Controller()
export class AuthController {
  private readonly cookieConfig: AuthCookieConfig;

  constructor(
    private readonly authService: AuthService,
    config: AppConfigService,
  ) {
    this.cookieConfig = config.authCookie;
  }

  @Post(AUTH_PATHS.LOGIN)
  @Public()
  @AuthThrottle()
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: AccessTokenResponseDto, description: 'Sets the refresh cookie.' })
  @ApiBadRequestResponse({ description: 'VALIDATION_FAILED: invalid body (`details.fields`).' })
  @ApiUnauthorizedResponse({ description: INVALID_CREDENTIALS })
  @ApiTooManyRequestsResponse({ description: RATE_LIMITED })
  async login(
    @Body() dto: LoginDto,
    @Req() req: AuthRequest,
    @Res({ passthrough: true }) res: CookieWriter,
  ): Promise<AccessTokenResponse> {
    const tokens = await this.authService.login(toLoginInput(dto), contextOf(req));
    return this.reply(tokens, res);
  }

  @Post(AUTH_PATHS.REFRESH)
  @Public()
  @UseGuards(CsrfGuard)
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: AccessTokenResponseDto, description: 'Replaces the refresh cookie.' })
  @ApiUnauthorizedResponse({ description: UNAUTHENTICATED })
  @ApiForbiddenResponse({ description: CSRF_CHECK_FAILED })
  async refresh(@Req() req: AuthRequest, @Res({ passthrough: true }) res: CookieWriter): Promise<AccessTokenResponse> {
    let tokens: SessionTokens;
    try {
      tokens = await this.authService.refresh(readRefreshCookie(req.headers.cookie, this.cookieConfig), contextOf(req));
    } catch (error) {
      // A cookie that failed once will always fail: drop it so the browser stops sending it.
      clearRefreshCookie(res, this.cookieConfig);
      throw error;
    }
    return this.reply(tokens, res);
  }

  @Post(AUTH_PATHS.LOGOUT)
  @Public()
  @UseGuards(CsrfGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({ description: 'Clears the refresh cookie; also without a valid cookie.' })
  @ApiForbiddenResponse({ description: CSRF_CHECK_FAILED })
  async logout(@Req() req: AuthRequest, @Res({ passthrough: true }) res: CookieWriter): Promise<void> {
    await this.authService.logout(readRefreshCookie(req.headers.cookie, this.cookieConfig), contextOf(req));
    clearRefreshCookie(res, this.cookieConfig);
  }

  private reply(tokens: SessionTokens, res: CookieWriter): AccessTokenResponse {
    setRefreshCookie(res, this.cookieConfig, tokens.refreshToken.token, tokens.refreshToken.maxAgeSeconds);
    return toAccessTokenResponse(tokens.accessToken);
  }
}

/** The request id set by pino-http, only when it has the shape the audit log accepts. */
function contextOf(req: AuthRequest): AuthRequestContext {
  return typeof req.id === 'string' && isSafeRequestId(req.id) ? { requestId: req.id } : {};
}
