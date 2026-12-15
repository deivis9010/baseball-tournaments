import type { ErrorCode } from './error-codes.js';

/** Most invalid fields reported in one error, so a huge body cannot produce a huge reply. */
export const MAX_FIELD_ERRORS = 50;

/** Reported instead of a field path that is not safe to reflect back to the client. */
export const INVALID_FIELD_PLACEHOLDER = '<invalid-field>';

/** Data the UI needs to react to an error. It must be JSON-serializable and never echo secrets. */
export type ErrorDetails = Readonly<Record<string, unknown>>;

/**
 * Body of every error response of the API. No other key is ever sent (never `stack`). `TCode`
 * defaults to the core codes; the API widens it with the codes its domain modules declare
 * (ADR 0012).
 */
export interface ErrorResponse<TCode extends string = ErrorCode> {
  readonly code: TCode;
  /** For developers only; users never see it and it never echoes user input. */
  readonly message?: string;
  readonly details?: ErrorDetails;
}

/** One invalid input field, with the keys of the failed constraints (for example `isString`). */
export interface FieldError {
  /**
   * Dotted path of the field, for example `address.street` or `items.0.name`. Field names come from
   * the client, so a path that does not match `[A-Za-z0-9_.]{1,64}` is replaced by
   * `INVALID_FIELD_PLACEHOLDER`.
   */
  readonly field: string;
  readonly constraints: readonly string[];
}

/**
 * `details` of a `VALIDATION_FAILED` error built by the global `ValidationPipe` (DTO body, query and
 * params). `details` is optional on `VALIDATION_FAILED`: other 400s, such as a built-in
 * `Parse*Pipe`, answer with the code only, so the web must not assume `details.fields` exists.
 */
export interface ValidationErrorDetails extends ErrorDetails {
  /** Invalid fields, at most `MAX_FIELD_ERRORS` of them. */
  readonly fields: readonly FieldError[];
  /** Present and `true` only when there were more invalid fields than `MAX_FIELD_ERRORS`. */
  readonly truncated?: true;
}
