import { describe, expect, it } from '@jest/globals';
import { Controller, Get } from '@nestjs/common';
import { type AuthenticatedUser, setAuthenticatedUser } from '../../../../src/core/auth/authenticated-user';
import {
  currentOrganizationIdOf,
  currentUserOf,
  MissingAuthenticatedUserError,
} from '../../../../src/core/auth/decorators/current-user.decorator';
import { MissingOrganizationParamError } from '../../../../src/core/auth/organization-id-param';
import { routeContext } from './guard-context';

const USER: AuthenticatedUser = {
  id: '665f1c2e8a1b2c3d4e5f6a7b',
  platformRoles: [],
  memberships: [],
  mustChangePassword: false,
};

@Controller('fake')
class FakeController {
  @Get()
  route(): void {
    return undefined;
  }
}

describe('@CurrentUser()', () => {
  it('returns the user the session guard attached to the request', () => {
    const request = {};
    setAuthenticatedUser(request, USER);

    expect(currentUserOf(routeContext(FakeController, 'route', request))).toBe(USER);
  });

  it('fails closed on a request without an authenticated user', () => {
    expect(() => currentUserOf(routeContext(FakeController, 'route', {}))).toThrow(MissingAuthenticatedUserError);
  });

  it('never sees the user of another request', () => {
    setAuthenticatedUser({}, USER);

    expect(() => currentUserOf(routeContext(FakeController, 'route', {}))).toThrow(MissingAuthenticatedUserError);
  });
});

describe('@CurrentOrganizationId()', () => {
  it('returns the :organizationId of the route in lowercase', () => {
    const request = { params: { organizationId: '665F1C2E8A1B2C3D4E5F6A70' } };

    expect(currentOrganizationIdOf(routeContext(FakeController, 'route', request))).toBe('665f1c2e8a1b2c3d4e5f6a70');
  });

  it('answers 400 VALIDATION_FAILED on organizationId for a value that is not an ObjectId', () => {
    const request = { params: { organizationId: 'fake-id' } };

    expect(() => currentOrganizationIdOf(routeContext(FakeController, 'route', request))).toThrow(
      expect.objectContaining({ code: 'VALIDATION_FAILED', status: 400 }),
    );
  });

  it('fails closed on a route without :organizationId', () => {
    expect(() => currentOrganizationIdOf(routeContext(FakeController, 'route', { params: {} }))).toThrow(
      MissingOrganizationParamError,
    );
  });
});
