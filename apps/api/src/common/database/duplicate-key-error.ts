import { isDuplicateKeyError } from './is-duplicate-key-error';

/**
 * Thrown by a repository when a write breaks a unique index. It carries no HTTP knowledge: the
 * service catches it (`instanceof DuplicateKeyError`) and throws an `AppError` with its own domain
 * code (409). If a service forgets to, the filter answers 500 and logs it, so the gap is visible.
 *
 * `fields` are the keys of the violated index (from the server's `keyPattern`; schema field names,
 * never the duplicated value), empty when the server did not report them (for example a bulk write).
 *
 * The driver error is NOT kept as `cause`: its message (`dup key: { email: "..." }`) and `keyValue`
 * hold the duplicated value, which may be personal data, and an uncaught error is logged (OWASP A09).
 */
export class DuplicateKeyError extends Error {
  override readonly name = 'DuplicateKeyError';

  constructor(readonly fields: readonly string[]) {
    super('Duplicate key');
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/**
 * A `DuplicateKeyError` when `error` is a unique index violation, otherwise `error` as it is.
 * Use it in a repository's catch: `throw toDuplicateKeyError(error)`.
 */
export function toDuplicateKeyError(error: unknown): unknown {
  if (!isDuplicateKeyError(error)) return error;
  return new DuplicateKeyError(keyPatternFieldsOf(error));
}

function keyPatternFieldsOf(error: unknown): string[] {
  if (typeof error !== 'object' || error === null || !('keyPattern' in error)) return [];
  const { keyPattern } = error;
  return typeof keyPattern === 'object' && keyPattern !== null ? Object.keys(keyPattern) : [];
}
