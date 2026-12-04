import type { ErrorDetails } from '../errors/index.js';

/**
 * Body of a healthy `GET /api/health`. It never carries a version, host, URI or error message:
 * the endpoint is public and those would help an attacker map the deployment.
 */
export interface HealthResponse {
  readonly status: 'ok';
  /** State of each dependency the API needs to serve requests. */
  readonly checks: { readonly mongo: 'up' };
}

/**
 * `details` of the 503 SERVICE_UNAVAILABLE of `GET /api/health`: which check failed, never why
 * (no error message, host or URI).
 */
export interface HealthDownDetails extends ErrorDetails {
  readonly checks: { readonly mongo: 'down' };
}
