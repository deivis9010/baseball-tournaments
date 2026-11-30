import { describe, expect, it } from 'vitest';

import { ApiError } from '../../../src/core/http/api-error';

const serverMessage = 'E11000 duplicate key on db-internal-host:27017';

describe('ApiError', () => {
  it('keeps status, code, details and request id', () => {
    const details = { fields: [{ field: 'name', constraints: ['isString'] }] };

    const error = new ApiError({ status: 400, code: 'VALIDATION_FAILED', details, requestId: 'req-123' });

    expect(error.status).toBe(400);
    expect(error.code).toBe('VALIDATION_FAILED');
    expect(error.details).toEqual(details);
    expect(error.requestId).toBe('req-123');
  });

  it('is an Error named ApiError', () => {
    const error = new ApiError({ status: 0, code: 'NETWORK_ERROR' });

    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('ApiError');
  });

  it('uses the code as message, not the server message', () => {
    const error = ApiError.fromResponse(409, { code: 'CONFLICT', message: serverMessage }, 'req-9');

    expect(error.message).toBe('CONFLICT');
    expect(error.message).not.toContain(serverMessage);
    expect(error.requestId).toBe('req-9');
  });

  it('is an instance of ApiError', () => {
    const error = ApiError.fromResponse(403, { code: 'FORBIDDEN' });

    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(403);
  });

  it('keeps the server message out of the stack and the cause', () => {
    const error = ApiError.fromResponse(500, { code: 'INTERNAL_ERROR', message: serverMessage });

    expect(error.stack ?? '').not.toContain(serverMessage);
    expect(error.cause).toBeUndefined();
    expect(JSON.stringify(error)).not.toContain(serverMessage);
  });

  it('keeps the response details', () => {
    const details = { fields: [{ field: 'teamName', constraints: ['maxLength'] }] };

    const error = ApiError.fromResponse(400, { code: 'VALIDATION_FAILED', details });

    expect(error.details).toEqual(details);
    expect(error.requestId).toBeUndefined();
  });
});
