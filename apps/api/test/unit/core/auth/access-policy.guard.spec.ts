import { describe, expect, it } from '@jest/globals';
import type { MeMembership, MembershipScope } from '@baseball-tournaments/contracts/core';
import { Controller, Get, HttpStatus, Param } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Public } from '../../../../src/common/decorators/public.decorator';
import { AppError } from '../../../../src/common/errors/app-error';
import { type AuthenticatedUser, setAuthenticatedUser } from '../../../../src/core/auth/authenticated-user';
import {
  Authenticated,
  OrganizationAdmin,
  OrganizationMember,
  OrganizationRoles,
  PlatformRoles,
} from '../../../../src/core/auth/decorators/access-policy.decorators';
import {
  AccessPolicyGuard,
  AccessPolicyMisconfiguredError,
} from '../../../../src/core/auth/guards/access-policy.guard';
import { MissingOrganizationParamError } from '../../../../src/core/auth/organization-id-param';
import { OrganizationRoles as RoleRegistry } from '../../../../src/core/organizations/organization-roles';
import { routeContext } from './guard-context';

const ORGANIZATION_A = '665f1c2e8a1b2c3d4e5f6a70';
const ORGANIZATION_B = '665f1c2e8a1b2c3d4e5f6a71';
const REGISTRY = new RoleRegistry({ roles: ['roleA', 'roleB', 'roleC'], adminRoles: ['roleA'] });

@Controller('organizations/:organizationId/fake')
class FakeOrganizationController {
  @Get('member')
  @OrganizationMember()
  member(@Param('organizationId') _organizationId: string): void {
    return undefined;
  }

  @Get('admin')
  @OrganizationAdmin()
  admin(): void {
    return undefined;
  }

  @Get('roles')
  @OrganizationRoles('roleB')
  roles(): void {
    return undefined;
  }
}

@Controller('fake')
class FakePlainController {
  @Get('public')
  @Public()
  open(): void {
    return undefined;
  }

  @Get('authenticated')
  @Authenticated()
  authenticated(): void {
    return undefined;
  }

  @Get('platform')
  @PlatformRoles('superAdmin')
  platform(): void {
    return undefined;
  }

  @Get('none')
  none(): void {
    return undefined;
  }

  @Get('two')
  @OrganizationMember()
  @OrganizationAdmin()
  two(): void {
    return undefined;
  }

  @Get('public-and-policy')
  @Public()
  @Authenticated()
  publicAndPolicy(): void {
    return undefined;
  }

  @Get('no-param')
  @OrganizationMember()
  noParam(): void {
    return undefined;
  }
}

/** Every route of this controller reads only members, unless a handler overrides it. */
@OrganizationMember()
@Controller('organizations/:organizationId/class-level')
class FakeClassPolicyController {
  @Get()
  inherited(): void {
    return undefined;
  }

  @Get('admin')
  @OrganizationAdmin()
  overridden(): void {
    return undefined;
  }

  @Get('public')
  @Public()
  publicInside(): void {
    return undefined;
  }
}

/** A public controller: a handler with a policy inside it is misconfigured too. */
@Public()
@Controller('class-public')
class FakeClassPublicController {
  @Get('authenticated')
  @Authenticated()
  policyInside(): void {
    return undefined;
  }
}

function buildUser(overrides: Partial<AuthenticatedUser> = {}): AuthenticatedUser {
  return {
    id: '665f1c2e8a1b2c3d4e5f6a7b',
    platformRoles: [],
    memberships: [],
    mustChangePassword: false,
    ...overrides,
  };
}

/** A request already authenticated by the session guard (unless `user` is `null`). */
function requestOf(user: AuthenticatedUser | null, organizationId?: string): object {
  const request = { params: organizationId === undefined ? {} : { organizationId } };
  if (user !== null) setAuthenticatedUser(request, user);
  return request;
}

function guard(): AccessPolicyGuard {
  return new AccessPolicyGuard(new Reflector(), REGISTRY);
}

function errorOf(action: () => unknown): unknown {
  try {
    action();
  } catch (error) {
    return error;
  }
  throw new Error('expected the guard to fail');
}

/** A membership as the session guard loads it; the organization's name and slug do not matter here. */
function membership(organizationId: string, role: string, scope?: MembershipScope): MeMembership {
  return {
    organizationId,
    organizationName: 'Fake Organization',
    organizationSlug: 'fake-organization',
    role,
    ...(scope === undefined ? {} : { scope }),
  };
}

const MEMBER_A = buildUser({ memberships: [membership(ORGANIZATION_A, 'roleC')] });
const ADMIN_A = buildUser({ memberships: [membership(ORGANIZATION_A, 'roleA')] });
const ROLE_B_SCOPED_A = buildUser({
  memberships: [membership(ORGANIZATION_A, 'roleB', { type: 'team', id: 'fake-team' })],
});
const ADMIN_B = buildUser({ memberships: [membership(ORGANIZATION_B, 'roleA')] });
const SUPER_ADMIN = buildUser({ platformRoles: ['superAdmin'] });

