import { ERROR_CODES, PLATFORM_ROLES } from '@baseball-tournaments/contracts/core';
import { type CanActivate, type ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC_KEY } from '../../../common/decorators/public.decorator';
import { AppError } from '../../../common/errors/app-error';
import { OrganizationRoles } from '../../organizations/organization-roles';
import { type AuthenticatedUser, getAuthenticatedUser } from '../authenticated-user';
import { ACCESS_POLICY_KEY, type AccessPolicy } from '../decorators/access-policy.decorators';
import { readOrganizationIdParam, type RequestWithParams } from '../organization-id-param';

/**
 * A route whose access rules are missing or contradictory: no policy, more than one, or a policy on
 * a public route. A programming error, so it is not an `AppError`: the global filter logs it (with the
 * controller and handler names in the message) and answers 500 INTERNAL_ERROR. The route stays closed.
 */
export class AccessPolicyMisconfiguredError extends Error {
  override readonly name = 'AccessPolicyMisconfiguredError';

  constructor(route: string, reason: string) {
    super(`Access policy misconfigured on ${route}: ${reason}`);
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/**
 * The access policies that apply to a route: those of the handler, or else those of its controller
 * (`getAllAndOverride`, the handler wins). `undefined` when neither declares one.
 */
export function routePoliciesOf(
  reflector: Reflector,
  targets: [ReturnType<ExecutionContext['getHandler']>, ReturnType<ExecutionContext['getClass']>],
): readonly AccessPolicy[] | undefined {
  const policies = reflector.getAllAndOverride<readonly AccessPolicy[] | undefined>(ACCESS_POLICY_KEY, targets);
  return policies === undefined || policies.length === 0 ? undefined : policies;
}

/**
 * Second global guard, after `SessionGuard` (OWASP A01, deny by default; A10, fail closed). Public
 * routes pass. Every other route must declare exactly one access policy
 * (`access-policy.decorators.ts`); a route without one, or with several, never runs (500, logged).
 *
 * - `@Authenticated()`: the session guard already proved the session.
 * - `@PlatformRoles(...)`: 403 FORBIDDEN unless the account has one of the roles.
 * - Organization policies read the `:organizationId` route param (400 VALIDATION_FAILED on
 *   `organizationId` when it is not an ObjectId) and need a membership in that organization:
 *   any (`@OrganizationMember()`), one with an admin role (`@OrganizationAdmin()`, roles from the
 *   `OrganizationRoles` registry) or one with a listed role (`@OrganizationRoles(...)`); otherwise 403
 *   FORBIDDEN. A `superAdmin` passes them in any organization.
 *
 * Naming an organization the account does not belong to is a 403 here. A resource that exists in
 * another organization is a 404 from the service, because every query filters by the route's
 * organization.
 */
@Injectable()
export class AccessPolicyGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly roles: OrganizationRoles,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const targets: [ReturnType<ExecutionContext['getHandler']>, ReturnType<ExecutionContext['getClass']>] = [
      context.getHandler(),
      context.getClass(),
    ];
    const isPublic = this.reflector.getAllAndOverride<boolean | undefined>(IS_PUBLIC_KEY, targets) === true;
    const policies = routePoliciesOf(this.reflector, targets);
    const route = `${context.getClass().name}.${context.getHandler().name}`;

    if (isPublic) {
      if (policies !== undefined) throw new AccessPolicyMisconfiguredError(route, 'public route with a policy');
      return true;
    }
    if (policies === undefined) throw new AccessPolicyMisconfiguredError(route, 'no access policy');
    const [policy, ...others] = policies;
    if (policy === undefined || others.length > 0) {
      throw new AccessPolicyMisconfiguredError(route, 'more than one access policy');
    }

    const request = context.switchToHttp().getRequest<RequestWithParams>();
    const user = getAuthenticatedUser(request);
    // The session guard runs first on every non-public route; no user here means it did not.
    if (user === undefined) throw new AccessPolicyMisconfiguredError(route, 'no authenticated user');

    if (!this.allows(policy, user, request)) throw new AppError(ERROR_CODES.FORBIDDEN, HttpStatus.FORBIDDEN);
    return true;
  }

  private allows(policy: AccessPolicy, user: AuthenticatedUser, request: RequestWithParams): boolean {
    switch (policy.kind) {
      case 'authenticated':
        return true;
      case 'platformRoles':
        return user.platformRoles.some((role) => policy.roles.includes(role));
      case 'organizationMember':
        return this.allowsInOrganization(user, request, () => true);
      case 'organizationAdmin':
        return this.allowsInOrganization(user, request, (role) => this.roles.isAdminRole(role));
      case 'organizationRoles':
        return this.allowsInOrganization(user, request, (role) => policy.roles.includes(role));
    }
  }

  /** The route's organization is valid and the user is a super admin or holds a matching role in it. */
  private allowsInOrganization(
    user: AuthenticatedUser,
    request: RequestWithParams,
    roleMatches: (role: string) => boolean,
  ): boolean {
    const organizationId = readOrganizationIdParam(request);
    if (user.platformRoles.includes(PLATFORM_ROLES.SUPER_ADMIN)) return true;
    return user.memberships.some(
      (membership) => membership.organizationId === organizationId && roleMatches(membership.role),
    );
  }
}
