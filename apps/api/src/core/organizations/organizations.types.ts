/*
 * Plain types shared by the layers of the `organizations` module. A role is an opaque string here:
 * the composition root registers the valid ones (`OrganizationsModule.forRoot`), so the core never
 * knows the domain's roles.
 */
import type { MembershipScope, OrganizationStatus } from '@baseball-tournaments/contracts/core';

/** An organization as the rest of the app sees it: a plain object, `id` as a string, no Mongoose types. */
export interface OrganizationRecord {
  readonly id: string;
  readonly name: string;
  /** Unique, lowercase letters, digits and single hyphens. */
  readonly slug: string;
  readonly status: OrganizationStatus;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

/** A role held by an account inside one organization (memberships are never updated, only created and deleted). */
export interface MembershipRecord {
  readonly id: string;
  readonly userId: string;
  readonly organizationId: string;
  readonly role: string;
  /** Absent when the role applies to the whole organization. */
  readonly scope?: MembershipScope;
  readonly createdAt: Date;
}

/**
 * A membership that grants access (its organization exists and is active), with the name and slug of
 * that organization, read in the same query, so "my account" can show them without another request.
 */
export interface ActiveMembershipRecord extends MembershipRecord {
  readonly organizationName: string;
  readonly organizationSlug: string;
}

/** Fields of a new organization; it starts active. The slug is stored trimmed and lowercase. */
export interface CreateOrganizationInput {
  readonly name: string;
  readonly slug: string;
}

/**
 * Fields of an organization a PATCH changes: a missing field keeps its value, at least one is present.
 * The slug arrives trimmed and already lowercase (the DTO checks its pattern). The status is not here.
 */
export interface UpdateOrganizationInput {
  readonly name?: string;
  readonly slug?: string;
}

/** Fields of a new membership; the organization comes from the path, not from this input. */
export interface CreateMembershipInput {
  readonly userId: string;
  readonly role: string;
  readonly scope?: MembershipScope;
}

/** What the repository stores for a new membership. */
export interface CreateMembershipData extends CreateMembershipInput {
  readonly organizationId: string;
}

/** Roles the composition root registers with `OrganizationsModule.forRoot`. */
export interface OrganizationRolesOptions {
  /** Every role a membership may hold. Non-empty, unique short identifiers (`ORGANIZATION_ROLE_PATTERN`). */
  readonly roles: readonly string[];
  /** The roles that administer an organization (`@OrganizationAdmin()`); a subset of `roles`. */
  readonly adminRoles: readonly string[];
  /**
   * The roles an organization admin may grant and revoke in its own organization (through a domain
   * endpoint that fixes the scope); a subset of `roles`, never an admin role. Absent: none.
   */
  readonly delegableRoles?: readonly string[];
}

/** The public fields of the account of a membership (delegation lists and the super admin member list). */
export interface MembershipAccountRecord {
  /** Trimmed and lowercase. */
  readonly email: string;
  /** Absent when the account has no display name. */
  readonly displayName?: string;
  /** `false` when the account is deactivated: the membership stays, but the account cannot sign in. */
  readonly active: boolean;
}

/** A membership with the public fields of its account, read in a second query by account id. */
export interface MembershipWithAccountRecord extends MembershipRecord {
  readonly account: MembershipAccountRecord;
}

/** A membership of a delegable role with its account, what the delegation methods return. */
export type DelegatedMembershipRecord = MembershipWithAccountRecord;

/** An active account an organization admin looks up by email before delegating a role to it. */
export interface ActiveAccountRecord {
  readonly id: string;
  readonly email: string;
  readonly displayName?: string;
}

/**
 * A membership an organization admin grants: the account is named by its email (looked up exactly,
 * normalized like every stored email), the role must be delegable and the scope is decided by the
 * domain endpoint, never by the request body.
 */
export interface DelegatedMembershipInput {
  readonly email: string;
  readonly role: string;
  readonly scope?: MembershipScope;
}

/**
 * Which memberships a delegation method may see or remove: one delegable role with exactly this scope
 * (absent: memberships without scope). A membership of another role or scope looks missing.
 */
export interface DelegatedMembershipFilter {
  readonly role: string;
  readonly scope?: MembershipScope;
}

/** The public fields of an account, by its id (an account referenced by a domain document). */
export interface PublicAccountRecord extends MembershipAccountRecord {
  readonly id: string;
}

/** An active account that holds a membership of one role in an organization, what a domain list shows. */
export interface RoleMemberRecord {
  readonly userId: string;
  readonly email: string;
  readonly displayName?: string;
}
