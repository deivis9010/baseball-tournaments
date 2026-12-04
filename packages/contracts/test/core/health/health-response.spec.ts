import { describe, expectTypeOf, it } from 'vitest';
import type { ErrorDetails, HealthDownDetails, HealthResponse } from '../../../src/core/index.js';

describe('health contract', () => {
  it('types a healthy body as ok with mongo up', () => {
    expectTypeOf<HealthResponse>().toEqualTypeOf<{
      readonly status: 'ok';
      readonly checks: { readonly mongo: 'up' };
    }>();
  });

  it('types the 503 details as mongo down', () => {
    expectTypeOf<HealthDownDetails['checks']>().toEqualTypeOf<{ readonly mongo: 'down' }>();
  });

  it('accepts the 503 details where error details are expected', () => {
    expectTypeOf<HealthDownDetails>().toExtend<ErrorDetails>();
  });
});
