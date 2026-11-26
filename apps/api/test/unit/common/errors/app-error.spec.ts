import { describe, expect, it } from '@jest/globals';
import { AppError } from '../../../../src/common/errors/app-error';
import { ERROR_CODES } from '../../../../src/common/errors/error-codes';

describe('AppError', () => {
  it('keeps its code, status, details and message', () => {
    const error = new AppError(ERROR_CODES.SERVICE_UNAVAILABLE, 503, { retryAfterSeconds: 30 }, 'fake reason');

    const { code, status, details, message } = error;

    expect({ code, status, details, message }).toEqual({
      code: 'SERVICE_UNAVAILABLE',
      status: 503,
      details: { retryAfterSeconds: 30 },
      message: 'fake reason',
    });
  });

  it('is an Error named AppError', () => {
    const error = new AppError(ERROR_CODES.INTERNAL_ERROR, 500);

    const isAppError = error instanceof AppError && error instanceof Error;

    expect(isAppError).toBe(true);
    expect(error.name).toBe('AppError');
  });

  it('keeps instanceof working for a subclass', () => {
    class FakeDomainError extends AppError {}

    const error = new FakeDomainError(ERROR_CODES.VALIDATION_FAILED, 400);

    expect(error).toBeInstanceOf(FakeDomainError);
    expect(error).toBeInstanceOf(AppError);
  });

  it('has an empty message and no details when they are not given', () => {
    const error = new AppError(ERROR_CODES.INTERNAL_ERROR, 500);

    const { message, details } = error;

    expect({ message, details }).toEqual({ message: '', details: undefined });
  });
});
