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
import { AllExceptionsFilter } from '../../../../src/common/filters/all-exceptions.filter';

function buildValidationError(fields: Partial<ValidationError>): ValidationError {
  return Object.assign(new ValidationError(), { children: [] }, fields);
}

interface RecordedReply {
  readonly response: unknown;
  readonly body: unknown;
  readonly status: number | undefined;
}

/** The only part of the HTTP adapter the filter uses; it records the reply instead of sending it. */
type RecordingAdapter = Pick<HttpServer, 'reply'> & { readonly replies: RecordedReply[] };

function buildRecordingAdapter(): RecordingAdapter {
  const replies: RecordedReply[] = [];
  return {
    replies,
    reply(response: unknown, body: unknown, status?: number): void {
      replies.push({ response, body, status });
    },
  };
}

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
  const fakeRequest = { method: 'GET', url: '/fake' };
  const fakeResponse = { fake: 'response' };
  let adapter: RecordingAdapter;
  let filter: AllExceptionsFilter;

  beforeEach(() => {
    adapter = buildRecordingAdapter();
    const adapterHost = new HttpAdapterHost();
    // The filter only calls `reply`; a full adapter needs a real HTTP server. The single cast is on purpose.
    adapterHost.httpAdapter = adapter as unknown as HttpAdapterHost['httpAdapter'];
    filter = new AllExceptionsFilter(adapterHost);
  });

  function replyTo(exception: unknown): RecordedReply | undefined {
    filter.catch(exception, buildHttpHost(fakeRequest, fakeResponse));
    return adapter.replies[0];
  }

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
