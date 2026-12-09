import type { PlatformRole } from '@baseball-tournaments/contracts/core';
import { type CustomDecorator, SetMetadata } from '@nestjs/common';

/** Metadata key of the access policies of a route or controller (an array, see `addAccessPolicy`). */
export const ACCESS_POLICY_KEY = 'accessPolicies';

/** Metadata key set by `@AllowWhilePasswordChangeRequired()`. */
export const ALLOW_WHILE_PASSWORD_CHANGE_REQUIRED_KEY = 'allowWhilePasswordChangeRequired';

/** Name of the route parameter that carries the organization of an organization policy. */
export const ORGANIZATION_ID_PARAM = 'organizationId';

/**
 * Who may call a route. Every non-public route declares exactly one (deny by default): the
 * `AccessPolicyGuard` answers 500 for a route without one, and a unit test walks every route.
 *
 * - `authenticated`: any signed-in account, no organization involved.
 * - `platformRoles`: an account with at least one of `roles` (platform roles, not organization ones).
 * - `organizationMember` / `organizationAdmin` / `organizationRoles`: the route has an
 *   `:organizationId` param and the account holds, in that organization, any membership / a role
 *   registered as admin / one of `roles`. A `superAdmin` passes all three in any organization.
 */
export type AccessPolicy =
  | { readonly kind: 'authenticated' }
  | { readonly kind: 'platformRoles'; readonly roles: readonly PlatformRole[] }
  | { readonly kind: 'organizationMember' }
  | { readonly kind: 'organizationAdmin' }
  | { readonly kind: 'organizationRoles'; readonly roles: readonly string[] };

/** A decorator usable on a controller class or on one of its route handlers. */
export type AccessPolicyDecorator = ClassDecorator & MethodDecorator;

/**
 * Adds `policy` to the policies of the decorated route (or controller), keeping the ones already
 * there instead of overwriting them like `SetMetadata` would. So two policies on the same target are
 * visible, and the guard and the route test reject them instead of silently keeping the last one.
 */
function addAccessPolicy(policy: AccessPolicy): AccessPolicyDecorator {
  return (target: object, _key?: string | symbol, descriptor?: PropertyDescriptor): void => {
    const holder: unknown = descriptor === undefined ? target : descriptor.value;
    if (typeof holder !== 'object' && typeof holder !== 'function') return;
    if (holder === null) return;
    const existing: unknown = Reflect.getMetadata(ACCESS_POLICY_KEY, holder);
    const policies: readonly AccessPolicy[] = Array.isArray(existing) ? (existing as AccessPolicy[]) : [];
    Reflect.defineMetadata(ACCESS_POLICY_KEY, [...policies, policy], holder);
  };
}

/** Any signed-in account; for routes that do not belong to an organization (for example "my account"). */
export const Authenticated = (): AccessPolicyDecorator => addAccessPolicy({ kind: 'authenticated' });

/** An account with at least one of the platform `roles` (for example `superAdmin`). */
export const PlatformRoles = (...roles: PlatformRole[]): AccessPolicyDecorator =>
  addAccessPolicy({ kind: 'platformRoles', roles });

/** Any membership in the organization of the `:organizationId` route param. */
export const OrganizationMember = (): AccessPolicyDecorator => addAccessPolicy({ kind: 'organizationMember' });

/** A membership with an admin role (registered with `adminRoles`) in the route's organization. */
export const OrganizationAdmin = (): AccessPolicyDecorator => addAccessPolicy({ kind: 'organizationAdmin' });

/**
 * A membership with one of `roles` in the route's organization. The core treats roles as opaque
 * strings: the domain passes its own (for example the league roles). A scoped membership (a team
 * manager) passes too; narrowing to its scope is the service's job.
 */
export const OrganizationRoles = (...roles: string[]): AccessPolicyDecorator =>
  addAccessPolicy({ kind: 'organizationRoles', roles });

/**
 * Lets a route run while the account must still change its password (the change password and
 * sign-out routes). Every other route answers 403 PASSWORD_CHANGE_REQUIRED for such an account.
 */
export const AllowWhilePasswordChangeRequired = (): CustomDecorator =>
  SetMetadata(ALLOW_WHILE_PASSWORD_CHANGE_REQUIRED_KEY, true);
