import type { MeMembership, PlatformRole } from '@baseball-tournaments/contracts/core';

/**
 * The account behind the current request, as the session guard loaded it on this request: never
 * from the token alone, so a deactivation, a password change or a removed membership takes effect at
 * once. Memberships of inactive organizations are already left out. Organization roles are opaque
 * strings here; the domain registers them (`OrganizationsModule.forRoot`). Each membership also
 * carries the name and slug of its organization, read in the same query, for `GET /api/me`.
 */
export interface AuthenticatedUser {
  readonly id: string;
  readonly platformRoles: readonly PlatformRole[];
  readonly memberships: readonly MeMembership[];
  readonly mustChangePassword: boolean;
}

/**
 * The authenticated user of each request, keyed by the request object itself. A `WeakMap` instead of
 * a property on the Express request: nothing else can write it (the request carries no `user` a
 * middleware or a body could fake), it needs no declaration merging or `any`, and the entry goes
 * away with the request.
 */
const usersByRequest = new WeakMap<object, AuthenticatedUser>();

/** Called by the session guard once the token, the account and its memberships are checked. */
export function setAuthenticatedUser(request: object, user: AuthenticatedUser): void {
  usersByRequest.set(request, user);
}

/** The user the session guard attached to `request`, or `undefined` on a public route. */
export function getAuthenticatedUser(request: object): AuthenticatedUser | undefined {
  return usersByRequest.get(request);
}
