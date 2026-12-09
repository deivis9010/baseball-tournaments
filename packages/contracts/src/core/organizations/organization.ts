/**
 * Status of an organization. Stable lowercase values: they are stored, so a value is never renamed
 * once released.
 */
export const ORGANIZATION_STATUSES = {
  ACTIVE: 'active',
  INACTIVE: 'inactive',
} as const;

export type OrganizationStatus = (typeof ORGANIZATION_STATUSES)[keyof typeof ORGANIZATION_STATUSES];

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
