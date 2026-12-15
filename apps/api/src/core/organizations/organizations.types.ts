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
}
