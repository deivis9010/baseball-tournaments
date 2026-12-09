import { describe, expect, it } from '@jest/globals';
import type { ExecutionContext } from '@nestjs/common';
import {
  AUTH_THROTTLER_NAME,
  AuthThrottle,
  buildThrottlerOptions,
  isAuthThrottled,
  resolveThrottleTracker,
} from '../../../../src/common/security/throttler.config';

class FakeController {
  @AuthThrottle()
  throttled(): void {
    return undefined;
  }

  plain(): void {
    return undefined;
  }
}

function notUsed(): never {
  throw new Error('fake ExecutionContext: not used by the throttler config');
}

/** A context of a route of `FakeController`; only `getHandler` and `getClass` are read. */
function contextFor(method: 'throttled' | 'plain'): ExecutionContext {
  const handler: unknown = Reflect.get(FakeController.prototype, method);
  if (typeof handler !== 'function') throw new Error(`expected ${method} to be a method`);
  const context: Partial<ExecutionContext> = {
    getHandler: () => handler,
    getClass: () => FakeController as never,
    switchToHttp: notUsed,
  };
  return context as ExecutionContext;
}

const CONFIG = {
  rateLimit: { ttlMs: 60_000, limit: 100 },
  authRateLimit: { ttlMs: 900_000, limit: 10 },
};

describe('throttler config', () => {
  it('builds the global throttler and the auth throttler from the config', () => {
    const options = buildThrottlerOptions(CONFIG);

    if (Array.isArray(options)) throw new Error('expected module options');
    expect(options.throttlers).toMatchObject([
      { ttl: 60_000, limit: 100 },
      { name: AUTH_THROTTLER_NAME, ttl: 900_000, limit: 10 },
    ]);
    expect(options.getTracker).toBe(resolveThrottleTracker);
  });

  it('applies the auth throttler only to routes marked with @AuthThrottle', async () => {
    const options = buildThrottlerOptions(CONFIG);
    if (Array.isArray(options)) throw new Error('expected module options');
    const skipIf = options.throttlers[1]?.skipIf;
    if (skipIf === undefined) throw new Error('expected skipIf on the auth throttler');

    expect(await skipIf(contextFor('throttled'))).toBe(false);
    expect(await skipIf(contextFor('plain'))).toBe(true);
    expect(isAuthThrottled(contextFor('throttled'))).toBe(true);
  });

  it('tracks clients by IP', () => {
    expect(resolveThrottleTracker({ ip: '203.0.113.7' })).toBe('203.0.113.7');
  });

  it('tracks a request without an IP under one shared key', () => {
    expect(resolveThrottleTracker({})).toBe(resolveThrottleTracker({ ip: undefined }));
  });
});
