import type { LoggerService } from '@nestjs/common';
import type { AppConfigService } from '../config/app-config.service';

export const STARTUP_LOG_CONTEXT = 'Bootstrap';

export const EDGE_PROXY_SECRET_MISSING_WARNING =
  'EDGE_PROXY_SECRET not set: the auth rate limit uses the connection IP';

type StartupConfig = Pick<AppConfigService, 'isProduction' | 'edgeProxy'>;

/**
 * Settings that are valid but risky, as messages without any value of the config. Production
 * without EDGE_PROXY_SECRET still starts, but behind the edge proxy every client shares the
 * proxy's IP, so the auth rate limit (`createThrottleTracker`) would lock out everyone at once.
 */
export function startupWarnings(config: StartupConfig): string[] {
  const warnings: string[] = [];
  if (config.isProduction && config.edgeProxy.secret === undefined) {
    warnings.push(EDGE_PROXY_SECRET_MISSING_WARNING);
  }
  return warnings;
}

/** Logs every startup warning once, at `warn`. `main.ts` calls it after the app logger is in place. */
export function logStartupWarnings(config: StartupConfig, logger: Pick<LoggerService, 'warn'>): void {
  for (const warning of startupWarnings(config)) {
    logger.warn(warning, STARTUP_LOG_CONTEXT);
  }
}
