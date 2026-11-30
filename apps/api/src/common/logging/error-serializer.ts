/** Replaces the message of a MongoDB driver error in the logs. */
export const OMITTED_DRIVER_MESSAGE = '[driver message omitted]';

/** Causes deeper than this are not logged (and a cyclic `cause` cannot loop). */
const MAX_CAUSE_DEPTH = 3;

/** An error as it is written to the logs. */
export interface LoggedError {
  readonly type: string;
  readonly message: string;
  readonly stack?: string;
  readonly code?: string | number;
  readonly codeName?: string;
  /** Keys of the violated index (field names only), for a duplicate key error. */
  readonly keyFields?: readonly string[];
  readonly cause?: LoggedError | string;
}

/**
 * The `err` serializer of the logger: every `logger.error({ err })` goes through it, so it is the last
 * point where personal data can be kept out of the logs (OWASP A09).
 *
 * It copies only known fields, never arbitrary properties: MongoDB driver errors carry the offending
 * value in `errmsg`, `keyValue` and `errorResponse`, and their message quotes it
 * (`E11000 duplicate key ... dup key: { email: "..." }`) or names hosts. For those errors (`Mongo*`
 * names) the message is replaced, also in the first line of the stack, and only `code`, `codeName`
 * and the index field names are kept. Other errors keep their message and stack.
 * `cause` is serialized the same way, up to `MAX_CAUSE_DEPTH` levels.
 */
export function serializeError(error: unknown): LoggedError | string {
  return serializeAtDepth(error, 0);
}

function serializeAtDepth(error: unknown, depth: number): LoggedError | string {
  if (!(error instanceof Error)) return `[non-error thrown: ${typeof error}]`;
  const isDriverError = error.name.startsWith('Mongo');
  const message = isDriverError ? OMITTED_DRIVER_MESSAGE : error.message;
  const stack = isDriverError ? stackWithMessage(error, message) : error.stack;
  const cause = 'cause' in error && error.cause !== undefined && depth < MAX_CAUSE_DEPTH ? error.cause : undefined;
  return {
    type: error.name,
    message,
    ...(stack === undefined ? {} : { stack }),
    ...codeFieldsOf(error),
    ...(isDriverError ? keyFieldsOf(error) : {}),
    ...(cause === undefined ? {} : { cause: serializeAtDepth(cause, depth + 1) }),
  };
}

/** The stack with its header (`Name: message`, possibly several lines) rebuilt with `message`. */
function stackWithMessage(error: Error, message: string): string | undefined {
  if (error.stack === undefined) return undefined;
  const framesStart = error.stack.indexOf('\n    at ');
  const frames = framesStart === -1 ? '' : error.stack.slice(framesStart);
  return `${error.name}: ${message}${frames}`;
}

function codeFieldsOf(error: Error): Pick<LoggedError, 'code' | 'codeName'> {
  const code =
    'code' in error && (typeof error.code === 'string' || typeof error.code === 'number') ? error.code : undefined;
  const codeName = 'codeName' in error && typeof error.codeName === 'string' ? error.codeName : undefined;
  return { ...(code === undefined ? {} : { code }), ...(codeName === undefined ? {} : { codeName }) };
}

function keyFieldsOf(error: Error): Pick<LoggedError, 'keyFields'> {
  if (!('keyPattern' in error) || typeof error.keyPattern !== 'object' || error.keyPattern === null) return {};
  return { keyFields: Object.keys(error.keyPattern) };
}
