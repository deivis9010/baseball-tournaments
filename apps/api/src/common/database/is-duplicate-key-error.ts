/** Server error code of a unique index violation (E11000 duplicate key). */
export const DUPLICATE_KEY_ERROR_CODE = 11000;

/**
 * True when `error` is a unique index violation, so a repository can turn it into a 409 CONFLICT
 * with a domain code instead of a 500.
 *
 * It checks the shape, not `instanceof MongoServerError`: the driver can be loaded more than once
 * (each copy has its own classes) and Mongoose re-throws the driver's errors as they are. Covered:
 * - `MongoServerError` (`create`, `save`, `updateOne`...): `code` 11000.
 * - `MongoBulkWriteError` (`insertMany`, `bulkWrite`): `code` 11000 when the first failed write is a
 *   duplicate, or any entry of `writeErrors` with `code` 11000 (unordered writes).
 */
export function isDuplicateKeyError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if ('code' in error && error.code === DUPLICATE_KEY_ERROR_CODE) return true;
  return 'writeErrors' in error && Array.isArray(error.writeErrors) && error.writeErrors.some(hasDuplicateKeyCode);
}

function hasDuplicateKeyCode(writeError: unknown): boolean {
  return (
    typeof writeError === 'object' &&
    writeError !== null &&
    'code' in writeError &&
    writeError.code === DUPLICATE_KEY_ERROR_CODE
  );
}