describe('AccessPolicyGuard', () => {
  describe('route configuration (fail closed)', () => {
    it('lets a public route through without a user', () => {
      expect(guard().canActivate(routeContext(FakePlainController, 'open', requestOf(null)))).toBe(true);
    });

    it.each([
      ['no policy', 'none'],
      ['two policies', 'two'],
      ['a public route with a policy', 'publicAndPolicy'],
    ])('refuses a route with %s with an error that becomes a 500', (_label, method) => {
      const error = errorOf(() => guard().canActivate(routeContext(FakePlainController, method, requestOf(ADMIN_A))));

      expect(error).toBeInstanceOf(AccessPolicyMisconfiguredError);
      expect(error).not.toBeInstanceOf(AppError);
      expect((error as Error).message).toContain(`FakePlainController.${method}`);
    });

    it('refuses a protected route that the session guard did not authenticate', () => {
      const error = errorOf(() =>
        guard().canActivate(routeContext(FakePlainController, 'authenticated', requestOf(null))),
      );

      expect(error).toBeInstanceOf(AccessPolicyMisconfiguredError);
    });

    it('refuses an organization policy on a route without :organizationId', () => {
      const error = errorOf(() =>
        guard().canActivate(routeContext(FakePlainController, 'noParam', requestOf(ADMIN_A))),
      );

      expect(error).toBeInstanceOf(MissingOrganizationParamError);
    });
  });

  describe('@Authenticated and @PlatformRoles', () => {
    it('lets any authenticated user through @Authenticated', () => {
      expect(guard().canActivate(routeContext(FakePlainController, 'authenticated', requestOf(buildUser())))).toBe(
        true,
      );
    });

    it('lets an account with the platform role through', () => {
      expect(guard().canActivate(routeContext(FakePlainController, 'platform', requestOf(SUPER_ADMIN)))).toBe(true);
    });

    it('answers 403 FORBIDDEN to an organization admin without the platform role', () => {
      const error = errorOf(() =>
        guard().canActivate(routeContext(FakePlainController, 'platform', requestOf(ADMIN_A))),
      );

      expect(error).toMatchObject({ code: 'FORBIDDEN', status: HttpStatus.FORBIDDEN });
    });
  });

  describe('organization policies', () => {
    it.each([
      ['a member', 'member', MEMBER_A],
      ['an admin', 'member', ADMIN_A],
      ['an admin', 'admin', ADMIN_A],
      ['a scoped holder of the role', 'roles', ROLE_B_SCOPED_A],
      ['a super admin without membership', 'member', SUPER_ADMIN],
      ['a super admin without membership', 'admin', SUPER_ADMIN],
      ['a super admin without membership', 'roles', SUPER_ADMIN],
    ])('lets %s through the %s route', (_label, method, user) => {
      const context = routeContext(FakeOrganizationController, method, requestOf(user, ORGANIZATION_A));

      expect(guard().canActivate(context)).toBe(true);
    });

    it.each([
      ['an account without memberships', 'member', buildUser()],
      ['an admin of another organization', 'member', ADMIN_B],
      ['a member without an admin role', 'admin', MEMBER_A],
      ['a holder of another role', 'roles', ADMIN_A],
    ])('answers 403 FORBIDDEN to %s on the %s route', (_label, method, user) => {
      const context = routeContext(FakeOrganizationController, method, requestOf(user, ORGANIZATION_A));

      const error = errorOf(() => guard().canActivate(context));

      expect(error).toBeInstanceOf(AppError);
      expect(error).toMatchObject({ code: 'FORBIDDEN', status: HttpStatus.FORBIDDEN });
    });

    it.each([
      ['member', MEMBER_A],
      ['admin', ADMIN_A],
      ['roles', ROLE_B_SCOPED_A],
    ])('matches the organization id of the %s route in any letter case', (method, user) => {
      const context = routeContext(FakeOrganizationController, method, requestOf(user, ORGANIZATION_A.toUpperCase()));

      expect(guard().canActivate(context)).toBe(true);
    });

    it.each([
      ['fake-id', 'member'],
      ['665f1c2e8a1b2c3d4e5f6a7', 'member'],
      ['665f1c2e8a1b2c3d4e5f6a70x', 'member'],
      ['fake-id', 'admin'],
      ['fake-id', 'roles'],
    ])(
      'answers 400 VALIDATION_FAILED on organizationId for %s on the %s route, also to a super admin',
      (organizationId, method) => {
        const context = routeContext(FakeOrganizationController, method, requestOf(SUPER_ADMIN, organizationId));

        const error = errorOf(() => guard().canActivate(context));

        expect(error).toMatchObject({
          code: 'VALIDATION_FAILED',
          status: HttpStatus.BAD_REQUEST,
          details: { fields: [{ field: 'organizationId', constraints: ['isMongoId'] }] },
        });
      },
    );

    it('applies the policy of the controller to a handler without its own', () => {
      const context = routeContext(FakeClassPolicyController, 'inherited', requestOf(MEMBER_A, ORGANIZATION_A));

      expect(guard().canActivate(context)).toBe(true);
    });

    it('lets the policy of the handler override the one of the controller', () => {
      const context = routeContext(FakeClassPolicyController, 'overridden', requestOf(MEMBER_A, ORGANIZATION_A));

      const error = errorOf(() => guard().canActivate(context));

      expect(error).toMatchObject({ code: 'FORBIDDEN' });
    });

    it.each([
      ['a @Public handler inside a controller with a policy', FakeClassPolicyController, 'publicInside'],
      ['a handler with a policy inside a @Public controller', FakeClassPublicController, 'policyInside'],
    ])('refuses %s with an error that becomes a 500, even without a user', (_label, controller, method) => {
      const context = routeContext(controller, method, requestOf(null, ORGANIZATION_A));

      const error = errorOf(() => guard().canActivate(context));

      expect(error).toBeInstanceOf(AccessPolicyMisconfiguredError);
      expect(error).not.toBeInstanceOf(AppError);
      expect((error as Error).message).toContain(`${controller.name}.${method}`);
    });
  });
});
