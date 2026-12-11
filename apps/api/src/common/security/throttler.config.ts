import { createHash, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import { type CustomDecorator, type DynamicModule, type ExecutionContext, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { normalizeIp, ThrottlerModule, type ThrottlerModuleOptions } from '@nestjs/throttler';
import { AppConfigService } from '../../core/config/app-config.service';
import { AppConfigModule } from '../../core/config/config.module';
import { EDGE_CLIENT_IP_HEADER, EDGE_PROXY_SECRET_HEADER } from './edge-proxy-headers';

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

/** The part of the request the tracker reads (Express sets `ip` and `headers`). */
export interface TrackedRequest {
  readonly ip?: unknown;
  readonly headers?: Readonly<Record<string, unknown>>;
}

/** Decides who a throttler counter belongs to. */
export type ThrottleTracker = (req: TrackedRequest) => string;

function sha256(value: string): Buffer {
  return createHash('sha256').update(value).digest();
}

/** The header value when it is a single string (Node gives arrays only for a few headers). */
function singleHeader(req: TrackedRequest, name: string): string | undefined {
  const value = req.headers?.[name];
  return typeof value === 'string' ? value : undefined;
}

/**
 * Who a counter belongs to: the client IP, IPv6 grouped by /64 subnet (the throttler's default, so
 * one host cannot rotate addresses inside its own subnet). The only place that decides the tracker.
 *
 * - By default, `req.ip`, which honours `trust proxy` (one hop, see `configureApp`).
 * - Behind the edge proxy every request comes from its egress IPs, so `req.ip` would put all users in
 *   one bucket. When `EDGE_PROXY_SECRET` is set and `x-edge-proxy-secret` matches it, the IP of
 *   `x-edge-client-ip` is used instead, if it is a valid IP. Without the secret anybody could forge
 *   that header to dodge the limit, so it is ignored.
 *
 * The secret is compared in constant time over SHA-256 digests, so the comparison neither leaks
 * the length nor needs inputs of the same length.
 */
export function createThrottleTracker(config: Pick<AppConfigService, 'edgeProxy'>): ThrottleTracker {
  const { secret } = config.edgeProxy;
  const secretDigest = secret === undefined ? undefined : sha256(secret);

  const edgeClientIp = (req: TrackedRequest): string | undefined => {
    if (secretDigest === undefined) return undefined;
    const sentSecret = singleHeader(req, EDGE_PROXY_SECRET_HEADER);
    if (sentSecret === undefined || !timingSafeEqual(sha256(sentSecret), secretDigest)) return undefined;
    const clientIp = singleHeader(req, EDGE_CLIENT_IP_HEADER);
    return clientIp !== undefined && isIP(clientIp) !== 0 ? clientIp : undefined;
  };

  return (req: TrackedRequest): string => normalizeIp(edgeClientIp(req) ?? (typeof req.ip === 'string' ? req.ip : ''));
}

/**
 * Two throttlers, both from the validated config, both in memory (per process):
 * - `default`: `rateLimit` on every route. The health check has a looser limit of its own
 *   (`HealthController`).
 * - `auth`: `authRateLimit`, only on routes marked with `@AuthThrottle()` (it is skipped elsewhere).
 * The tracker of both is `createThrottleTracker`.
 */
export function buildThrottlerOptions(
  config: Pick<AppConfigService, 'rateLimit' | 'authRateLimit' | 'edgeProxy'>,
): ThrottlerModuleOptions {
  const { ttlMs, limit } = config.rateLimit;
  const auth = config.authRateLimit;
  return {
    getTracker: createThrottleTracker(config),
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
