/**
 * Generic contracts shared by the api and the web app: auth (session, account, password policy),
 * users, organizations and memberships, error codes and error shapes, pagination, health, text length
 * and the reference `example` resource.
 * This package ends up in the public web bundle: nothing internal or secret goes here.
 * This entry must never import from `../baseball`.
 */
export {
  ACCOUNT_PATHS,
  AUTH_PATHS,
  CSRF_HEADER_NAME,
  CSRF_HEADER_VALUE,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  PLATFORM_ROLES,
} from './auth/index.js';
export type {
  AccessTokenResponse,
  AccountPath,
  AuthPath,
  ChangePasswordRequest,
  LoginRequest,
  MeMembership,
  MeResponse,
  Membership,
  MembershipScope,
  PasswordResetRequest,
  PasswordSetupLinkResponse,
  PlatformRole,
} from './auth/index.js';
export {
  AUTH_ERROR_CODES,
  COMMON_ERROR_CODES,
  ERROR_CODES,
  EXAMPLE_ERROR_CODES,
  INVALID_FIELD_PLACEHOLDER,
  MAX_FIELD_ERRORS,
  ORGANIZATION_ERROR_CODES,
  USER_ERROR_CODES,
} from './errors/index.js';
export type { ErrorCode, ErrorDetails, ErrorResponse, FieldError, ValidationErrorDetails } from './errors/index.js';
export type { CreateExampleRequest, ExampleResponse, UpdateExampleRequest } from './example/index.js';
export type { HealthDownDetails, HealthResponse } from './health/index.js';
export { ORGANIZATION_LIMITS, ORGANIZATION_SLUG_PATTERN, ORGANIZATION_STATUSES } from './organizations/index.js';
export type {
  CreateMembershipRequest,
  CreateOrganizationRequest,
  MembershipAccount,
  MembershipResponse,
  MembershipWithAccountResponse,
  OrganizationResponse,
  OrganizationStatus,
  UpdateOrganizationRequest,
} from './organizations/index.js';
export { DEFAULT_PAGE, DEFAULT_PAGE_LIMIT, MAX_PAGE, MAX_PAGE_LIMIT } from './pagination/index.js';
export type { PaginatedResponse, PaginationQuery } from './pagination/index.js';
export { textLength } from './text/index.js';
export { USER_STATUSES } from './users/index.js';
export type {
  CreateUserRequest,
  CreateUserResponse,
  ListUsersQuery,
  UpdateUserStatusRequest,
  UserResponse,
  UserStatus,
} from './users/index.js';
