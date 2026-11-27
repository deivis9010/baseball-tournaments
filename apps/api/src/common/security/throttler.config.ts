import type { DynamicModule } from '@nestjs/common';
import { ThrottlerModule, type ThrottlerModuleOptions } from '@nestjs/throttler';
import { AppConfigService } from '../../core/config/app-config.service';
import { AppConfigModule } from '../../core/config/config.module';

/**
 * One global limit per client: `limit` requests every `ttlMs` (both from the validated config).
 * The tracker is the default of ThrottlerGuard, `req.ip`. Express computes it from the socket, or
 * from `X-Forwarded-For` only when `trust proxy` is set (see `configureApp`, which trusts a single
 * hop so a client cannot pick its own IP by sending that header). The counters live in memory, per
 * process. The health check has a looser limit of its own (`HealthController`); stricter login
 * limits come with H6.
 */
export function buildThrottlerOptions(config: Pick<AppConfigService, 'rateLimit'>): ThrottlerModuleOptions {
  const { ttlMs, limit } = config.rateLimit;
  return { throttlers: [{ ttl: ttlMs, limit }] };
}

/** The ThrottlerModule configured from the app config. Used together with `ThrottlerGuard` as APP_GUARD. */
export const AppThrottlerModule: DynamicModule = ThrottlerModule.forRootAsync({
  imports: [AppConfigModule],
  inject: [AppConfigService],
  useFactory: buildThrottlerOptions,
});
