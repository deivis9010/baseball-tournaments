import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import { type AuthenticatedUser, getAuthenticatedUser } from '../authenticated-user';
import { readOrganizationIdParam, type RequestWithParams } from '../organization-id-param';

/**
 * Raised when `@CurrentUser()` is used on a route the session guard did not authenticate (a public
 * one): a programming error, so the global filter logs it and answers 500 (fail closed).
 */
export class MissingAuthenticatedUserError extends Error {
  override readonly name = 'MissingAuthenticatedUserError';

  constructor() {
    super('No authenticated user on this request (is the route public?)');
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/** The user the session guard attached to the request; throws when there is none. */
export function currentUserOf(context: ExecutionContext): AuthenticatedUser {
  const user = getAuthenticatedUser(context.switchToHttp().getRequest<object>());
  if (user === undefined) throw new MissingAuthenticatedUserError();
  return user;
}

/** The route's organization id, already checked by the access policy guard; checked again here. */
export function currentOrganizationIdOf(context: ExecutionContext): string {
  return readOrganizationIdParam(context.switchToHttp().getRequest<RequestWithParams>());
}

/** `@CurrentUser() user: AuthenticatedUser`: the signed-in account of a non-public route. */
export const CurrentUser = createParamDecorator((_data: unknown, context: ExecutionContext) => currentUserOf(context));

/**
 * `@CurrentOrganizationId() organizationId: string`: the `:organizationId` of a route with an
 * organization policy, as a lowercase ObjectId string. Services filter every query by it.
 */
export const CurrentOrganizationId = createParamDecorator((_data: unknown, context: ExecutionContext) =>
  currentOrganizationIdOf(context),
);
