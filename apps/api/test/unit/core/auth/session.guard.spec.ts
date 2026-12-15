import { describe, expect, it, jest } from '@jest/globals';
import { Controller, Get, HttpStatus } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Public } from '../../../../src/common/decorators/public.decorator';
import { AppError } from '../../../../src/common/errors/app-error';
import type { AccessTokenService } from '../../../../src/core/auth/access-token.service';
import type { AccessTokenClaims } from '../../../../src/core/auth/auth.types';
import { getAuthenticatedUser } from '../../../../src/core/auth/authenticated-user';
import {
  AllowWhilePasswordChangeRequired,
  Authenticated,
} from '../../../../src/core/auth/decorators/access-policy.decorators';
import { SessionGuard } from '../../../../src/core/auth/guards/session.guard';
import type { OrganizationsService } from '../../../../src/core/organizations/organizations.service';
import type { ActiveMembershipRecord } from '../../../../src/core/organizations/organizations.types';
import type { UsersRepository } from '../../../../src/core/users/users.repository';
import type { UserRecord } from '../../../../src/core/users/users.types';
import { routeContext } from './guard-context';

const USER_ID = '665f1c2e8a1b2c3d4e5f6a7b';
const ORGANIZATION_ID = '665f1c2e8a1b2c3d4e5f6a70';
const FAKE_JWT = 'fake.jwt.token';
const DATE = new Date('2026-01-15T10:00:00.000Z');

@Controller('fake')
class FakeController {
  @Get('public')
  @Public()
  open(): void {
    return undefined;
  }

  @Get('private')
  @Authenticated()
  closed(): void {
    return undefined;
  }

  @Get('change-password')
  @Authenticated()
  @AllowWhilePasswordChangeRequired()
  changePassword(): void {
    return undefined;
  }
}

@Public()
@Controller('fake-public')
class FakePublicController {
  @Get()
  open(): void {
    return undefined;
  }
}

function buildAccount(overrides: Partial<UserRecord> = {}): UserRecord {
  return {
    id: USER_ID,
    email: 'user@example.test',
    status: 'active',
    platformRoles: [],
    tokenVersion: 3,
    mustChangePassword: false,
    createdAt: DATE,
    updatedAt: DATE,
    ...overrides,
  };
}

const MEMBERSHIP: ActiveMembershipRecord = {
  id: '665f1c2e8a1b2c3d4e5f6a71',
  userId: USER_ID,
  organizationId: ORGANIZATION_ID,
  organizationName: 'Fake League',
  organizationSlug: 'fake-league',
  role: 'roleA',
  scope: { type: 'team', id: 'fake-team' },
  createdAt: DATE,
};

interface Fakes {
  readonly verify: jest.Mock<(token: string) => Promise<AccessTokenClaims>>;
  readonly findById: jest.Mock<(id: string) => Promise<UserRecord | null>>;
  readonly findActiveMembershipsOfUser: jest.Mock<(userId: string) => Promise<ActiveMembershipRecord[]>>;
}

function setUp(account: UserRecord | null = buildAccount(), claims: AccessTokenClaims = { sub: USER_ID, tv: 3 }) {
  const fakes: Fakes = {
    verify: jest.fn(() => Promise.resolve(claims)),
    findById: jest.fn(() => Promise.resolve(account)),
    findActiveMembershipsOfUser: jest.fn(() => Promise.resolve([MEMBERSHIP])),
  };
  const guard = new SessionGuard(
    new Reflector(),
    { verify: fakes.verify } as unknown as AccessTokenService,
    { findById: fakes.findById } as unknown as UsersRepository,
    { findActiveMembershipsOfUser: fakes.findActiveMembershipsOfUser } as unknown as OrganizationsService,
  );
  return { guard, fakes };
}

function requestWith(authorization?: string): { headers: Record<string, string> } {
  return { headers: authorization === undefined ? {} : { authorization } };
}

async function errorOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => {
      throw new Error('expected the guard to fail');
    },
    (error: unknown) => error,
  );
}

