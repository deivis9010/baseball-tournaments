import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  INVALID_FIELD_PLACEHOLDER,
  MAX_FIELD_ERRORS,
  type ErrorCode,
  type ErrorDetails,
  type ErrorResponse,
  type FieldError,
  type ValidationErrorDetails,
} from '../../../src/core/index.js';

describe('error response contract', () => {
  it('reports at most 50 invalid fields', () => {
    expect(MAX_FIELD_ERRORS).toBe(50);
  });

  it('replaces unsafe field paths with a fixed placeholder', () => {
    expect(INVALID_FIELD_PLACEHOLDER).toBe('<invalid-field>');
  });

  it('accepts validation details where generic details are expected', () => {
    expectTypeOf<ValidationErrorDetails>().toExtend<ErrorDetails>();
    expectTypeOf<ValidationErrorDetails['fields']>().toEqualTypeOf<readonly FieldError[]>();
  });

  it('types the error body with a known code and optional message and details', () => {
    expectTypeOf<ErrorResponse['code']>().toEqualTypeOf<ErrorCode>();
    expectTypeOf<ErrorResponse>().toEqualTypeOf<{
      readonly code: ErrorCode;
      readonly message?: string;
      readonly details?: ErrorDetails;
    }>();
  });
});
