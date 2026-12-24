import { ThrottlerStorage } from '@nestjs/throttler';
import type { ProviderOverride } from './create-test-app';

/**
 * Replaces the throttler's storage with one that never counts, for suites that send more requests to a
 * route with its own limit (`@Throttle`) than that limit allows: a config override (`rateLimit`) does
 * not reach those. Each limited route keeps a 429 test in an app of its own, with the real storage.
 */
export const UNTHROTTLED: ProviderOverride = {
  provide: ThrottlerStorage,
  useValue: {
    increment: (): Promise<{
      totalHits: number;
      timeToExpire: number;
      isBlocked: boolean;
      timeToBlockExpire: number;
    }> => Promise.resolve({ totalHits: 1, timeToExpire: 0, isBlocked: false, timeToBlockExpire: 0 }),
  } satisfies ThrottlerStorage,
};
