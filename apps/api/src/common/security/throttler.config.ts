import { type CustomDecorator, type DynamicModule, type ExecutionContext, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { normalizeIp, ThrottlerModule, type ThrottlerModuleOptions } from '@nestjs/throttler';
import { AppConfigService } from '../../core/config/app-config.service';
import { AppConfigModule } from '../../core/config/config.module';

/** Name of the stricter throttler of the credential routes (login, later password reset). */
export const AUTH_THROTTLER_NAME = 'auth';

/** Metadata key set by `@AuthThrottle()`. */
export const AUTH_THROTTLE_KEY = 'authThrottle';

/**
 * Puts a route under the `auth` throttler (`authRateLimit` of the config) on top of the global one.
 * Every other route skips that throttler, so only routes that check credentials share its budget.
 */
export const AuthThrottle = (): CustomDecorator => SetMetadata(AUTH_THROTTLE_KEY, true);

/** Reflector needs no dependencies; one instance is enough to read the route metadata. */
const reflector = new Reflector();

/** True when the route (or its controller) is marked with `@AuthThrottle()`. */
export function isAuthThrottled(context: ExecutionContext): boolean {
  return (
    reflector.getAllAndOverride<boolean | undefined>(AUTH_THROTTLE_KEY, [context.getHandler(), context.getClass()]) ===
    true
  );
}

/** The part of the request the tracker reads (Express sets `ip`). */
export interface TrackedRequest {
  readonly ip?: unknown;
}

/**
 * Who a counter belongs to: the client IP, as `req.ip` (IPv6 grouped by /64 subnet, the throttler's
 * default, so one host cannot rotate addresses inside its own subnet).
 *
 * The only place that decides the tracker. `req.ip` honours `trust proxy` (one hop, see
 * `configureApp`); if the deployment (H7) puts the API behind a proxy that reports the client in
 * another header (for example `CF-Connecting-IP`), change it here and nowhere else.
 */
export function resolveThrottleTracker(req: TrackedRequest): string {
  return normalizeIp(typeof req.ip === 'string' ? req.ip : '');
}

/**
 * Two throttlers, both from the validated config, both in memory (per process):
 * - `default`: `rateLimit` on every route. The health check has a looser limit of its own
 *   (`HealthController`).
 * - `auth`: `authRateLimit`, only on routes marked with `@AuthThrottle()` (it is skipped elsewhere).
 * The tracker of both is `resolveThrottleTracker`.
 */
export function buildThrottlerOptions(
  config: Pick<AppConfigService, 'rateLimit' | 'authRateLimit'>,
): ThrottlerModuleOptions {
  const { ttlMs, limit } = config.rateLimit;
  const auth = config.authRateLimit;
  return {
    getTracker: resolveThrottleTracker,
    throttlers: [
      { ttl: ttlMs, limit },
      {
        name: AUTH_THROTTLER_NAME,
        ttl: auth.ttlMs,
        limit: auth.limit,
        skipIf: (context: ExecutionContext): boolean => !isAuthThrottled(context),
      },
    ],
  };
}

/** The ThrottlerModule configured from the app config. Used together with `ThrottlerGuard` as APP_GUARD. */
export const AppThrottlerModule: DynamicModule = ThrottlerModule.forRootAsync({
  imports: [AppConfigModule],
  inject: [AppConfigService],
  useFactory: buildThrottlerOptions,
});
