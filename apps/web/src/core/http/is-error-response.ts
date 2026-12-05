import type { ErrorDetails } from '@baseball-tournaments/contracts/core';

/**
 * API error body as the web keeps it. `code` stays a plain string: the API may send codes the web
 * does not know yet. The server `message` is for developers only and is never kept (ADR 0007).
 */
export interface ErrorResponseBody {
  readonly code: string;
  readonly details?: ErrorDetails;
}

/**
 * A plain object, as `JSON.parse` builds: not `null`, not an array, and with the prototype
 * `Object.prototype` or none. Anything else (a string, a number, an array, a class instance) is not
 * valid `ErrorDetails`.
 */
function isPlainObject(value: unknown): value is ErrorDetails {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/**
 * Reads a parsed response body as an API error: a non-blank string `code` and an optional string
 * `message`, or `undefined` when it is not one. Builds a new object with the `code` and, only when it
 * is a plain object, the `details`; other `details` are dropped and the `code` is kept. The `message`
 * is validated but never copied.
 */
export function parseErrorResponse(value: unknown): ErrorResponseBody | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return undefined;
  }
  if (!('code' in value) || typeof value.code !== 'string' || value.code.trim() === '') {
    return undefined;
  }
  if ('message' in value && value.message !== undefined && typeof value.message !== 'string') {
    return undefined;
  }
  const details = 'details' in value ? value.details : undefined;
  return isPlainObject(details) ? { code: value.code, details } : { code: value.code };
}
