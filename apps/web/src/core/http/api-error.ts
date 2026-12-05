import type { ErrorDetails } from '@baseball-tournaments/contracts/core';

import type { ErrorResponseBody } from './is-error-response';

export interface ApiErrorInit {
  /** HTTP status, or `0` when no response arrived. */
  status: number;
  /** Error code. A plain string: the API may send domain codes the web does not know yet. */
  code: string;
  /** A plain object; narrow it with a guard such as `isValidationErrorDetails` before reading it. */
  details?: ErrorDetails;
  /** Value of the `x-request-id` response header, to find the request in the API logs. */
  requestId?: string;
}

/**
 * Error of an HTTP call. It never keeps the server `message`: its own `message` is the code, so
 * logging or showing it by mistake cannot leak server internals. Show it with `translateError`.
 */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: ErrorDetails | undefined;
  readonly requestId?: string;

  constructor({ status, code, details, requestId }: ApiErrorInit) {
    super(code);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.requestId = requestId;
  }

  /** Builds the error from a body read by `parseErrorResponse`, which already dropped the `message`. */
  static fromResponse(status: number, body: ErrorResponseBody, requestId?: string): ApiError {
    return new ApiError({ status, code: body.code, details: body.details, requestId });
  }
}
