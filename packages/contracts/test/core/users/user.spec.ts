import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  USER_STATUSES,
  type CreateUserRequest,
  type CreateUserResponse,
  type ListUsersQuery,
  type PaginationQuery,
  type PasswordSetupLinkResponse,
  type UpdateUserStatusRequest,
  type UserResponse,
  type UserStatus,
} from '../../../src/core/index.js';

describe('user contract', () => {
  it('has the active and inactive statuses', () => {
    expect(USER_STATUSES).toEqual({ ACTIVE: 'active', INACTIVE: 'inactive' });
    expectTypeOf<UserStatus>().toEqualTypeOf<'active' | 'inactive'>();
  });

  it('creates a user without a password', () => {
    expectTypeOf<keyof CreateUserRequest>().toEqualTypeOf<'email' | 'displayName'>();
  });

  it('exposes only public user fields', () => {
    expectTypeOf<keyof UserResponse>().toEqualTypeOf<
      'id' | 'email' | 'displayName' | 'status' | 'platformRoles' | 'mustChangePassword' | 'createdAt' | 'updatedAt'
    >();
  });

  it('answers a created user with its one-use setup link', () => {
    expectTypeOf<CreateUserResponse>().toEqualTypeOf<{
      readonly user: UserResponse;
      readonly setupLink: PasswordSetupLinkResponse;
    }>();
  });

  it('changes the status with the status only', () => {
    expectTypeOf<UpdateUserStatusRequest>().toEqualTypeOf<{ readonly status: UserStatus }>();
  });

  it('lists accounts by page with an optional email prefix', () => {
    expectTypeOf<ListUsersQuery>().toExtend<PaginationQuery>();
    expectTypeOf<keyof ListUsersQuery>().toEqualTypeOf<'page' | 'limit' | 'email'>();
    expectTypeOf<ListUsersQuery['email']>().toEqualTypeOf<string | undefined>();
    expectTypeOf<Record<string, never>>().toExtend<ListUsersQuery>();
  });
});
