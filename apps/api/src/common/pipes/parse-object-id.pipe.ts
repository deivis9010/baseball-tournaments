import { ERROR_CODES, type ValidationErrorDetails } from '@baseball-tournaments/contracts/core';
import { type ArgumentMetadata, HttpStatus, Injectable, type PipeTransform } from '@nestjs/common';
import { AppError } from '../errors/app-error';
import { toSafeField } from '../errors/validation-exception.factory';

/** Exactly the 24 hexadecimal characters of an ObjectId; nothing else is accepted. */
const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;

/** Field reported when the pipe is used without a parameter name (for example `@Param()` as a whole). */
const DEFAULT_FIELD = 'id';

/**
 * Validates a Mongo ObjectId in a route parameter: `@Param('teamId', ParseObjectIdPipe) teamId: string`.
 *
 * It returns the id as a string, not as `Types.ObjectId`: controllers and services stay free of
 * Mongoose types (and the string is what response DTOs carry), while Mongoose casts it in the
 * repository. `Types.ObjectId.isValid` is not used because it also accepts any 12-character string.
 * Uppercase hex is accepted and returned in lowercase, the canonical form `toHexString()` gives, so an id
 * that services compare, put in an audit entry or bind into encrypted data (AAD) means one thing only.
 *
 * An invalid id → 400 VALIDATION_FAILED with `details.fields: [{ field, constraints: ['isMongoId'] }]`,
 * the same shape the global ValidationPipe reports, so the web handles both alike. The rejected
 * value is never echoed.
 */
@Injectable()
export class ParseObjectIdPipe implements PipeTransform<unknown, string> {
  transform(value: unknown, metadata: ArgumentMetadata): string {
    if (typeof value === 'string' && OBJECT_ID_PATTERN.test(value)) {
      return value.toLowerCase();
    }
    const field = metadata.data === undefined || metadata.data === '' ? DEFAULT_FIELD : toSafeField(metadata.data);
    const details: ValidationErrorDetails = { fields: [{ field, constraints: ['isMongoId'] }] };
    throw new AppError(ERROR_CODES.VALIDATION_FAILED, HttpStatus.BAD_REQUEST, details);
  }
}