describe('SessionGuard', () => {
  it('lets a public route through without a token or any lookup', async () => {
    const { guard, fakes } = setUp();

    const allowed = await guard.canActivate(routeContext(FakeController, 'open', requestWith()));

    expect(allowed).toBe(true);
    expect(fakes.verify).not.toHaveBeenCalled();
  });

  it('lets a route of a public controller through', async () => {
    const { guard } = setUp();

    const allowed = await guard.canActivate(routeContext(FakePublicController, 'open', requestWith()));

    expect(allowed).toBe(true);
  });

  it.each([
    ['no Authorization header', undefined],
    ['another scheme', 'Basic ZmFrZTpmYWtl'],
    ['a Bearer without a JWT shape', 'Bearer fake-token'],
    ['an empty Bearer', 'Bearer '],
  ])('answers 401 UNAUTHENTICATED for %s, without verifying anything', async (_label, authorization) => {
    const { guard, fakes } = setUp();

    const error = await errorOf(guard.canActivate(routeContext(FakeController, 'closed', requestWith(authorization))));

    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code: 'UNAUTHENTICATED', status: HttpStatus.UNAUTHORIZED });
    expect(fakes.verify).not.toHaveBeenCalled();
  });

  it('accepts the Bearer scheme in any case and verifies the token', async () => {
    const { guard, fakes } = setUp();

    await guard.canActivate(routeContext(FakeController, 'closed', requestWith(`bearer ${FAKE_JWT}`)));

    expect(fakes.verify).toHaveBeenCalledWith(FAKE_JWT);
  });

  it('propagates the 401 of a token that does not verify', async () => {
    const { guard, fakes } = setUp();
    fakes.verify.mockRejectedValue(new AppError('UNAUTHENTICATED', HttpStatus.UNAUTHORIZED));

    const error = await errorOf(
      guard.canActivate(routeContext(FakeController, 'closed', requestWith(`Bearer ${FAKE_JWT}`))),
    );

    expect(error).toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(fakes.findById).not.toHaveBeenCalled();
  });

  it.each([
    ['a missing account', null, 3],
    ['an inactive account', buildAccount({ status: 'inactive' }), 3],
    ['an older tokenVersion', buildAccount({ tokenVersion: 4 }), 3],
    ['a newer tokenVersion', buildAccount({ tokenVersion: 2 }), 3],
  ])('answers 401 UNAUTHENTICATED for %s', async (_label, account, tv) => {
    const { guard, fakes } = setUp(account, { sub: USER_ID, tv });
    const request = requestWith(`Bearer ${FAKE_JWT}`);

    const error = await errorOf(guard.canActivate(routeContext(FakeController, 'closed', request)));

    expect(error).toMatchObject({ code: 'UNAUTHENTICATED', status: HttpStatus.UNAUTHORIZED });
    expect(fakes.findActiveMembershipsOfUser).not.toHaveBeenCalled();
    expect(getAuthenticatedUser(request)).toBeUndefined();
  });

  it('attaches the account with its active memberships to the request', async () => {
    const { guard, fakes } = setUp(buildAccount({ platformRoles: ['superAdmin'] }));
    const request = requestWith(`Bearer ${FAKE_JWT}`);

    const allowed = await guard.canActivate(routeContext(FakeController, 'closed', request));

    expect(allowed).toBe(true);
    expect(fakes.findById).toHaveBeenCalledWith(USER_ID);
    expect(fakes.findActiveMembershipsOfUser).toHaveBeenCalledWith(USER_ID);
    expect(getAuthenticatedUser(request)).toStrictEqual({
      id: USER_ID,
      platformRoles: ['superAdmin'],
      memberships: [
        {
          organizationId: ORGANIZATION_ID,
          organizationName: 'Fake League',
          organizationSlug: 'fake-league',
          role: 'roleA',
          scope: { type: 'team', id: 'fake-team' },
        },
      ],
      mustChangePassword: false,
    });
  });

  it('answers 403 PASSWORD_CHANGE_REQUIRED on other routes while the password must change', async () => {
    const { guard } = setUp(buildAccount({ mustChangePassword: true }));

    const error = await errorOf(
      guard.canActivate(routeContext(FakeController, 'closed', requestWith(`Bearer ${FAKE_JWT}`))),
    );

    expect(error).toMatchObject({ code: 'PASSWORD_CHANGE_REQUIRED', status: HttpStatus.FORBIDDEN });
  });

  it('lets a route marked @AllowWhilePasswordChangeRequired through while the password must change', async () => {
    const { guard } = setUp(buildAccount({ mustChangePassword: true }));
    const request = requestWith(`Bearer ${FAKE_JWT}`);

    const allowed = await guard.canActivate(routeContext(FakeController, 'changePassword', request));

    expect(allowed).toBe(true);
    expect(getAuthenticatedUser(request)).toMatchObject({ mustChangePassword: true });
  });
});
