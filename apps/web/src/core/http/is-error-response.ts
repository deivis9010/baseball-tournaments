/** Body of an API error response. `message` is for developers only and is never shown. */
export interface ErrorResponseBody {
  readonly code: string;
  readonly message?: string;
  // TODO(H4): type `details` with the contracts package (for example `ValidationErrorDetails`).
  readonly details?: unknown;
}

/** Narrows a parsed response body to the API error shape: a non-blank `code` and an optional string `message`. */
export function isErrorResponse(value: unknown): value is ErrorResponseBody {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  if (!('code' in value) || typeof value.code !== 'string' || value.code.trim() === '') {
    return false;
  }
  return !('message' in value) || value.message === undefined || typeof value.message === 'string';
}
