import {
  type CreateUserRequest,
  type CreateUserResponse,
  type PaginatedResponse,
  type PasswordSetupLinkResponse,
  PLATFORM_ROLES,
  type PlatformRole,
  USER_STATUSES,
  type UpdateUserStatusRequest,
  type UserResponse,
  type UserStatus,
} from '@baseball-tournaments/contracts/core';

import { ApiError } from '../../http/api-error';
import { WEB_ERROR_CODES } from '../../http/error-codes';
import type { HttpClient } from '../../http/http-client';
import { isPaginatedResponse } from '../../http/is-paginated-response';

/** The account administration endpoints (super admin only). */
const USERS_PATH = '/users';

export interface UserPageQuery {
  /** 1-based page. */
  readonly page: number;
  readonly limit: number;
  /** Start of the email; empty lists every account. */
  readonly email: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isUserStatus(value: unknown): value is UserStatus {
  return Object.values(USER_STATUSES).some((status) => status === value);
}

function isPlatformRole(value: unknown): value is PlatformRole {
  return Object.values(PLATFORM_ROLES).some((role) => role === value);
}

/**
 * Narrows an untrusted value to a `UserResponse`. An unknown status or platform role fails it (fail
 * closed): the web must not guess what a value it does not know means.
 */
export function isUserResponse(value: unknown): value is UserResponse {
  if (!isRecord(value)) {
    return false;
  }
  const { id, email, displayName, status, platformRoles, mustChangePassword, createdAt, updatedAt } = value;
  return (
    typeof id === 'string' &&
    id !== '' &&
    typeof email === 'string' &&
    (displayName === undefined || typeof displayName === 'string') &&
    isUserStatus(status) &&
    Array.isArray(platformRoles) &&
    platformRoles.every(isPlatformRole) &&
    typeof mustChangePassword === 'boolean' &&
    typeof createdAt === 'string' &&
    typeof updatedAt === 'string'
  );
}

/**
 * One page of the accounts, sorted by email by the API, optionally only those whose email starts with
 * `email`. Rejects with the `ApiError` of the API, or `UNEXPECTED_RESPONSE` for a malformed body.
 */
export async function fetchUsersPage(
  client: HttpClient,
  { page, limit, email }: UserPageQuery,
  signal?: AbortSignal,
): Promise<PaginatedResponse<UserResponse>> {
  const response = await client.get(USERS_PATH, {
    query: { page, limit, email: email === '' ? undefined : email },
    signal,
  });
  if (!isPaginatedResponse(response, isUserResponse)) {
    throw new ApiError({ status: 200, code: WEB_ERROR_CODES.UNEXPECTED_RESPONSE });
  }
  return response;
}

/**
 * Narrows an untrusted value to a `PasswordSetupLinkResponse` (also the `setupLink` of a creation): a
 * non-empty token and a valid instant.
 */
export function isPasswordSetupLinkResponse(value: unknown): value is PasswordSetupLinkResponse {
  if (!isRecord(value)) {
    return false;
  }
  const { token, expiresAt } = value;
  return (
    typeof token === 'string' && token !== '' && typeof expiresAt === 'string' && !Number.isNaN(Date.parse(expiresAt))
  );
}

/** Narrows an untrusted value to a `CreateUserResponse`: the new account and its invitation link. */
export function isCreateUserResponse(value: unknown): value is CreateUserResponse {
  return isRecord(value) && isUserResponse(value.user) && isPasswordSetupLinkResponse(value.setupLink);
}

/**
 * Creates an account (super admin only) and returns it with its one-use invitation link. The caller
 * keeps the token only in memory and shows it once. Rejects with the `ApiError` of the API (for example
 * `USER_EMAIL_TAKEN` or `VALIDATION_FAILED`), or `UNEXPECTED_RESPONSE` for a malformed body.
 */
export async function createUser(client: HttpClient, body: CreateUserRequest): Promise<CreateUserResponse> {
  const response = await client.post(USERS_PATH, { body });
  if (!isCreateUserResponse(response)) {
    throw new ApiError({ status: 201, code: WEB_ERROR_CODES.UNEXPECTED_RESPONSE });
  }
  return response;
}

/**
 * Issues a new one-use link for an existing account (super admin only), which opens the reset page so
 * the person sets a new password. The earlier unused links of the account stop working. The caller
 * keeps the token only in memory and shows it once. Rejects with the `ApiError` of the API (for example
 * `USER_NOT_FOUND`), or `UNEXPECTED_RESPONSE` for a malformed body.
 */
export async function createPasswordSetupLink(client: HttpClient, userId: string): Promise<PasswordSetupLinkResponse> {
  const response = await client.post(`${USERS_PATH}/${encodeURIComponent(userId)}/password-setup-links`);
  if (!isPasswordSetupLinkResponse(response)) {
    throw new ApiError({ status: 201, code: WEB_ERROR_CODES.UNEXPECTED_RESPONSE });
  }
  return response;
}

/**
 * Sets the status of an account (super admin only) and returns it as the API answers. Deactivating
 * ends every session of the account and voids its unused setup links; reactivating restores neither.
 * Rejects with the `ApiError` of the API (for example `LAST_SUPER_ADMIN` or `USER_NOT_FOUND`), or
 * `UNEXPECTED_RESPONSE` for a malformed body or an answer for another account or status.
 */
export async function setUserStatus(client: HttpClient, userId: string, status: UserStatus): Promise<UserResponse> {
  const body: UpdateUserStatusRequest = { status };
  const response = await client.patch(`${USERS_PATH}/${encodeURIComponent(userId)}/status`, { body });
  if (!isUserResponse(response) || response.id !== userId || response.status !== status) {
    throw new ApiError({ status: 200, code: WEB_ERROR_CODES.UNEXPECTED_RESPONSE });
  }
  return response;
}
