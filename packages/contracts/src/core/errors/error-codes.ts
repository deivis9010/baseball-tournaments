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

/** Every error code the API can send, grouped by area above. */
export const ERROR_CODES = {
  ...COMMON_ERROR_CODES,
  ...EXAMPLE_ERROR_CODES,
} as const;

export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];
