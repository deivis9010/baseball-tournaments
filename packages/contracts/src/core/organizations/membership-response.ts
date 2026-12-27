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

/**
 * The public fields of the account a membership points to. Only for platform administration: the
 * list that carries it is answered to a super admin only.
 */
export interface MembershipAccount {
  /** Trimmed and lowercase. */
  readonly email: string;
  /** Absent when the account has no display name. */
  readonly displayName?: string;
  /** `false` when the account is deactivated: the membership stays, but the account cannot sign in. */
  readonly active: boolean;
}

/** A membership with its account (`GET /api/organizations/:organizationId/members`, super admin only). */
export interface MembershipWithAccountResponse extends MembershipResponse {
  readonly account: MembershipAccount;
}
