import type { ServerResponse } from 'node:http';
import type { Params } from 'nestjs-pino';
import type { LevelWithSilent } from 'pino';
import { GLOBAL_PREFIX } from '../../core/bootstrap/configure-app';
import type { AppConfigService } from '../../core/config/app-config.service';
import { HEALTH_ROUTE } from '../../core/health/health.constants';
import { serializeError } from './error-serializer';
import { LOG_CENSOR, LOG_REDACT_PATHS } from './log-redaction';
import { genReqId, REQUEST_ID_HEADER } from './request-id';

/** The request as pino-http hands it to a `req` serializer (already reduced by the default one). */
export interface SerializedRequestInput {
  readonly id?: unknown;
  readonly method?: unknown;
  readonly url?: unknown;
  readonly headers?: unknown;
  readonly remoteAddress?: unknown;
}

export interface LoggedRequest {
  readonly id: unknown;
  readonly method: unknown;
  readonly url: unknown;
  readonly headers: unknown;
  readonly remoteAddress: unknown;
}

/**
 * Keeps only id, method, path, headers (redacted) and remote address. The query string is dropped
 * (from `url` and the `query`/`params` fields), because it can carry tokens or personal data.
 * The raw incoming `x-request-id` header is dropped too: the final (validated) id is already `id`,
 * and the raw value is client input. Bodies are never logged.
 */
export function serializeRequest(req: SerializedRequestInput): LoggedRequest {
  return {
    id: req.id,
    method: req.method,
    url: typeof req.url === 'string' ? withoutQuery(req.url) : req.url,
    headers: withoutRequestIdHeader(req.headers),
    remoteAddress: req.remoteAddress,
  };
}

function withoutRequestIdHeader(headers: unknown): unknown {
  if (typeof headers !== 'object' || headers === null) return headers;
  return Object.fromEntries(Object.entries(headers).filter(([name]) => name !== REQUEST_ID_HEADER));
}

/** The path of a URL, without its query string (which can carry tokens or personal data). */
export function withoutQuery(url: string): string {
  const queryStart = url.indexOf('?');
  return queryStart === -1 ? url : url.slice(0, queryStart);
}

/** The part of the request `levelForResponse` reads (`originalUrl` is set by Express). */
export interface LevelRequest {
  readonly method?: unknown;
  readonly url?: unknown;
  readonly originalUrl?: unknown;
}

const HEALTH_PATH = `/${GLOBAL_PREFIX}/${HEALTH_ROUTE}`;

/**
 * 5xx or a failed response → error; 4xx (the client must change the request) → warn; else info.
 * A successful `GET` or `HEAD /api/health` → silent (no log line): platform probes poll it every few seconds
 * and would flood the logs. A failed one (503) is still logged.
 *
 * This is done here and not with `autoLogging.ignore`, because pino-http calls `ignore` when the
 * request arrives, before the status is known, so it would hide the failures too.
 */
export function levelForResponse(
  req: LevelRequest,
  res: Pick<ServerResponse, 'statusCode'>,
  error?: Error,
): LevelWithSilent {
  if (error !== undefined || res.statusCode >= 500) return 'error';
  if (res.statusCode >= 400) return 'warn';
  if (isHealthCheck(req)) return 'silent';
  return 'info';
}

function isHealthCheck(req: LevelRequest): boolean {
  const url = typeof req.originalUrl === 'string' ? req.originalUrl : req.url;
  if (!isProbeMethod(req.method) || typeof url !== 'string') return false;
  const path = withoutQuery(url);
  return path === HEALTH_PATH || path === `${HEALTH_PATH}/`;
}

/** Probes use GET, and some (load balancers, uptime monitors) use HEAD, which Express answers with the GET route. */
function isProbeMethod(method: unknown): boolean {
  return method === 'GET' || method === 'HEAD';
}

type LoggerConfig = Pick<AppConfigService, 'logLevel' | 'nodeEnv'>;

/**
 * Options of nestjs-pino. JSON lines everywhere except in development, where pino-pretty (a dev
 * dependency) is used. It is referenced by name only in that branch, so production never loads it.
 */
export function buildLoggerParams(config: LoggerConfig): Params {
  return {
    pinoHttp: {
      level: config.logLevel,
      genReqId,
      customLogLevel: levelForResponse,
      redact: { paths: [...LOG_REDACT_PATHS], censor: LOG_CENSOR },
      serializers: { req: serializeRequest, err: serializeError },
      ...(config.nodeEnv === 'development'
        ? { transport: { target: 'pino-pretty', options: { singleLine: true } } }
        : {}),
    },
  };
}
