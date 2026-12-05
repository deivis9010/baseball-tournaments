/**
 * Generic contracts shared by the api and the web app: platform role and membership, error codes and
 * error shapes, pagination, health and the reference `example` resource.
 * This package ends up in the public web bundle: nothing internal or secret goes here.
 * This entry must never import from `../baseball`.
 */
export { PLATFORM_ROLES } from './auth/index.js';
export type { Membership, MembershipScope, PlatformRole } from './auth/index.js';
export {
  COMMON_ERROR_CODES,
  ERROR_CODES,
  EXAMPLE_ERROR_CODES,
  INVALID_FIELD_PLACEHOLDER,
  MAX_FIELD_ERRORS,
} from './errors/index.js';
export type { ErrorCode, ErrorDetails, ErrorResponse, FieldError, ValidationErrorDetails } from './errors/index.js';
export type { CreateExampleRequest, ExampleResponse, UpdateExampleRequest } from './example/index.js';
export type { HealthDownDetails, HealthResponse } from './health/index.js';
export { DEFAULT_PAGE, DEFAULT_PAGE_LIMIT, MAX_PAGE_LIMIT } from './pagination/index.js';
export type { PaginatedResponse, PaginationQuery } from './pagination/index.js';
