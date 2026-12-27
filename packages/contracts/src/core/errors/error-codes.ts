/**
 * Generic error codes of the API. Stable and UPPER_SNAKE_CASE: the web translates them, so a code
 * is never renamed once released. Domain codes are added by their own modules.
 */
export const COMMON_ERROR_CODES = {
  INTERNAL_ERROR: 'INTERNAL_ERROR',
  VALIDATION_FAILED: 'VALIDATION_FAILED',
  REQUEST_MALFORMED: 'REQUEST_MALFORMED',
  REQUEST_REJECTED: 'REQUEST_REJECTED',
  UNAUTHENTICATED: 'UNAUTHENTICATED',
  FORBIDDEN: 'FORBIDDEN',
  CONFLICT: 'CONFLICT',
  ROUTE_NOT_FOUND: 'ROUTE_NOT_FOUND',
  PAYLOAD_TOO_LARGE: 'PAYLOAD_TOO_LARGE',
  RATE_LIMIT_EXCEEDED: 'RATE_LIMIT_EXCEEDED',
  SERVICE_UNAVAILABLE: 'SERVICE_UNAVAILABLE',
} as const;

/** Codes of the reference `example` module (core/example). */
export const EXAMPLE_ERROR_CODES = {
  EXAMPLE_NOT_FOUND: 'EXAMPLE_NOT_FOUND',
  EXAMPLE_NAME_TAKEN: 'EXAMPLE_NAME_TAKEN',
} as const;

/**
 * Codes of sign in, session and password endpoints. `INVALID_CREDENTIALS` covers a wrong password,
 * an unknown email and an inactive or locked account alike, so the answer never reveals which
 * accounts exist or their state.
 */
export const AUTH_ERROR_CODES = {
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  CSRF_CHECK_FAILED: 'CSRF_CHECK_FAILED',
  CURRENT_PASSWORD_INCORRECT: 'CURRENT_PASSWORD_INCORRECT',
  PASSWORD_CHANGE_REQUIRED: 'PASSWORD_CHANGE_REQUIRED',
  PASSWORD_CHANGE_CONFLICT: 'PASSWORD_CHANGE_CONFLICT',
  PASSWORD_SETUP_TOKEN_INVALID: 'PASSWORD_SETUP_TOKEN_INVALID',
} as const;

/**
 * Codes of the user administration endpoints. `LAST_SUPER_ADMIN`: the change would leave the platform
 * without any active super admin, so it is refused. `USER_INACTIVE`: the account is deactivated, so
 * the operation (a new password setup link) is refused; reactivate it first.
 */
export const USER_ERROR_CODES = {
  USER_NOT_FOUND: 'USER_NOT_FOUND',
  USER_EMAIL_TAKEN: 'USER_EMAIL_TAKEN',
  LAST_SUPER_ADMIN: 'LAST_SUPER_ADMIN',
  USER_INACTIVE: 'USER_INACTIVE',
} as const;

/** Codes of the organization and membership endpoints. */
export const ORGANIZATION_ERROR_CODES = {
  ORGANIZATION_NOT_FOUND: 'ORGANIZATION_NOT_FOUND',
  ORGANIZATION_SLUG_TAKEN: 'ORGANIZATION_SLUG_TAKEN',
  MEMBERSHIP_NOT_FOUND: 'MEMBERSHIP_NOT_FOUND',
  MEMBERSHIP_EXISTS: 'MEMBERSHIP_EXISTS',
} as const;

/** Every error code the API can send, grouped by area above. */
export const ERROR_CODES = {
  ...COMMON_ERROR_CODES,
  ...EXAMPLE_ERROR_CODES,
  ...AUTH_ERROR_CODES,
  ...USER_ERROR_CODES,
  ...ORGANIZATION_ERROR_CODES,
} as const;

export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];
