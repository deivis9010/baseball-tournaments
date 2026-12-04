import { expect } from '@jest/globals';
import type { ErrorCode } from '@baseball-tournaments/contracts/core';

/** An error body as the client receives it (`docs/standards/error-handling.md`). */
export interface ErrorBody {
  readonly code: string;
  readonly message?: unknown;
  readonly details?: unknown;
}

const ERROR_BODY_KEYS: ReadonlySet<string> = new Set(['code', 'message', 'details']);

/**
 * Asserts that a response body (taken as `unknown`, never as supertest's `any`) has the error shape
 * `{ code, message?, details? }`, with no other key, and the expected `code`. Returns it narrowed,
 * so a test can go on asserting `details`.
 */
export function expectErrorBody(body: unknown, code: ErrorCode): ErrorBody {
  if (typeof body !== 'object' || body === null || !('code' in body) || typeof body.code !== 'string') {
    throw new Error('expected an error body with a string code');
  }
  expect(Object.keys(body).filter((key) => !ERROR_BODY_KEYS.has(key))).toEqual([]);
  expect(body.code).toBe(code);
  return {
    code: body.code,
    ...('message' in body ? { message: body.message } : {}),
    ...('details' in body ? { details: body.details } : {}),
  };
}
