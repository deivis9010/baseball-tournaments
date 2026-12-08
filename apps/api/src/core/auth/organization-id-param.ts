import { ERROR_CODES, type ValidationErrorDetails } from '@baseball-tournaments/contracts/core';
import { HttpStatus } from '@nestjs/common';
import { AppError } from '../../common/errors/app-error';
import { ORGANIZATION_ID_PARAM } from './decorators/access-policy.decorators';

/** Exactly the 24 hexadecimal characters of an ObjectId (same rule as `ParseObjectIdPipe`). */
const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;

/** The part of an Express request this module reads. */
export interface RequestWithParams {
  readonly params?: Readonly<Record<string, unknown>>;
}

/**
 * Raised when an organization policy or `@CurrentOrganizationId()` is used on a route without an
 * `:organizationId` param: a programming error, so it is not an `AppError` and the global filter
 * logs it and answers 500 (fail closed).
 */
export class MissingOrganizationParamError extends Error {
  override readonly name = 'MissingOrganizationParamError';

  constructor() {
    super(`The route has no :${ORGANIZATION_ID_PARAM} param`);
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/**
 * The `:organizationId` of the route, checked to be an ObjectId. An invalid value → 400
 * VALIDATION_FAILED on `organizationId` (`isMongoId`, like `ParseObjectIdPipe`), never echoed.
 *
 * @throws MissingOrganizationParamError when the route declares no such param.
 */
export function readOrganizationIdParam(request: RequestWithParams): string {
  const value = request.params?.[ORGANIZATION_ID_PARAM];
  if (value === undefined) throw new MissingOrganizationParamError();
  if (typeof value === 'string' && OBJECT_ID_PATTERN.test(value)) return value.toLowerCase();
  const details: ValidationErrorDetails = {
    fields: [{ field: ORGANIZATION_ID_PARAM, constraints: ['isMongoId'] }],
  };
  throw new AppError(ERROR_CODES.VALIDATION_FAILED, HttpStatus.BAD_REQUEST, details);
}
