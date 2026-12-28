/**
 * Status of an organization. Stable lowercase values: they are stored, so a value is never renamed
 * once released.
 */
export const ORGANIZATION_STATUSES = {
  ACTIVE: 'active',
  INACTIVE: 'inactive',
} as const;

export type OrganizationStatus = (typeof ORGANIZATION_STATUSES)[keyof typeof ORGANIZATION_STATUSES];

/**
 * Text limits of an organization, shared by the API schema, the API DTOs and the web forms. Lengths
 * count characters (code points) after trimming.
 */
export const ORGANIZATION_LIMITS = {
  name: { minLength: 1, maxLength: 120 },
  slug: { minLength: 2, maxLength: 60 },
} as const;

/**
 * Shape of an organization slug: lowercase letters and digits in groups joined by single hyphens, no
 * hyphen at either end (`liga-5-colonias`). The length is checked apart (`ORGANIZATION_LIMITS.slug`).
 */
export const ORGANIZATION_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** An organization as the API returns it, dates as ISO 8601 strings in UTC. */
export interface OrganizationResponse {
  readonly id: string;
  readonly name: string;
  /** Unique, URL-safe identifier (lowercase letters, digits and hyphens). */
  readonly slug: string;
  readonly status: OrganizationStatus;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** Body of the create organization endpoint (super admin only). New organizations start active. */
export interface CreateOrganizationRequest {
  readonly name: string;
  readonly slug: string;
}

/**
 * Body of the update organization endpoint (super admin only): rename it or change its slug. Every
 * field is optional, but at least one must be sent; `null` is rejected. The status is not changed here.
 */
export interface UpdateOrganizationRequest {
  readonly name?: string;
  readonly slug?: string;
}
