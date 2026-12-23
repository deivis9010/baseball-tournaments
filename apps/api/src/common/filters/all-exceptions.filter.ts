import type { IncomingHttpHeaders } from 'node:http';
import { ERROR_CODES, type ErrorCode, type ErrorResponse } from '@baseball-tournaments/contracts/core';
import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, HttpStatus, Inject } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { PinoLogger } from 'nestjs-pino';
import { toMongooseValidationDetails } from '../database/mongoose-validation-details';
import { AppError } from '../errors/app-error';
import type { DomainErrorCode } from '../errors/domain-error-codes';
import { safePathOf } from '../logging/logger-params';
import { REQUEST_ID_HEADER, resolveRequestId } from '../logging/request-id';

interface ErrorReply {
  readonly status: number;
  readonly body: ErrorResponse<ErrorCode | DomainErrorCode>;
  /** True only for errors our code does not know (they are logged; expected 4xx are not). */
  readonly unexpected?: boolean;
}

/**
 * The part of the request the filter reads. `id` and `log` are set by pino-http (see `genReqId`);
 * `log` is set on every request its middleware has seen, which will then get a response log line.
 */
interface RequestWithId {
  readonly id?: unknown;
  readonly log?: unknown;
  readonly method?: unknown;
  readonly url?: unknown;
  readonly originalUrl?: unknown;
  readonly headers?: IncomingHttpHeaders;
}

/** The part of `PinoLogger` the filter uses. */
export type FilterLogger = Pick<PinoLogger, 'error' | 'warn' | 'debug' | 'setContext'>;

/**
 * Codes of the HttpException statuses with a meaning of their own (the status is always kept):
 * 400 VALIDATION_FAILED (REQUEST_MALFORMED when the body or URL cannot be parsed),
 * 401 UNAUTHENTICATED, 403 FORBIDDEN, 404 ROUTE_NOT_FOUND, 409 CONFLICT, 413 PAYLOAD_TOO_LARGE,
 * 415 REQUEST_MALFORMED, 429 RATE_LIMIT_EXCEEDED, 503 SERVICE_UNAVAILABLE.
 * Any other 4xx → REQUEST_REJECTED; any other status → INTERNAL_ERROR (see `defaultCodeFor`).
 */
const CODE_BY_STATUS: Readonly<Partial<Record<number, ErrorCode>>> = {
  [HttpStatus.BAD_REQUEST]: ERROR_CODES.VALIDATION_FAILED,
  [HttpStatus.UNAUTHORIZED]: ERROR_CODES.UNAUTHENTICATED,
  [HttpStatus.FORBIDDEN]: ERROR_CODES.FORBIDDEN,
  [HttpStatus.NOT_FOUND]: ERROR_CODES.ROUTE_NOT_FOUND,
  [HttpStatus.CONFLICT]: ERROR_CODES.CONFLICT,
  [HttpStatus.PAYLOAD_TOO_LARGE]: ERROR_CODES.PAYLOAD_TOO_LARGE,
  [HttpStatus.UNSUPPORTED_MEDIA_TYPE]: ERROR_CODES.REQUEST_MALFORMED,
  [HttpStatus.TOO_MANY_REQUESTS]: ERROR_CODES.RATE_LIMIT_EXCEEDED,
  [HttpStatus.SERVICE_UNAVAILABLE]: ERROR_CODES.SERVICE_UNAVAILABLE,
};

/** `Cache-Control` of every error response. */
export const NO_STORE = 'no-store';

const UNEXPECTED_ERROR_REPLY: ErrorReply = {
  status: HttpStatus.INTERNAL_SERVER_ERROR,
  body: { code: ERROR_CODES.INTERNAL_ERROR },
  unexpected: true,
};

