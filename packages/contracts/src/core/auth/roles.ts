/**
 * Roles that belong to the platform itself, not to any organization. Stable camelCase values: they
 * are stored with the account, so a value is never renamed once released. The roles inside an
 * organization are supplied by the domain (see `Membership`).
 */
export const PLATFORM_ROLES = {
  SUPER_ADMIN: 'superAdmin',
} as const;

export type PlatformRole = (typeof PLATFORM_ROLES)[keyof typeof PLATFORM_ROLES];
