import type { Membership, MembershipScope } from '../auth/index.js';

/**
 * Body of the create membership endpoint, nested under the organization
 * (`/api/organizations/:organizationId/memberships`). `role` is opaque here: the API checks it
 * against the roles the domain registered.
 */
export interface CreateMembershipRequest {
  readonly userId: string;
  readonly role: string;
  /** Absent when the role applies to the whole organization. */
  readonly scope?: MembershipScope;
}

/** A membership as the API returns it, dates as ISO 8601 strings in UTC. */
export interface MembershipResponse extends Membership<string> {
  readonly id: string;
  readonly userId: string;
  readonly createdAt: string;
}
