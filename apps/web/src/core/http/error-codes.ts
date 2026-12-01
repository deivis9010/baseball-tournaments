// TODO(H4): replace the API codes with @baseball-tournaments/contracts core error codes.

/**
 * Generic error codes the web knows how to translate. Each one needs an `errors.<CODE>` text in
 * every core locale (typecheck and a test enforce it). Domain codes are added by their features.
 */
export const ERROR_CODES = {
  // Codes sent by the API (`apps/api/src/common/errors/error-codes.ts`).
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
  // Client-only codes: the API never sends them.
  /** The request failed before any response arrived (offline, DNS, CORS, aborted connection). */
  NETWORK_ERROR: 'NETWORK_ERROR',
  /** A response arrived but its body is not a `{ code }` JSON, for example an HTML page from a proxy. */
  UNEXPECTED_RESPONSE: 'UNEXPECTED_RESPONSE',
} as const;

export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];

const KNOWN_CODES: readonly string[] = Object.values(ERROR_CODES);

/** Narrows a code received from the API to one the web can translate. */
export function isKnownErrorCode(code: unknown): code is ErrorCode {
  return typeof code === 'string' && KNOWN_CODES.includes(code);
}
