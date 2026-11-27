import {
  type ArgumentsHost,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  type HttpServer,
  MethodNotAllowedException,
  NotFoundException,
  PayloadTooLargeException,
  ServiceUnavailableException,
  UnauthorizedException,
  UnprocessableEntityException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { beforeEach, describe, expect, it } from '@jest/globals';
import { HttpAdapterHost } from '@nestjs/core';
import { ValidationError } from 'class-validator';
import { AppError } from '../../../../src/common/errors/app-error';
import { ERROR_CODES } from '../../../../src/common/errors/error-codes';
import { validationExceptionFactory } from '../../../../src/common/errors/validation-exception.factory';
import { AllExceptionsFilter, type FilterLogger } from '../../../../src/common/filters/all-exceptions.filter';

function buildValidationError(fields: Partial<ValidationError>): ValidationError {
  return Object.assign(new ValidationError(), { children: [] }, fields);
}

interface RecordedReply {
  readonly response: unknown;
  readonly body: unknown;
  readonly status: number | undefined;
}

/** The only part of the HTTP adapter the filter uses; it records replies and headers instead of sending them. */
type RecordingAdapter = Pick<HttpServer, 'reply' | 'setHeader'> & {
  readonly replies: RecordedReply[];
  readonly headers: Map<string, string>;
};

function buildRecordingAdapter(): RecordingAdapter {
  const replies: RecordedReply[] = [];
  const headers = new Map<string, string>();
  return {
    replies,
    headers,
    reply(response: unknown, body: unknown, status?: number): void {
      replies.push({ response, body, status });
    },
    setHeader(_response: unknown, name: string, value: string): void {
      headers.set(name, value);
    },
  };
}

interface LoggedError {
  readonly obj: unknown;
  readonly msg: string | undefined;
}

/** The only part of PinoLogger the filter uses; it records the error, warn and debug logs. */
type RecordingLogger = FilterLogger & {
  readonly errors: LoggedError[];
  readonly warnings: LoggedError[];
  readonly debugs: LoggedError[];
};

function buildRecordingLogger(): RecordingLogger {
  const errors: LoggedError[] = [];
  const warnings: LoggedError[] = [];
  const debugs: LoggedError[] = [];
  return {
    errors,
    warnings,
    debugs,
    error(obj: unknown, msg?: string): void {
      errors.push({ obj, msg });
    },
    warn(obj: unknown, msg?: string): void {
      warnings.push({ obj, msg });
    },
    debug(obj: unknown, msg?: string): void {
      debugs.push({ obj, msg });
    },
    setContext(): void {
      // The context name is irrelevant for these tests.
    },
  };
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function notUsedByTheFilter(): never {
  throw new Error('fake ArgumentsHost: not used by the filter');
}

/**
 * HTTP ArgumentsHost built from public types only, holding a fake request and response. Its methods
 * are generic in the interface (the caller picks the type), so each fake value is returned `as never`.
 */
function buildHttpHost(request: unknown, response: unknown): ArgumentsHost {
  const args: unknown[] = [request, response];
  return {
    getType: () => 'http' as never,
    getArgs: () => args as never,
    getArgByIndex: (index: number) => args[index] as never,
    switchToHttp: () => ({
      getRequest: () => request as never,
      getResponse: () => response as never,
      getNext: notUsedByTheFilter,
    }),
    switchToRpc: notUsedByTheFilter,
    switchToWs: notUsedByTheFilter,
  } satisfies ArgumentsHost;
}

describe('AllExceptionsFilter', () => {
  // `log` is the marker pino-http sets on every request it has seen (and will log itself).
  const fakeRequest = { method: 'GET', url: '/fake', id: 'fake-request-id', log: {}, headers: {} };
  const fakeResponse = { fake: 'response' };
  let adapter: RecordingAdapter;
  let logger: RecordingLogger;
  let filter: AllExceptionsFilter;

  beforeEach(() => {
    adapter = buildRecordingAdapter();
    logger = buildRecordingLogger();
    const adapterHost = new HttpAdapterHost();
    // The filter only calls `reply` and `setHeader`; a full adapter needs a real HTTP server. The single cast is on purpose.
    adapterHost.httpAdapter = adapter as unknown as HttpAdapterHost['httpAdapter'];
    filter = new AllExceptionsFilter(adapterHost, logger);
  });

  function replyTo(exception: unknown, request: unknown = fakeRequest): RecordedReply | undefined {
    filter.catch(exception, buildHttpHost(request, fakeResponse));
    return adapter.replies[0];
  }

  it('logs an unknown error with the request id and the error', () => {
    const error = new Error('fake internal detail');

    replyTo(error);

    expect(logger.errors).toEqual([{ obj: { err: error, reqId: 'fake-request-id' }, msg: 'Unexpected error' }]);
  });

  it('does not log an expected 4xx error', () => {
    replyTo(new NotFoundException());

    expect(logger.errors).toEqual([]);
  });

  it('does not log an AppError', () => {
    replyTo(new AppError(ERROR_CODES.CONFLICT, 409));

    expect(logger.errors).toEqual([]);
  });

  it('does not warn about an expected error of a request the request logger has seen', () => {
    replyTo(new NotFoundException());

    expect(logger.warnings).toEqual([]);
  });

  it('warns with only method, path, request id and code about an error raised before the request logger', () => {
    const request = {
      method: 'POST',
      originalUrl: '/api/fake?token=fake-token',
      url: '/api/fake?token=fake-token',
      headers: { 'x-request-id': 'fake-incoming-id', cookie: 'sid=fake' },
      body: { password: 'fake-password' },
    };

    replyTo(new PayloadTooLargeException(), request);

    expect(logger.warnings).toEqual([
      {
        obj: { reqId: 'fake-incoming-id', method: 'POST', path: '/api/fake', code: 'PAYLOAD_TOO_LARGE' },
        msg: 'Request rejected before the request logger',
      },
    ]);
  });

  it('falls back to url for the path when originalUrl is missing', () => {
    replyTo(new BadRequestException('fake', { cause: new SyntaxError('fake') }), { url: '/api/fake', headers: {} });

    expect(logger.warnings[0]?.obj).toMatchObject({ path: '/api/fake', code: 'REQUEST_MALFORMED' });
  });

  it('logs a 404 raised before the request logger at debug, not warn', () => {
    const request = { method: 'GET', originalUrl: '/fake-scan?probe=fake', headers: { 'x-request-id': 'fake-id' } };

    replyTo(new NotFoundException(), request);

    expect(logger.warnings).toEqual([]);
    expect(logger.debugs).toEqual([
      {
        obj: { reqId: 'fake-id', method: 'GET', path: '/fake-scan', code: 'ROUTE_NOT_FOUND' },
        msg: 'Request rejected before the request logger',
      },
    ]);
  });

  it('keeps warn for a malformed body raised before the request logger', () => {
    replyTo(new BadRequestException('fake', { cause: new SyntaxError('fake') }), { url: '/api/fake', headers: {} });

    expect(logger.debugs).toEqual([]);
    expect(logger.warnings).toHaveLength(1);
  });

  it('does not log at debug a 404 of a request the request logger has seen', () => {
    replyTo(new NotFoundException());

    expect(logger.debugs).toEqual([]);
  });

  it('logs an unknown error raised before the request logger only at error', () => {
    replyTo(new Error('fake'), { headers: {} });

    expect(logger.warnings).toEqual([]);
    expect(logger.errors).toHaveLength(1);
  });

  it('sets the request id given by the logger middleware on the error response', () => {
    replyTo(new NotFoundException());

    expect(adapter.headers.get('x-request-id')).toBe('fake-request-id');
  });

  it('resolves a request id when the error came before the logger middleware', () => {
    const request = { headers: { 'x-request-id': 'fake-incoming-id' } };

    replyTo(new PayloadTooLargeException(), request);

    expect(adapter.headers.get('x-request-id')).toBe('fake-incoming-id');
  });

  it('generates a request id when the request has neither id nor headers', () => {
    replyTo(new Error('fake'), {});

    expect(adapter.headers.get('x-request-id')).toMatch(UUID_PATTERN);
  });

  it('answers an AppError with its own status, code, message and details', () => {
    const error = new AppError(ERROR_CODES.SERVICE_UNAVAILABLE, 503, { retryAfterSeconds: 30 }, 'fake reason');

    const reply = replyTo(error);

    expect(reply).toEqual({
      response: fakeResponse,
      status: 503,
      body: { code: 'SERVICE_UNAVAILABLE', message: 'fake reason', details: { retryAfterSeconds: 30 } },
    });
  });

  it('answers an AppError without message or details with the code only', () => {
    const reply = replyTo(new AppError(ERROR_CODES.INTERNAL_ERROR, 500));

    expect(reply?.body).toEqual({ code: 'INTERNAL_ERROR' });
  });

  it('answers a validation error with the invalid fields, nested ones included', () => {
    const street = buildValidationError({ property: 'street', constraints: { isString: 'fake message' } });
    const error = validationExceptionFactory([buildValidationError({ property: 'address', children: [street] })]);

    const reply = replyTo(error);

    expect(reply?.status).toBe(400);
    expect(reply?.body).toEqual({
      code: 'VALIDATION_FAILED',
      details: { fields: [{ field: 'address.street', constraints: ['isString'] }] },
    });
  });

  it('answers a generic BadRequestException with VALIDATION_FAILED and no message', () => {
    const reply = replyTo(new BadRequestException('fake user input'));

    expect(reply).toMatchObject({ status: 400, body: { code: 'VALIDATION_FAILED' } });
    expect(reply?.body).not.toHaveProperty('message');
  });

  it('answers a NotFoundException with ROUTE_NOT_FOUND', () => {
    const reply = replyTo(new NotFoundException('Cannot GET /fake'));

    expect(reply).toEqual({ response: fakeResponse, status: 404, body: { code: 'ROUTE_NOT_FOUND' } });
  });

  it('answers malformed JSON wrapped by the Express adapter with REQUEST_MALFORMED', () => {
    const cause = new SyntaxError('Unexpected token in JSON at position 1');

    const reply = replyTo(new BadRequestException(cause.message, { cause }));

    expect(reply).toEqual({ response: fakeResponse, status: 400, body: { code: 'REQUEST_MALFORMED' } });
  });

  it('answers an invalid percent-encoding with REQUEST_MALFORMED', () => {
    const cause = new URIError('URI malformed');

    const reply = replyTo(new BadRequestException(cause.message, { cause }));

    expect(reply?.body).toEqual({ code: 'REQUEST_MALFORMED' });
  });

  it('answers an unwrapped body-parser parse error with 400 REQUEST_MALFORMED', () => {
    const error = Object.assign(new SyntaxError('fake parse error'), { type: 'entity.parse.failed' });

    const reply = replyTo(error);

    expect(reply).toEqual({ response: fakeResponse, status: 400, body: { code: 'REQUEST_MALFORMED' } });
  });

  it('answers a 413 with PAYLOAD_TOO_LARGE', () => {
    const reply = replyTo(new PayloadTooLargeException());

    expect(reply).toEqual({ response: fakeResponse, status: 413, body: { code: 'PAYLOAD_TOO_LARGE' } });
  });

  it('answers a 429 with RATE_LIMIT_EXCEEDED', () => {
    const reply = replyTo(new HttpException('fake', HttpStatus.TOO_MANY_REQUESTS));

    expect(reply).toEqual({ response: fakeResponse, status: 429, body: { code: 'RATE_LIMIT_EXCEEDED' } });
  });

  it('answers a 503 with SERVICE_UNAVAILABLE', () => {
    const reply = replyTo(new ServiceUnavailableException());

    expect(reply).toEqual({ response: fakeResponse, status: 503, body: { code: 'SERVICE_UNAVAILABLE' } });
  });

  it('answers a 401 with UNAUTHENTICATED', () => {
    const reply = replyTo(new UnauthorizedException());

    expect(reply).toEqual({ response: fakeResponse, status: 401, body: { code: 'UNAUTHENTICATED' } });
  });

  it('answers a 403 with FORBIDDEN', () => {
    const reply = replyTo(new ForbiddenException());

    expect(reply).toEqual({ response: fakeResponse, status: 403, body: { code: 'FORBIDDEN' } });
  });

  it('answers a 409 with CONFLICT', () => {
    const reply = replyTo(new ConflictException('fake detail'));

    expect(reply).toEqual({ response: fakeResponse, status: 409, body: { code: 'CONFLICT' } });
  });

  it('answers a 415 with REQUEST_MALFORMED', () => {
    const reply = replyTo(new UnsupportedMediaTypeException());

    expect(reply).toEqual({ response: fakeResponse, status: 415, body: { code: 'REQUEST_MALFORMED' } });
  });

  it('answers a 405 without a code of its own with REQUEST_REJECTED keeping its status', () => {
    const reply = replyTo(new MethodNotAllowedException());

    expect(reply).toEqual({ response: fakeResponse, status: 405, body: { code: 'REQUEST_REJECTED' } });
  });

  it('answers a 422 without a code of its own with REQUEST_REJECTED keeping its status', () => {
    const reply = replyTo(new UnprocessableEntityException('fake user input'));

    expect(reply).toEqual({ response: fakeResponse, status: 422, body: { code: 'REQUEST_REJECTED' } });
  });

  it('answers any other 5xx HttpException with INTERNAL_ERROR keeping its status', () => {
    const reply = replyTo(new HttpException('fake internal detail', HttpStatus.BAD_GATEWAY));

    expect(reply).toEqual({ response: fakeResponse, status: 502, body: { code: 'INTERNAL_ERROR' } });
  });

  it('answers an unknown Error with a generic 500 without message or stack', () => {
    const reply = replyTo(new Error('fake internal detail'));

    expect(reply).toEqual({ response: fakeResponse, status: 500, body: { code: 'INTERNAL_ERROR' } });
  });

  it('answers a thrown non-Error value with a generic 500', () => {
    const reply = replyTo('fake thrown string');

    expect(reply).toEqual({ response: fakeResponse, status: 500, body: { code: 'INTERNAL_ERROR' } });
  });
});