/**
 * Turns every error into the body `{ code, message?, details? }`. Only an `AppError` carries a
 * message (written by our code); the message of any other error may hold user input or internal
 * details, so it is dropped. The stack never reaches the client.
 *
 * HttpException statuses map to codes as documented in `CODE_BY_STATUS`, keeping the status.
 * A Mongoose `CastError` or `ValidationError` (a value the DTO let through but the schema rejects)
 * → 400 VALIDATION_FAILED with `details.fields` (paths and constraint keys only, see
 * `toMongooseValidationDetails`). Anything else that is not an AppError or HttpException, including
 * a Mongoose `StrictModeError` (a bug in our query), → 500 INTERNAL_ERROR.
 *
 * Every error response carries `x-request-id` and `Cache-Control: no-store`. Errors raised before the logger middleware (invalid
 * JSON, body too large) have no id yet, so one is resolved here. Unknown errors are logged at
 * `error` with the request id and the error (stack included). Expected errors are logged by the
 * request log of pino-http, except when the error came before its middleware (body-parser: 400
 * REQUEST_MALFORMED, 413 PAYLOAD_TOO_LARGE). Those requests have no `req.log` (the marker pino-http
 * sets on every request it sees), so the filter logs them at `warn` with only method, path (masked as
 * in the request logs, see `safePathOf`), request id and code. Detecting the missing marker, instead of listing codes, also
 * covers any future error raised before the logger. The body and headers are never logged.
 * A 404 ROUTE_NOT_FOUND raised before the logger (a path outside `/api`, see `rejectOutsidePrefix`)
 * is logged at `debug` instead: those requests skip the rate limit, so a scanner could otherwise
 * fill the logs with warnings.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  constructor(
    private readonly adapterHost: HttpAdapterHost,
    @Inject(PinoLogger) private readonly logger: FilterLogger,
  ) {
    this.logger.setContext(AllExceptionsFilter.name);
  }

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<RequestWithId>();
    const response = http.getResponse<unknown>();
    const { status, body, unexpected } = toErrorReply(exception);
    const requestId = requestIdOf(request);

    if (unexpected === true) {
      this.logger.error({ err: exception, reqId: requestId }, 'Unexpected error');
    } else if (request.log === undefined) {
      const fields = { reqId: requestId, method: request.method, path: pathOf(request), code: body.code };
      if (body.code === ERROR_CODES.ROUTE_NOT_FOUND) {
        this.logger.debug(fields, 'Request rejected before the request logger');
      } else {
        this.logger.warn(fields, 'Request rejected before the request logger');
      }
    }
    const { httpAdapter } = this.adapterHost;
    httpAdapter.setHeader(response, REQUEST_ID_HEADER, requestId);
    // An error is never stored by a browser or proxy: guards (401, 403, 429) reject before a handler's
    // `@Header('Cache-Control', ...)` runs, so the filter sets it for every error.
    httpAdapter.setHeader(response, 'Cache-Control', NO_STORE);
    httpAdapter.reply(response, body, status);
  }
}

/** The id pino-http gave the request, or a new one when the error came before its middleware. */
function requestIdOf(request: RequestWithId): string {
  return typeof request.id === 'string' ? request.id : resolveRequestId(request.headers ?? {});
}

function pathOf(request: RequestWithId): string | undefined {
  const url = typeof request.originalUrl === 'string' ? request.originalUrl : request.url;
  return typeof url === 'string' ? safePathOf(url) : undefined;
}

function toErrorReply(exception: unknown): ErrorReply {
  if (exception instanceof AppError) return fromAppError(exception);
  if (exception instanceof HttpException) return fromHttpException(exception);
  if (isBodyParseError(exception)) {
    return { status: HttpStatus.BAD_REQUEST, body: { code: ERROR_CODES.REQUEST_MALFORMED } };
  }
  const mongooseDetails = toMongooseValidationDetails(exception);
  if (mongooseDetails !== undefined) {
    return { status: HttpStatus.BAD_REQUEST, body: { code: ERROR_CODES.VALIDATION_FAILED, details: mongooseDetails } };
  }
  return UNEXPECTED_ERROR_REPLY;
}

function fromAppError(error: AppError): ErrorReply {
  return {
    status: error.status,
    body: {
      code: error.code,
      ...(error.message === '' ? {} : { message: error.message }),
      ...(error.details === undefined ? {} : { details: error.details }),
    },
  };
}

function fromHttpException(exception: HttpException): ErrorReply {
  const status = exception.getStatus();
  if (status === (HttpStatus.BAD_REQUEST as number) && isMalformedRequest(exception)) {
    return { status, body: { code: ERROR_CODES.REQUEST_MALFORMED } };
  }
  const code = CODE_BY_STATUS[status] ?? defaultCodeFor(status);
  return { status, body: { code } };
}

/** Any 4xx without a code of its own means "the client must change the request". */
function defaultCodeFor(status: number): ErrorCode {
  return status >= 400 && status < 500 ? ERROR_CODES.REQUEST_REJECTED : ERROR_CODES.INTERNAL_ERROR;
}

/**
 * The Express adapter wraps the SyntaxError of body-parser (invalid JSON) and the URIError of an
 * invalid percent-encoding in a BadRequestException, keeping the original error as `cause`.
 */
function isMalformedRequest(exception: HttpException): boolean {
  const { cause } = exception;
  return cause instanceof SyntaxError || cause instanceof URIError;
}

/** A body-parser error that reached the filter without being wrapped (for example by another adapter). */
function isBodyParseError(value: unknown): boolean {
  return value instanceof Error && 'type' in value && value.type === 'entity.parse.failed';
}
