import { describe, expect, it } from '@jest/globals';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC_KEY, Public } from '../../../../src/common/decorators/public.decorator';
import { HealthController } from '../../../../src/core/health/health.controller';

/** The `IS_PUBLIC_KEY` metadata of a method of `target`. */
function isPublicRoute(target: object, method: string): unknown {
  const handler: unknown = Reflect.get(target, method);
  if (typeof handler !== 'function') throw new Error(`expected ${method} to be a method`);
  return new Reflector().get<unknown>(IS_PUBLIC_KEY, handler);
}

describe('Public', () => {
  it('marks a route as public through metadata', () => {
    class FakeController {
      @Public()
      fakeRoute(): string {
        return 'fake';
      }
    }

    const isPublic = isPublicRoute(FakeController.prototype, 'fakeRoute');

    expect(isPublic).toBe(true);
  });

  it('marks the health check as public', () => {
    const isPublic = isPublicRoute(HealthController.prototype, 'check');

    expect(isPublic).toBe(true);
  });
});
