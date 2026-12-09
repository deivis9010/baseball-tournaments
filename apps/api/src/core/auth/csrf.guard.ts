import type { IncomingHttpHeaders } from 'node:http';
import { CSRF_HEADER_NAME, CSRF_HEADER_VALUE, ERROR_CODES } from '@baseball-tournaments/contracts/core';
import { type CanActivate, type ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { AppError } from '../../common/errors/app-error';
import { AppConfigService } from '../config/app-config.service';

/** `Sec-Fetch-Site` values of a request made by our own page or typed by the user. */
const SAME_SITE_FETCH_VALUES: ReadonlySet<string> = new Set(['same-origin', 'none']);

/**
 * True when a request to a cookie-authenticated route passes the CSRF checks (OWASP A01):
 * 1. `X-Requested-With: fetch` is present. A cross-site form cannot set a custom header, and a
 *    cross-site `fetch` with it needs a CORS preflight, which only allowed origins pass.
 * 2. If `Origin` is sent, it must be in the CORS allow-list (`Origin: null` never is).
 * 3. Without `Origin`, a `Sec-Fetch-Site` header must say `same-origin` or `none`.
 *
 * Without both `Origin` and `Sec-Fetch-Site`, the request passes (with the header of step 1): a
 * browser sends at least one of them on every cross-site POST, so their absence means a non-browser
 * client (curl, tests, server to server), which carries no ambient cookie and is not a CSRF vector.
 * The `SameSite=Lax` cookie is a further layer.
 */
export function passesCsrfCheck(headers: IncomingHttpHeaders, allowedOrigins: ReadonlySet<string>): boolean {
  if (headers[CSRF_HEADER_NAME] !== CSRF_HEADER_VALUE) return false;
  const origin = headers.origin;
  if (origin !== undefined) return allowedOrigins.has(origin);
  const fetchSite = headers['sec-fetch-site'];
  if (fetchSite === undefined) return true;
  return typeof fetchSite === 'string' && SAME_SITE_FETCH_VALUES.has(fetchSite);
}

/**
 * Guard of the routes that act on the refresh cookie (refresh, logout). A failure is
 * 403 CSRF_CHECK_FAILED, before the handler reads the cookie.
 */
@Injectable()
export class CsrfGuard implements CanActivate {
  private readonly allowedOrigins: ReadonlySet<string>;

  constructor(config: AppConfigService) {
    this.allowedOrigins = new Set(config.corsOrigins);
  }

  canActivate(context: ExecutionContext): boolean {
    const { headers } = context.switchToHttp().getRequest<{ headers: IncomingHttpHeaders }>();
    if (!passesCsrfCheck(headers, this.allowedOrigins)) {
      throw new AppError(ERROR_CODES.CSRF_CHECK_FAILED, HttpStatus.FORBIDDEN);
    }
    return true;
  }
}
