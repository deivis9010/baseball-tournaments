import type { IncomingHttpHeaders } from 'node:http';
import { ERROR_CODES, USER_STATUSES } from '@baseball-tournaments/contracts/core';
import { type CanActivate, type ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC_KEY } from '../../../common/decorators/public.decorator';
import { AppError } from '../../../common/errors/app-error';
import type { ActiveMembershipRecord } from '../../organizations/organizations.types';
import { OrganizationsService } from '../../organizations/organizations.service';
import { UsersRepository } from '../../users/users.repository';
import { AccessTokenService } from '../access-token.service';
import { type AuthenticatedUser, setAuthenticatedUser } from '../authenticated-user';
import { ALLOW_WHILE_PASSWORD_CHANGE_REQUIRED_KEY } from '../decorators/access-policy.decorators';

/** The handler and controller of a route, in the order `getAllAndOverride` reads them. */
type RouteTargets = [ReturnType<ExecutionContext['getHandler']>, ReturnType<ExecutionContext['getClass']>];

/** `Bearer <token>`: the scheme is case-insensitive (RFC 9110), the token a JWT in base64url. */
const BEARER_PATTERN = /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/i;

/**
 * First global guard after the rate limit (OWASP A01/A07). Public routes (`@Public()`, on the route or
 * its controller) pass untouched. Every other route needs `Authorization: Bearer <access token>`:
 *
 * 1. the token must verify (signature, algorithm, `iss`, `aud`, expiry);
 * 2. the account is loaded on every request and must exist, be active and still have the token's
 *    `tokenVersion` (a password change or a deactivation kills older tokens at once);
 * 3. its memberships are loaded too, leaving out those of inactive organizations, with the name and
 *    slug of each organization (for `GET /api/me`);
 * 4. the result is attached to the request (`setAuthenticatedUser`) for the access policy guard and
 *    `@CurrentUser()`.
 *
 * Any failure of 1–2 is the same 401 UNAUTHENTICATED, without saying which check failed. An account
 * that must change its password only reaches routes marked `@AllowWhilePasswordChangeRequired()`;
 * any other route → 403 PASSWORD_CHANGE_REQUIRED.
 */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly accessTokens: AccessTokenService,
    private readonly users: UsersRepository,
    private readonly organizations: OrganizationsService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets: RouteTargets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean | undefined>(IS_PUBLIC_KEY, targets) === true) return true;

    const request = context.switchToHttp().getRequest<{ headers: IncomingHttpHeaders }>();
    const claims = await this.accessTokens.verify(bearerTokenOf(request.headers));
    const account = await this.users.findById(claims.sub);
    if (account?.status !== USER_STATUSES.ACTIVE || account.tokenVersion !== claims.tv) throw unauthenticated();

    const memberships = await this.organizations.findActiveMembershipsOfUser(account.id);
    const user: AuthenticatedUser = {
      id: account.id,
      platformRoles: [...account.platformRoles],
      memberships: memberships.map(toMembership),
      mustChangePassword: account.mustChangePassword,
    };
    setAuthenticatedUser(request, user);

    if (user.mustChangePassword && !this.allowsPendingPasswordChange(targets)) {
      throw new AppError(ERROR_CODES.PASSWORD_CHANGE_REQUIRED, HttpStatus.FORBIDDEN);
    }
    return true;
  }

  private allowsPendingPasswordChange(targets: RouteTargets): boolean {
    return (
      this.reflector.getAllAndOverride<boolean | undefined>(ALLOW_WHILE_PASSWORD_CHANGE_REQUIRED_KEY, targets) === true
    );
  }
}

/** The token of an `Authorization: Bearer` header; 401 when the header is missing or malformed. */
function bearerTokenOf(headers: IncomingHttpHeaders): string {
  const match = BEARER_PATTERN.exec(headers.authorization ?? '');
  const token = match?.[1];
  if (token === undefined) throw unauthenticated();
  return token;
}

/** What an access decision needs (organization, role and scope), plus the organization's name and slug. */
function toMembership(record: ActiveMembershipRecord): AuthenticatedUser['memberships'][number] {
  return {
    organizationId: record.organizationId,
    organizationName: record.organizationName,
    organizationSlug: record.organizationSlug,
    role: record.role,
    ...(record.scope === undefined ? {} : { scope: { type: record.scope.type, id: record.scope.id } }),
  };
}

function unauthenticated(): AppError {
  return new AppError(ERROR_CODES.UNAUTHENTICATED, HttpStatus.UNAUTHORIZED);
}
